import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import type { AgentName, PcReport, PcState } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { ask as askHim, decide, readApprovals } from '../src/server/approvals.ts';
import { createContext } from '../src/server/context.ts';
import { chooseAgent, settled, share } from '../src/server/devices.ts';
import { docId, NO_PC, type StoredJob } from '../src/server/docs.ts';
import { makeDraft } from '../src/server/google/send.ts';
import { pcRoute } from '../src/server/pcRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { buildState } from '../src/server/state.ts';
import { readRuns } from '../src/server/terminal.ts';
import { runApproved, runTool } from '../src/server/tools/index.ts';
import { token, World } from './fakes.ts';

/** What the program of the computer accepts, copied from src/assistant/cloudLink.ts. */
const id = z.string().regex(/^[\w:.-]{1,120}$/);
const goal = z.string().min(1).max(2000).regex(/^[^-/@]/);
const Reply = z.strictObject({
  ok: z.literal(true),
  jobs: z.array(
    z.discriminatedUnion('kind', [
      z.strictObject({ id, kind: z.literal('queue'), agent: z.enum(['claude', 'codex', 'antigravity', 'opencode']), goal, project: z.string().max(260).optional(), runAt: z.string().max(40), resume: z.string().max(80).optional() }),
      z.strictObject({ id, kind: z.literal('permission'), request: z.string().max(80), allow: z.boolean() }),
      z.strictObject({ id, kind: z.literal('cancel'), taskId: z.string().max(120) }),
      z.strictObject({ id, kind: z.literal('do'), action: z.string(), arg: z.string().max(2000).optional() }),
      z.strictObject({ id, kind: z.literal('terminal'), command: z.string().min(1).max(2000), project: z.string().max(260).optional() }),
      z.strictObject({ id, kind: z.literal('file'), query: z.string().min(2).max(200), to: z.enum(['telegram', 'shared']) }),
      z.looseObject({ id, kind: z.literal('browse') }),
    ]),
  ).max(50),
  next: z.number().min(3).max(300),
  peers: z.array(z.object({ name: z.string().max(80), share: z.string().max(80) })).max(20).optional(),
  leave: z.literal(true).optional(),
});

const later: Array<() => Promise<void>> = [];
const post = pcRoute((job) => void later.push(job));
const pc = (name: string, extra: Partial<PcReport> = {}): PcReport => ({ device: { id: name.toLowerCase(), name, kind: 'sobremesa' }, version: '1', projects: ['notas'], ...extra });
const send = (report: unknown, bearer = token()) =>
  post(new Request('https://helen.example/api/pc', { method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: JSON.stringify(report) }), undefined);
async function tells(report: PcReport) {
  const response = await send(report);
  assert.equal(response.status, 200);
  return Reply.parse(await response.json());
}
const ctx = async (minutes = 0) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: new Date(Date.now() + minutes * 60_000) });
};
const queue = { kind: 'queue' as const, agent: 'codex' as const, goal: 'Arregla los tests', project: 'notas', runAt: 'quota' as const };
/** What he has been told, whether it reached him or, at night, waits for the morning. */
const phone = (world: World) => {
  process.env.TELEGRAM_BOT_TOKEN = '1:prueba';
  process.env.TELEGRAM_OWNER_ID = '7';
  return () => [...world.messages.map(({ text }) => text), ...(world.doc('nudges')?.held ?? []).map(({ title, text }: any) => `${title}\n${text}`)];
};

