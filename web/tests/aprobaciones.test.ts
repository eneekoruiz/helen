import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import type { AgentSession, PcReport } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { agentRoutes } from '../src/server/agentApi.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { readApprovals } from '../src/server/approvals.ts';
import { createContext } from '../src/server/context.ts';
import { haTransport } from '../src/server/hogar.ts';
import { waitingToGoOff } from '../src/server/homeDevices.ts';
import { readInterventions } from '../src/server/interventions.ts';
import { receive } from '../src/server/pcRoute.ts';
import { pauseAll, setLevel } from '../src/server/permisos.ts';
import { RemoteStore, resetCopies, resetService } from '../src/server/recordatorios.ts';
import { AGENT_DAILY_WRITES } from '../src/server/supervisor.ts';
import { setFeature } from '../src/server/switches.ts';
import { tick } from '../src/server/tick.ts';
import { runApproved, runTool } from '../src/server/tools/index.ts';
import { call, EMAIL, NOW, say, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const MINUTE = 60_000;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + where, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (response: Response) => ({ status: response.status, body: (await response.json()) as any });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const v1 = agentRoutes((job) => void jobs.push(job));
const jobs: Array<() => Promise<void>> = [];

/** What he sees and does in his own interface. */
const his = async (minutes = 0, said = '') => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: later(minutes), timeZone: 'Europe/Madrid', said });
};
const answers = async (id: string, ok: boolean, minutes = 0) => act(actionSchema.parse({ action: 'approval', id, ok }), await his(minutes));
const inbox = async (minutes = 0) => readApprovals(await his(minutes));

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  jobs.length = 0;
  resetCopies();
  resetService();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba', TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  cookie = (await signIn(request('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});
async function key(scopes: string[], name = 'Muse'): Promise<{ authorization: string }> {
  const made = await json(await make(request('/api/devices', { name, agent: { scopes } }, { cookie }), undefined));
  assert.equal(made.status, 200, JSON.stringify(made.body));
  return { authorization: `Bearer ${made.body.token}` };
}

const session = (extra: Partial<AgentSession> = {}): AgentSession => ({ id: 's1', agent: 'claude', project: 'helen', goal: 'Arregla la portada', state: 'waiting', last: 'Tengo dos opciones.', updatedAt: NOW.toISOString(), ...extra });
const tells = async (...sessions: AgentSession[]) =>
  receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: ['helen'], sessions } satisfies PcReport, await his());

test('Muse sees each conversation and its exact question; a device without the program says it cannot be looked at', async () => {
  await tells(session({ why: 'question', ask: '¿Postgres o SQLite?', options: ['Postgres', 'SQLite'] }), session({ id: 's2', state: 'working', goal: 'Pasa las pruebas' }), session({ id: 's3', why: 'done' }), session({ id: 's4', why: 'failed', state: 'stopped' }));
  const ctx = await his();
  await ctx.docs.update<object>('altavoz', {}, () => ({ devices: [{ id: 't1', name: 'Tablet', room: 'cocina', kind: 'tablet' }] }));
  const muse = await key(['sessions:monitor']);
  const { body } = await json(await agentV2Routes.listSessions(request('/api/agent/v2/sessions', undefined, muse), undefined));
  assert.deepEqual(body.sessions.map((one: any) => [one.id, one.state]), [['s1', 'esperando'], ['s2', 'pensando'], ['s4', 'error'], ['s3', 'terminada']]);
  assert.equal(body.sessions[0].question, '¿Postgres o SQLite?');
  assert.deepEqual(body.sessions[0].options, ['Postgres', 'SQLite']);
  assert.deepEqual(body.sessions[0].can, ['contestar', 'mover']);
  assert.equal(body.waiting, 1);
  assert.equal(body.canPropose, false);
  assert.equal(body.him.where, 'desconocida', 'nobody has said where he is: it is not guessed');
  const tablet = body.devices.find((one: any) => one.name === 'Tablet');
  assert.equal(tablet.observable, false);
  assert.match(tablet.why, /no hay conversaciones/);
  assert.equal(body.devices.find((one: any) => one.id === 'torre').heartbeat, 'online');
  // Seeing is not answering.
  const denied = await json(await agentV2Routes.respondSession(request('/api/agent/v2/sessions/s1/respond', { do: 'contestar', text: 'Postgres', turn: body.sessions[0].turn }, muse), params('s1')));
  assert.equal(denied.status, 403);
  assert.equal(denied.body.scope, 'sessions:respond');
});

