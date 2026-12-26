import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DELETE, GET as session, POST as signIn } from '../src/app/api/session/route.ts';
import type { ChatEvent, HelenState } from '../src/lib/contract.ts';
import { actionsRoute } from '../src/server/actionsRoute.ts';
import { chatRoute } from '../src/server/chatRoute.ts';
import { redact } from '../src/server/env.ts';
import { stateRoute } from '../src/server/stateRoute.ts';
import { call, EMAIL, read, say, token, World } from './fakes.ts';

const jobs: Array<() => Promise<void>> = [];
const later = (job: () => Promise<void>) => void jobs.push(job);
const chat = chatRoute(later);
const actions = actionsRoute(later);
const state = stateRoute(later);
const ORIGIN = 'https://helen.example';
const request = (path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + path, { method, headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (response: Response | Promise<Response>): Promise<any> => (await response).json();
const events = async (response: Response) => read((await response.text()).split('\n').filter((line) => line.startsWith('data:')).map((line) => JSON.parse(line.slice(5)) as ChatEvent));
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]!;
const PASSWORD = 'una-clave-de-prueba';

async function enter(): Promise<Record<string, string>> {
  return { cookie: cookieOf(await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)) };
}

test('signing in, staying in and leaving', async () => {
  const world = new World();
  process.env.VERCEL_ENV = 'production';
  assert.deepEqual(await json(session(request('/api/session'), undefined)).then(({ signedIn, demo }) => ({ signedIn, demo })), { signedIn: false, demo: false });
  const closed = await state(request('/api/state'), undefined);
  assert.equal(closed.status, 401);
  assert.equal((await json(closed)).message, 'Entra con tu cuenta para seguir.');

  const wrong = await signIn(request('/api/session', { email: EMAIL, password: 'otra' }), undefined);
  assert.equal(wrong.status, 401);
  assert.equal((await json(wrong)).message, 'Email o contraseña incorrectos.');

  const entered = await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined);
  assert.deepEqual(await json(entered.clone()).then(({ signedIn, email, demo }) => ({ signedIn, email, demo })), { signedIn: true, email: EMAIL, demo: false });
  const set = entered.headers.get('set-cookie')!;
  assert.match(set, /HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  assert.ok(!set.includes(token()) && !set.includes(PASSWORD));

  world.add('Pan', { dueDate: new Date().toISOString() });
  const mine = (await json(state(request('/api/state', undefined, { cookie: cookieOf(entered) }), undefined))) as HelenState;
  assert.equal([...mine.today, ...mine.overdue][0]!.title, 'Pan');

  const left = await DELETE(request('/api/session', undefined, { cookie: cookieOf(entered) }, 'DELETE'), undefined);
  assert.equal((await json(left.clone())).signedIn, false);
  assert.match(left.headers.get('set-cookie')!, /^helen=; .*Max-Age=0/);
});

test('the second factor is asked for once, and a wrong code says so', async () => {
  const world = new World();
  world.needsCode = true;
  const first = await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined);
  assert.equal(first.status, 200);
  assert.deepEqual(await json(first), { needsCode: true });
  const wrong = await signIn(request('/api/session', { email: EMAIL, password: PASSWORD, code: '000000' }), undefined);
  assert.equal(wrong.status, 401);
  assert.match((await json(wrong)).message, /código no es correcto/);
  assert.equal((await json(signIn(request('/api/session', { email: EMAIL, password: PASSWORD, code: '123 456' }), undefined))).signedIn, true);
});

test('only his account, only from here, and a changed cookie is worth nothing', async () => {
  void new World();
  const headers = await enter();
  process.env.VERCEL_ENV = 'production';
  process.env.RECORDATORIOS_EMAIL = 'otra@example.com';
  assert.equal((await state(request('/api/state', undefined, headers), undefined)).status, 403);
  assert.equal((await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).status, 403);
  delete process.env.RECORDATORIOS_EMAIL;
  assert.equal((await state(request('/api/state', undefined, headers), undefined)).status, 200);
  assert.equal((await state(request('/api/state', undefined, { cookie: `${headers.cookie!.slice(0, -3)}AAA` }), undefined)).status, 401);
  for (const foreign of [{ origin: 'https://malo.example' }, { origin: '', 'sec-fetch-site': 'cross-site' }]) {
    const clean = Object.fromEntries(Object.entries({ ...headers, ...foreign }).filter(([, value]) => value));
    const req = new Request(`${ORIGIN}/api/actions`, { method: 'POST', headers: { 'content-type': 'application/json', ...clean }, body: '{"action":"forgetChat"}' });
    assert.equal((await actions(req, undefined)).status, 403);
  }
});

