import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DELETE as remove, GET as listed, POST as make } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';
import { EMAIL, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const DAY = 86_400_000;
const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(ORIGIN + where, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (pending: Response | Promise<Response>): Promise<any> => { const response = await pending; return { status: response.status, body: await response.json() }; };
const auth = (key: string) => ({ authorization: `Bearer ${key}` });
const renew = (key: string, body: object = {}) => json(agentV2Routes.renewKey(request('/api/agent/v2/keys/renew', body, auth(key)), undefined));
const capabilities = (key: string) => json(agentV2Routes.capabilities(request('/api/agent/v2/capabilities', undefined, auth(key)), undefined));

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
  cookie = (await signIn(request('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  // Renewal must work from the sealed service token alone, never from a password in Vercel.
  delete process.env.RECORDATORIOS_EMAIL;
  delete process.env.RECORDATORIOS_PASSWORD;
  resetCopies();
  resetService();
});

async function agentKey(agent: object = { scopes: ['capabilities:read', 'reminders:read', 'keys:renew'], expiresDays: 90, dailyBudget: 50 }): Promise<string> {
  const reply = await json(await make(request('/api/devices', { name: 'Helen/Muse', agent }, { cookie }), undefined));
  assert.equal(reply.status, 200);
  assert.ok(reply.body.token.includes('.'), 'the key carries its sealed service token');
  return reply.body.token;
}
const saved = (id?: string) => world.doc('devices').devices.find((one: any) => one.kind === 'agent' && (!id || one.id === id));
/** A key made 30 days ago with 60 left: old enough to renew, lifetime 90 days. */
function age30(id?: string) {
  const key = saved(id);
  key.createdAt = new Date(Date.now() - 30 * DAY).toISOString();
  key.expiresAt = new Date(Date.now() + 60 * DAY).toISOString();
  resetCopies();
  return key;
}

test('renewal mints a capped successor; its first call confirms and revokes the previous key', async () => {
  const key = await agentKey();
  const old = age30();
  const made = await renew(key, { scopes: ['capabilities:read', 'keys:renew'], expiresDays: 365, dailyBudget: 1000 });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.ok(made.body.token.includes('.'), 'the new key carries a fresh sealed service token');
  assert.deepEqual(made.body.key.scopes, ['capabilities:read', 'keys:renew'], 'same or fewer scopes, never more');
  assert.equal(made.body.key.dailyBudget, 50, 'budget capped at the original');
  assert.ok(Date.parse(made.body.key.expiresAt) <= Date.now() + 90 * DAY + 60_000, 'lifetime capped at the original 90 days');
  assert.equal(made.body.key.renewals, 1);
  assert.ok(made.body.key.serviceExpiresAt, 'service token expiry is on record');
  assert.equal(saved(old.id).replacedBy, made.body.key.id);
  assert.ok(saved(old.id).graceUntil, 'the previous key has a bounded grace window');
  assert.ok(world.doc('agentjobs').audit.some((one: any) => one.action === 'agent-key:renewed' && one.ok), 'the renewal is audited');
  assert.ok(!JSON.stringify(world.doc('devices')).includes(made.body.token.split('.')[1]), 'the sealed token itself is not in his data');

  // During grace the previous key still works; the first call with the new one revokes it.
  assert.equal((await capabilities(key)).status, 200, 'previous key works during grace');
  assert.equal((await capabilities(made.body.token)).status, 200, 'new key works and confirms itself');
  assert.ok(saved(made.body.key.id).confirmedAt, 'confirmation is on record');
  assert.ok(saved(old.id).revokedAt && saved(old.id).service.revokedAt, 'previous key and its service token are revoked');
  assert.ok(world.doc('agentjobs').audit.some((one: any) => one.action === 'agent-key:renew-confirmed'), 'the confirmation is audited');
  resetCopies();
  assert.equal((await capabilities(key)).status, 401, 'the revoked previous key no longer opens anything');
});

test('no key, owner session, missing scope and guest keys cannot renew', async () => {
  const noKey = await json(agentV2Routes.renewKey(request('/api/agent/v2/keys/renew', {}), undefined));
  assert.equal(noKey.status, 401);
  const owner = await renew(token());
  assert.equal(owner.status, 403, 'Eneko creates keys in Ajustes, not through renewal');
  assert.equal(owner.body.errorCode, 'renewal_not_allowed');

  const plain = await agentKey({ scopes: ['capabilities:read'] });
  age30();
  const noScope = await renew(plain);
  assert.equal(noScope.status, 403);
  assert.equal(noScope.body.scope, 'keys:renew');

  const guest = await agentKey({ scopes: ['finance:request'], person: 'Iker', expiresDays: 180, dailyBudget: 1 });
  const guestRenew = await renew(guest);
  assert.equal(guestRenew.status, 403, 'a guest key never self-renews');
});

test('revoked, expired and widening renewals are refused', async () => {
  const key = await agentKey();
  const old = age30();
  const widened = await renew(key, { scopes: ['capabilities:read', 'keys:renew', 'home:control'] });
  assert.equal(widened.status, 403, 'renewal never widens scopes');
  assert.equal(widened.body.scope, 'home:control');

  saved(old.id).revokedAt = new Date().toISOString();
  resetCopies();
  assert.equal((await renew(key)).status, 401, 'a revoked key cannot renew itself');
  delete saved(old.id).revokedAt;
  saved(old.id).expiresAt = new Date(Date.now() - 1000).toISOString();
  resetCopies();
  assert.equal((await renew(key)).status, 401, 'an expired key cannot renew itself');
});

test('renewal brakes: too soon, already replaced, and the chain cap', async () => {
  const key = await agentKey();
  const tooSoon = await renew(key);
  assert.equal(tooSoon.status, 429, 'a fresh key cannot renew at once');
  assert.ok(tooSoon.body.retryAfter, 'it says when it may');

  const old = age30();
  const made = await renew(key);
  assert.equal(made.status, 201);
  const again = await renew(key);
  assert.equal(again.status, 409, 'one live successor at a time');

  // Confirm the successor, age it, and put the chain at its cap.
  assert.equal((await capabilities(made.body.token)).status, 200);
  const successor = age30(made.body.key.id);
  successor.renewals = 12;
  resetCopies();
  const capped = await renew(made.body.token);
  assert.equal(capped.status, 403, 'after 12 renewals Eneko makes a fresh key in Ajustes');
  assert.equal(capped.body.errorCode, 'renewal_not_allowed');
  assert.ok(saved(old.id).revokedAt, 'the predecessor stayed revoked throughout');
});

test('an unconfirmed successor and its predecessor both die at the end of grace', async () => {
  const key = await agentKey();
  const old = age30();
  const made = await renew(key);
  assert.equal(made.status, 201);
  const past = new Date(Date.now() - 1000).toISOString();
  saved(made.body.key.id).confirmBy = past;
  saved(old.id).graceUntil = past;
  resetCopies();
  const unconfirmed = await capabilities(made.body.token);
  assert.equal(unconfirmed.status, 401, 'a renewed key nobody used dies on its own');
  assert.match(unconfirmed.body.message, /nunca se confirmó/);
  const replaced = await capabilities(key);
  assert.equal(replaced.status, 401, 'the predecessor does not come back');
  assert.match(replaced.body.message, /sustituta/);
});

test('a dead service session is an honest 503: Eneko once in Ajustes, no fake renewal', async () => {
  const key = await agentKey();
  const old = age30();
  saved(old.id).service.expiresAt = new Date(Date.now() - 1000).toISOString();
  resetCopies();
  const expired = await renew(key);
  assert.equal(expired.status, 503);
  assert.match(expired.body.message, /caducado del todo.*sesión de Eneko una vez en los ajustes/s);

  // A key without its sealed token cannot renew either, even though the record looks fine.
  saved(old.id).service.expiresAt = new Date(Date.now() + 30 * DAY).toISOString();
  resetCopies();
  const unsealed = await renew(key.split('.')[0]);
  assert.equal(unsealed.status, 503);
  assert.match(unsealed.body.message, /sesión de Eneko una vez en los ajustes/);
  assert.equal(world.doc('devices').devices.filter((one: any) => one.kind === 'agent').length, 1, 'no successor was minted');
});

test('Ajustes says when the key really stops working', async () => {
  await agentKey();
  const key = saved();
  key.service.expiresAt = new Date(Date.now() + 30 * DAY).toISOString();
  resetCopies();
  const ends = async () => (await json(await listed(request('/api/devices', undefined, { cookie }), undefined))).body.devices[0].expiresAt;
  assert.equal(await ends(), key.service.expiresAt, 'with nothing of his in Vercel, with the session it carries');
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
  assert.equal(await ends(), key.expiresAt, 'with his account there, on its own date');
});

test('removing a key in Ajustes revokes its whole renewal chain', async () => {
  const key = await agentKey();
  const old = age30();
  const made = await renew(key);
  assert.equal(made.status, 201);
  const removed = await json(await remove(request('/api/devices', { id: old.id }, { cookie }, 'DELETE'), undefined));
  assert.equal(removed.status, 200);
  assert.ok(saved(made.body.key.id).revokedAt, 'the successor does not survive its predecessor being removed');
  resetCopies();
  assert.equal((await capabilities(made.body.token)).status, 401);
});
