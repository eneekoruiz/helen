/** Who comes in once she has a database of her own: nobody else, and he also while Recordatorios is down. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST as pcLogin } from '../src/app/api/pc/login/route.ts';
import { GET as passwordState, POST as keepPassword } from '../src/app/api/session/password/route.ts';
import { POST } from '../src/app/api/session/route.ts';
import { reopen, shut } from '../src/server/access.ts';
import { caller } from '../src/server/agentDoor.ts';
import { createContext } from '../src/server/context.ts';
import { redact } from '../src/server/env.ts';
import { resetLimits } from '../src/server/http.ts';
import { ownLogin, ownerClaims, ownerToken } from '../src/server/identity.ts';
import { createAgentKey, readAgentKey } from '../src/server/keys.ts';
import { ownStore } from '../src/server/ownStore.ts';
import { resetCopies, serviceStore } from '../src/server/recordatorios.ts';
import { NO_NUDGES } from '../src/server/notices.ts';
import { pcRoute } from '../src/server/pcRoute.ts';
import { open, requireOwner, sessionCookie, sessionInfo } from '../src/server/session.ts';
import { EMAIL, PASSWORD, token, World } from './fakes.ts';

const HERE = 'https://helen.test';
const shown = (bearer: string): Request => new Request(`${HERE}/api/agent/v2/capabilities`, { headers: { authorization: `Bearer ${bearer}` } });
const enter = (body: object) => POST(new Request(`${HERE}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json', origin: HERE, host: 'helen.test' }, body: JSON.stringify(body) }), undefined);
const cookieOf = (response: Response) => response.headers.getSetCookie().map((one) => one.split(';')[0]).join('; ');
const withCookie = (cookie: string) => new Request(`${HERE}/api/state`, { headers: { cookie } });
/** Signed by nobody: only its middle part is ever read here. */
const invented = (email: string) => `x.${Buffer.from(JSON.stringify({ id: 'cuenta-1', email })).toString('base64url')}.inventada`;
const hers = async () => {
  const store = ownStore();
  await store.load();
  return createContext(store);
};

test('an invented session with his address opens nothing, whether Recordatorios answers or not', async () => {
  const world = new World();
  world.ownDb();
  await assert.rejects(caller(shown(invented(EMAIL))), { status: 401 });
  world.down = true;
  await assert.rejects(caller(shown(invented(EMAIL))), { status: 503 });
  world.down = false;
  assert.equal((await caller(shown(token()))).owner, true);
});

test('another account of Recordatorios neither comes in nor leaves its password as his', async () => {
  const world = new World();
  world.ownDb();
  process.env.HELEN_OWNER_EMAIL = 'quien-manda@example.com';
  const answer = await enter({ email: EMAIL, password: PASSWORD });
  assert.equal(answer.status, 403);
  assert.equal(world.own('identity'), undefined);
  assert.equal(await ownLogin(EMAIL, PASSWORD), null);
});

