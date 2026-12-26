import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';
import { EMAIL, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + where, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (response: Response) => ({ status: response.status, body: (await response.json()) as any });
const auth = (key: string) => ({ authorization: `Bearer ${key}` });
const owner = () => auth(token());

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  resetCopies();
  resetService();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD });
  cookie = (await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});

async function guestKey(person: string): Promise<string> {
  const reply = await json(
    await make(request('/api/devices', { name: `Pedidos · ${person}`, agent: { scopes: ['finance:request'], person, expiresDays: 180 } }, { cookie }), undefined),
  );
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body.token;
}

test('a guest key is one person, one scope, and nothing else', async () => {
  const noPerson = await json(await make(request('/api/devices', { name: 'X', agent: { scopes: ['finance:request'] } }, { cookie }), undefined));
  assert.notEqual(noPerson.status, 200, 'finance:request without a person is refused');
  const tooMuch = await json(
    await make(request('/api/devices', { name: 'X', agent: { scopes: ['finance:request', 'reminders:read'], person: 'Persona Ejemplo' } }, { cookie }), undefined),
  );
  assert.notEqual(tooMuch.status, 200, 'a guest key carries no other scope');

  const key = await guestKey('Persona Ejemplo');
  assert.equal((await json(await agentV2Routes.listReminders(request('/api/agent/v2/reminders', undefined, auth(key)), undefined))).status, 403, 'no reminders');
  assert.equal((await json(await agentV2Routes.listJobs(request('/api/agent/v2/jobs', undefined, auth(key)), undefined))).status, 403, 'no job queue');
  assert.equal((await json(await agentV2Routes.capabilities(request('/api/agent/v2/capabilities', undefined, auth(key)), undefined))).status, 403, 'not even capabilities');
});

test('a request is a proposal with a salir-de-casa reminder until Eneko approves it into the queue', async () => {
  const key = await guestKey('Persona Ejemplo');
  const created = await json(
    await agentV2Routes.createFinanceRequest(
      request('/api/agent/v2/finance/requests', { kind: 'tarjetas', cards: [{ value: 20, count: 2 }], amount: 10, note: 'Si puedes, hoy.' }, { ...auth(key), 'idempotency-key': 'pedido-1' }),
      undefined,
    ),
  );
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.request.person, 'Persona Ejemplo');
  assert.equal(created.body.request.status, 'pending');
  const id = created.body.request.id;

  const again = await json(
    await agentV2Routes.createFinanceRequest(
      request('/api/agent/v2/finance/requests', { kind: 'tarjetas', cards: [{ value: 20, count: 2 }] }, { ...auth(key), 'idempotency-key': 'pedido-1' }),
      undefined,
    ),
  );
  assert.equal(again.body.idempotent, true);
  assert.equal(again.body.request.id, id);

  const reminder = [...world.tasks.values()].find((task) => String(task.title).includes('Persona Ejemplo'))!;
  assert.ok(reminder, 'the salir-de-casa reminder exists');
  assert.deepEqual(reminder.tags, ['#salir-de-casa', '#pedido-tarjetas'], 'not in the #lo_hace_helen queue yet');
  assert.match(String(reminder.description ?? reminder.notes ?? ''), /Propuesta de movimiento/);

  const selfApprove = await json(
    await agentV2Routes.decideFinanceRequest(request(`/api/agent/v2/finance/requests/${id}/decide`, { ok: true }, auth(key)), { params: Promise.resolve({ id }) }),
  );
  assert.equal(selfApprove.status, 403, 'nobody approves their own request');

  const decided = await json(
    await agentV2Routes.decideFinanceRequest(request(`/api/agent/v2/finance/requests/${id}/decide`, { ok: true }, owner()), { params: Promise.resolve({ id }) }),
  );
  assert.equal(decided.status, 200, JSON.stringify(decided.body));
  assert.equal(decided.body.request.status, 'approved');
  assert.equal(decided.body.queued, '#lo_hace_helen');

  const queued = [...world.tasks.values()].find((task) => task.id === reminder.id)!;
  assert.ok((queued.tags as string[]).includes('#lo_hace_helen'), 'approved: now a queue job');
  assert.match(String(queued.description ?? ''), /Apple Reminders/);
  assert.match(String(queued.description ?? ''), /MOVIMIENTOS/);

  const twice = await json(
    await agentV2Routes.decideFinanceRequest(request(`/api/agent/v2/finance/requests/${id}/decide`, { ok: true }, owner()), { params: Promise.resolve({ id }) }),
  );
  assert.equal(twice.status, 409, 'deciding twice conflicts');
});

test('each person sees only their own requests; Eneko sees all; a denied request leaves no job', async () => {
  const one = await guestKey('Persona Ejemplo');
  const two = await guestKey('Otra Persona');
  await agentV2Routes.createFinanceRequest(request('/api/agent/v2/finance/requests', { kind: 'pago', amount: 15 }, auth(one)), undefined);
  const second = await json(
    await agentV2Routes.createFinanceRequest(request('/api/agent/v2/finance/requests', { kind: 'tarjetas', cards: [{ value: 10, count: 1 }] }, auth(two)), undefined),
  );

  const mine = await json(await agentV2Routes.listFinanceRequests(request('/api/agent/v2/finance/requests', undefined, auth(one)), undefined));
  assert.equal(mine.body.requests.length, 1);
  assert.equal(mine.body.requests[0].person, 'Persona Ejemplo');
  assert.ok(!JSON.stringify(mine.body).includes('Otra Persona'), 'never anyone else');

  const all = await json(await agentV2Routes.listFinanceRequests(request('/api/agent/v2/finance/requests', undefined, owner()), undefined));
  assert.equal(all.body.requests.length, 2);

  const id = second.body.request.id;
  const denied = await json(
    await agentV2Routes.decideFinanceRequest(request(`/api/agent/v2/finance/requests/${id}/decide`, { ok: false }, owner()), { params: Promise.resolve({ id }) }),
  );
  assert.equal(denied.body.request.status, 'denied');
  const reminder = [...world.tasks.values()].find((task) => String(task.title).includes('Otra Persona'))!;
  assert.ok(!(reminder.tags as string[]).includes('#lo_hace_helen'), 'denied: no queue job');
});
