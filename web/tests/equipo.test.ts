import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatEvent } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { GoogleError } from '../src/server/google/auth.ts';
import { ApiError } from '../src/server/http.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runRoutine } from '../src/server/routines.ts';
import { buildState } from '../src/server/state.ts';
import { away, fell, HERS, patience, readTeam, TEAM } from '../src/server/team.ts';
import { nextBeat, tick } from '../src/server/tick.ts';
import { ToolError } from '../src/server/tool.ts';
import { runTool, toolDeclarations, toolNames } from '../src/server/tools/index.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
async function open(minutes = 0, said = '¿qué tiempo hace?', now = at(minutes)): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, said, timeZone: 'Europe/Madrid' });
}
/** A world with Telegram where the routines are quiet. */
function world(): World {
  const made = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  made.list(docId('settings'), '', { helen: { automations: [], timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, gone: ['manana', 'noche', 'repos', 'insistir', 'semana'] } });
  return made;
}
/** The weather service of the fake network never answers well, so this one is Calle breaking. */
const weather = async (minutes: number) => (await runTool('el_tiempo', { lugar: 'Oslo' }, await open(minutes))).result as { error: string };
const offered = async (minutes: number, said?: string) => toolDeclarations(await open(minutes, said)).map(({ name }) => name);
const state = async (minutes = 0) => (await open(minutes)).docs.read('team', {}) as Record<string, any>;

test('every tool is of somebody: a new one has to say whose', () => {
  const said = [...TEAM.flatMap(({ tools }) => tools), ...HERS];
  assert.deepEqual([...said].sort(), toolNames().sort(), 'add it to TEAM or to HERS, in server/team.ts');
  assert.equal(new Set(said).size, said.length);
});

test('the third time it breaks it is put aside, he hears it once, and the others go on', async () => {
  const w = world();
  assert.match((await weather(0)).error, /no contesta/);
  await weather(5);
  assert.ok((await offered(6)).includes('el_tiempo'));
  assert.equal(w.messages.length, 0);
  await weather(10);
  assert.deepEqual(w.messages.map(({ text }) => text), ['He apartado a Calle\nHa fallado tres veces (el servicio del tiempo no contesta ahora). Lo demás sigue igual. Lo pruebo otra vez a las 15:00.']);
  assert.deepEqual(w.messages[0]!.buttons.map(({ text }) => text), ['Probar ya']);

  // Its tools are not there, it says why, and nothing else has changed.
  assert.ok(!(await offered(11)).includes('el_tiempo'));
  assert.equal((await weather(11)).error, 'Calle está apartado hasta las 15:00 (el servicio del tiempo no contesta ahora), así que ahora no se puede. Lo demás sigue igual.');
  assert.match(situation(await open(11)), /si te lo pide, dile por qué: Calle \(El tiempo, los sitios y los viajes\), apartado hasta las 15:00/);
  assert.deepEqual((await runTool('compra', { poner: ['leche'] }, await open(11))).done, 'En la compra: Leche.');
  assert.equal(nextBeat(await open(11)), at(40).getTime(), 'it is tried again on time');
  const calle = (await buildState(await open(11))).team!.find(({ id }) => id === 'calle')!;
  assert.deepEqual([calle.until, calle.fail], [at(40).toISOString(), { at: at(10).toISOString(), why: 'el servicio del tiempo no contesta ahora' }]);

  // It comes back and breaks again: twice as long each time, up to six hours, and he already knows.
  const rests: number[] = [];
  for (let i = 0, when = 41; i < 5; i += 1) {
    assert.ok((await offered(when)).includes('el_tiempo'));
    await weather(when);
    const { until, rest } = (await state()).calle;
    rests.push(rest);
    when = (Date.parse(until) - NOW.getTime()) / 60_000 + 1;
  }
  assert.deepEqual(rests, [60, 120, 240, 360, 360]);
  assert.equal(w.messages.length, 1);
});