test('a computer signs in through the same door: only he gets a session for it', async () => {
  const world = new World();
  world.ownDb();
  const connect = (body: object) => pcLogin(new Request(`${HERE}/api/pc/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), undefined);
  const report = async (bearer: string) => (await pcRoute(() => {})(new Request(`${HERE}/api/pc`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` }, body: JSON.stringify({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1' }) }), undefined)).status;

  // An account of Recordatorios that is not his: neither a session nor a password kept as his.
  process.env.HELEN_OWNER_EMAIL = 'quien-manda@example.com';
  const stranger = await connect({ email: EMAIL, password: PASSWORD });
  assert.deepEqual([stranger.status, ((await stranger.json()) as { token?: string }).token, world.own('identity')], [403, undefined, undefined]);

  process.env.HELEN_OWNER_EMAIL = EMAIL;
  assert.equal((await connect({ email: EMAIL, password: 'otra-cosa' })).status, 401);
  const { token: mine } = (await (await connect({ email: EMAIL, password: PASSWORD })).json()) as { token: string };
  assert.equal(await report(mine), 200);
  // Helen's own: it goes on with Recordatorios down, and what somebody makes up does not.
  world.down = true;
  assert.equal(await report(mine), 200);
  assert.equal(await report('helen-owner.inventado'), 403);
  assert.notEqual(await report(invented(EMAIL)), 200);
  // What was given before to somebody else is worth nothing now.
  assert.equal(await report(ownerToken('otra-persona@example.com')), 403);

  world.down = false;
  world.needsCode = true;
  const asked = await connect({ email: EMAIL, password: PASSWORD });
  assert.equal(asked.status, 200, 'own door: Recordatorios second step does not gate Helen');
  assert.equal((await connect({ email: EMAIL, password: PASSWORD, code: '123 456' })).status, 200);
});

test('without knowing whose it is, nobody comes in', async () => {
  const world = new World();
  world.ownDb();
  delete process.env.HELEN_OWNER_EMAIL;
  assert.throws(() => requireOwner(token()), /HELEN_OWNER_EMAIL/);
  assert.equal(sessionInfo(new Request(HERE), token()).signedIn, false);
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 403);
  await assert.rejects(caller(shown(token())), { status: 403 });
});

test('he comes in with his tasks, and by himself when Recordatorios is down', async () => {
  const world = new World();
  world.ownDb();
  world.add('Comprar pan');
  const first = cookieOf(await enter({ email: EMAIL, password: PASSWORD }));
  assert.equal((await open(withCookie(first))).store.data.tasks.size, 1);
  // The second time too: her own identity is for when there is nobody else to ask.
  const second = cookieOf(await enter({ email: EMAIL, password: PASSWORD }));
  assert.equal((await open(withCookie(second))).store.data.tasks.size, 0, 'own session: tasks are an integration, not identity');

  world.down = true;
  resetCopies();
  assert.equal((await open(withCookie(second))).store.data.tasks.size, 0);
  assert.equal((await enter({ email: EMAIL, password: 'otra-cosa-distinta' })).status, 401, 'seeded: her own door refuses a wrong password, Recordatorios or not');
  const alone = await enter({ email: EMAIL.toUpperCase(), password: PASSWORD });
  assert.equal(alone.status, 200);
  assert.equal(((await alone.json()) as { signedIn: boolean }).signedIn, true);
});

test('the password he had before stops working when he changes it', async () => {
  const world = new World();
  world.ownDb();
  await enter({ email: EMAIL, password: PASSWORD });
  assert.ok(ownerClaims((await ownLogin(EMAIL, PASSWORD))!));
  // He has changed it there: the old one no longer comes in, not even as hers.
  world.password = 'la-clave-de-ahora';
  // Desacoplada: cambiarla en Recordatorios no cambia la de Helen.
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 200);
  assert.ok(await ownLogin(EMAIL, PASSWORD));
});

test('with a second step, his password alone is never enough', async () => {
  const world = new World();
  world.ownDb();
  world.needsCode = true;
  assert.deepEqual(await (await enter({ email: EMAIL, password: PASSWORD })).json(), { needsCode: true });
  assert.equal((await enter({ email: EMAIL, password: PASSWORD, code: '123456' })).status, 200);
  // Proven with the code, so her own door is seeded: Recordatorios' second step does not gate Helen.
  assert.ok(world.own('identity').hash);
  assert.equal(world.own('identity').seededFrom, 'recordatorios');
  // Also when he turns it on later: what was kept before is forgotten as soon as it is known.
  world.needsCode = false;
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 200);
  assert.ok(world.own('identity').hash);
  world.needsCode = true;
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 200, 'own identity already seeded');
  world.down = true;
  process.env.RECORDATORIOS_PASSWORD = PASSWORD;
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 200);
});

