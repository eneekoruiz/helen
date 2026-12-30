import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { act } from '../src/server/actions.ts';
import { agentV2Routes as v2 } from '../src/server/agentV2.ts';
import { createContext } from '../src/server/context.ts';
import { AGENT_SCOPES } from '../src/server/keys.ts';
import { mcpRoute } from '../src/server/mcp.ts';
import { readOrders } from '../src/server/orders.ts';
import { withOwnDb } from '../src/server/ownStore.ts';
import { receive } from '../src/server/pcRoute.ts';
import { RemoteStore, resetCopies, resetService } from '../src/server/recordatorios.ts';
import { tick } from '../src/server/tick.ts';
import { undoOne } from '../src/server/history.ts';
import { EMAIL, say, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const HOUSE = 'http://casa.local:8123';
const signed = (path: string, body: object | null, headers: object = {}, method = 'POST') => new Request(ORIGIN + path, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
const his = async () => {
  const store = withOwnDb(new RemoteStore(token()), 'cookie');
  await store.load();
  return createContext(store, { timeZone: 'Europe/Madrid' });
};
const EVERYTHING = AGENT_SCOPES.filter((scope) => scope !== 'finance:request');

let world: World;
let cookie: string;
/** The lamp of his living room, and how long it takes to answer. */
let lamp: { state: string; ms: number };
beforeEach(async () => {
  world = new World();
  world.marks = true;
  world.ownDb();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD, HELEN_HOME_ASSISTANT_URL: HOUSE, HELEN_HOME_ASSISTANT_TOKEN: 'token-de-prueba' });
  lamp = { state: 'off', ms: 0 };
  const rest = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin !== HOUSE) return rest(input, init);
    world.calls.push(`CASA ${init.method ?? 'GET'} ${url.pathname}`);
    if (lamp.ms) await new Promise((done) => setTimeout(done, lamp.ms));
    if (lamp.state === 'unreachable') throw new TypeError('fetch failed');
    if (init.method === 'POST') lamp.state = url.pathname.endsWith('turn_on') ? 'on' : 'off';
    const one = { entity_id: 'light.salon', state: lamp.state, attributes: { friendly_name: 'Lámpara del salón', supported_color_modes: ['onoff'] } };
    if (url.pathname.includes('/states/')) return url.pathname.endsWith(one.entity_id) ? Response.json(one) : Response.json({ message: 'Entity not found.' }, { status: 404 });
    return Response.json([one]);
  }) as typeof fetch;
  cookie = (await signIn(signed('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});
const key = async (name = 'Muse', scopes: string[] = EVERYTHING): Promise<string> => ((await (await make(signed('/api/devices', { name, agent: { scopes } }, { cookie }), undefined)).json()) as any).token;

let last = 0;
const later: Array<() => Promise<void>> = [];
const uses = async (bearer: string, name: string, args: object = {}) => {
  const reply = await mcpRoute(signed('/api/mcp', { jsonrpc: '2.0', id: (last += 1), method: 'tools/call', params: { name, arguments: args } }, { authorization: `Bearer ${bearer}` }), (job) => void later.push(job));
  const { result } = (await reply.json()) as any;
  return { failed: Boolean(result.isError), out: JSON.parse(result.content[0].text) };
};
const how = async (bearer: string, id: string, more: object = {}) => (await uses(bearer, 'mis_peticiones', { id, ...more })).out;

test('what Muse asks for can be followed, checked against his tasks and taken back', async () => {
  const muse = await key();
  const { out } = await uses(muse, 'apuntar', { cosas: [{ titulo: 'Llamar al banco' }] });
  assert.equal(out.order.status, 'done');
  const one = await how(muse, out.order.id, { comprobar: true });
  assert.deepEqual([one.order.says, one.order.by, one.order.undo, one.now.holds], ['Hecho.', 'Muse', true, true]);
  assert.match(one.now.says, /«Llamar al banco»: pendiente/);

  // He does something with it in his app: it is no longer as it was asked for, and it says so.
  const task = world.titled('Llamar al banco')!;
  world.tasks.set(task.id, { ...task, status: 'completed', version: Number(task.version) + 1 });
  const after = await how(muse, out.order.id, { comprobar: true });
  assert.deepEqual([after.order.status, after.now.holds], ['done', false]);
  assert.match(after.now.says, /hecha/);

  const other = (await uses(muse, 'apuntar', { cosas: [{ titulo: 'Comprar pilas' }] })).out.order.id;
  assert.equal((await uses(muse, 'retirar_peticion', { id: other })).out.order.status, 'undone');
  assert.ok(world.titled('Comprar pilas')!.deleted_at);
  const again = await uses(muse, 'retirar_peticion', { id: other });
  assert.deepEqual([again.failed, again.out.errorCode], [true, 'order_closed']);
  assert.equal((await uses(muse, 'mis_peticiones', { id: 'inventada' })).out.errorCode, 'order_not_found');
});

test('looking leaves no order behind, and neither does what was not understood', async () => {
  const muse = await key();
  await uses(muse, 'ver_tareas');
  await uses(muse, 'estado');
  await uses(muse, 'casa', { hacer: 'ver' });
  const answer = await v2.createReminder(signed('/x', { title: '' }, { authorization: `Bearer ${muse}` }), undefined);
  assert.equal(answer.status, 400);
  assert.deepEqual((await uses(muse, 'mis_peticiones')).out, { ok: true, open: 0, orders: [] });
  assert.ok(!world.own('history')?.entries?.length);
});

test('what cannot be done stays as failed with its reason, and a password is not even written down', async () => {
  const muse = await key();
  const missing = await uses(muse, 'completar_tareas', { cuales: ['una que no existe'] });
  assert.equal(missing.failed, true);
  assert.equal(missing.out.order.status, 'failed');
  assert.equal((await how(muse, missing.out.order.id)).order.result, missing.out.message);

  const secret = await uses(muse, 'apuntar', { cosas: [{ titulo: 'Banco', notas: 'mi contraseña es Gato_Azul-2931' }] });
  assert.deepEqual([secret.failed, secret.out.order], [true, undefined]);
  assert.ok(!JSON.stringify(world.own('orders')).includes('Gato_Azul'));
});

test('a device: done is what it has answered, and checking goes to look at it again', async () => {
  const muse = await key();
  const { out } = await uses(muse, 'casa', { hacer: 'encender', aparato: 'light.salon' });
  assert.deepEqual([out.order.status, lamp.state], ['done', 'on']);
  const on = await how(muse, out.order.id, { comprobar: true });
  assert.deepEqual([on.order.what, on.now.holds], ['Encender Lámpara del salón', true]);
  lamp.state = 'off';
  const off = await how(muse, out.order.id, { comprobar: true });
  assert.deepEqual([off.order.status, off.now.holds], ['done', false]);
  assert.match(off.now.says, /apagada/);
  // Without being asked to look it does not go, and when it does not answer it does not make it up.
  world.calls = [];
  assert.equal((await how(muse, out.order.id)).now, undefined);
  assert.ok(!world.calls.some((one) => one.startsWith('CASA')));
  lamp.state = 'unreachable';
  assert.equal((await how(muse, out.order.id, { comprobar: true })).now.holds, null);
  // Nothing of this has to do with his tasks: his app is not asked.
  assert.ok(!world.calls.some((one) => one.includes('/api/sync')));
});

test('what waits for his yes says so, and waiting for it ends as soon as he answers', async () => {
  const muse = await key();
  world.add('Vieja');
  const { out } = await uses(muse, 'usar', { herramienta: 'borrar_tareas', argumentos: { cuales: ['Vieja'] } });
  assert.deepEqual([out.order.status, out.order.id], ['needs_approval', out.approval.id]);
  const open = await how(muse, out.order.id);
  assert.deepEqual([open.order.until !== undefined, open.askAgainIn], [true, 120]);

  const waiting = how(muse, out.order.id, { esperar: 20 });
  await new Promise((done) => setTimeout(done, 300));
  await act({ action: 'approval', id: out.approval.id, ok: true }, await his());
  const from = Date.now();
  const { order, approval } = await waiting;
  assert.deepEqual([order.status, approval.status], ['done', 'done']);
  assert.ok(Date.now() - from < 3000);
  assert.ok(world.titled('Vieja')!.deleted_at);

  const second = (await uses(muse, 'usar', { herramienta: 'borrar_tareas', argumentos: { cuales: ['Vieja'] } })).out;
  if (second.order?.status === 'needs_approval') assert.equal((await uses(muse, 'retirar_peticion', { id: second.order.id })).out.order.status, 'cancelled');
});

test('what is new is told once in each place, and again if the answer got lost', async () => {
  const muse = await key();
  world.add('Vieja');
  assert.deepEqual((await uses(muse, 'novedades')).out.news, []);
  const { out } = await uses(muse, 'usar', { herramienta: 'borrar_tareas', argumentos: { cuales: ['Vieja'] } });
  // It still waits, and what is done at the moment has already been answered.
  await uses(muse, 'casa', { hacer: 'encender', aparato: 'light.salon' });
  const quiet = (await uses(muse, 'novedades')).out;
  assert.deepEqual([quiet.news, quiet.open], [[], 1]);

  await act({ action: 'approval', id: out.approval.id, ok: false }, await his());
  await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: ['helen'], sessions: [{ id: 's1', agent: 'claude', project: 'helen', goal: 'Arregla la portada', state: 'waiting', why: 'question', ask: '¿Rojo o azul?', last: 'Dudo.', updatedAt: new Date().toISOString() }] }, await his());
  world.calls = [];
  const { news } = (await uses(muse, 'novedades')).out;
  assert.deepEqual(news.map(({ kind }: any) => kind).sort(), ['ia', 'peticion']);
  assert.equal(news.find(({ kind }: any) => kind === 'ia').question, '¿Rojo o azul?');
  assert.equal(news.find(({ kind }: any) => kind === 'peticion').status, 'denied');
  assert.ok(!world.calls.some((one) => one.includes('/api/')), 'his app is not asked');

  assert.deepEqual((await uses(muse, 'novedades')).out.news, []);
  assert.equal((await uses(muse, 'novedades', { repetir: true })).out.news.length, 2);
  assert.equal((await uses(muse, 'novedades', { desde: 'por la mañana' })).out.news.length, 2);
  // The same conversation with another question is something new.
  await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: ['helen'], sessions: [{ id: 's1', agent: 'claude', project: 'helen', goal: 'Arregla la portada', state: 'waiting', why: 'question', ask: '¿Mate o brillo?', last: 'Dudo.', updatedAt: new Date(Date.now() + 1000).toISOString() }] }, await his());
  assert.deepEqual((await uses(muse, 'novedades')).out.news.map(({ question }: any) => question), ['¿Mate o brillo?']);
});