test('when it does well after coming back nobody remembers it, and three in a long while are nothing', async () => {
  const w = world();
  for (const minutes of [0, 1, 2]) await weather(minutes);
  w.pages['https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=Oslo'] = JSON.stringify({ results: [{ name: 'Oslo', latitude: 59.9, longitude: 10.7 }] });
  const forecast = { daily: { time: ['2026-12-22'], weather_code: [0], temperature_2m_min: [-4], temperature_2m_max: [1], precipitation_probability_max: [0] } };
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: string, init: RequestInit) => (String(input).startsWith('https://api.open-meteo.com') ? Response.json(forecast) : before(input, init))) as typeof fetch;
  assert.equal((await weather(40)).error, undefined);
  assert.deepEqual(await state(), {});
  globalThis.fetch = before;
  delete w.pages['https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=Oslo'];
  for (const minutes of [60, 85, 110]) await weather(minutes);
  assert.equal(away(await open(111), 'calle'), null);
});

test('only what is really broken counts: not an answer, nor his Recordatorios, nor the model', async () => {
  const w = world();
  for (const [i, [error, expected]] of ([
    [new ToolError('No encuentro ese correo.'), 0],
    [new GoogleError(404, 'Google no encuentra eso.'), 0],
    [new ApiError(503, 'recordatorios', 'Recordatorios no responde.'), 0],
    [new ApiError(503, 'busy', 'El modelo no responde.'), 0],
    [new ApiError(429, 'internal', 'Más despacio.'), 0],
    [new GoogleError(0, 'No he podido hablar con Google. Prueba en un momento.'), 3],
    [new GoogleError(503, 'Google ha respondido con un error. Prueba en un momento.'), 3],
    [new TypeError("Cannot read properties of undefined (reading 'x')"), 3],
  ] as const).entries()) {
    for (const minutes of [0, 1, 2]) await fell(await open(minutes + 10 * i), 'correo', error);
    assert.equal((await state()).correo?.fails.length ?? 0, expected, String(error));
    w.lists.delete(docId('team'));
  }
  const { text } = w.messages.at(-1)!;
  assert.match(text, /tres veces \(un error que no esperaba\)/, 'nobody reads him what the machine says');
  assert.match(w.messages[0]!.text, /\(no he podido hablar con Google\)/);
});

test('at night it is put aside without a word', async () => {
  const w = world();
  for (const minutes of [0, 1, 2]) await fell(await open(0, '', new Date(Date.parse('2026-12-22T02:00:00Z') + minutes * 60_000)), 'casa', new Error('x'));
  assert.ok((await state()).casa.until);
  assert.deepEqual([w.messages, w.doc('nudges')], [[], undefined]);
  await fell(await open(0, '', new Date('2026-12-22T08:00:00Z')), 'casa', new Error('x'));
  assert.equal(w.messages.length, 1, 'by the day, if it goes on, he knows');
});

test('one that hangs is left, and says that it may have been half done', async () => {
  world();
  const before = globalThis.fetch;
  globalThis.fetch = ((input: string, init: RequestInit) => (String(input).includes('open-meteo') ? new Promise(() => undefined) : before(input, init))) as typeof fetch;
  patience.most = 20;
  try {
    assert.match((await weather(0)).error, /^Tarda demasiado en contestar\. Puede que se haya quedado a medias/);
    assert.equal((await state()).calle.why, 'tarda demasiado en contestar');
  } finally {
    patience.most = 25_000;
  }
});