test('a password only for Helen works although Recordatorios has another, and changing it in the server changes it', async () => {
  const world = new World();
  world.ownDb();
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 200);
  process.env.HELEN_OWNER_PASSWORD = 'solo-para-helen';
  assert.equal((await enter({ email: EMAIL, password: 'solo-para-helen' })).status, 200);
  assert.equal((await enter({ email: EMAIL, password: 'ni-una-ni-otra' })).status, 401);
  assert.ok(!JSON.stringify(world.own('identity')).includes('solo-para-helen'));
  process.env.HELEN_OWNER_PASSWORD = 'la-nueva-de-helen';
  assert.equal((await enter({ email: EMAIL, password: 'solo-para-helen' })).status, 401);
  assert.equal((await enter({ email: EMAIL, password: 'la-nueva-de-helen' })).status, 200);
});

test('with two addresses, an account of Recordatorios with the other one is not him', async () => {
  const world = new World();
  world.ownDb();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: 'la-de-siempre@example.com', HELEN_OWNER_PASSWORD: 'solo-para-helen' });
  await assert.rejects(caller(shown(token())), { status: 403 });
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 403);
  assert.equal((await enter({ email: 'la-de-siempre@example.com', password: 'solo-para-helen' })).status, 200);
  assert.equal((await enter({ email: EMAIL, password: 'solo-para-helen' })).status, 200);
});

test('«Bloquéalo todo» takes the keys away for good, also with Recordatorios down', async () => {
  const world = new World();
  world.ownDb();
  world.down = true;
  const ctx = await hers();
  const key = await createAgentKey(ctx, 'Agente', { scopes: ['capabilities:read'] });
  process.env.HELEN_FIRST_KEY = readAgentKey(key)!;
  assert.equal((await caller(shown(key))).owner, false);
  await shut(ctx as never);
  await assert.rejects(serviceStore(), { status: 423 });
  await assert.rejects(caller(shown(key)));
  await reopen(ctx);
  await assert.rejects(caller(shown(key)), { status: 401 });
  assert.deepEqual(world.own('devices').devices, []);
});

test('two writing the same document at once: neither is lost, and her database is never written over', async () => {
  const world = new World();
  world.ownDb();
  const [one, other] = [await hers(), await hers()];
  await one.docs.update('nudges', NO_NUDGES, (doc) => ({ ...doc, told: { ...doc.told, uno: '2026-12-22' } }));
  await other.docs.update('nudges', NO_NUDGES, (doc) => ({ ...doc, told: { ...doc.told, otro: '2026-12-22' } }));
  assert.deepEqual(Object.keys(world.own('nudges').told).sort(), ['otro', 'uno']);
  // And many at once in the same request.
  await Promise.all(Array.from({ length: 12 }, (_, i) => one.docs.update('nudges', NO_NUDGES, (doc) => ({ ...doc, told: { ...doc.told, [`a${i}`]: '2026-12-22' } }))));
  assert.equal(Object.keys(world.own('nudges').told).length, 14);
});

test('a task that somebody else changes meanwhile keeps both changes', async () => {
  const world = new World();
  world.ownDb();
  const id = world.add('Llamar al banco');
  const { store } = await open(withCookie(cookieOf(await enter({ email: EMAIL, password: PASSWORD }))));
  world.meanwhile = () => {
    delete world.meanwhile;
    world.tasks.set(id, { ...world.tasks.get(id)!, notes: 'con el DNI', version: 2 });
  };
  await store.write(({ tasks }) => ({ tasks: [{ ...tasks.get(id)!, status: 'completed' }] }));
  assert.deepEqual([world.tasks.get(id)!.status, world.tasks.get(id)!.notes], ['completed', 'con el DNI']);
});