test('several things go in one call, with his data brought once, and it stops at the first that fails', async () => {
  const muse = await key();
  await uses(muse, 'ver_tareas');
  world.calls = [];
  const { out } = await uses(muse, 'varias', { pasos: [{ herramienta: 'ver_tareas' }, { herramienta: 'apuntar', argumentos: { cosas: [{ titulo: 'Regar' }] } }, { herramienta: 'casa', argumentos: { hacer: 'encender', aparato: 'light.salon' } }] });
  assert.deepEqual(out.results.map(({ herramienta, ok, order }: any) => [herramienta, ok, order?.status]), [['ver_tareas', true, undefined], ['apuntar', true, 'done'], ['casa', true, 'done']]);
  assert.equal(world.calls.filter((one) => one.includes('/api/sync/pull')).length, 1);
  assert.equal((await uses(muse, 'mis_peticiones')).out.orders.length, 2);

  const cut = (await uses(muse, 'varias', { pasos: [{ herramienta: 'casa', argumentos: { hacer: 'encender', aparato: 'light.nada' } }, { herramienta: 'apuntar', argumentos: { cosas: [{ titulo: 'Nunca' }] } }] })).out;
  assert.deepEqual([cut.ok, cut.results.length, cut.left], [false, 1, ['apuntar']]);
  assert.ok(!world.titled('Nunca'));
  const on = (await uses(muse, 'varias', { seguir: true, pasos: [{ herramienta: 'varias', argumentos: {} }, { herramienta: 'apuntar', argumentos: { cosas: [{ titulo: 'Siempre' }] } }] })).out;
  assert.deepEqual([on.ok, on.results.length], [false, 2]);
  assert.ok(world.titled('Siempre'));
  assert.equal((await uses(muse, 'varias', { pasos: [] })).failed, true);
});

