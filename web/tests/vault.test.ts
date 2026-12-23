import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { DELETE as disconnect, POST as connect } from '../src/app/api/vault/link/route.ts';
import { DELETE, GET, OPTIONS, POST, PUT } from '../src/app/api/vault/route.ts';
import { lock, makePassword, type Entry } from '../src/lib/client/vault.ts';
import { VAULT_APP, type HelenState, type Packet, type VaultKey } from '../src/lib/contract.ts';
import { createContext } from '../src/server/context.ts';
import { sign } from '../src/server/crypto.ts';
import { redact } from '../src/server/env.ts';
import { resetLimits } from '../src/server/http.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { guardSecret } from '../src/server/secrets.ts';
import { stateRoute } from '../src/server/stateRoute.ts';
import { EMAIL, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const request = (path: string, method: string, headers: Record<string, string>, body?: unknown) =>
  new Request(ORIGIN + path, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const state = async () => (await (await stateRoute(() => {})(request('/api/state', 'GET', his), undefined)).json()) as HelenState;

let world: World;
let his: Record<string, string>;
beforeEach(async () => {
  world = new World();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD });
  const entered = await signIn(request('/api/session', 'POST', { origin: ORIGIN }, { email: EMAIL, password: PASSWORD }), undefined);
  his = { origin: ORIGIN, cookie: entered.headers.get('set-cookie')!.split(';')[0]! };
});

/** The manager, from its own address and with nothing but the code. */
const manager = async (method: 'GET' | 'PUT' | 'DELETE', code: string, body?: unknown) => {
  const response = await { GET, PUT, DELETE }[method](request('/api/vault', method, { origin: VAULT_APP, authorization: `Bearer ${code}` }, body));
  assert.equal(response.headers.get('access-control-allow-origin'), VAULT_APP);
  assert.equal(response.headers.get('access-control-allow-credentials'), null);
  return { status: response.status, ...((await response.json()) as { packets?: Packet[]; message?: string }) };
};
const newCode = async (): Promise<string> => ((await (await connect(request('/api/vault/link', 'POST', his), undefined)).json()) as { code: string }).code;
const leave = async (body: object, headers = his) => {
  const since = (world.doc('vault')?.link?.since as string | undefined) ?? new Date().toISOString();
  const response = await POST(request('/api/vault', 'POST', headers, { since, ...body }), undefined);
  return { status: response.status, ...((await response.json()) as { message?: string }) };
};
const pair = async () => {
  const keys = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const { n, e } = await crypto.subtle.exportKey('jwk', keys.publicKey);
  return { keys, key: { kty: 'RSA', n, e } as VaultKey };
};
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function unlock({ key, iv, data }: Packet, mine: CryptoKey): Promise<Entry> {
  const once = bytes(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, mine, bytes(key))));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, await crypto.subtle.importKey('raw', once, 'AES-GCM', false, ['decrypt']), bytes(data));
  return JSON.parse(new TextDecoder().decode(plain));
}
const NETFLIX: Entry = { what: 'contraseña', service: 'Netflix', user: 'ane@example.com', password: 'caballo-Verde-77', note: 'La del salón, ñ y €' };

