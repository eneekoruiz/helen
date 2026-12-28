import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId, NO_PC } from '../src/server/docs.ts';
import { equipoView, lifeMode, noteTopics, pausing, PERSONAS, readPersonas, setLifeMode, setPersona } from '../src/server/equipo.ts';
import { byPrecedence, rankOf, supersede } from '../src/server/facts.ts';
import { note, readFailures, setStatus, whyAnswer } from '../src/server/failures.ts';
import { ask, chain, fallbackProvider, MODEL_INFO, needsOf } from '../src/server/gemini.ts';
import { judge, readCorrections, readProcedures, undoCorrection } from '../src/server/lessons.ts';
import { nightShift } from '../src/server/noche.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { saveLog } from '../src/server/logs.ts';
import { runDebate, runMeeting } from '../src/server/reunion.ts';
import { suggest } from '../src/server/suggestions.ts';
import { setFeature } from '../src/server/switches.ts';
import { runTool } from '../src/server/tools/index.ts';
import { NOW, say, token, World } from './fakes.ts';

async function open(now = NOW, said = ''): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, said, timeZone: 'Europe/Madrid' });
}
const NIGHT = new Date('2026-12-23T02:10:00Z'); // 3:10 in Madrid
const nextNight = (n: number) => new Date(NIGHT.getTime() + n * 86_400_000);

test('47: the night shift writes down what is known of each failure, once a night, and says nothing it has not done', async () => {
  const w = new World();
  await note(await open(NIGHT), { kind: 'herramienta', what: 'Ha fallado al usar Dinero.', key: 'finanzas x', tool: 'finanzas', why: 'un error que no esperaba' });
  for (const night of [NIGHT, NIGHT, nextNight(1), nextNight(2), nextNight(3)]) await nightShift(await open(night));
  const failure = w.doc('failures').list[0];
  assert.match(failure.night.diagnosis, /falla la herramienta finanzas; un error que no esperaba.*PR sin fusionar/);
  assert.doesNotMatch(failure.night.diagnosis, /noches|intento/, 'nobody has tried to mend it');
  assert.equal(failure.night.tries, undefined);
  assert.equal(failure.status, 'abierto', 'not closed, not handed to a computer');
  assert.equal(w.doc('suggestions'), undefined, 'his ideas are his');
  const { at } = failure.night;
  await setFeature(await open(), 'noche', false);
  await nightShift(await open(nextNight(4)));
  assert.equal(w.doc('failures').list[0].night.at, at, 'off means off');
});

test('47: with his permission the worst one goes to an AI with quota to spare, one a night and three nights at most', async () => {
  const w = new World();
  const jobs = () => (w.doc('pc')?.jobs ?? []).filter(({ kind }: { kind: string }) => kind === 'queue');
  const connect = async (at: Date, usedPercent = 10) => {
    const report = { device: { id: 'torre', name: 'Torre', kind: 'sobremesa' as const }, version: '1', projects: ['helen'], tasks: [], sessions: [], quotas: [{ agent: 'codex' as const, window: 'semana', usedPercent, resetsAt: null }] };
    await (await open(at)).docs.update('pc', NO_PC, (doc) => ({ ...doc, devices: { torre: { at: at.toISOString(), report } } }));
  };
  await note(await open(NIGHT), { kind: 'herramienta', what: 'Uno.', key: 'uno', tool: 'finanzas' });
  for (let i = 0; i < 3; i += 1) await note(await open(NIGHT), { kind: 'herramienta', what: 'El que más.', key: 'otro', tool: 'altavoz' });
  await connect(NIGHT);
  await nightShift(await open(NIGHT));
  assert.equal(jobs().length, 0, 'he has not said yes');

  await act(actionSchema.parse({ action: 'failure', do: 'proyecto', project: 'helen', nights: true }), await open());
  await connect(nextNight(1), 95);
  await nightShift(await open(nextNight(1)));
  assert.equal(jobs().length, 0, 'what little is left is for the day');
  for (let n = 2; n <= 6; n += 1) {
    await connect(nextNight(n));
    await nightShift(await open(nextNight(n)));
    // Every time it comes back.
    const ctx = await open(nextNight(n));
    await setStatus(ctx, readFailures(ctx.docs).list.filter(({ what }) => /que más/.test(what)).map(({ id }) => id), 'vuelto');
  }
  const about = jobs().map(({ agent, goal, project }: { agent: string; goal: string; project: string }) => [agent, project, /El que más/.test(goal) ? 'otro' : 'uno']);
  assert.deepEqual(about, [['codex', 'helen', 'otro'], ['codex', 'helen', 'otro'], ['codex', 'helen', 'otro'], ['codex', 'helen', 'uno']]);
  assert.match(w.doc('failures').list.find(({ what }: { what: string }) => /que más/.test(what)).night.diagnosis, /Se lo he pasado 3 noches a tus IA y sigue abierto/);
});