test('a question that takes her long is left with her and picked up later', async () => {
  const muse = await key();
  world.replies = [say('Tienes la tarde libre.')];
  const { out } = await uses(muse, 'preguntar_a_helen', { mensaje: '¿Cómo tiene la tarde?', esperar: false });
  assert.equal(out.order.status, 'queued');
  assert.equal((await how(muse, out.order.id)).order.status, 'queued');
  await later.pop()!();
  const { order } = await how(muse, out.order.id, { esperar: 5 });
  assert.deepEqual([order.status, order.result], ['done', 'Tienes la tarde libre.']);
  assert.equal((await uses(muse, 'novedades')).out.news[0].result, 'Tienes la tarde libre.');
});

test('one that is taking long can be seen from another call while it is being done', async () => {
  const muse = await key();
  lamp.ms = 700;
  const doing = uses(muse, 'casa', { hacer: 'encender', aparato: 'light.salon' });
  await new Promise((done) => setTimeout(done, 1150));
  const [one] = (await uses(muse, 'mis_peticiones')).out.orders;
  assert.deepEqual([one.status, one.what], ['running', 'Encender light.salon']);
  const { out } = await doing;
  assert.equal(out.order.id, one.id);
  const all = (await uses(muse, 'mis_peticiones')).out;
  assert.deepEqual([all.open, all.orders.length, all.orders[0].status], [0, 1, 'done']);
});