test('an answer only goes out with his yes, exactly as he read it, and it is written down', async () => {
  await tells(session({ why: 'question', ask: '¿Postgres o SQLite?' }));
  const muse = await key(['sessions:monitor', 'sessions:respond', 'capabilities:read']);
  const { body: seen } = await json(await agentV2Routes.listSessions(request('/api/agent/v2/sessions', undefined, muse), undefined));
  const wants = { do: 'contestar', text: 'Postgres', turn: seen.sessions[0].turn };
  const old = await json(await agentV2Routes.respondSession(request('/x', { ...wants, turn: 'otro' }, muse), params('s1')));
  assert.deepEqual([old.status, old.body.errorCode], [409, 'session_changed']);

  const asked = await json(await agentV2Routes.respondSession(request('/x', wants, muse), params('s1')));
  assert.deepEqual([asked.status, asked.body.status], [202, 'needs_approval']);
  assert.match(asked.body.approval.detail, /¿Postgres o SQLite\?\nLe contestaría: «Postgres»/);
  assert.deepEqual(Object.keys(asked.body.approval).includes('run'), false);
  assert.equal(world.doc('pc').jobs.length, 0, 'nothing has gone out');
  const again = await json(await agentV2Routes.respondSession(request('/x', wants, muse), params('s1')));
  assert.equal(again.body.approval.id, asked.body.approval.id, 'the same thing twice is one question');
  const told = world.messages.filter(({ text }: any) => /^Muse te pide permiso/.test(text));
  assert.equal(told.length, 1);
  assert.deepEqual(told[0].buttons.map(({ text }: any) => text), ['Díselo', 'No']);

  await answers(asked.body.approval.id, true);
  const [job] = world.doc('pc').jobs;
  assert.equal(job.kind, 'queue');
  assert.equal(job.resume, 's1');
  assert.match(job.goal, /A «¿Postgres o SQLite\?» contesto: Postgres/);
  const [line] = readInterventions((await his()).docs);
  assert.deepEqual([line!.by, line!.device, line!.session, line!.do, line!.text], ['Muse', 'Torre', 's1', 'contestar', job.goal]);
  const after = await json(await agentV2Routes.getApproval(request('/x', undefined, muse), params(asked.body.approval.id)));
  assert.equal(after.body.approval.status, 'done');
  await assert.rejects(answers(asked.body.approval.id, true), /ya le habías contestado/);
  assert.equal(world.doc('pc').jobs.length, 1, 'once');
});

test('with a no, too late or once the conversation has moved on, nothing is sent', async () => {
  const waiting = session({ why: 'question', ask: '¿Borro la carpeta?' });
  await tells(waiting);
  const muse = await key(['sessions:monitor', 'sessions:respond']);
  const turn = async () => (await json(await agentV2Routes.listSessions(request('/x', undefined, muse), undefined))).body.sessions[0].turn;
  const propose = async (text: string) => (await json(await agentV2Routes.respondSession(request('/x', { do: 'contestar', text, turn: await turn() }, muse), params('s1')))).body.approval.id;
  await answers(await propose('Sí'), false);
  const late = await propose('Claro');
  await assert.rejects(answers(late, true, 13 * 60), /Se ha pasado el plazo/);
  const changed = await propose('Adelante');
  await tells({ ...waiting, ask: '¿Borro también las copias?', updatedAt: later(1).toISOString() });
  await assert.rejects(answers(changed, true, 1), /Eso era de antes/);
  assert.equal(world.doc('pc').jobs.length, 0);
  assert.deepEqual((await inbox(13 * 60)).map(({ status }) => status), ['failed', 'expired', 'denied']);
});

test('a new conversation says where and what, and begins only after his yes', async () => {
  await tells();
  const muse = await key(['sessions:respond']);
  const start = (body: object) => Promise.resolve(agentV2Routes.startSession(request('/api/agent/v2/sessions', body, muse), undefined)).then(json);
  assert.equal((await start({ text: 'Haz algo', project: 'otro' })).status, 404);
  assert.equal((await start({ text: 'Haz algo', device: 'Portátil' })).body.errorCode, 'device_unknown');
  const asked = await start({ text: 'Arregla los tests que fallan', project: 'Helen', device: 'torre' });
  assert.equal(asked.body.approval.question, '¿Empiezo una conversación con Claude en helen (Torre)?');
  assert.equal(world.doc('pc').jobs.length, 0);
  await answers(asked.body.approval.id, true);
  const [job] = world.doc('pc').jobs;
  assert.deepEqual([job.goal, job.project, job.device, job.resume], ['Arregla los tests que fallan', 'helen', 'torre', undefined]);
  assert.equal(readInterventions((await his()).docs)[0]!.do, 'empezar');
});

