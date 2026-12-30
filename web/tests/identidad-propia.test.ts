import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { StoreDocs } from '../src/server/docs.ts';
import { ownerClaims, ownerToken, seedIdentity } from '../src/server/identity.ts';
import { listKeys, seedBootstrapKey } from '../src/server/keys.ts';
import { ownStore } from '../src/server/ownStore.ts';
import { World } from './fakes.ts';

let world: World;
beforeEach(() => {
  world = new World();
  world.ownDb();
  process.env.HELEN_OWNER_EMAIL = 'eneko@ejemplo.es';
});

const ownOnly = async () => {
  const store = ownStore();
  await store.load();
  return store;
};

test('Helen alone, no Recordatorios: door data loads degraded, hidden writes land in Turso', async () => {
  const store = await ownOnly();
  assert.equal((store as { degraded?: boolean }).degraded, true);
  assert.equal(store.accountId, 'eneko');
  const docs = new StoreDocs(store);
  await docs.update('devices', { devices: [] }, () => ({ devices: [{ id: 'k1' }] as any }));
  assert.deepEqual(world.own('devices'), { devices: [{ id: 'k1' }] });
  await store.write(() => ({ tasks: [{ id: 't1' } as any] }));
  assert.deepEqual(store.away, { waiting: 1 }, 'what he notes waits for his app');
});

test('bootstrap key seeds once into empty own database, never guest scope, never twice, and only the one the server names', async () => {
  const docs = new StoreDocs(await ownOnly());
  const now = new Date('2026-12-29T22:00:00Z');
  assert.equal(await seedBootstrapKey(docs, 'clave-muse-1', now), null);
  process.env.HELEN_FIRST_KEY = 'clave-muse-1';
  const seeded = await seedBootstrapKey(docs, 'clave-muse-1', now);
  assert.equal(seeded?.id, 'clave-muse-1');
  assert.equal(seeded?.seeded, true);
  assert.ok(seeded?.scopes?.includes('local:read'));
  assert.ok(!seeded?.scopes?.includes('finance:request'));
  assert.equal(await seedBootstrapKey(docs, 'otra-clave-2', now), null);
  assert.deepEqual(listKeys(docs).map((key) => key.id), ['clave-muse-1']);
});

test('owner identity seeds a hash, never the password, and only his', async () => {
  const store = await ownOnly();
  assert.equal(await seedIdentity(store, 'Eneko@Ejemplo.es', 'contrasena-larga'), true);
  assert.ok(!JSON.stringify(world.own('identity')).includes('contrasena-larga'));
  assert.equal(await seedIdentity(store, 'otro@ejemplo.es', 'otra'), false);
  assert.equal(await seedIdentity(store, 'eneko@ejemplo.es', 'contrasena-larga'), false, 'the same one is not written again');
  const doc = new StoreDocs(store).read<any>('identity', {});
  assert.equal(doc.email, 'eneko@ejemplo.es');
  assert.equal(doc.seededFrom, 'recordatorios');
});

test('owner token is Helen-issued and purpose-bound', () => {
  const token = ownerToken('eneko@ejemplo.es');
  const { at, ...who } = ownerClaims(token)!;
  assert.deepEqual(who, { email: 'eneko@ejemplo.es', id: 'eneko' });
  assert.ok(Math.abs(Date.now() - at!) < 60_000, 'it knows when it was given, to be renewed in time');
  assert.equal(ownerClaims('helen-owner.inventado'), null);
  process.env.HELEN_OWNER_EMAIL = 'otra-persona@ejemplo.es';
  assert.equal(ownerClaims(token), null, 'when Helen changes hands, the sessions of who had her end');
});