test('what Helen leaves for Muse says whether she has read it and whether she is on it', async () => {
  const muse = await key();
  const item = () => world.own('iniciativa').helenQueue[0];
  await (await his()).docs.update<any>('iniciativa', {}, (doc) => ({ runs: [], recurring: [], proposals: [], rules: [], sources: [], ...doc, helenQueue: [{ id: 'q1', what: 'Reserva mesa', at: new Date().toISOString(), status: 'pendiente' }] }));
  assert.deepEqual((await uses(muse, 'novedades')).out.news.map(({ kind, what }: any) => [kind, what]), [['encargo', 'Reserva mesa']]);
  assert.equal(item().seenAt, undefined);
  await uses(muse, 'encargos');
  assert.ok(item().seenAt);
  assert.equal((await uses(muse, 'encargo', { id: 'q1', hacer: 'coger' })).failed, false);
  assert.deepEqual([Boolean(item().takenAt), item().status], [true, 'pendiente']);
  await uses(muse, 'encargo', { id: 'q1', hacer: 'hecho', texto: 'Mesa a las 21:00' });
  assert.deepEqual([item().status, item().result, Boolean(item().overAt)], ['hecha', 'Mesa a las 21:00', true]);
  assert.equal((await uses(muse, 'encargo', { id: 'q1', hacer: 'coger' })).out.errorCode, 'job_not_found');
});