test('which agent: by his quota, sparing Claude in the maintenance', () => {
  const now = new Date('2026-12-22T13:20:00Z');
  const soon = '2026-12-22T16:00:00.000Z';
  const later = '2026-12-26T16:00:00.000Z';
  const quotas = (used: Partial<Record<AgentName, number>>, resetsAt = later) => [{ quotas: Object.entries(used).map(([agent, usedPercent]) => ({ agent, window: 'semana', usedPercent, resetsAt })) }] as unknown as PcState[];
  const pick = (purpose: Parameters<typeof chooseAgent>[0], devices: PcState[], policy: Partial<Parameters<typeof chooseAgent>[3]> = {}) => chooseAgent(purpose, devices, now, { maintenance: 'auto', reserve: 20, ...policy }, 'Europe/Madrid');

  assert.equal(pick('mantenimiento', quotas({ claude: 5, codex: 60, antigravity: 40 })).agent, 'antigravity');
  assert.match(pick('mantenimiento', quotas({ claude: 5, codex: 60, antigravity: 40 })).why, /le queda un 60 % de cuota y así no gastas Claude/);
  assert.equal(pick('mantenimiento', quotas({ claude: 5, codex: 95, antigravity: 90 })).agent, 'claude', 'if only Claude has any left, Claude');
  assert.equal(pick('desarrollo', quotas({ claude: 5, codex: 60 })).agent, 'claude');
  assert.equal(pick('dificil', quotas({ claude: 70, codex: 5 })).agent, 'claude');
  assert.equal(pick('dificil', quotas({ claude: 85, codex: 5 })).agent, 'codex', 'below the reserve nobody is used');
  const mixed = [...quotas({ claude: 40 }), ...quotas({ codex: 50 }, soon)];
  assert.equal(pick('desarrollo', mixed).agent, 'codex', 'what is about to be renewed is spent first');

  const none = pick('desarrollo', [...quotas({ claude: 90 }), ...quotas({ codex: 100 }, soon)]);
  assert.deepEqual([none.agent, none.runAt], ['codex', 'quota']);
  assert.match(none.why, /ninguno llega al 20 % de cuota libre; vuelve hoy a las 17:00/);
  assert.deepEqual(pick('mantenimiento', quotas({ codex: 90, claude: 0 }), { maintenance: 'codex' }).runAt, 'quota', 'the one he chose waits rather than being replaced');
  assert.equal(pick('mantenimiento', quotas({ codex: 90, claude: 0 }, '2026-12-22T13:00:00.000Z'), { maintenance: 'codex' }).free, 100, 'already renewed');
  assert.deepEqual([pick('desarrollo', []).agent, pick('desarrollo', []).free], ['claude', null]);
});

test('which computer: the one that is on, can do it and is less busy', () => {
  const now = new Date();
  const state = (name: string, extra: Partial<PcState> = {}): PcState => ({ id: name, name, kind: 'sobremesa', at: null, online: true, repos: [], tasks: [], sessions: [], quotas: [], projects: ['notas'], can: ['volume'], ...extra });
  const job = (extra: object = {}): StoredJob => ({ id: 'j', createdAt: now.toISOString(), ...queue, ...extra }) as StoredJob;
  const where = (one: StoredJob, devices: PcState[]) => share([one], devices, now).jobs[0]?.device;
  const doing = { id: 't', agent: 'codex' as const, goal: '', project: '', status: 'running' as const, runAt: null };

  assert.equal(where(job(), [state('a', { online: false }), state('b', { projects: [] }), state('c')]), 'c');
  assert.equal(where(job(), [state('a', { tasks: [doing] }), state('b')]), 'b');
  assert.equal(where(job(), [state('a'), state('b', { always: true, load: { cpu: 60, memory: 10 } })]), 'b', 'long work goes to the one he leaves on');
  assert.equal(where(job({ resume: 's' }), [state('a'), state('b', { sessions: [{ id: 's', agent: 'codex', project: '', goal: '', state: 'waiting', last: '', updatedAt: '' }] })]), 'b', 'a conversation goes on where it lives');
  assert.equal(where(job(), [state('a', { online: false })]), undefined, 'it waits for one');
  assert.equal(where(job({ device: 'a', fixed: true }), [state('a', { online: false }), state('b')]), 'a', 'the one he asked for');
  assert.equal(where(job({ device: 'a', sentAt: now.toISOString() }), [state('a', { online: false }), state('b')]), 'b', 'the queue of one that went off passes to another');

  const act = { kind: 'do', action: 'volume', device: 'a', fixed: true };
  assert.equal(share([job({ ...act, sentAt: now.toISOString() })], [state('a', { online: false })], now).unsure.length, 1);
  assert.equal(share([job({ ...act, createdAt: new Date(now.getTime() - 360_000).toISOString() })], [state('a', { online: false })], now).late.length, 1);
});