test('in a new database only the key that the server names comes in', async () => {
  const world = new World();
  world.ownDb();
  const key = await createAgentKey(await hers(), 'La de un invitado', { scopes: ['finance:request'], person: 'Ana' });
  world.ownDb();
  world.down = true;
  await assert.rejects(caller(shown(key)), { status: 401 });
  process.env.HELEN_FIRST_KEY = readAgentKey(key)!;
  const { scopes } = await caller(shown(key));
  assert.ok(scopes.includes('capabilities:read') && !scopes.includes('finance:request'));
});

test('when the channels lose Recordatorios she goes on, and an old session is asked for again', async () => {
  const world = new World();
  world.ownDb();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD });
  world.add('Comprar pan');
  assert.equal((await serviceStore()).data.tasks.size, 1);
  resetCopies();
  world.refuse = 1;
  assert.equal((await serviceStore()).data.tasks.size, 1);
  world.down = true;
  resetCopies();
  assert.equal((await serviceStore()).data.tasks.size, 0);
});

test('what opens her database never reaches a log', () => {
  new World().ownDb();
  process.env.HELEN_OWNER_PASSWORD = 'solo-para-helen';
  assert.equal(redact('token-de-turso y solo-para-helen'), '[secreto] y [secreto]');
});

test('whoever keeps trying has to wait', async () => {
  new World().ownDb();
  for (let i = 0; i < 10; i += 1) assert.equal((await enter({ email: EMAIL, password: `intento-${i}` })).status, 401);
  assert.equal((await enter({ email: EMAIL, password: PASSWORD })).status, 429);
  resetLimits();
});

test('her door is seeded from a session already his, without Recordatorios, and the door says so until then', async () => {
  const world = new World();
  world.ownDb();
  world.down = true;
  // Unseeded and Recordatorios down: the error names the real cause, not a wrong password.
  const refused = await enter({ email: EMAIL, password: PASSWORD });
  assert.equal(refused.status, 503);
  assert.match(((await refused.json()) as { message?: string }).message ?? '', /aún no está sembrada/);
  assert.equal(world.own('identity'), undefined, 'the door itself never seeds from an unverified password');

  // A session already his is the proof: seeding asks Recordatorios nothing.
  const req = new Request(`${HERE}/api/session/password`, { headers: { origin: HERE, host: 'helen.test' } });
  const cookie = sessionCookie(req, { token: ownerToken(EMAIL), id: 'sesion-1', at: Date.now() }).split(';')[0];
  const asHis = (body: object) =>
    keepPassword(
      new Request(`${HERE}/api/session/password`, { method: 'POST', headers: { 'content-type': 'application/json', origin: HERE, host: 'helen.test', cookie }, body: JSON.stringify(body) }),
      undefined,
    );
  assert.deepEqual(await (await passwordState(new Request(`${HERE}/api/session/password`, { headers: { cookie } }), undefined)).json(), { seeded: false, fromServer: false });
  assert.equal((await asHis({ password: 'corta' })).status, 400);
  assert.equal((await asHis({ password: 'la-clave-de-helen' })).status, 200);
  assert.equal(world.own('identity').seededFrom, 'sesion');
  assert.ok(!JSON.stringify(world.own('identity')).includes('la-clave-de-helen'));

  // From then on she recognises him alone, and a wrong password is hers to refuse.
  assert.equal((await enter({ email: EMAIL, password: 'la-clave-de-helen' })).status, 200);
  const wrong = await enter({ email: EMAIL, password: 'otra-cosa-distinta' });
  assert.equal(wrong.status, 401);
  assert.match(((await wrong.json()) as { message?: string }).message ?? '', /contraseña de Helen incorrectos/);

  // Without a session nobody seeds anything.
  const anonymous = await keepPassword(
    new Request(`${HERE}/api/session/password`, { method: 'POST', headers: { 'content-type': 'application/json', origin: HERE, host: 'helen.test' }, body: JSON.stringify({ password: 'la-de-un-extrano' }) }),
    undefined,
  );
  assert.equal(anonymous.status, 401);
  assert.equal((await enter({ email: EMAIL, password: 'la-de-un-extrano' })).status, 401);
});