test('an idea of his that is still pending never goes by itself', async () => {
  const w = new World();
  const ctx = await open();
  await suggest(ctx, { text: 'Que la tablet enseñe el tiempo', from: 'eneko' });
  for (let i = 0; i < 130; i += 1) await suggest(await open(new Date(NOW.getTime() + i * 60_000)), { text: `Una idea suya ${i}`, from: 'helen' });
  const { list } = w.doc('suggestions');
  assert.equal(list.length, 100);
  assert.ok(list.some(({ text }: { text: string }) => text === 'Que la tablet enseñe el tiempo'));
});

test('32: the cheapest capable model first, by measured capability and cost', () => {
  assert.equal(needsOf({ system: '', contents: [], light: true }), 1);
  assert.equal(needsOf({ system: '', contents: [], hard: true }), 4);
  const normal = chain({ system: '', contents: [] });
  assert.equal(MODEL_INFO[normal[0]!].cost, 1);
  assert.ok(MODEL_INFO[normal[0]!].capability >= 2);
  const hard = chain({ system: '', contents: [], hard: true });
  assert.ok(MODEL_INFO[hard[0]!].capability >= 4, 'hard work starts at a model that can do it');
  const light = chain({ system: '', contents: [], light: true });
  assert.ok(light.every((model) => MODEL_INFO[model]!.cost === 1), 'small jobs only ask cheap models');
});

test('55: a spare provider answers when Gemini is spent, only if configured', async () => {
  const w = new World();
  assert.equal(fallbackProvider(), null, 'no key configured, no spare');
  process.env.HELEN_FALLBACK_URL = 'https://reserva.example/v1';
  process.env.HELEN_FALLBACK_KEY = 'clave-de-prueba';
  process.env.HELEN_FALLBACK_MODEL = 'modelo-reserva';
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    if (String(input).startsWith('https://reserva.example'))
      return Response.json({ choices: [{ message: { content: 'Desde la reserva.' } }], usage: { total_tokens: 12 } });
    return before(input, init);
  }) as typeof fetch;
  try {
    w.replies = Array.from({ length: 12 }, () => ({ status: 503 }));
    assert.equal((await ask({ system: 'Eres Helen.', contents: [{ role: 'user', parts: [{ text: 'hola' }] }] })).text, 'Desde la reserva.');
  } finally {
    globalThis.fetch = before;
    delete process.env.HELEN_FALLBACK_URL;
    delete process.env.HELEN_FALLBACK_KEY;
    delete process.env.HELEN_FALLBACK_MODEL;
  }
});

test('24 and 48: procedures from what went well, corrections kept with undo', async () => {
  const w = new World();
  const ctx = await open();
  const before = { said: 'apunta leche y avísame en diez minutos', calls: [{ tool: 'compra', main: ['leche'] }, { tool: 'temporizador', main: ['10 minutos'] }], at: NOW.toISOString() };
  await judge(ctx, before, 'gracias, y pon pan también', { said: 'gracias', calls: [] });
  assert.equal(readProcedures(ctx.docs).length, 1);
  assert.deepEqual(readProcedures(ctx.docs)[0]!.steps, ['compra', 'temporizador']);

  const wrong = { said: 'he quedado con jon el viernes', calls: [{ tool: 'apuntar', main: ['Quedar con Jon'] }], at: NOW.toISOString() };
  await judge(await open(new Date(NOW.getTime() + 60_000)), wrong, 'no, eso es una cita', { said: 'no, eso es una cita', calls: [{ tool: 'crear_evento', main: ['Jon'] }] });
  const corrections = readCorrections((await open()).docs);
  assert.equal(corrections.length, 1);
  await undoCorrection(await open(), corrections[0]!.id);
  assert.equal(readCorrections((await open()).docs)[0]!.undone, true);
  assert.ok(w.doc('lessons'));
});