test('a computer takes its work, tells how it went and he hears about it once', async () => {
  const world = new World();
  const told = phone(world);
  assert.deepEqual((await tells(pc('Torre'))).jobs, []);
  const job = await (await ctx()).pc.enqueue(queue, { tell: true });
  const reply = await tells(pc('Torre'));
  assert.deepEqual(reply.jobs, [{ ...queue, id: job }]);
  assert.deepEqual((await tells(pc('Torre'))).jobs, reply.jobs, 'until it answers, it is told again: the program knows it already has it');

  const task = { id: 'orca-1', agent: 'codex' as const, goal: queue.goal, project: 'notas', runAt: null };
  assert.deepEqual((await tells(pc('Torre', { results: [{ job, ok: true, taskId: 'orca-1' }], tasks: [{ ...task, status: 'running' }] }))).jobs, []);
  assert.deepEqual(told(), [], 'it started, as expected: nothing to say');
  const done = pc('Torre', { tasks: [{ ...task, status: 'done', answer: 'Tests en verde.' }, { ...task, id: 'suyo', status: 'done', answer: 'Esto lo lanzó Eneko' }] });
  await tells(done);
  await tells(done);
  assert.deepEqual(told(), ['Codex ha terminado\nArregla los tests\nTests en verde.']);
});

test('what one computer refuses goes to another that can; Antigravity is his to paste', async () => {
  const world = new World();
  const told = phone(world);
  await tells(pc('Torre'));
  const c = await ctx();
  const job = await c.pc.enqueue(queue, { tell: true });
  const paste = await c.pc.enqueue({ ...queue, agent: 'antigravity' }, { tell: true });
  assert.equal((await tells(pc('Torre'))).jobs.length, 2);
  assert.equal((await tells(pc('Mini'))).jobs.length, 0);
  const no = 'Este PC no deja lanzar tareas de IA desde la nube.';
  await tells(pc('Torre', { results: [{ job, ok: false, message: no }, { job: paste, ok: false, message: 'Te dejo el encargo en el portapapeles.' }] }));
  assert.deepEqual((await tells(pc('Mini'))).jobs.map((item) => item.id), [job]);
  await tells(pc('Mini', { results: [{ job, ok: false, message: no }] }));
  assert.deepEqual(world.doc('pc').jobs, [], 'nobody else to ask');
  assert.deepEqual(told(), ['Encargo a Antigravity\nTe dejo el encargo en el portapapeles.', `Encargo a Codex\n${no}`]);
});

test('a computer that goes off half way: what may be done is not done twice', async () => {
  const world = new World();
  const told = phone(world);
  await tells(pc('Torre', { can: ['shutdown'] }));
  await (await ctx()).pc.control('torre', 'shutdown');
  assert.equal((await tells(pc('Torre', { can: ['shutdown'] }))).jobs.length, 1);
  const doc = world.doc('pc');
  world.list(docId('pc'), '', { version: 99, helen: { ...doc, devices: { torre: { ...doc.devices.torre, at: '2026-01-01T00:00:00.000Z' } } } });
  await tells(pc('Mini', { can: ['shutdown'] }));
  assert.deepEqual(world.doc('pc').jobs, []);
  assert.match(told()[0]!, /no sé si llegó a hacerlo/);
});

test('only his computers, and an odd item does not silence one', async () => {
  const world = new World();
  assert.equal((await send(pc('Torre'), '')).status, 401);
  assert.equal((await send(pc('Torre'), token('otra@example.com', 'otra'))).status, 401);
  process.env.RECORDATORIOS_EMAIL = 'eneko@example.com';
  assert.equal((await send(pc('Torre'), token('otra@example.com', 'otra'))).status, 403);
  assert.equal((await send({ device: { id: '../a', name: 'x', kind: 'sobremesa' }, version: '1' })).status, 400);
  await tells(pc('Torre', { quotas: [{ agent: 'gemini' as AgentName, window: '', usedPercent: 1, resetsAt: null }, { agent: 'codex', window: 'semana', usedPercent: 10, resetsAt: null }], share: 'torre.lan', lan: { mac: 'no', broadcast: 'no' } }));
  assert.deepEqual(world.doc('pc').devices.torre.report.quotas.map(({ agent }: any) => agent), ['codex']);
  assert.deepEqual((await tells(pc('Mini'))).peers, [{ name: 'Torre', share: 'torre.lan' }]);
});