test('guessing passwords gets slower', async () => {
  void new World();
  const tries = [];
  for (let i = 0; i < 12; i += 1) tries.push((await signIn(request('/api/session', { email: EMAIL, password: 'mal' }, { 'x-real-ip': '1.2.3.4' }), undefined)).status);
  assert.deepEqual([...new Set(tries)], [401, 429]);
});

test('the buttons', async () => {
  const world = new World();
  world.list('limpieza', 'Limpieza');
  const id = world.add('Pan', { dueDate: '2026-12-22T08:00:00.000Z' });
  const headers = await enter();
  const act = async (body: object) => {
    const response = await actions(request('/api/actions', body, headers), undefined);
    return { status: response.status, ...(await json(response)) };
  };
  assert.equal((await act({ action: 'complete', id })).items[0].done, true);
  assert.equal((await act({ action: 'reopen', id })).items[0].done, false);
  assert.equal((await act({ action: 'move', id, due: '2027-01-10T23:00:00.000Z' })).items[0].allDay, true);
  await act({ action: 'delete', id });
  assert.ok(world.tasks.get(id)!.deleted_at);
  await act({ action: 'restore', id });
  assert.ok(!world.tasks.get(id)!.deleted_at);
  assert.equal((await act({ action: 'complete', id: 'nadie' })).status, 409);
  await act({ action: 'emergency', listId: 'limpieza', active: true });
  assert.equal(world.lists.get('limpieza')!.emergencyModeActive, true);

  await act({ action: 'saveContact', contact: { name: 'Iker', phone: '600 11 22 33', email: '' } });
  assert.equal(world.doc('contacts').contacts[0].phone, '+34600112233');
  assert.ok(!('email' in world.doc('contacts').contacts[0]));
  assert.equal((await act({ action: 'saveContact', contact: { name: 'Mal', phone: '12' } })).status, 400);

  await act({ action: 'startTimer', minutes: 25, label: 'Estudiar' });
  await act({ action: 'setPolicy', policy: { maintenance: 'antigravity', reserve: 30, repos: 'no' } });
  await act({ action: 'saveAutomation', automation: { id: 'manana', kind: 'manana', name: 'Buenos días', what: 'otra cosa', on: true, at: '09:15', days: [1, 2] } });
  await act({ action: 'saveAutomation', automation: { kind: 'orden', name: 'Semana', what: 'dime la semana', on: true, at: '20:00', days: [7] } });
  const seen = (await json(state(request('/api/state', undefined, headers), undefined))) as HelenState;
  assert.equal(seen.timers[0]!.label, 'Estudiar');
  assert.equal(seen.policy.maintenance, 'antigravity');
  assert.deepEqual(seen.automations.map(({ name, at }) => `${name} ${at}`), ['Buenos días 09:15', 'Cierre del día 22:00', 'Ronda de repositorios 10:00', 'Insistir con la limpieza 19:00',
 'El equilibrio del día 19:00', 'Reunión semanal del equipo 19:00', 'Semana 20:00']);
  assert.notEqual(seen.automations[0]!.what, 'otra cosa', 'what a built-in one does is not his to write');
  assert.equal((await act({ action: 'deleteAutomation', id: 'manana' })).status, 409);
  await act({ action: 'deleteAutomation', id: seen.automations.at(-1)!.id });
  assert.equal(world.doc('settings').automations.length, 6);
  assert.equal((await act({ action: 'nada' })).status, 400);
});