test('4 and 5: specialists by role over the areas, shared context, own switch, no proper names', async () => {
  new World();
  const ctx = await open();
  const personas = readPersonas(ctx);
  assert.equal(personas.length, 9);
  assert.deepEqual(personas.filter(({ area }) => area === 'cuerpo').map(({ role }) => role), ['nutricionista', 'coach']);
  assert.ok(personas.every(({ name, personality, voice }) => name && personality && voice.description));
  assert.match(situation(ctx), /Nutricionista nutricionista/);
  assert.match(situation(ctx), /mismo contexto/);
  await setPersona(ctx, 'nutricionista', { off: true, name: 'Lucía' });
  const after = readPersonas(await open()).find(({ id }) => id === 'nutricionista')!;
  assert.deepEqual([after.name, after.off], ['Nutricionista', true]);
  assert.doesNotMatch(situation(await open()), /Lucía/);
  assert.equal(PERSONAS.length, 9);
});

test('6 and 25: real people outrank, with author and date, and the past is kept', async () => {
  const w = new World();
  assert.ok(rankOf('su nutricionista') < rankOf('su madre'));
  assert.ok(rankOf('su madre') < rankOf('su entrenador'));
  const old = { id: 'f1', text: 'Es vegetariano', at: '2026-01-01T00:00:00Z', by: 'Eneko' };
  const next = supersede(old, { id: 'f1', text: 'Ya no es vegetariano', at: NOW.toISOString() });
  assert.equal(next.history![0]!.text, 'Es vegetariano');
  const sorted = byPrecedence([
    { id: 'a', text: 'x', at: NOW.toISOString() },
    { id: 'b', text: 'y', at: NOW.toISOString(), by: 'su madre' },
    { id: 'c', text: 'z', at: NOW.toISOString(), by: 'la nutricionista' },
  ]);
  assert.deepEqual(sorted.map(({ id }) => id), ['c', 'b', 'a']);
  // Through the tool: replacing keeps history, and the prompt carries author and date.
  await runTool('memoria', { guardar: ['Come pescado los viernes'], de_quien: 'su madre' }, await open(NOW, 'recuerda que mi madre dice que coma pescado'));
  await runTool('memoria', { guardar: ['Ya no come pescado los viernes'] }, await open(NOW, 'recuerda que ya no como pescado'));
  const facts = w.doc('memory').facts;
  assert.equal(facts.at(-1).history[0].by, 'su madre');
  assert.match(situation(await open()), /antes: «Come pescado los viernes»/);
});

test('16, 79 and 80: meeting with one summary, structured debate, quarterly goals guide', async () => {
  const w = new World();
  w.replies = [say(JSON.stringify({ posturas: [{ postura: 'El plan manda.', razon: 'Lo dijo la nutricionista real.' }, { postura: 'Sube la carga un poco.', razon: 'Lleva semanas igual.' }], acuerdo: 'Sin prisa.', decision: 'Se mantiene el plan y se propone el ajuste.' }))];
  const ctx = await open();
  await act(actionSchema.parse({ action: 'quarterGoal', do: 'apuntar', text: 'Aprobar Redes sin dejar el gimnasio' }), ctx);
  assert.match(situation(await open()), /Objetivos del trimestre.*Aprobar Redes/);
  // Who has nothing to tell of the week says nothing: no «todo al día» that nobody has looked at.
  assert.deepEqual((await runMeeting(await open())).lines, []);
  w.list('compras', 'Compra');
  w.add('Leche', { categoryId: 'compras' });
  w.add('Entregar la práctica', { dueDate: '2026-12-20T09:00:00.000Z' });
  w.list(docId('grades'), '', { helen: { max: 10, pass: 5, domains: [], subjects: [], exams: [{ id: 'e1', subject: 'Redes', day: '2027-01-15' }] } });
  const meeting = await runMeeting(await open());
  assert.match(meeting.summary, /^Así ha ido la semana\. Este trimestre vas a por aprobar Redes sin dejar el gimnasio\.$/);
  assert.deepEqual(meeting.lines.map(({ name, text }) => `${name}: ${text}`), ['Profesora: Lo próximo es Redes, el 15 de enero. Tienes una cosa atrasada: empieza por la más corta.', 'Casa: Hay una cosa en la lista de la compra.']);
  const debate = await runDebate(await open(), 'subir peso en banca comiendo igual');
  assert.deepEqual(debate.positions.map(({ role }) => role), ['nutricionista', 'coach']);
  assert.match(debate.decision!, /Se mantiene el plan/);
  assert.equal(equipoView(await open()).debates.length, 1);
  await assert.rejects(async () => runDebate(await open(), 'estudiar o descansar'), /no puedo ponerlos a debatir/, 'without an answer there is no debate');
  const tool = await runTool('equipo', { hacer: 'objetivos' }, await open(NOW, 'objetivos del trimestre'));
  assert.match(JSON.stringify(tool.result), /Aprobar Redes/);
});