test('saying the same again writes nothing, and a timer brings the computer back in time', async () => {
  const world = new World();
  await tells(pc('Torre'));
  const writes = () => world.calls.filter((call) => call.endsWith('/push')).length;
  const before = writes();
  assert.equal((await tells(pc('Torre', { load: { cpu: 50, memory: 50 } }))).next, 60);
  assert.equal(writes(), before);
  world.list(docId('settings'), '', { helen: { automations: [], timers: [{ id: 't', label: 'el horno', endsAt: new Date(Date.now() + 20_500).toISOString() }], policy: { maintenance: 'auto', reserve: 20, repos: 'no' } } });
  const { next } = await tells(pc('Torre'));
  assert.ok(next >= 18 && next <= 21, String(next));
  assert.ok((await ctx()).docs.read('pc', NO_PC).devices.torre);
});

test('a command for his terminal waits for his yes to the exact words, and only goes where he said «Todo»', async () => {
  const world = new World();
  const order = { hacer: 'terminal', valor: 'git pull; npm ci' };
  await tells(pc('Torre', { can: ['open'] }));
  const not = await runTool('ordenador', order, await ctx());
  assert.deepEqual([not.ask, /no deja usar su terminal/.test(JSON.stringify(not.result))], [undefined, true], 'he is not asked for what cannot be');
  await tells(pc('Torre', { can: ['terminal'] }));
  const { ask } = await runTool('ordenador', order, await ctx());
  assert.equal(ask?.detail, 'Ejecutar en la terminal de Torre: git pull; npm ci');
  assert.match(JSON.stringify((await runTool('ordenador', { hacer: 'terminal', valor: 'dir \u202e; echo' }, await ctx())).result), /caracteres que no se ven/);
  assert.ok((await runTool('ordenador', { hacer: 'terminal', valor: 'x'.repeat(701) }, await ctx())).result, 'longer than what his phone shows is not even asked');
  assert.deepEqual(world.doc('pc').jobs, [], 'nothing goes out before he says yes');
  await runApproved(ask.run, await ctx());
  assert.deepEqual(world.doc('pc').jobs.map(({ kind, command, device }: any) => [kind, command, device]), [['terminal', 'git pull; npm ci', 'torre']]);
});

test('what a command says comes back whole: in the conversation, in Control and to whoever asked for it', async () => {
  const world = new World();
  const told = phone(world);
  const torre = (extra: Partial<PcReport> = {}) => tells(pc('Torre', { can: ['terminal'], ...extra }));
  await torre();
  const { ask, cards } = await runApproved({ tool: 'ordenador', args: { hacer: 'terminal', valor: 'git status' } }, await ctx());
  assert.equal(ask, undefined);
  const card = cards![0]!;
  assert.ok(card.kind === 'terminal' && card.run.status === 'waiting');
  world.list(docId('chat'), '', { helen: { turns: [{ id: 't', at: new Date().toISOString(), channel: 'web', role: 'helen', text: 'Va.', cards }], usage: { day: '', tokens: 0 } } });
  const seen = async () => {
    const { turns, terminal } = await buildState(await ctx());
    const shown = turns[0]!.cards![0]!;
    assert.deepEqual(shown.kind === 'terminal' && shown.run, terminal![0], 'the same everywhere');
    return terminal![0]!;
  };
  assert.equal((await seen()).status, 'waiting');

  const { jobs, next } = await torre();
  assert.deepEqual(jobs, [{ id: card.run.id, kind: 'terminal', command: 'git status' }]);
  assert.ok(next <= 4, 'the next one does not wait a minute');
  assert.equal((await seen()).status, 'running');
  const output = `En la rama main\n${'archivo con acentos áéí\n'.repeat(60)}`.trim();
  await torre({ results: [{ job: card.run.id, ok: true, message: output.slice(0, 400), output }] });
  const run = await seen();
  assert.deepEqual([run.status, run.output, run.by, run.where], ['done', output, 'Tú', 'Torre'], 'all of it, and not only its beginning');
  assert.deepEqual(told(), [`Torre\n$ git status\n${output}`]);
  // She can read it when he asks about it, and what is in it may have been written by anybody.
  const reads = await ctx();
  const { result } = (await runTool('ordenador', { hacer: 'salida' }, reads)) as { result: { ultimo: { output: string } } };
  assert.equal(result.ultimo.output, output);
  assert.equal(reads.others.read, true);

  // An agent asks for one: until that computer answers, its request is still under way.
  const muse = { id: 'k1', name: 'Muse' };
  const { id } = await askHim(await ctx(), muse, { question: '¿Lo hago?', confirm: 'Sí', cancel: 'No', run: { tool: 'ordenador', args: { hacer: 'terminal', valor: 'npm test' } } });
  assert.equal((await decide(await ctx(), id, true)).status, 'running');
  const [job] = (await torre()).jobs;
  await torre({ results: [{ job: job!.id, ok: false, output: '3 pruebas fallan' }] });
  assert.deepEqual(readApprovals(await ctx(), 'k1').map(({ status, result: how }) => [status, how]), [['failed', '3 pruebas fallan']]);
  assert.equal(readRuns((await ctx()).docs)[0]!.by, 'Muse');
});