test('a computer only does what it allows, and only when it is on', async () => {
  const world = new World();
  const lan = { mac: 'aa:bb:cc:dd:ee:ff', broadcast: '192.168.1.255' };
  const report = (id: string, name: string, can: string[]) => ({ report: { device: { id, name, kind: 'sobremesa' }, version: '1', can, lan }, at: new Date().toISOString() });
  world.list('user_preferences_helen_pc', '', { helen: { devices: { a: report('a', 'Torre', ['volume', 'wake']), b: { ...report('b', 'Portátil', ['volume']), at: '2026-01-01T00:00:00.000Z' } }, jobs: [] } });
  const headers = await enter();
  const act = async (body: object) => json(actions(request('/api/actions', body, headers), undefined));
  assert.equal((await act({ action: 'device', id: 'a', do: 'volume', arg: 'sube' })).ok, true);
  assert.match((await act({ action: 'device', id: 'a', do: 'shutdown' })).message, /no me deja/);
  assert.match((await act({ action: 'device', id: 'b', do: 'volume' })).message, /apagado/);
  assert.equal((await act({ action: 'device', id: 'b', do: 'wake' })).ok, true);
  assert.deepEqual(world.doc('pc').jobs.map(({ device, action, arg }: any) => [device, action, arg]), [['a', 'volume', 'sube'], ['a', 'wake', 'aa:bb:cc:dd:ee:ff 192.168.1.255']]);
  await act({ action: 'setDevice', id: 'b', name: 'El viejo', always: true });
  assert.equal((await json(state(request('/api/state', undefined, headers), undefined))).devices[1].name, 'El viejo');
  await act({ action: 'forgetDevice', id: 'b' });
  assert.deepEqual(Object.keys(world.doc('pc').devices), ['a']);
});

test('the demo: a whole life that travels in the browser and really changes', async () => {
  const world = new World();
  jobs.length = 0;
  const initial = (await json(state(request('/api/state'), undefined))) as HelenState;
  for (const list of ['overdue', 'today', 'upcoming', 'undated', 'shopping', 'events', 'meals', 'automations'] as const) assert.ok(initial[list].length > 0, list);
  assert.equal(initial.emergency!.stage, 2);
  assert.deepEqual(initial.devices.map(({ name, online }) => [name, online]), [['PC de casa', true], ['Portátil', false]]);
  assert.equal(initial.devices[0]!.tasks[0]!.status, 'running');
  assert.equal(initial.devices[0]!.sessions[0]!.state, 'waiting');
  assert.equal(initial.devices[0]!.repos.filter(({ ci }) => ci === 'failing').length, 1);
  assert.deepEqual([...new Set(initial.devices[0]!.quotas.map(({ agent }) => agent))], ['claude', 'codex', 'antigravity']);
  assert.equal(initial.contacts.length, 2);

  world.replies = [[call('compra', { poner: ['pan'] })], say('El pan, a la compra.')];
  const first = await events(await chat(request('/api/chat', { text: 'pan', timeZone: 'Europe/Madrid' }), undefined));
  assert.equal(first.text, 'En la compra: Pan.\n');
  const [{ state: demo }] = first.of('demo') as any;
  assert.equal(typeof demo, 'string');
  const after = (await json(state(request('/api/state', { demo }), undefined))) as HelenState;
  assert.ok(after.shopping.some(({ title }) => title === 'Pan'));
  assert.equal(after.turns.at(-1)!.text, 'En la compra: Pan.');

  const ticked = await json(actions(request('/api/actions', { action: 'complete', id: after.shopping.find(({ title }) => title === 'Pan')!.id, demo }), undefined));
  assert.equal(ticked.ok, true);
  const last = (await json(state(request('/api/state', { demo: ticked.demo }), undefined))) as HelenState;
  assert.ok(!last.shopping.some(({ title }) => title === 'Pan'));
  assert.equal((last.turns.at(-1)!.cards![0] as any).items[0].done, true, 'the card of before knows it is done');
  assert.equal(world.calls.length, 0, 'nothing left the server');
  assert.equal(jobs.length, 0);

  const mode = [[call('modo', { modo: 'examenes', hasta: 'el 20 de enero' })], say('Modo exámenes hasta el 20 de enero.')];
  world.replies = mode as any;
  const exams = await events(await chat(request('/api/chat', { text: 'estoy de exámenes hasta el 20', timeZone: 'Europe/Madrid', demo: ticked.demo }), undefined));
  assert.equal(((await json(state(request('/api/state', { demo: (exams.of('demo') as any)[0].state }), undefined))) as HelenState).mode.mode, 'examenes');

  const broken = (await json(state(request('/api/state', { demo: `${demo.slice(0, -4)}AAAA` }), undefined))) as HelenState;
  assert.ok(!broken.shopping.some(({ title }) => title === 'Pan'), 'a state nobody signed starts again');
});

