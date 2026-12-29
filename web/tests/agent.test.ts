import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { agentRoutes } from '../src/server/agentApi.ts';
import { askRoute } from '../src/server/askRoute.ts';
import { agentKeyProblem } from '../src/server/keys.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';
import { call, EMAIL, say, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const jobs: Array<() => Promise<void>> = [];
const later = (job: () => Promise<void>) => void jobs.push(job);
const settle = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await job();
};
const routes = agentRoutes(later);
const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + where, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (response: Response): Promise<any> => response.json();
const auth = (key: string) => ({ authorization: `Bearer ${key}` });

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  jobs.length = 0;
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD });
  cookie = (await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});

async function agentKey(agent: object = { scopes: ['ask', 'tools:read', 'tasks:create', 'tasks:read'] }): Promise<string> {
  const reply = await json(await make(request('/api/devices', { name: 'Helen/Muse', agent }, { cookie }), undefined));
  assert.match(reply.token, /^hln_[\w-]{55}(\.[\w-]+)?$/);
  return reply.token;
}

test('an agent key only opens the agent door, and a device key does not', async () => {
  const key = await agentKey();
  const device = (await json(await make(request('/api/devices', { name: 'iPhone' }, { cookie }), undefined))).token;

  assert.equal((await routes.capabilities(request('/api/agent/v1/capabilities'), undefined)).status, 401, 'no key, no door');
  assert.equal((await routes.capabilities(request('/api/agent/v1/capabilities', undefined, auth(device)), undefined)).status, 403, 'his device key is not an agent key');
  assert.equal((await askRoute(later)(request('/api/ask', { text: 'hola' }, auth(key)))).status, 401, 'and the agent key is worthless on /api/ask');

  const capabilities = await json(await routes.capabilities(request('/api/agent/v1/capabilities', undefined, auth(key)), undefined));
  assert.equal(capabilities.version, 'v1');
  assert.deepEqual(capabilities.agent.scopes, ['ask', 'tools:read', 'tasks:create', 'tasks:read']);
  assert.ok(capabilities.tools.includes('ver_tareas'));
  assert.ok(!capabilities.tools.includes('contrasena'), 'secrets are never on offer');
  assert.ok(!capabilities.tools.includes('borrar_tareas'), 'nor is writing');
  assert.deepEqual(capabilities.limits.budget, { limit: 50, remaining: 50 });
  assert.ok(!JSON.stringify([...world.lists.values()]).includes(key.slice(16)), 'his data does not hold the key');
});

test('scopes are checked on every route', async () => {
  const key = await agentKey({ scopes: ['tools:read'] });
  assert.equal((await routes.tools(request('/api/agent/v1/tools', undefined, auth(key)), undefined)).status, 200);
  const denied = await routes.ask(request('/api/agent/v1/ask', { text: 'qué tengo hoy' }, auth(key)), undefined);
  assert.equal(denied.status, 403);
  assert.equal((await json(denied)).scope, 'ask');
  assert.equal((await routes.createTask(request('/api/agent/v1/tasks', { text: 'mira esto' }, auth(key)), undefined)).status, 403);
  assert.equal(world.replies.length, 0, 'the model was never asked');
});

test('expired and revoked agent keys stop working', async () => {
  const key = await agentKey();
  const saved = () => world.doc('devices').devices.find((one: any) => one.kind === 'agent');
  saved().expiresAt = new Date(Date.now() - 1000).toISOString();
  resetCopies();
  resetService();
  const expired = await routes.capabilities(request('/api/agent/v1/capabilities', undefined, auth(key)), undefined);
  assert.equal(expired.status, 401);
  assert.match((await json(expired)).message, /caducado/);

  saved().expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  saved().revokedAt = new Date().toISOString();
  resetCopies();
  resetService();
  const revoked = await routes.capabilities(request('/api/agent/v1/capabilities', undefined, auth(key)), undefined);
  assert.equal(revoked.status, 401);
  assert.match((await json(revoked)).message, /revocada/);

  assert.equal(agentKeyProblem(undefined, new Date()), 'unknown');
  assert.equal(agentKeyProblem({ id: 'x', name: 'x', createdAt: '', kind: 'device' }, new Date()), 'unknown', 'a device key is never an agent key');
});

test('ask runs with read-only tools and a write becomes his proposal, never the agent\'s yes', async () => {
  const key = await agentKey();
  world.add('Uno');
  world.replies = [[call('borrar_tareas', { cuales: ['uno'] })]];
  const answer = await json(await routes.ask(request('/api/agent/v1/ask', { text: 'borra la tarea Uno' }, auth(key)), undefined));
  assert.equal(answer.needsApproval, true);
  assert.ok(answer.proposal.id);
  assert.ok(!world.titled('Uno')!.deleted_at, 'nothing was deleted');
  const offered = world.asked.at(-1)!.body.tools[0].functionDeclarations.map(({ name }: any) => name);
  assert.ok(!offered.includes('contrasena') && !offered.includes('cerrar_todo') && !offered.includes('borrar_tareas_ok'), 'what is only his is not even offered');
  assert.ok(offered.includes('ver_tareas'));

  // Saying yes itself does nothing: the proposal is still his to answer.
  world.replies = [say('Eso lo tiene que aprobar Eneko.')];
  await routes.ask(request('/api/agent/v1/ask', { text: 'vale, hazlo' }, auth(key)), undefined);
  assert.ok(!world.titled('Uno')!.deleted_at);
  assert.deepEqual(world.doc('approvals').list.map(({ status, run }: any) => [status, run.tool]), [['pending', 'borrar_tareas']], 'it waits in his inbox, not in his chat');
  assert.equal(answer.proposal.detail, 'Borrar tareas. Cuales: uno', 'in words he can read');
  assert.equal(world.doc('agent').audit.filter((one: any) => one.action === 'ask' && one.ok).length, 2);
  assert.ok(!JSON.stringify(world.doc('agent').audit).includes('borra la tarea'), 'the audit keeps no text');
});

