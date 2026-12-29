import assert from 'node:assert/strict';
import test from 'node:test';
import { StoreDocs } from '../src/server/docs.ts';
import { ownerClaims, ownerToken, seedIdentity } from '../src/server/identity.ts';
import { listKeys, seedBootstrapKey } from '../src/server/keys.ts';
import { OwnDb, SplitStore, type SqlClient } from '../src/server/ownStore.ts';

process.env.HELEN_SECRET = 'secreto-de-prueba';
process.env.TURSO_DATABASE_URL = 'https://helen-prueba.turso.io';
process.env.TURSO_AUTH_TOKEN = 'token-de-prueba';

function fakeSql(): SqlClient & { docs: Map<string, any> } {
  const docs = new Map<string, any>();
  return {
    docs,
    async execute(sql, args = []) {
      if (sql.startsWith('CREATE')) return [];
      if (sql.startsWith('SELECT id, version')) return [...docs.values()];
      if (sql.startsWith('INSERT INTO helen_docs')) {
        const [, id, version, updated, deleted, body] = args as any[];
        const old = docs.get(id);
        if (!old || Number(version) > Number(old.version)) docs.set(id, { id, version, updated_at: updated, deleted_at: deleted, body });
        return [];
      }
      if (sql.startsWith('INSERT INTO helen_journal')) return [];
      if (sql.startsWith('SELECT * FROM helen_journal')) return [];
      throw new Error(sql);
    },
  };
}

const ownOnly = async () => {
  const sql = fakeSql();
  const store = new SplitStore(null, new OwnDb(sql, 'eneko'));
  await store.load();
  return { sql, store };
};

test('Helen alone, no Recordatorios: door data loads degraded, hidden writes land in Turso', async () => {
  const { sql, store } = await ownOnly();
  assert.equal(store.degraded, true);
  assert.equal(store.accountId, 'eneko');
  const docs = new StoreDocs(store);
  await docs.update('devices', { devices: [] }, () => ({ devices: [{ id: 'k1' }] as any }));
  assert.equal(sql.docs.get('user_preferences_helen_devices')?.version, 1);
  await assert.rejects(store.write(() => ({ tasks: [{ id: 't1' } as any] })), /en espera/);
});

test('bootstrap key seeds once into empty own database, never guest scope, never twice', async () => {
  const { store } = await ownOnly();
  const docs = new StoreDocs(store);
  const now = new Date('2026-12-29T22:00:00Z');
  const seeded = await seedBootstrapKey(docs, 'clave-muse-1', now);
  assert.equal(seeded?.id, 'clave-muse-1');
  assert.equal(seeded?.seeded, true);
  assert.ok(seeded?.scopes?.includes('local:read'));
  assert.ok(!seeded?.scopes?.includes('finance:request'));
  assert.equal(await seedBootstrapKey(docs, 'otra-clave-2', now), null);
  assert.deepEqual(listKeys(docs).map((key) => key.id), ['clave-muse-1']);
});

test('owner identity seeds a hash, never the password, and never overwrites', async () => {
  const { sql, store } = await ownOnly();
  assert.equal(await seedIdentity(store, 'Eneko@Ejemplo.es', 'contrasena-larga', 'recordatorios'), true);
  const body = String(sql.docs.get('user_preferences_helen_identity')?.body ?? '');
  assert.ok(!body.includes('contrasena-larga'));
  assert.equal(await seedIdentity(store, 'otro@ejemplo.es', 'otra', 'entorno'), false);
  const doc = new StoreDocs(store).read<any>('identity', {});
  assert.equal(doc.email, 'eneko@ejemplo.es');
  assert.equal(doc.seededFrom, 'recordatorios');
});

test('owner token is Helen-issued and purpose-bound', () => {
  const token = ownerToken('eneko@ejemplo.es');
  assert.deepEqual(ownerClaims(token), { email: 'eneko@ejemplo.es', id: 'eneko' });
  assert.equal(ownerClaims('helen-owner.inventado'), null);
});