test('what an agent asks her does not touch his conversation, and what it wants done waits in his inbox', async () => {
  const muse = await key(['ask', 'tools:read', 'tasks:create', 'tasks:read']);
  world.add('Uno');
  await his().then((ctx) => ctx.docs.update('chat', { turns: [], usage: { day: '', tokens: 0 } }, () => ({ turns: [{ id: 'suyo', at: NOW.toISOString(), channel: 'web', role: 'user', text: 'Lo mío' }], usage: { day: '2026-12-22', tokens: 10 } })));
  world.replies = [[call('borrar_tareas', { cuales: ['uno'] })]];
  const answer = (await json(await v1.ask(request('/api/agent/v1/ask', { text: 'borra la tarea Uno' }, muse), undefined))).body;
  assert.equal(answer.needsApproval, true);
  assert.deepEqual(world.doc('chat').turns.map(({ id }: any) => id), ['suyo']);
  assert.ok(!world.doc('chat').pending?.length, 'his «sí» in the chat cannot fall on what Muse wanted');
  assert.ok(world.doc('chat').usage.tokens > 10, 'but what it costs counts');
  assert.ok(!world.titled('Uno')!.deleted_at);
  const [waiting] = await inbox();
  assert.equal(waiting!.id, answer.proposal.id);
  await answers(waiting!.id, true);
  assert.ok(world.titled('Uno')!.deleted_at, 'with his yes, it is done');

  // A task says how it ended once he has answered.
  world.add('Dos');
  world.replies = [[call('borrar_tareas', { cuales: ['dos'] })]];
  const { task } = (await json(await v1.createTask(request('/x', { text: 'borra Dos' }, muse), undefined))).body;
  for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  const read = async () => (await json(await v1.getTask(request('/x', undefined, muse), params(task.id)))).body.task;
  assert.equal((await read()).status, 'needs_approval');
  await answers((await inbox())[0]!.id, false);
  assert.equal((await read()).status, 'cancelled');
});

test('asking her takes the permission to read, and no secret goes through any door', async () => {
  const alone = await key(['ask', 'reminders:write']);
  const denied = await json(await v1.ask(request('/x', { text: 'qué tengo hoy' }, alone), undefined));
  assert.deepEqual([denied.status, denied.body.scope], [403, 'tools:read']);
  assert.equal(world.asked.length, 0);
  const secret = await json(await agentV2Routes.createReminder(request('/x', { title: 'Entrar en el banco', notes: 'la contraseña es Gato_Azul-2931' }, alone), undefined));
  assert.deepEqual([secret.status, secret.body.errorCode], [403, 'secret_refused']);
  assert.equal(world.titled('Entrar en el banco'), undefined);
});

test('what an agent changes by itself is in his history with its name, and can be taken back', async () => {
  const muse = await key(['reminders:read', 'reminders:write']);
  const id = world.add('Comprar pilas', { description: 'De las gordas' });
  const patch = (body: object) => Promise.resolve(agentV2Routes.updateReminder(request('/x', body, muse, 'PATCH'), params(id))).then(json);
  assert.equal((await patch({ notes: '  ' })).status, 400, 'emptying his notes is deleting them');
  assert.equal((await patch({ title: '  ' })).status, 400);
  assert.equal((await patch({ title: 'Comprar pilas AAA' })).status, 200);
  const [line] = world.doc('history').entries;
  assert.deepEqual([line.by, line.what], ['agente', 'Muse. Cambiado: Comprar pilas AAA.']);
  await act({ action: 'undo', id: line.id }, await his());
  assert.ok(world.titled('Comprar pilas'));
  // Deleting is his.
  const gone = await json(await agentV2Routes.deleteReminder(request('/x', undefined, muse, 'DELETE'), params(id)));
  assert.equal(gone.status, 202);
  assert.ok(!world.titled('Comprar pilas')!.deleted_at);
  await answers(gone.body.approval.id, true);
  assert.ok(world.titled('Comprar pilas')!.deleted_at);
});