test('a command is run once: the computer that went off half way says how it ended when it is back', async () => {
  const world = new World();
  const told = phone(world);
  const torre = (extra: Partial<PcReport> = {}) => tells(pc('Torre', { can: ['terminal'], ...extra }));
  await torre();
  await tells(pc('Portatil', { can: ['terminal'] }));
  const send = async (command: string, minutes = 0) => act(actionSchema.parse({ action: 'terminal', id: 'torre', command }), await ctx(minutes));
  await send('npm run build');
  const { id } = (await torre()).jobs[0]!;
  const runs = async () => readRuns((await ctx()).docs).map(({ status }) => status);

  const stored = world.doc('pc').jobs as StoredJob[];
  const states = (torreOn: boolean) => (['torre', 'portatil'] as const).map((id) => ({ id, name: id, online: id !== 'torre' || torreOn, can: ['terminal'], tasks: [], sessions: [], quotas: [], projects: ['notas'] })) as unknown as PcState[];
  const hours = (n: number) => new Date(Date.now() + n * 3_600_000);
  assert.deepEqual(share(stored, states(false), hours(1)), { jobs: stored, unsure: [], late: [] }, 'nobody else does it meanwhile');
  assert.ok(settled(stored, states(false)) > Date.now() + 3_600_000, 'and nobody has to look at it every minute');
  assert.deepEqual(share(stored, states(false), hours(13)).unsure.map((job) => job.id), [id]);

  // Given up, and then it answers: what it says is still good.
  world.doc('pc').jobs = [];
  assert.deepEqual(await runs(), ['lost']);
  await torre({ results: [{ job: id, ok: true, output: 'Compilado' }] });
  assert.deepEqual(await runs(), ['done']);
  assert.deepEqual(told(), ['Torre\n$ npm run build\nCompilado']);

  // One that nobody has taken yet is taken back; one that is running is stopped by its computer.
  await send('dir');
  const waiting = readRuns((await ctx()).docs)[0]!;
  await act({ action: 'stopRun', id: waiting.id }, await ctx());
  assert.deepEqual([world.doc('pc').jobs, readRuns((await ctx()).docs)[0]!.output], [[], 'Quitado antes de empezar.']);
  await send('ping -t localhost');
  const [ping] = (await torre()).jobs;
  await act({ action: 'stopRun', id: ping!.id }, await ctx());
  await act({ action: 'stopRun', id: ping!.id }, await ctx());
  assert.deepEqual((await torre()).jobs.map((job) => (job.kind === 'cancel' ? job.taskId : job.kind)), ['terminal', ping!.id], 'once, however many times he presses');
  await assert.rejects(send('dir \u202e; echo'), /caracteres que no se ven/);
});

