import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { env } from '../src/server/env.ts';
import { OwnDb, SplitStore, isHidden, tursoClient } from '../src/server/ownStore.ts';
import { RemoteStore, resetCopies, type Raw } from '../src/server/recordatorios.ts';
import { token, World } from './fakes.ts';

let world: World;
beforeEach(() => {
  world = new World();
  world.ownDb();
});
const hers = () => new OwnDb(tursoClient(env.ownDb.url!, env.ownDb.token!), 'eneko');
const both = () => new SplitStore(new RemoteStore(token()), hers(), 'helen');

test('hidden documents are hers, tasks are not', () => {
  assert.equal(isHidden('user_preferences_helen_devices'), true);
  assert.equal(isHidden('lista-compra'), false);
});

test('door opens degraded when Recordatorios is down, hidden docs survive', async () => {
  world.down = true;
  await hers().putDocs([{ id: 'user_preferences_helen_devices', version: 3, helen: { devices: [] } } as Raw]);
  const store = both();
  const data = await store.load();
  assert.equal(store.degraded, true);
  assert.equal(data.lists.get('user_preferences_helen_devices')?.version, 3);
  await store.write(() => ({ lists: [{ id: 'user_preferences_helen_chat', helen: { turns: [] } } as Raw] }));
  assert.deepEqual(world.own('chat'), { turns: [] });
  await assert.rejects(store.write(() => ({ tasks: [{ id: 't1' } as Raw] })), /en espera/);
});

test('older version never undoes a newer hidden document; journal latest wins', async () => {
  const own = hers();
  await own.putDocs([{ id: 'user_preferences_helen_memory', version: 5, helen: { facts: ['nuevo'] } } as Raw]);
  await own.putDocs([{ id: 'user_preferences_helen_memory', version: 4, helen: { facts: ['viejo'] } } as Raw]);
  assert.deepEqual((await own.docs())[0]?.helen, { facts: ['nuevo'] });
  await own.journal.note([{ id: 'j1', kind: 'body', at: '2026-12-29T10:00:00Z', text: 'peso 116', data: {}, updatedAt: '2026-12-29T10:00:00Z' }]);
  await own.journal.note([{ id: 'j1', kind: 'body', at: '2026-12-29T10:00:00Z', text: 'peso viejo', data: {}, updatedAt: '2026-12-28T10:00:00Z' }]);
  assert.equal((await own.journal.search({ q: 'peso' }))[0]?.text, 'peso 116');
});

test('first load with Recordatorios alive migrates hidden docs by itself', async () => {
  world.list('user_preferences_helen_devices', '', { version: 7, helen: { devices: [{ id: 'k1' }] } });
  world.list('lista-compra', 'Compra', { version: 2 });
  await both().load();
  assert.deepEqual(world.own('devices'), { devices: [{ id: 'k1' }] });
  assert.deepEqual((await hers().docs()).map(({ id, version }) => [id, version]), [['user_preferences_helen_devices', 7]], 'his lists stay where they are');
  // And with Recordatorios down afterwards, the door still has her keys.
  world.down = true;
  resetCopies();
  const store = both();
  const data = await store.load();
  assert.equal(store.degraded, true);
  assert.equal(data.lists.get('user_preferences_helen_devices')?.version, 7);
});