test('his switches, his «nunca», «parar todo» and a daily cap also hold for agents', async () => {
  const muse = await key(['reminders:read', 'reminders:write', 'sessions:respond']);
  const create = (title: string) => Promise.resolve(agentV2Routes.createReminder(request('/x', { title }, muse), undefined)).then(json);
  await setFeature(await his(), 'tareas', false);
  assert.equal((await create('A')).body.errorCode, 'feature_off');
  assert.equal((await json(await agentV2Routes.listReminders(request('/x', undefined, muse), undefined))).body.errorCode, 'feature_off');
  await setFeature(await his(), 'tareas', true);
  await tells();
  await setLevel(await his(), 'repos', 'nunca');
  assert.equal((await json(await agentV2Routes.startSession(request('/x', { text: 'Haz algo' }, muse), undefined))).status, 403);
  await pauseAll(await his());
  assert.deepEqual([(await create('B')).body.errorCode], ['approval_required']);
  await his().then((ctx) => ctx.docs.update('permisos', {}, () => ({})));
  assert.equal((await create('C')).status, 201);
  const id = world.doc('devices').devices[0].id;
  await his().then((ctx) => ctx.docs.update('supervisor', {}, (doc: any) => ({ ...doc, writes: { [id]: { ...doc.writes[id], n: AGENT_DAILY_WRITES } } })));
  assert.deepEqual([(await create('D')).status, world.titled('D')], [429, undefined]);
});

test('a heater goes on when it is asked for, with its minutes, goes off by itself even with everything stopped, and says so when it does not', async () => {
  Object.assign(process.env, { HELEN_HOME_ASSISTANT_URL: 'http://casa.local:8123', HELEN_HOME_ASSISTANT_TOKEN: 'token-de-prueba' });
  const real = haTransport.fetch;
  let state = 'off';
  let broken = false;
  haTransport.fetch = async (url) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/turn_on')) state = 'on';
    if (path.endsWith('/turn_off') && !broken) state = 'off';
    const entity = { entity_id: 'switch.estufa', state, attributes: { friendly_name: 'Estufa' } };
    return Response.json(path === '/api/states' || path.startsWith('/api/services') ? [entity] : entity);
  };
  mock.timers.enable({ apis: ['Date'], now: NOW });
  try {
    const muse = await key(['home:control']);
    const turnOn = async (minutes: number) => json(await agentV2Routes.homeAction(request('/x', { entityId: 'switch.estufa', action: 'turn_on', minutes }, muse), undefined));
    assert.deepEqual([(await turnOn(121)).body.errorCode, state], ['limit_exceeded', 'off'], 'never for longer than it may');
    const on = await turnOn(30);
    assert.deepEqual([on.status, on.body.status, on.body.autoOffTimer.offAt, state], [200, 'verified', later(30).toISOString(), 'on']);
    assert.equal(waitingToGoOff((await his()).docs)[0]!.offAt, later(30).toISOString());
    await tick(await his(20));
    assert.equal(state, 'on');
    await pauseAll(await his(21));
    broken = true;
    await tick(await his(31));
    assert.match(world.messages.at(-1)!.text, /No consigo apagar Estufa.*Apágala tú/s);
    broken = false;
    await tick(await his(32));
    assert.deepEqual([state, waitingToGoOff((await his()).docs).length], ['off', 0]);
  } finally {
    mock.timers.reset();
    haTransport.fetch = real;
    delete process.env.HELEN_HOME_ASSISTANT_URL;
    delete process.env.HELEN_HOME_ASSISTANT_TOKEN;
  }
});