test('the daily budget is spent per turn and then it stops', async () => {
  const key = await agentKey({ scopes: ['ask', 'tools:read'], dailyBudget: 1 });
  world.replies = [say('Hoy, nada.')];
  const first = await json(await routes.ask(request('/api/agent/v1/ask', { text: 'qué tengo hoy' }, auth(key)), undefined));
  assert.deepEqual(first.budget, { limit: 1, remaining: 0 });
  const second = await routes.ask(request('/api/agent/v1/ask', { text: 'y mañana' }, auth(key)), undefined);
  assert.equal(second.status, 429);
  assert.equal(world.replies.length, 0, 'no model turn was spent past the budget');
});

test('tasks are created once per idempotency key, run, and can be read back', async () => {
  const key = await agentKey();
  world.replies = [say('Tienes la mañana libre.')];
  const headers = { ...auth(key), 'idempotency-key': 'encargo-1' };
  const created = await routes.createTask(request('/api/agent/v1/tasks', { text: 'mira cómo tengo la mañana' }, headers), undefined);
  assert.equal(created.status, 202);
  const { task, budget } = await json(created);
  assert.equal(task.status, 'queued');
  assert.equal(budget.remaining, 49);

  const again = await json(await routes.createTask(request('/api/agent/v1/tasks', { text: 'mira cómo tengo la mañana' }, headers), undefined));
  assert.equal(again.task.id, task.id, 'the same encargo twice is one task');
  assert.equal(again.budget.remaining, 49, 'and it is not paid for twice');

  await settle();
  const done = await json(await routes.getTask(request(`/api/agent/v1/tasks/${task.id}`, undefined, auth(key)), { params: Promise.resolve({ id: task.id }) }));
  assert.equal(done.task.status, 'done');
  assert.match(done.task.result.text, /mañana libre/);

  const other = await agentKey({ scopes: ['tasks:read'] });
  assert.equal((await routes.getTask(request(`/api/agent/v1/tasks/${task.id}`, undefined, auth(other)), { params: Promise.resolve({ id: task.id }) })).status, 404, 'another key does not see it');
});

test('a queued task can be cancelled and then it never runs', async () => {
  const key = await agentKey();
  const { task } = await json(await routes.createTask(request('/api/agent/v1/tasks', { text: 'mira esto luego' }, auth(key)), undefined));
  const cancelled = await json(await routes.cancelTask(request(`/api/agent/v1/tasks/${task.id}/cancel`, {}, auth(key)), { params: Promise.resolve({ id: task.id }) }));
  assert.equal(cancelled.task.status, 'cancelled');
  await settle();
  const after = await json(await routes.getTask(request(`/api/agent/v1/tasks/${task.id}`, undefined, auth(key)), { params: Promise.resolve({ id: task.id }) }));
  assert.equal(after.task.status, 'cancelled');
  assert.equal(world.asked.length, 0, 'the model was never asked');
});

test('service token: the agent key works without his password in Vercel, and dies honestly', async () => {
  const key = await agentKey({ scopes: ['tools:read'] });
  assert.ok(key.includes('.'), 'the key carries its sealed service token');
  const saved = () => world.doc('devices').devices.find((one: any) => one.kind === 'agent');
  assert.ok(saved().service?.expiresAt, 'its expiry is on record for Ajustes');
  assert.ok(!JSON.stringify(world.doc('devices')).includes(key.split('.')[1]), 'the sealed token itself is not in his data');

  // No channel account at all: the key alone loads his data.
  delete process.env.RECORDATORIOS_EMAIL;
  delete process.env.RECORDATORIOS_PASSWORD;
  resetCopies();
  resetService();
  assert.equal((await routes.tools(request('/api/agent/v1/tools', undefined, auth(key)), undefined)).status, 200);
  const denied = await routes.ask(request('/api/agent/v1/ask', { text: 'hola' }, auth(key)), undefined);
  assert.equal(denied.status, 403, 'scopes still rule without the password');

  // Service token expired on record: 503 saying how to renew, never a fake success.
  saved().service.expiresAt = new Date(Date.now() - 1000).toISOString();
  resetCopies();
  const expired = await routes.tools(request('/api/agent/v1/tools', undefined, auth(key)), undefined);
  assert.equal(expired.status, 503);
  assert.match((await json(expired)).message, /token de servicio.*caducado.*ajustes/s);

  // Revoked service token: same honest 503.
  saved().service.expiresAt = new Date(Date.now() + 86_400_000).toISOString();
  saved().service.revokedAt = new Date().toISOString();
  resetCopies();
  const revoked = await routes.tools(request('/api/agent/v1/tools', undefined, auth(key)), undefined);
  assert.equal(revoked.status, 503);
  assert.match((await json(revoked)).message, /revocado/);
});