test('launching a routine by hand', async () => {
  const world = new World();
  world.add('Pan', { dueDate: new Date().toISOString() });
  const headers = await enter();
  jobs.length = 0;
  world.pushed.length = 0;
  assert.deepEqual(await json(actions(request('/api/actions', { action: 'runAutomation', id: 'manana' }, headers), undefined)), { ok: true });
  assert.equal(world.doc('chat'), undefined, 'the button does not wait for it');
  for (const job of jobs.splice(0)) await job();
  assert.match(world.doc('chat').turns.at(-1).text, /^Buenos días\. Para hoy: Pan/);
  assert.equal(world.pushed.length, 1);

  const demo = await json(actions(request('/api/actions', { action: 'runAutomation', id: 'noche' }), undefined));
  const after = (await json(state(request('/api/state', { demo: demo.demo }), undefined))) as HelenState;
  assert.equal(after.turns.at(-1)!.channel, 'cron');
  assert.equal(world.pushed.length, 1, 'the demo reaches nobody');
});

test('a question that waits for him is still there when he opens the web', async () => {
  const world = new World();
  world.add('Uno');
  world.add('Dos');
  const headers = await enter();
  const ask = async () => ((await json(state(request('/api/state', undefined, headers), undefined))) as HelenState).ask;
  assert.equal(await ask(), undefined);
  world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  await (await chat(request('/api/chat', { text: 'borra uno y dos', timeZone: 'Europe/Madrid' }, headers), undefined)).text();
  const open = (await ask())!;
  assert.ok(open.question && open.confirm && open.cancel && open.id);
  assert.ok(!('run' in open), 'what it would do stays in the server');
  await (await chat(request('/api/chat', { confirm: { id: open.id, ok: false }, timeZone: 'Europe/Madrid' }, headers), undefined)).text();
  assert.equal(await ask(), undefined);
});

test('the demo needs no key at all to be looked at', async () => {
  void new World();
  delete process.env.GEMINI_API_KEY;
  delete process.env.HELEN_SECRET;
  assert.equal((await state(request('/api/state'), undefined)).status, 200);
  assert.equal((await json(actions(request('/api/actions', { action: 'complete', id: 'demo-1' }), undefined))).ok, true);
  const answer = await events(await chat(request('/api/chat', { text: 'hola', timeZone: 'Europe/Madrid' }), undefined));
  assert.equal(answer.of('error')[0]!.code, 'no_model');
  assert.match(answer.of('error')[0]!.message, /GEMINI_API_KEY/);
  assert.equal(answer.of('demo').length, 1);
});

test('what goes wrong is told in Spanish and without secrets', async () => {
  const world = new World();
  const headers = await enter();
  world.down = true;
  const down = await state(request('/api/state', undefined, headers), undefined);
  assert.equal(down.status, 503);
  assert.deepEqual(await json(down), { ok: false, code: 'recordatorios', message: 'Recordatorios no responde ahora mismo. Prueba en un momento.', retry: true });
  assert.equal((await chat(request('/api/chat', { text: 5 }, headers), undefined)).status, 400);
  assert.equal((await chat(request('/api/chat', { files: [{ name: 'a', mime: 'text/html', data: 'QQ==' }], timeZone: 'x' }, headers), undefined)).status, 400);
  assert.equal(redact(`clave-de-prueba y Bearer ${token()} y hln_abc123`), '[secreto] y [secreto] y [secreto]');
});

test('the old turns are kept as a summary', async () => {
  const world = new World();
  const headers = await enter();
  const turns = Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, at: new Date(Date.now() - (30 - i) * 60_000).toISOString(), channel: 'web', role: i % 2 ? 'helen' : 'user', text: `mensaje ${i}` }));
  world.list('user_preferences_helen_chat', '', { helen: { turns, usage: { day: '', tokens: 0 } } });
  world.replies = [say('Vale.'), say('Hablaron de treinta mensajes.')];
  jobs.length = 0;
  await events(await chat(request('/api/chat', { text: 'sigue', timeZone: 'Europe/Madrid' }, headers), undefined));
  assert.equal(world.asked[0]!.body.contents.length, 13, 'only the last ones word by word');
  assert.equal(jobs.length, 1);
  await jobs[0]!();
  assert.equal(world.doc('chat').summary, 'Hablaron de treinta mensajes.');
  assert.equal(world.doc('chat').summarized, 'v19');
  world.replies = [say('Ya.')];
  await events(await chat(request('/api/chat', { text: 'y qué', timeZone: 'Europe/Madrid' }, headers), undefined));
  assert.match(world.asked.at(-1)!.body.contents.at(-1).parts[0].text, /Hablado antes: Hablaron de treinta mensajes/);
});