test('at home by voice: a light and what heats go on at once, with the hour it goes off; a plug that may feed anything asks first', async () => {
  Object.assign(process.env, { HELEN_HOME_ASSISTANT_URL: 'http://casa.local:8123', HELEN_HOME_ASSISTANT_TOKEN: 'token-de-prueba' });
  const real = haTransport.fetch;
  const names: Record<string, string> = { 'light.salon': 'Luz del salón', 'switch.estufa': 'Estufa', 'climate.pasillo': 'Termostato', 'switch.cafetera': 'Cafetera' };
  const state: Record<string, string> = Object.fromEntries(Object.keys(names).map((id) => [id, 'off']));
  let degrees = 18;
  haTransport.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    const entity = (id: string) => ({ entity_id: id, state: state[id], attributes: { friendly_name: names[id], ...(id.startsWith('climate') ? { temperature: degrees } : {}) } });
    if (path === '/api/states') return Response.json(Object.keys(names).map(entity));
    if (path.startsWith('/api/states/')) return Response.json(entity(path.split('/').at(-1)!));
    const { entity_id: id, temperature } = JSON.parse(String(init.body));
    if (path.endsWith('set_temperature')) degrees = temperature;
    else state[id] = path.endsWith('turn_on') ? 'on' : 'off';
    return Response.json([entity(id)]);
  };
  const says = async (args: object, said: string, read = false) => {
    const ctx = await his(0, said);
    ctx.others.read = read;
    return runTool('casa_conectada', args, ctx);
  };
  try {
    assert.equal((await says({ hacer: 'encender', entidad: 'la luz del salón' }, 'enciende la luz del salón')).done, 'Luz del salón: encendido.');
    // Written in a mail that she has just read, it is not him asking for it.
    const read = await says({ hacer: 'encender', entidad: 'la estufa' }, '¿dice algo de la estufa el correo del casero?', true);
    assert.deepEqual([read.ask!.question, read.ask!.detail, state['switch.estufa']], ['¿Enciendo Estufa?', 'Se apaga a los 45 minutos.', 'off']);
    assert.match((await runApproved(read.ask!.run, await his())).done!, /^Estufa: encendido, y se apaga solo a las 15:05\.$/);
    state['switch.estufa'] = 'off';
    assert.match((await says({ hacer: 'encender', entidad: 'la estufa' }, 'pon la estufa')).done!, /^Estufa: encendido, y se apaga solo a las 15:05\.$/);
    assert.equal((await says({ hacer: 'apagar', entidad: 'la estufa' }, 'apaga la estufa')).done, 'Estufa: apagado.');
    assert.equal(waitingToGoOff((await his()).docs).length, 0);
    const warm = await says({ hacer: 'temperatura', entidad: 'el termostato', grados: 21, minutos: 60 }, 'pon el termostato a 21');
    assert.deepEqual([degrees, /a 21 °C, y se apaga solo a las 15:20/.test(warm.done!)], [21, true]);
    const plug = await says({ hacer: 'encender', entidad: 'la cafetera' }, 'enciende el enchufe de la cafetera');
    assert.deepEqual([plug.ask!.question, plug.ask!.detail, state['switch.cafetera']], ['¿Enciendo Cafetera?', 'No se apaga por su cuenta.', 'off']);
    assert.match(JSON.stringify((await says({ hacer: 'encender', entidad: 'la tostadora' }, 'enciende el enchufe de la tostadora')).result), /¿Cuál\?/);
  } finally {
    haTransport.fetch = real;
    delete process.env.HELEN_HOME_ASSISTANT_URL;
    delete process.env.HELEN_HOME_ASSISTANT_TOKEN;
  }
});

test('a job is of the key that claimed it, whatever name another one gives itself', async () => {
  world.list('personal', 'Personal');
  world.add('Resumen del correo', { categoryId: 'personal', tags: ['#lo_hace_helen'] });
  const muse = await key(['jobs:read', 'jobs:write']);
  const other = await key(['jobs:read', 'jobs:write'], 'Otro');
  const [{ id }] = (await json(await agentV2Routes.listJobs(request('/x', undefined, muse), undefined))).body.jobs;
  assert.equal((await json(await agentV2Routes.claimJob(request('/x', { worker: 'muse' }, muse), params(id)))).status, 200);
  for (const [route, body] of [[agentV2Routes.completeJob, { worker: 'muse', result: 'Hecho' }], [agentV2Routes.failJob, { worker: 'muse', error: 'No' }], [agentV2Routes.claimJob, { worker: 'muse' }]] as const)
    assert.equal((await json(await route(request('/x', body, other), params(id)))).status, 409);
  assert.equal((await json(await agentV2Routes.completeJob(request('/x', { worker: 'muse', result: 'Hecho' }, muse), params(id)))).status, 200);
});

test('a key about to expire is told once, a week before', async () => {
  await key(['capabilities:read']);
  const all = () => world.messages.filter(({ text }: any) => /clave de Muse/.test(text)).length;
  const day = 24 * 60;
  await tick(await his(80 * day));
  assert.equal(all(), 0);
  await tick(await his(84 * day));
  await tick(await his(85 * day));
  assert.equal(all(), 1);
});

test('what it has been on for a while is said, and that it may be a permission when its computer does not tell', async () => {
  const c = await his();
  await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: ['helen'], asks: false, sessions: [session({ state: 'working', doing: 'Ejecutar: npm test' })] }, c);
  const muse = await key(['sessions:monitor']);
  const { body } = await json(await agentV2Routes.listSessions(request('/x', undefined, muse), undefined));
  assert.deepEqual([body.sessions[0].doing, body.sessions[0].mayAsk], ['Ejecutar: npm test', true]);
});