test('what he tags for Muse reaches her with the news when it is time, and is taken away if he does it himself', async () => {
  const muse = await key();
  const id = world.add('Resumen del correo', { tags: ['#lo_hace_helen'], dueDate: '2026-12-22T08:00:00.000Z' });
  world.add('La de mañana', { tags: ['#lo_hace_helen'], dueDate: '2026-12-23T08:00:00.000Z' });
  await tick(await his());
  const { news } = (await uses(muse, 'novedades')).out;
  assert.deepEqual(news.map(({ kind, what }: any) => [kind, what]), [['recordatorio', 'Resumen del correo']]);
  const queue = async () => ((await (await v2.listJobs(new Request(`${ORIGIN}/api/agent/v2/jobs`, { headers: { authorization: `Bearer ${muse}` } }), undefined)).json()) as any).jobs;
  assert.deepEqual((await queue()).map(({ id }: any) => id), [news[0].id]);

  const ctx = await his();
  await ctx.tasks.setDone([id], true);
  await tick(await his());
  assert.deepEqual(await queue(), []);
  assert.deepEqual((await uses(muse, 'novedades', { repetir: true })).out.news, []);
  // He had ticked it by mistake.
  await (await his()).tasks.setDone([id], false);
  assert.deepEqual((await queue()).map(({ id }: any) => id), [news[0].id]);
});

test('each agent only sees its own, he sees everything, and taking back needs the same permission as doing', async () => {
  const muse = await key();
  const id = (await uses(muse, 'apuntar', { cosas: [{ titulo: 'Regar' }] })).out.order.id;
  const other = await key('Otra', ['capabilities:read', 'tools:read']);
  assert.deepEqual((await uses(other, 'mis_peticiones')).out.orders, []);
  assert.equal((await uses(other, 'mis_peticiones', { id })).out.errorCode, 'order_not_found');
  assert.equal((await uses(other, 'retirar_peticion', { id })).out.errorCode, 'order_not_found');
  assert.ok(!world.titled('Regar')!.deleted_at);

  const ctx = await his();
  assert.deepEqual(readOrders(ctx).map(({ by, what, status }) => [by, what, status]), [['Muse', 'Apuntar. Regar', 'done']]);
  // He takes it back himself: whoever asked for it is told.
  await undoOne(ctx, ctx.docs.read<any>('history', {}).entries[0].id);
  const [told] = (await uses(muse, 'novedades')).out.news;
  assert.deepEqual([told.id, told.status], [id, 'undone']);

  // Its permission to write has been taken away since: what it did stays done.
  const mine = (await uses(muse, 'apuntar', { cosas: [{ titulo: 'Tender' }] })).out.order.id;
  await (await his()).docs.update<any>('devices', {}, ({ devices }) => ({ devices: devices.map((one: any) => ({ ...one, scopes: one.scopes?.filter((scope: string) => scope !== 'tools:write') })) }));
  const denied = await uses(muse, 'retirar_peticion', { id: mine });
  assert.deepEqual([denied.failed, denied.out.scope], [true, 'tools:write']);
  assert.ok(!world.titled('Tender')!.deleted_at);
});

test('with his app down, what is asked for says that it still has to get there', async () => {
  const muse = await key();
  await uses(muse, 'ver_tareas');
  world.down = true;
  resetCopies();
  resetService();
  const { out } = await uses(muse, 'apuntar', { cosas: [{ titulo: 'Regar' }] });
  const { order, now } = await how(muse, out.order.id, { comprobar: true });
  assert.match(order.says, /Falta que llegue a su app/);
  assert.equal(now.holds, null);
  world.down = false;
  resetCopies();
  await uses(muse, 'ver_tareas');
  assert.equal((await how(muse, out.order.id, { comprobar: true })).now.holds, true);
  assert.equal((await how(muse, out.order.id)).order.says, 'Hecho.');
});
