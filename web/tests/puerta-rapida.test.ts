/** What each call from outside costs: every trip to a database is time that whoever asks spends waiting. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { agentV2Routes as v2 } from '../src/server/agentV2.ts';
import { AGENT_SCOPES } from '../src/server/keys.ts';
import { mcpRoute } from '../src/server/mcp.ts';
import { resetCopies } from '../src/server/recordatorios.ts';
import { EMAIL, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const HOUSE = 'http://casa.local:8123';
const signed = (path: string, body: object, headers: object = {}) => new Request(ORIGIN + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

let world: World;
let muse: string;
let lamp: string;
beforeEach(async () => {
  world = new World();
  world.marks = true;
  world.ownDb();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba', HELEN_HOME_ASSISTANT_URL: HOUSE, HELEN_HOME_ASSISTANT_TOKEN: 'token-de-prueba' });
  lamp = 'off';
  const rest = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.origin !== HOUSE) return rest(input, init);
    world.calls.push(`CASA ${init.method ?? 'GET'}`);
    if (init.method === 'POST') lamp = url.pathname.endsWith('turn_on') ? 'on' : 'off';
    const one = { entity_id: 'light.salon', state: lamp, attributes: { friendly_name: 'Lámpara', supported_color_modes: ['onoff'] } };
    return Response.json(url.pathname.includes('/states/') ? one : [one]);
  }) as typeof fetch;
  const cookie = (await signIn(signed('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  muse = ((await (await make(signed('/api/devices', { name: 'Muse', agent: { scopes: AGENT_SCOPES.filter((scope) => scope !== 'finance:request') } }, { cookie }), undefined)).json()) as any).token;
  await uses('ver_tareas');
  world.calls = [];
});
const uses = async (name: string, args: object = {}) => {
  const { result } = (await (await mcpRoute(signed('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { authorization: `Bearer ${muse}` }))).json()) as any;
  return { failed: Boolean(result.isError), out: JSON.parse(result.content[0].text) };
};
const trips = () => ({ hers: world.calls.filter((one) => one === 'TURSO').length, his: world.calls.filter((one) => one.includes('/api/')).length, house: world.calls.filter((one) => one.startsWith('CASA')).length });

test('looking at what is hers is one trip and does not ask his app for anything', async () => {
  for (const [name, args] of [['mis_peticiones', {}], ['novedades', {}], ['avisos', { hacer: 'ver' }], ['conversaciones_ia', {}]] as const) {
    world.calls = [];
    assert.equal((await uses(name, args)).failed, false, name);
    assert.deepEqual(trips(), { hers: 1, his: 0, house: 0 }, name);
  }
  // The mode he is in, like holidays, is his app's. The second time it is known that it has to be asked, and it is at once.
  await uses('estado');
  world.calls = [];
  await uses('estado');
  assert.deepEqual(trips(), { hers: 1, his: 1, house: 0 });
});

test('lighting a lamp is looking at it, telling it and writing it down once', async () => {
  const { out } = await uses('casa', { hacer: 'encender', aparato: 'light.salon' });
  assert.equal(out.order.status, 'done');
  assert.deepEqual(trips(), { hers: 2, his: 0, house: 2 });
  // All of what has to be written down of it went out in that one trip.
  assert.equal(world.own('orders').list.length, 1);
  assert.match(JSON.stringify(world.own('homedevices').audit), /light\.salon/);
  assert.ok(world.own('devices').devices[0].lastUsedAt);
});

test('noting something reads his tasks once, and his app only sends what has changed', async () => {
  await uses('apuntar', { cosas: [{ titulo: 'Regar' }] });
  assert.deepEqual([world.calls.filter((one) => one === 'GET /api/sync/pull').length, world.calls.filter((one) => one === 'POST /api/sync/push').length], [1, 1]);
  assert.ok(trips().hers <= 2, `${trips().hers}`);

  // What is changed in the app is seen the next time, also what is no longer there.
  const id = world.add('Escrita en la app');
  const seen = async (buscar: string) => JSON.stringify((await uses('ver_tareas', { buscar })).out.result);
  assert.match(await seen('escrita'), /Escrita en la app/);
  world.tasks.set(id, { ...world.tasks.get(id)!, deleted_at: new Date().toISOString(), version: 9 });
  assert.doesNotMatch(await seen('escrita'), /Escrita en la app/);
  // And with nothing new, what was here is still here.
  assert.match(await seen('regar'), /Regar/);
});

test('something that looked like hers and needs his tasks is asked again with them, and the next time they come from the start', async () => {
  world.add('Aspirar el salón', { categoryId: 'casa' });
  const first = await uses('herramientas', { buscar: 'limpieza' });
  assert.equal(first.failed, false);
  assert.ok(trips().his >= 1);
  world.calls = [];
  assert.deepEqual((await uses('herramientas', { buscar: 'limpieza' })).out, first.out);
  assert.equal(trips().his, 1);
});

test('what has to be written down is done over what another one has written meanwhile', async () => {
  const rest = globalThis.fetch;
  let once = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    // Between this call looking and writing, another server notes one of its own.
    if (once && String(init.body).includes('helen_orders') && String(init.body).includes('INSERT')) {
      once = false;
      const theirs = { id: 'user_preferences_helen_orders', version: 7, helen: { list: [{ id: 'otra', by: { id: 'x', name: 'Otra' }, at: '2026-12-22T09:00:00.000Z', changedAt: '2026-12-22T09:00:00.000Z', what: 'De otro servidor', status: 'done', scope: 'tools:write' }] } };
      world.turso!.prepare('INSERT INTO helen_docs (account_id, id, version, updated_at, deleted_at, body) SELECT account_id, ?, 7, ?, NULL, ? FROM helen_docs LIMIT 1').run(theirs.id, '2026-12-22T09:00:00.000Z', JSON.stringify(theirs));
    }
    return rest(input, init);
  }) as typeof fetch;
  await uses('casa', { hacer: 'encender', aparato: 'light.salon' });
  assert.equal(once, false);
  assert.deepEqual(world.own('orders').list.map(({ what }: any) => what), ['De otro servidor', 'Encender Lámpara']);
});

test('that something cannot be written down does not undo what has been done', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  const rest = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (String(init.body).includes('helen_orders') && /INSERT|UPDATE/i.test(String(init.body))) throw new TypeError('fetch failed');
    return rest(input, init);
  }) as typeof fetch;
  const { failed, out } = await uses('casa', { hacer: 'encender', aparato: 'light.salon' });
  assert.deepEqual([failed, out.status, lamp], [false, 'verified', 'on']);
});

test('each route by itself costs the same as through the tools', async () => {
  const mine = { headers: { authorization: `Bearer ${muse}` } };
  assert.equal((await v2.listOrders(new Request(`${ORIGIN}/api/agent/v2/orders`, mine), undefined)).status, 200);
  assert.deepEqual(trips(), { hers: 1, his: 0, house: 0 });
  world.calls = [];
  resetCopies();
  assert.equal((await v2.listReminders(new Request(`${ORIGIN}/api/agent/v2/reminders`, mine), undefined)).status, 200);
  assert.equal(trips().his, 1);
});

test('he comes in with his own session, and what he does is not an order of anybody', async () => {
  const answer = await v2.homeAction(signed('/x', { entityId: 'light.salon', action: 'turn_on' }, { authorization: `Bearer ${token()}` }), undefined);
  assert.equal(((await answer.json()) as any).order, undefined);
  assert.equal(world.own('orders'), undefined);
});