test('what he saves in the browser is only read by his manager, and leaves no trace on the way', async () => {
  const { keys, key } = await pair();
  const code = await newCode();
  assert.match(code, /^hlv_[\w-]{75}$/);
  assert.equal((await manager('PUT', code, { key })).status, 200);
  assert.deepEqual((await manager('GET', code)).packets, []);

  // From now on she tells him to save it, not to take it there.
  const store = new RemoteStore(token());
  await store.load();
  assert.equal(guardSecret('la de Netflix es perro123', createContext(store))!.reply, 'Te la he puesto en la tarjeta: dale a guardar y va a tu gestor. Yo no me la quedo.');

  const packet = await lock(NETFLIX, key);
  world.lists.set('user_preferences_helen_chat', { id: 'user_preferences_helen_chat', version: 1, name: 'chat', helen: { turns: [{ id: 'a', at: new Date().toISOString(), channel: 'web', role: 'helen', text: 'Escríbela aquí.', cards: [{ kind: 'secret', id: 'tarjeta', what: 'contraseña', service: 'Netflix' }] }], usage: { day: '', tokens: 0 } } });
  assert.equal((await leave({ card: 'tarjeta', ...packet })).status, 200);
  assert.equal(world.doc('chat').turns[0].cards[0].saved, true);

  // The screen only knows how many are waiting, and with what to lock the next one.
  const { vault, turns } = await state();
  assert.deepEqual([vault!.key, vault!.waiting, Object.keys(vault!).sort()], [key, 1, ['key', 'since', 'waiting']]);
  assert.equal(turns[0]!.cards![0]!.kind, 'secret');

  const { packets } = await manager('GET', code);
  assert.deepEqual(await unlock(packets![0]!, keys.privateKey), NETFLIX);
  assert.deepEqual(Object.keys(packets![0]!).sort(), ['at', 'data', 'id', 'iv', 'key']);
  // Nothing of it, not even whose it is, in what is stored.
  const kept = JSON.stringify([...world.lists.values()].filter(({ id }) => id !== 'user_preferences_helen_chat'));
  for (const trace of [...Object.values(NETFLIX).slice(1), code, code.slice(4, 36)]) assert.ok(!kept.includes(trace), trace);
  assert.ok(!redact(`falló con ${code}`).includes(code.slice(4, 20)));
  assert.ok(!redact(`falló con Bearer ${code}`).includes(code.slice(4, 20)));

  // The same card sent twice is one, with the last thing he wrote.
  await leave({ card: 'tarjeta', ...(await lock({ ...NETFLIX, password: 'otra-Distinta-88' }, key)) });
  const again = (await manager('GET', code)).packets!;
  assert.equal(again.length, 1);
  assert.equal((await unlock(again[0]!, keys.privateKey)).password, 'otra-Distinta-88');

  assert.equal((await manager('DELETE', code, { id: again[0]!.id })).status, 200);
  assert.deepEqual((await manager('GET', code)).packets, []);
});

test('from outside, a short one and a long one look the same', async () => {
  const { key } = await pair();
  const [short, long] = [await lock({ ...NETFLIX, password: 'ab', note: '' }, key), await lock({ ...NETFLIX, password: 'x'.repeat(120) }, key)];
  assert.equal(short.data.length, long.data.length);
  assert.notEqual(short.key, long.key);
});

test('a code that is not his reads nothing, deletes nothing and connects nothing', async () => {
  const { key } = await pair();
  const [mine, other] = [await newCode(), (await pair()).key];
  await manager('PUT', mine, { key });
  await leave({ card: 'una', ...(await lock(NETFLIX, key)) });
  const kept = JSON.stringify(world.doc('vault'));
  const id = world.doc('vault').packets[0].id as string;

  const made = 'a'.repeat(32);
  const old = `hlv_${'b'.repeat(32)}${sign('vault', 'b'.repeat(32))}`;
  for (const code of ['', 'hlv_', `hlv_${'x'.repeat(75)}`, `hlv_${made}${sign('device', made)}`, `${mine.slice(0, -1)}${mine.endsWith('A') ? 'E' : 'A'}`, old]) {
    resetLimits();
    assert.equal((await manager('GET', code)).status, 401, code);
    assert.equal((await manager('PUT', code, { key: other })).status, 401, code);
    assert.equal((await manager('DELETE', code, { id })).status, 401, code);
    assert.equal((await manager('DELETE', code, { unlink: true })).status, 401, code);
  }
  assert.equal(JSON.stringify(world.doc('vault')), kept);

  // With the good one, but another key: whoever finds the code later cannot take his place.
  resetLimits();
  const taken = await manager('PUT', mine, { key: other });
  assert.deepEqual([taken.status, taken.message], [409, 'Ese código ya está conectado con otra bóveda. Desconéctala en los ajustes de Helen y crea otro.']);
  assert.equal((await manager('PUT', mine, { key })).status, 200);
  assert.equal(JSON.stringify(world.doc('vault')), kept);
});

test('trying codes one after another is cut short', async () => {
  const code = await newCode();
  const answers: number[] = [];
  for (let i = 0; i < 12; i += 1) answers.push((await manager('GET', `hlv_${'x'.repeat(75)}`)).status);
  assert.deepEqual([...new Set(answers.slice(0, 10))], [401]);
  assert.equal(answers.at(-1), 429);
  // Before connecting there is nothing to read with it either.
  resetLimits();
  assert.equal((await manager('GET', code)).status, 401);
});

test('a code is good for fifteen minutes, and a new one leaves the last one useless', async (t) => {
  const { key } = await pair();
  const [first, second] = [await newCode(), await newCode()];
  assert.equal((await manager('PUT', first, { key })).status, 401);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 16 * 60_000 });
  const late = await manager('PUT', second, { key });
  assert.deepEqual([late.status, late.message], [401, 'Ese código ya no vale. Crea otro en los ajustes de Helen.']);
});

