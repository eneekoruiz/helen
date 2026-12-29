import assert from 'node:assert/strict';
import test from 'node:test';
import { OwnDb, SplitStore, isHidden, type SqlClient } from '../src/server/ownStore.ts';
import { emptySnapshot, type Raw } from '../src/server/recordatorios.ts';

/** In-memory stand-in for Turso: only the statements OwnDb sends. */
function fakeSql(): SqlClient & { docs: Map<string, any>; journal: Map<string, any> } {
  const docs = new Map<string, any>();
  const journal = new Map<string, any>();
  return {
    docs, journal,
    async execute(sql, args = []) {
      if (sql.startsWith('CREATE')) return [];
      if (sql.startsWith('SELECT id, version')) return [...docs.values()];
      if (sql.startsWith('INSERT INTO helen_docs')) {
        const [account, id, version, updated, deleted, body] = args as any[];
        const old = docs.get(id);
        if (!old || Number(version) > Number(old.version)) docs.set(id, { id, version, updated_at: updated, deleted_at: deleted, body });
        return [];
      }
      if (sql.startsWith('INSERT INTO helen_journal')) {
        const [account, id, kind, at, text, data, updatedAt, deleted] = args as any[];
        const old = journal.get(id);
        if (!old || String(updatedAt) > String(old.updated_at)) journal.set(id, { id, kind, at, text, data, updated_at: updatedAt, deleted });
        return [];
      }
      if (sql.startsWith('SELECT * FROM helen_journal')) return [...journal.values()].filter((r) => !r.deleted);
      throw new Error(sql);
    },
  };
}

const remoteDown = {
  accountId: 'eneko', demo: false, heard: {},
  data: emptySnapshot(),
  load: async () => { throw new Error('503'); },
  write: async () => { throw new Error('503'); },
  mcp: async () => { throw new Error('503'); },
  push: async () => false,
  journal: { note: async () => 0, search: async () => [] },
  rest: async () => undefined,
} as any;

test('hidden documents are hers, tasks are not', () => {
  assert.equal(isHidden('user_preferences_helen_devices'), true);
  assert.equal(isHidden('lista-compra'), false);
});

test('door opens degraded when Recordatorios is down, hidden docs survive', async () => {
  const sql = fakeSql();
  const own = new OwnDb(sql, 'eneko');
  await own.putDocs([{ id: 'user_preferences_helen_devices', version: 3, helen: { devices: [] } } as Raw]);
  const store = new SplitStore(remoteDown, own);
  const data = await store.load();
  assert.equal(store.degraded, true);
  assert.equal(data.lists.get('user_preferences_helen_devices')?.version, 3);
  await store.write(() => ({ lists: [{ id: 'user_preferences_helen_chat', helen: { turns: [] } } as Raw] }));
  assert.equal(sql.docs.get('user_preferences_helen_chat')?.version, 1);
  await assert.rejects(store.write(() => ({ tasks: [{ id: 't1' } as Raw] })), /en espera/);
});

test('older version never undoes a newer hidden document; journal latest wins', async () => {
  const own = new OwnDb(fakeSql(), 'eneko');
  await own.putDocs([{ id: 'user_preferences_helen_memory', version: 5, helen: { facts: ['nuevo'] } } as Raw]);
  await own.putDocs([{ id: 'user_preferences_helen_memory', version: 4, helen: { facts: ['viejo'] } } as Raw]);
  assert.deepEqual((await own.docs())[0]?.helen, { facts: ['nuevo'] });
  await own.journal.note([{ id: 'j1', kind: 'body', at: '2026-12-29T10:00:00Z', text: 'peso 116', data: {}, updatedAt: '2026-12-29T10:00:00Z' }]);
  await own.journal.note([{ id: 'j1', kind: 'body', at: '2026-12-29T10:00:00Z', text: 'peso viejo', data: {}, updatedAt: '2026-12-28T10:00:00Z' }]);
  assert.equal((await own.journal.search({ q: 'peso' }))[0]?.text, 'peso 116');
});

test('first load with Recordatorios alive migrates hidden docs by itself', async () => {
  const sql = fakeSql();
  const own = new OwnDb(sql, 'eneko');
  const snapshot = emptySnapshot();
  snapshot.lists.set('user_preferences_helen_devices', { id: 'user_preferences_helen_devices', version: 7, helen: { devices: [{ id: 'k1' }] } } as Raw);
  snapshot.lists.set('lista-compra', { id: 'lista-compra', version: 2 } as Raw);
  const remoteUp = { ...remoteDown, data: snapshot, load: async () => snapshot } as any;
  const store = new SplitStore(remoteUp, own);
  await store.load();
  assert.equal(sql.docs.get('user_preferences_helen_devices')?.version, 7);
  assert.equal(sql.docs.has('lista-compra'), false);
  // And with Recordatorios down afterwards, the door still has her keys.
  const degraded = new SplitStore(remoteDown, own);
  const data = await degraded.load();
  assert.equal(degraded.degraded, true);
  assert.equal(data.lists.get('user_preferences_helen_devices')?.version, 7);
});
