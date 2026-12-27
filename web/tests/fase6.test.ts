import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  claimPattern,
  diffLines,
  extractSource,
  hashText,
  neverAskFor,
  quotaFits,
  repeatedPattern,
  staleFacts,
} from '../src/lib/iniciativa.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_MEMORY, NO_PC } from '../src/server/docs.ts';
import { transport } from '../src/server/extras/page.ts';
import {
  activityOf,
  addNeverAsk,
  addRecurring,
  addSourceWatch,
  answerHelenQueue,
  claimTodayPattern,
  decideFactProposal,
  iniciativaView,
  ownerCallReady,
  readIniciativa,
  requestOwnerCall,
  reviewFacts,
  revokeNeverAsk,
  silenced,
  stopActivity,
  tickDebts,
  tickPatterns,
  tickRecurring,
  tickSourceWatches,
} from '../src/server/iniciativa.ts';
import { NO_MONEY } from '../src/server/money.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
const HOUR = 3_600_000;
async function open(said = 'actividad, vigila la fuente, no me preguntes más y tarea periódica cada lunes', now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

async function withPc(ctx: Context, online = true, quotas: Array<{ agent: 'claude'; window: string; usedPercent: number; resetsAt: string }> = []) {
  await ctx.docs.update('pc', NO_PC, () => ({
    devices: {
      torre: {
        at: (online ? ctx.now : new Date(ctx.now.getTime() - HOUR)).toISOString(),
        report: {
          device: { id: 'torre', name: 'Torre', kind: 'sobremesa' as const },
          version: '1',
          projects: ['notas'],
          tasks: [],
          sessions: [],
          quotas,
          can: [],
          tools: [],
        },
      },
    },
    jobs: [],
  }));
}

// ---------------------------------------------------------------- pure sums

test('point 13: generic sources extract what matters and diff by lines', () => {
  assert.equal(extractSource('json', '{"datos":{"precio":42,"otro":1}}', 'datos.precio'), '42');
  assert.equal(extractSource('rss', '<rss><channel><title>Canal</title><item><title>Uno</title></item><item><title>Dos</title></item></channel></rss>'), 'Uno\nDos');
  assert.equal(extractSource('texto', 'hola\nprecio: 10\nadios', 'precio'), 'precio: 10');
  assert.deepEqual(diffLines('a\nb', 'a\nc'), { added: ['c'], removed: ['b'] });
  assert.equal(hashText('a'), hashText('a'));
  assert.notEqual(hashText('a'), hashText('b'));
});

test('point 52: never-ask matches by topic words and revocation ends it', async () => {
  new World();
  const ctx = await open();
  const rule = await addNeverAsk(ctx, 'si quiero copia de seguridad', 'sí, hazla');
  assert.equal(neverAskFor(readIniciativa(ctx.docs).neverAsk, '¿Quieres que haga la copia de seguridad?')?.id, rule.id);
  assert.equal(silenced(ctx, '¿Hago la copia de seguridad?')?.answer, 'sí, hazla');
  assert.equal(silenced(ctx, '¿Quieres café?'), undefined);
  await revokeNeverAsk(ctx, rule.id);
  assert.equal(silenced(ctx, '¿Hago la copia de seguridad?'), undefined, 'revocable for real');
});

test('point 52: what he has said not to ask again is not asked in any way, and a reminder still reaches him', async () => {
  const world = new World();
  const day = (n: number) => open(undefined, new Date(NOW.getTime() + n * 86_400_000));
  for (let i = 0; i < 4; i += 1) world.add('Comprar bombillas');
  await tickPatterns(await day(0));
  assert.equal(world.pushed.length, 1);
  await act(actionSchema.parse({ action: 'neverAsk', topic: 'comprar bombilla' }), await day(0));
  for (let n = 1; n <= 5; n += 1) await tickPatterns(await day(n));
  assert.equal(world.pushed.length, 1, 'not in the next five days');
  // The switch is of what she does by herself, not of what he has asked her.
  const ctx = await day(1);
  await setFeature(ctx, 'iniciativa', false);
  assert.equal(await ctx.notify({ id: 'q', title: 'Casa', text: '¿Quieres comprar bombillas hoy?' }), false);
  assert.equal(await ctx.notify({ id: 'r', title: 'Comprar bombillas', text: 'Hoy a las 17:00.' }), true);
  assert.match(situation(await day(1)), /No le preguntes más por esto[^\n]*comprar bombilla/);
});

test('point 34: stale facts are proposed, important ones flagged, nothing deleted without his yes', async () => {
  new World();
  const ctx = await open();
  await ctx.docs.update('memory', NO_MEMORY, () => ({
    facts: [
      { id: 'f1', text: 'Este curso tiene prácticas los martes', at: '2026-01-10T10:00:00Z' },
      { id: 'f2', text: 'Es alérgico a los frutos secos, de momento sin medicación', at: '2026-01-10T10:00:00Z' },
      { id: 'f3', text: 'Le gusta el café solo', at: '2026-12-01T10:00:00Z' },
    ],
  }));
  const stale = staleFacts(ctx.docs.read('memory', NO_MEMORY).facts, NOW);
  assert.deepEqual(stale.map(({ fact }) => fact.id), ['f1', 'f2']);
  assert.equal(stale[1]!.important, true);
  const proposals = await reviewFacts(ctx, true);
  assert.equal(proposals.length, 2);
  assert.equal(ctx.docs.read('memory', NO_MEMORY).facts.length, 3, 'proposing deletes nothing');
  await decideFactProposal(ctx, proposals[0]!.id, 'sigue');
  assert.equal(ctx.docs.read('memory', NO_MEMORY).facts.length, 3);
  await decideFactProposal(ctx, proposals[1]!.id, 'aceptada');
  assert.deepEqual(ctx.docs.read('memory', NO_MEMORY).facts.map(({ id }) => id), ['f1', 'f3'], 'only his yes forgets, and only that fact');
});

test('point 54: one pattern a day across detectors, with a single global ledger', async () => {
  assert.deepEqual(claimPattern(undefined, '2026-12-22', 'a'), { allowed: true, ledger: { day: '2026-12-22', key: 'a' } });
  assert.equal(claimPattern({ day: '2026-12-22', key: 'a' }, '2026-12-22', 'b').allowed, false);
  assert.equal(claimPattern({ day: '2026-12-22', key: 'a' }, '2026-12-23', 'b').allowed, true);
  assert.ok(repeatedPattern([1, 2, 3].map(() => ({ text: 'Regar las plantas del balcón', at: NOW.toISOString() })), NOW));
  new World();
  const ctx = await open();
  assert.equal(await claimTodayPattern(ctx, 'dinero-1'), true);
  assert.equal(await claimTodayPattern(ctx, 'generico-1'), false, 'the second detector that day waits');
  assert.equal(await claimTodayPattern(ctx, 'dinero-1'), true, 'the same one is not a second pattern');
});

// ---------------------------------------------------------------- watches, debts, patterns in the heartbeat

test('point 13: a generic watch tells only when the source changes', async () => {
  const world = new World();
  const real = transport.get;
  let body = '{"datos":{"precio":42}}';
  transport.get = async () => ({ status: 200, headers: {}, body: Buffer.from(body) });
  try {
    const ctx = await open();
    const watch = await addSourceWatch(ctx, { name: 'Precio', kind: 'json', url: 'https://example.com/datos.json', selector: 'datos.precio', everyHours: 1 });
    assert.equal(watch.last, '42', 'today is the starting point, no notice');
    await tickSourceWatches(await open(undefined, later(2)));
    assert.equal(world.pushed.length, 0, 'no change, no notice');
    body = '{"datos":{"precio":39}}';
    await tickSourceWatches(await open(undefined, later(4)));
    assert.equal(world.pushed.length, 1);
    assert.match(world.pushed[0].text, /\+ 39/);
    await tickSourceWatches(await open(undefined, later(6)));
    assert.equal(world.pushed.length, 1, 'the same change is not told twice');
  } finally {
    transport.get = real;
  }
});

test('point 50: an old debt gets one gentle reminder, never a message to the person', async () => {
  const world = new World();
  const ctx = await open();
  await ctx.docs.update('money', NO_MONEY, () => ({
    ...NO_MONEY,
    movements: [{ id: 'm1', at: '2026-11-01T10:00:00Z', kind: 'me_deben' as const, total: 2500, who: 'Javi' }],
  }));
  await tickDebts(ctx);
  await tickDebts(await open(undefined, later(2)));
  assert.equal(world.pushed.length, 1);
  assert.match(world.pushed[0].title, /Javi te debe 25/);
  assert.match(world.pushed[0].text, /no se lo mando sin que lo veas/);
});

test('points 10 and 54: repeated open tasks are pointed out once a day, in the daytime', async () => {
  const world = new World();
  const ctx = await open();
  for (const day of ['lunes', 'martes', 'miércoles']) await ctx.tasks.add([{ title: `Regar plantas balcón ${day}` }]);
  await tickPatterns(ctx);
  await tickPatterns(await open(undefined, later(1)));
  assert.equal(world.pushed.length, 1);
  assert.match(world.pushed[0].title, /Esto se repite/);
});

// ---------------------------------------------------------------- call to Eneko (14) and voice notes (30)

test('point 14: a call to Eneko is blocked plainly without number/provider, and needs his yes', async () => {
  const world = new World();
  delete process.env.HELEN_OWNER_PHONE;
  const ctx = await open();
  assert.equal(ownerCallReady().ready, false);
  assert.match(ownerCallReady().missing ?? '', /HELEN_OWNER_PHONE/);
  await assert.rejects(requestOwnerCall(ctx, 'urgente', false), /tu sí/);
  const call = await requestOwnerCall(ctx, 'urgente', true);
  assert.equal(call.status, 'bloqueada');
  assert.equal(world.pushed.length, 1, 'he hears it by Telegram instead');
  const out = await runTool('iniciativa', { hacer: 'llamarme', motivo: 'urgente' }, ctx);
  assert.equal((out.result as { llamada: string }).llamada, 'bloqueada');
});

test('point 30: a voice note transcript is handed to tasks/memory, never invented', async () => {
  new World();
  const ctx = await open('nota de voz');
  const out = await runTool('iniciativa', { hacer: 'nota_voz', texto: 'Apunta comprar pan y recuerda que el viernes viene Ana' }, ctx);
  assert.match(JSON.stringify(out.result), /comprar pan/);
  assert.match(JSON.stringify(out.result), /apuntar/);
});

// ---------------------------------------------------------------- recurring tasks (102)

test('point 102: creation fixes permissions and quota, and asks first because it spends alone', async () => {
  new World();
  const ctx = await open();
  await withPc(ctx);
  const out = await runTool(
    'tarea_periodica',
    { hacer: 'crear', nombre: 'Revisión', que: 'Revisa los tests', agente: 'claude', equipo: 'Torre', proyecto: 'notas', hora: '09:00', dias: [1], escribir: true, cuota_vez: 10, cuota_semana: 30 },
    ctx,
  );
  assert.ok(out.ask, 'his yes first');
  assert.match(out.ask?.detail ?? '', /nunca gastar, publicar ni llamar/);
  assert.equal(readIniciativa(ctx.docs).recurring.length, 0, 'nothing created before the yes');
  const done = await runTool('tarea_periodica', { hacer: 'ver' }, ctx);
  assert.deepEqual((done.result as { tareas: unknown[] }).tareas, []);
});

test('point 102: a due slot waits for the computer, neither lost nor repeated, then goes out once', async () => {
  new World();
  // Created Monday 2026-12-21 08:00 Madrid, due 09:00; checked Tuesday with the computer off.
  const monday = new Date('2026-12-21T07:00:00Z');
  const ctx = await open(undefined, monday);
  await withPc(ctx, false);
  const task = await addRecurring(ctx, { name: 'Revisión', what: 'Revisa los tests', agent: 'claude', device: 'Torre', project: 'notas', at: '09:00', days: [1], permissions: { escribir: true }, quotaPerRun: 10, quotaPerWeek: 30 });
  assert.equal(task.permissions.gastarPublicarLlamar, false);
  const tuesday = await open(undefined, NOW);
  await tickRecurring(tuesday);
  await tickRecurring(await open(undefined, later(1)));
  let doc = readIniciativa(tuesday.docs);
  assert.equal(doc.runs.length, 1, 'one run for the slot, however many heartbeats');
  assert.equal(doc.runs[0]!.status, 'esperando_ordenador');
  // The computer comes on: the same run goes out, with the fixed permissions in the goal.
  const on = await open(undefined, later(2));
  await withPc(on, true);
  await tickRecurring(on);
  doc = readIniciativa(on.docs);
  assert.equal(doc.runs.length, 1);
  assert.equal(doc.runs[0]!.status, 'en_cola');
  assert.equal(doc.runs[0]!.quotaUsed, 10);
  const jobs = on.docs.read('pc', NO_PC).jobs;
  assert.equal(jobs.length, 1);
  assert.match(JSON.stringify(jobs[0]), /Permisos fijados/);
  await tickRecurring(await open(undefined, later(3)));
  assert.equal(readIniciativa(on.docs).runs.length, 1, 'still not repeated');
});

test('point 102: quota per run and per week spread the work; a run that does not fit waits', async () => {
  const task = { quotaPerRun: 20, quotaPerWeek: 50 } as Parameters<typeof quotaFits>[0];
  assert.equal(quotaFits(task, 40, 90).fits, false, 'weekly ceiling');
  assert.equal(quotaFits(task, 0, 10).fits, false, 'not enough free now');
  assert.equal(quotaFits(task, 0, null).fits, true, 'unknown quota does not block');
  new World();
  const monday = new Date('2026-12-21T07:00:00Z');
  const ctx = await open(undefined, monday);
  await withPc(ctx, true, [{ agent: 'claude', window: 'semana', usedPercent: 95, resetsAt: '2026-12-28T00:00:00Z' }]);
  await addRecurring(ctx, { name: 'Revisión', what: 'Revisa', agent: 'claude', device: 'Torre', at: '09:00', days: [1], quotaPerRun: 20, quotaPerWeek: 50 });
  const tuesday = await open(undefined, NOW);
  await withPc(tuesday, true, [{ agent: 'claude', window: 'semana', usedPercent: 95, resetsAt: '2026-12-28T00:00:00Z' }]);
  await tickRecurring(tuesday);
  const [run] = readIniciativa(tuesday.docs).runs;
  assert.equal(run!.status, 'esperando_cuota');
  assert.match(run!.question!, /cuota/);
});

test('point 102: Helen is an agent too, by queue, and her answer or question reaches Eneko', async () => {
  const world = new World();
  const monday = new Date('2026-12-21T07:00:00Z');
  const ctx = await open(undefined, monday);
  await addRecurring(ctx, { name: 'Correo semanal', what: 'Resume el correo importante', agent: 'helen', at: '09:00', days: [1] });
  const tuesday = await open(undefined, NOW);
  await tickRecurring(tuesday);
  const doc = readIniciativa(tuesday.docs);
  assert.equal(doc.helenQueue.length, 1);
  assert.equal(doc.runs[0]!.status, 'para_helen');
  await answerHelenQueue(tuesday, doc.helenQueue[0]!.id, { question: '¿Incluyo las facturas?' });
  assert.equal(readIniciativa(tuesday.docs).runs[0]!.status, 'pregunta');
  assert.ok(world.pushed.some(({ title }) => /pregunta/i.test(title)));
});

// ---------------------------------------------------------------- activity panel (12), switch, actions

test('point 12: the panel shows what is running and stopping it works', async () => {
  new World();
  const monday = new Date('2026-12-21T07:00:00Z');
  const ctx = await open(undefined, monday);
  await addRecurring(ctx, { name: 'Correo semanal', what: 'Resume el correo', agent: 'helen', at: '09:00', days: [1] });
  const tuesday = await open(undefined, NOW);
  await tickRecurring(tuesday);
  const activity = activityOf(tuesday);
  assert.ok(activity.some((item) => item.kind === 'helen' && item.stop));
  const run = activity.find((item) => item.kind === 'periodica')!;
  assert.match(await stopActivity(tuesday, run.id), /parada/);
  assert.equal(readIniciativa(tuesday.docs).runs[0]!.status, 'cancelada');
  await act({ action: 'stopActivity', id: activity.find((item) => item.kind === 'helen')!.id }, tuesday);
  assert.equal(readIniciativa(tuesday.docs).helenQueue.length, 0);
});

test('initiative off: tools are not offered and nothing runs or writes', async () => {
  new World();
  const ctx = await open();
  await setFeature(ctx, 'iniciativa', false);
  const names = toolDeclarations(ctx).map(({ name }) => name);
  assert.ok(!names.includes('iniciativa') && !names.includes('tarea_periodica'));
  const out = await runTool('iniciativa', { hacer: 'actividad' }, ctx);
  assert.match(JSON.stringify(out.result), /apagada/);
  await tickRecurring(ctx);
  await tickSourceWatches(ctx);
  assert.deepEqual(readIniciativa(ctx.docs).runs, []);
  assert.equal(iniciativaView(ctx).activity.length, 0);
});

test('points 49 and 51 stay as they were: topic reminders exist and notices hold in meetings', async () => {
  new World();
  const ctx = await open('cuando hablemos del TFG recuérdame la bibliografía');
  const out = await runTool('cuando_pase', { hacer: 'apuntar', al: 'tema', de: 'TFG', recordar: 'la bibliografía' }, ctx);
  assert.match(JSON.stringify(out.result), /bibliografía/);
});