test('the private half of the key, or anything that is not a key, is never kept', async () => {
  const { keys, key } = await pair();
  const code = await newCode();
  const whole = await crypto.subtle.exportKey('jwk', keys.privateKey);
  for (const wrong of [whole, { ...key, d: whole.d }, { ...key, n: 'corta' }, { ...key, e: 'AQ' }, { ...key, kty: 'EC' }]) assert.equal((await manager('PUT', code, { key: wrong })).status, 400);
  assert.equal(world.doc('vault').link, undefined);
});

test('another key written by hand in his data gets nothing', async () => {
  const { key } = await pair();
  const code = await newCode();
  await manager('PUT', code, { key });
  world.doc('vault').link.key = (await pair()).key;
  world.lists.get('user_preferences_helen_vault')!.version = 99;
  assert.equal((await manager('GET', code)).status, 401);
  assert.equal((await leave({ card: 'una', ...(await lock(NETFLIX, key)) })).message, 'Tu gestor ya no está conectado. Conéctalo otra vez en Ajustes.');
  assert.equal((await state()).vault, undefined);
});

test('only he, from Helen, leaves something in it, and only something locked', async () => {
  const { key } = await pair();
  const packet = { card: 'una', ...(await lock(NETFLIX, key)) };
  assert.equal((await leave(packet)).status, 409);
  await manager('PUT', await newCode(), { key });
  assert.equal((await leave(packet, { origin: VAULT_APP, cookie: his.cookie! })).status, 403);
  assert.ok((await leave(packet, { origin: ORIGIN })).status >= 401);
  for (const wrong of [{ ...packet, password: 'perro123' }, { ...packet, data: 'perro123' }, { ...packet, key: 'corta' }, { ...packet, iv: 'a b' }, { ...packet, data: 'A'.repeat(20_000) }]) assert.ok((await leave(wrong)).status >= 400);
  assert.deepEqual(world.doc('vault').packets, []);
  // Locked for a connection from before: nobody could open it.
  const stale = await leave({ ...packet, since: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual([stale.status, stale.message], [409, 'Has vuelto a conectar tu gestor mientras tanto. Dale otra vez a guardar.']);
  assert.deepEqual(world.doc('vault').packets, []);
  // Fifty waiting are enough.
  for (let i = 0; i < 50; i += 1) assert.equal((await leave({ ...packet, card: `c${i}` })).status, 200);
  assert.match((await leave({ ...packet, card: 'otra' })).message!, /^Tu gestor tiene 50 sin recoger/);
  assert.equal((await leave({ ...packet, card: 'c7' })).status, 200);
  assert.equal(world.doc('vault').packets.length, 50);
});

test('disconnecting from either side empties it', async () => {
  const { key } = await pair();
  for (const side of ['helen', 'manager']) {
    const code = await newCode();
    await manager('PUT', code, { key });
    await leave({ card: 'una', ...(await lock(NETFLIX, key)) });
    const again = await connect(request('/api/vault/link', 'POST', his), undefined);
    assert.equal(again.status, 409);
    if (side === 'manager') assert.equal((await manager('DELETE', code, { unlink: true })).status, 200);
    else assert.equal((await disconnect(request('/api/vault/link', 'DELETE', his), undefined)).status, 200);
    assert.deepEqual(world.doc('vault'), { packets: [] });
    assert.equal((await manager('GET', code)).status, 401);
  }
});

test('nobody else can ask for a code, and without his account set up it says so', async () => {
  assert.equal((await connect(request('/api/vault/link', 'POST', { ...his, origin: 'https://otra.example' }), undefined)).status, 403);
  assert.ok((await connect(request('/api/vault/link', 'POST', { origin: ORIGIN }), undefined)).status >= 401);
  delete process.env.RECORDATORIOS_PASSWORD;
  assert.equal((await connect(request('/api/vault/link', 'POST', his), undefined)).status, 503);
  const asked = await OPTIONS();
  assert.deepEqual([asked.status, asked.headers.get('access-control-allow-origin'), asked.headers.get('access-control-allow-headers')], [204, VAULT_APP, 'authorization, content-type']);
});

test('the ones it makes are long, mixed and never the same', () => {
  const made = Array.from({ length: 200 }, makePassword);
  assert.equal(new Set(made).size, 200);
  for (const one of made) assert.match(one, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w])[^\s\\"'<>]{20}$/);
});