test('17 and 66: everything she knows, and why she said that', async () => {
  const w = new World();
  w.list(docId('contacts'), '', { helen: { contacts: [{ id: 'c1', name: 'Ane', role: 'amiga' }] } });
  w.list(docId('chat'), '', {
    helen: {
      turns: [{ id: 't1', at: NOW.toISOString(), channel: 'web', role: 'helen', text: 'Hecho.' }],
      usage: { day: '', tokens: 0 },
      trace: [{ turn: 't1', at: NOW.toISOString(), channel: 'web', said: 'apunta leche en la compra', steps: [{ tool: 'compra', args: 'leche', ok: true }], model: 'gemini-3.5-flash-lite', ms: 900 }],
    },
  });
  const done = await act(actionSchema.parse({ action: 'known' }), await open());
  assert.equal(done!.known!.contacts[0]!.name, 'Ane');
  assert.ok(Array.isArray(done!.known!.notebooks));
  const why = whyAnswer(await open(), 't1');
  assert.match(why, /He entendido que querías tocar la lista de la compra/);
  assert.match(why, /gemini-3.5-flash-lite/);
  const viaAction = await act(actionSchema.parse({ action: 'why', turn: 't1' }), await open());
  assert.match(viaAction!.why!, /apúntalo/);
  assert.doesNotMatch(viaAction!.why!, /toca «Ha fallado»/);
});

test('67 and 77: bad day and life modes pause streaks and lower the pace', async () => {
  new World();
  await setLifeMode(await open(), 'dia_malo');
  assert.equal(lifeMode(await open())!.kind, 'dia_malo');
  assert.equal(pausing(await open()), true);
  assert.match(situation(await open()), /día malo: baja el ritmo de todo el equipo/);
  const tool = await runTool('modo', { modo: 'viaje' }, await open(NOW, 'pon modo viaje'));
  assert.match(tool.done!, /rachas y objetivos en pausa/);
  assert.equal(lifeMode(await open())!.kind, 'viaje');
  await runTool('modo', { modo: 'normal' }, await open(NOW, 'modo normal'));
  assert.equal(lifeMode(await open()), null);
  // Off means off.
  await setFeature(await open(), 'modos', false);
  await assert.rejects(setLifeMode(await open(), 'enfermo'), /apagados/);
});

test('78: a repeated topic proposes a new specialist, once', async () => {
  new World();
  let made;
  for (let i = 0; i < 5; i += 1) made = await noteTopics(await open(), 'otra vez con la jardinería y las plantas del balcón');
  assert.ok(made || equipoView(await open()).proposals.length >= 1);
  const proposals = equipoView(await open()).proposals;
  assert.ok(proposals.some(({ topic }) => topic === 'jardinería' || topic === 'plantas'));
  await noteTopics(await open(), 'jardinería otra vez');
  assert.equal(equipoView(await open()).proposals.filter(({ topic }) => topic === proposals[0]!.topic).length, 1);
});

test('78: his yes makes the new specialist, with a notebook that it reads to answer, and his no is for good', async () => {
  const w = new World();
  for (let i = 0; i < 5; i += 1) await noteTopics(await open(), 'otra vez la jardinería y los bonsáis');
  const [garden, trees] = ['jardinería', 'bonsáis'].map((topic) => w.doc('equipo').proposals.find((one: { topic: string }) => one.topic === topic).id);
  await act(actionSchema.parse({ action: 'proposal', id: garden, status: 'aceptada' }), await open());
  await act(actionSchema.parse({ action: 'proposal', id: trees, status: 'descartada' }), await open());
  const [mine] = equipoView(await open()).own;
  assert.equal(mine?.topic, 'jardinería');
  const book = w.doc('logs').books[0];
  assert.deepEqual([book.id, book.name], [mine!.book, 'Jardinería']);
  await saveLog((await open()).docs, NOW, book.id, { entries: [{ at: NOW.toISOString(), values: {}, note: 'he trasplantado el ficus' }] });
  assert.match(situation(await open(NOW, '¿qué tal la jardinería?')), /Especialista en jardinería: .*he trasplantado el ficus/);
  assert.doesNotMatch(situation(await open(NOW, '¿qué hora es?')), /Especialista en/);
  await act(actionSchema.parse({ action: 'persona', id: mine!.id, off: true }), await open());
  assert.doesNotMatch(situation(await open(NOW, '¿qué tal la jardinería?')), /Especialista en/);
  for (let i = 0; i < 6; i += 1) await noteTopics(await open(), 'mis bonsáis y la jardinería');
  assert.deepEqual(equipoView(await open()).proposals, []);
});