test('OpenCode has no queue there: she waits for its hour, and its work can be stopped', async () => {
  const world = new World();
  const torre = (extra: Partial<PcReport> = {}) => tells(pc('Torre', extra));
  await torre();
  const work = async (cuando: string) => runApproved({ tool: 'encargar_ia_ok', args: { agente: 'opencode', encargo: 'Arregla los tests', proyecto: 'notas', cuando } }, await ctx());
  const tonight = new Date(Date.now() + 5 * 3_600_000).toISOString();
  await work(tonight);
  assert.deepEqual((await torre()).jobs, [], 'that computer would begin at once');
  const stored = world.doc('pc').jobs as StoredJob[];
  assert.equal(settled(stored, (await ctx()).pc.state()), Date.parse(tonight));
  world.doc('pc').jobs = [{ ...stored[0], runAt: new Date(Date.now() - 1000).toISOString() }];
  const [job] = (await torre()).jobs;
  assert.equal(job!.kind, 'queue');
  const [task] = (await ctx()).pc.state()[0]!.tasks;
  assert.equal(task!.status, 'running');
  assert.equal(await (await ctx()).pc.cancel(job!.id), 'asked');
  assert.deepEqual((await torre()).jobs.map(({ kind }) => kind), ['queue', 'cancel']);
  assert.match(JSON.stringify((await runTool('encargar_ia', { encargo: 'Arregla los tests', agente: 'opencode', cuando: 'cuando vuelva la cuota' }, await ctx())).result), /OpenCode no dice cuánta cuota/);
});

test('a WhatsApp draft is never queued to a computer: he sends it', async () => {
  const world = new World();
  const torre = (extra: Partial<PcReport> = {}) => tells(pc('Torre', extra));
  await torre();
  const draft = makeDraft(await ctx(), { via: 'whatsapp', to: '+34600112233', toName: 'Javi', body: 'Llego en diez minutos' });
  assert.equal(draft.direct, false);
  world.list(docId('chat'), '', { helen: { turns: [{ id: 't', at: new Date().toISOString(), channel: 'web', role: 'helen', text: 'Aquí va.', cards: [{ kind: 'draft', draft }] }], usage: { day: '', tokens: 0 } } });
  await assert.rejects(act({ action: 'send', draft }, await ctx()), /no los mando yo/);
  assert.deepEqual((await torre()).jobs, [], 'nothing is queued for the computer');
  assert.equal(world.doc('chat').turns[0].cards[0].draft.status, 'draft', 'and it stays a draft, ready to open or commission');

  assert.equal(draft.link, 'https://wa.me/34600112233?text=Llego%20en%20diez%20minutos');
  await assert.rejects(act({ action: 'send', draft }, await ctx()), /no los mando yo/, 'pressing again does not send it either');
  assert.equal(world.doc('chat').turns[0].cards[0].draft.status, 'draft', 'still his to open or commission, not sent');
  assert.deepEqual((await torre()).jobs.filter(({ kind }: any) => kind === 'whatsapp'), [], 'no job for his computer');

});

test('what he was waiting for: an agent that stops; an old «cuando conteste» never fires', async () => {
  const world = new World();
  const told = phone(world);
  const intent = { createdAt: new Date().toISOString(), times: 1, fired: 0 };
  world.list(docId('intents'), '', {
    helen: { intents: [{ ...intent, id: 'a', on: 'ia', about: 'claude', remind: 'Prueba el robot' }, { ...intent, id: 'b', on: 'mensaje', about: 'Javi', phone: '+34600112233', remind: 'Pregúntale por el partido' }], told: [] },
  });
  const session = (state: 'working' | 'waiting') => pc('Torre', { sessions: [{ id: 's', agent: 'claude', project: 'robot', goal: 'Rutas', state, last: '', updatedAt: new Date().toISOString() }] });
  const reply = await tells(session('working'));
  assert.equal('watch' in reply, false);
  assert.deepEqual(told(), []);
  await tells(session('waiting'));
  await tells(session('waiting'));
  assert.deepEqual(told(), ['Claude ha terminado\nPrueba el robot'], 'the message intent of the retired link does not fire');
});