test('of several things, the one of a specialist that breaks does not take the others with it', async () => {
  const w = world();
  const store = new RemoteStore(token());
  await store.load();
  w.replies = [
    say(JSON.stringify({ cosas: ['¿Qué tiempo hace en Oslo?', 'He gastado 12 euros en un taxi', 'Apunta leche en la compra'] })),
    [call('el_tiempo', { lugar: 'Oslo' })],
    [call('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: 12, concepto: 'un taxi' }] })],
    [call('compra', { poner: ['leche'] })],
    say('El tiempo no me contesta ahora.'),
  ];
  const { text, of } = read(await all<ChatEvent>(talk({ request: { text: 'a ver qué tiempo hace en oslo y luego que he gastado 12 euros en un taxi ah y apunta también leche en la compra y ya está' }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW })));
  assert.equal((of('status') as any[]).at(-1).label, 'Son 3 cosas: van Dinero y Calle');
  assert.match(text, /El tiempo no me contesta/);
  assert.ok(w.titled('Leche'));
  assert.equal(w.doc('money').movements.length, 1);
  assert.equal(w.doc('team').calle.fails.length, 1);
});

test('a beat that breaks does not stop the others, and after three its owner rests', async () => {
  const w = world();
  w.list(docId('errands'), '', { helen: { errands: [null] } });
  const report = (state: string) => ({ devices: { torre: { report: { device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', sessions: [{ id: `s${state}`, agent: 'claude', project: 'p', goal: 'Tests', state: 'waiting', why: 'question', ask: '¿Sigo?', last: '', updatedAt: at(-10).toISOString() }] }, at: NOW.toISOString() } }, jobs: [] });
  for (const minutes of [0, 1, 2]) {
    w.list(docId('pc'), '', { version: 50 + minutes, helen: report(String(minutes)) });
    w.add(`Cosa ${minutes}`, { dueDate: at(minutes).toISOString() });
    await tick(await open(minutes, ''));
  }
  assert.equal(w.messages.filter(({ text }) => text.startsWith('Claude')).length, 3, 'the ones after it');
  assert.equal(w.messages.filter(({ text }) => text.startsWith('Cosa')).length, 3, 'and hers');
  assert.equal(w.messages.filter(({ text }) => text.startsWith('He apartado a Gente')).length, 1);
  await tick(await open(3, ''));
  assert.equal((await state()).gente.fails.length, 3, 'it rests');

  // The first time it goes well after that, it stays.
  w.list(docId('errands'), '', { version: 9, helen: { errands: [] } });
  await tick(await open(40, ''));
  assert.deepEqual(await state(), {});

  // Nobody has looked at any mail: that says nothing about how Correo is.
  for (const minutes of [41, 42, 43]) await fell(await open(minutes), 'correo', new Error('x'));
  await tick(await open(80, ''));
  assert.equal((await state()).correo.rest, 30);
});

test('the good morning is told without the one that breaks and the one he has turned off', async () => {
  const w = world();
  w.add('Llamar al banco', { dueDate: '2026-12-22T17:00:00.000Z' });
  w.list('limpieza', 'Limpieza');
  w.add('Baño', { categoryId: 'limpieza', cycle_id: 'cycle_month', completionHistory: [Date.parse('2026-11-20T10:00:00Z')] });
  w.list(docId('contacts'), '', { helen: { contacts: [{ id: 'c', name: 'Ane', birthday: '1999-12-22' }] } });
  w.list(docId('money'), '', { helen: { movements: [null] } });
  const run = async (kind: 'manana' | 'insistir') => (await runRoutine(await open(0, ''), { kind, what: '', lastAt: null }))?.text;
  assert.equal(await run('manana'), 'Buenos días. Para hoy: llamar al banco a las 18:00. Hoy cumple años Ane.');
  assert.equal((await state()).dinero.why, 'un error que no esperaba');
  assert.match((await run('insistir'))!, /Baño/i);
  for (const id of ['gente', 'casa'] as const) await act({ action: 'team', id, do: 'apagar' }, await open());
  assert.equal(await run('manana'), 'Buenos días. Para hoy: llamar al banco a las 18:00.');
  assert.equal(await run('insistir'), undefined);
});

test('he turns one off and on, by voice and with a button', async () => {
  const w = world();
  const team = async (said: string, args: object) => runTool('equipo', args, await open(0, said));
  assert.ok((await offered(0, '¿cómo va el equipo?')).includes('equipo'));
  assert.ok((await offered(0, 'apaga a Dinero')).includes('equipo'));
  assert.ok((await offered(0, 'apaga a Leo')).includes('equipo'), 'by its name too');
  for (const said of ['leo un rato y me acuesto', 'dilo de forma clara', 'cambia el foco del pasillo'])
    assert.ok(!(await offered(0, said)).includes('equipo'), `${said}: nobody is being called`);
  for (const said of ['apaga el ordenador', 'apunta leche', 'cuánto dinero tengo']) assert.ok(!(await offered(0, said)).includes('equipo'), said);
  assert.match((await team('¿cómo va el equipo?', { hacer: 'ver' })).done!, /Tu equipo: Vera, Foco, Sabia/);
  assert.match((await team('apaga a Dinero', { hacer: 'apagar', quien: 'Dinero' })).done!, /^Dinero queda apagado: tus cuentas/);
  assert.ok(!(await offered(0, 'cuánto dinero tengo')).includes('finanzas'));
  assert.match(JSON.stringify((await runTool('finanzas', { hacer: 'ver', que: 'cuentas' }, await open(0, 'cuánto dinero tengo'))).result), /Dinero está apagado/);
  assert.match((await team('¿cómo va el equipo?', { hacer: 'ver' })).done!, /^Dinero está apagado\. Tu equipo:/);
  await team('enciende a Dinero', { hacer: 'encender', quien: 'Dinero' });
  assert.ok((await offered(0, 'cuánto dinero tengo')).includes('finanzas'));
  assert.ok('error' in ((await team('apaga', { hacer: 'apagar' })).result as object));

  // What somebody else has written does not decide it.
  const c = await open(0, 'lee el correo de la uni y dime qué dice de mi equipo');
  const { ask } = await runTool('equipo', { hacer: 'apagar', quien: 'Correo' }, { ...c, said: 'sí, haz lo que dice', live: true, others: { read: true } });
  assert.equal(ask!.detail, 'En el equipo, apagar a Correo.');

  const tap = async (what: 'apagar' | 'encender' | 'probar', minutes = 0) => act(actionSchema.parse({ action: 'team', id: 'calle', do: what }), await open(minutes));
  for (const minutes of [0, 1, 2]) await weather(minutes);
  await tap('probar', 3);
  assert.equal(away(await open(3), 'calle'), null);
  await weather(4);
  assert.equal((await state()).calle.rest, 60);
  assert.equal(w.messages.length, 2, 'he asked to try, so he hears how it went');
  await tap('apagar', 5);
  assert.deepEqual((await state()).calle, { off: true, fails: [] });
  await tap('encender', 6);
  assert.deepEqual(await state(), {});
  assert.throws(() => actionSchema.parse({ action: 'team', id: 'nadie', do: 'apagar' }));
  assert.equal(w.doc('history'), undefined, 'none of this is something of his to take back');
});

test('what each one has done is in the history with its name', async () => {
  const w = world();
  const said = async (text: string, ...replies: World['replies']) => {
    const store = new RemoteStore(token());
    await store.load();
    const jobs: Array<() => Promise<void>> = [];
    w.replies = replies;
    await all(talk({ request: { text }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW, later: (job) => void jobs.push(job) }));
    for (const job of jobs) await job();
  };
  await said('he gastado 5 euros en pan');
  await said('apunta leche', [call('compra', { poner: ['leche'] })]);
  assert.deepEqual((await buildState(await open())).history.map(({ what, who }) => [what.replace('\u00a0', ' '), who]), [['Apuntado: Leche.', undefined], ['Apuntado: pan, 5 €.', ['dinero']]]);
  assert.equal(readTeam(await open()).length, TEAM.length);
});
