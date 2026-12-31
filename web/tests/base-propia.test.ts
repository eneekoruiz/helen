import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { forgetKeys, readable, recover, sealAll } from '../src/server/cipher.ts';
import { docId, NO_CHAT, NO_PC, StoreDocs } from '../src/server/docs.ts';
import { env } from '../src/server/env.ts';
import { NO_FAILURES } from '../src/server/failures.ts';
import { listKeys } from '../src/server/keys.ts';
import { OwnDb, SplitStore, isHidden, tursoClient } from '../src/server/ownStore.ts';
import { RemoteStore, resetCopies, type Raw } from '../src/server/recordatorios.ts';
import { FACTORY } from '../src/server/settings.ts';
import type { DocName } from '../src/server/tool.ts';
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

/** Lo de antes, en Recordatorios. Lo de después, escrito a solas mientras no contestaba. */
const before = (name: DocName, helen: object, version = 40) => world.list(docId(name), '', { version, helen });
async function alone(write: (docs: StoreDocs) => Promise<unknown>): Promise<void> {
  world.down = true;
  const store = both();
  await store.load();
  await write(new StoreDocs(store));
  world.down = false;
  resetCopies();
}
const back = async () => {
  const store = both();
  await store.load();
  return new StoreDocs(store);
};
const at = '2026-12-20T10:00:00.000Z';

test('cuando Recordatorios vuelve se junta lo de antes con lo escrito a solas, tenga quien tenga la versión más alta', async () => {
  const turn = (id: string) => ({ id, role: 'user', text: id, at });
  const manana = { ...FACTORY.automations[0]!, at: '07:15', on: false };
  before('chat', { turns: [turn('antes')], summary: 'Lo hablado en verano.', usage: { day: '2026-12-29', tokens: 900 } }, 400);
  before('memory', { facts: [{ id: 'f1', text: 'Es alérgico a las nueces', at }] }, 2);
  before('settings', { ...FACTORY, automations: [manana], policy: { ...FACTORY.policy, reserve: 55 }, look: { animal: 'pulpo' } });
  before('failures', { list: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }], next: 3 });
  before('switches', { off: ['tareas', 'crucigramas'], on: [] });
  before('contacts', { contacts: [{ id: 'c1', name: 'Ane' }] });
  before('pc', { devices: { torre: { at, name: 'La grande', report: { v: 1 } } }, jobs: [], left: ['torre', 'viejo'] });
  before('cuerpo', { water: [{ day: '2026-12-28', ml: 800 }, { day: '2026-12-29', ml: 1500 }] });
  await alone(async (docs) => {
    await docs.update('chat', NO_CHAT, (doc) => ({ ...doc, turns: [turn('después')] as never, summary: 'Lo de estos días.' }));
    for (let i = 0; i < 5; i += 1) await docs.update('memory', { facts: [] }, () => ({ facts: [{ id: 'f2', text: `Apunte ${i}` }] as never }));
    // Lo que escribe el latido: solo cuándo corrió, con el resto de fábrica.
    await docs.update('settings', FACTORY, (doc) => ({ ...doc, automations: doc.automations.map((one) => (one.id === 'manana' ? { ...one, lastAt: '2026-12-30T07:30:00.000Z' } : one)) }));
    await docs.update('failures', NO_FAILURES, () => ({ list: [{ id: 'z', n: 1 }] as never, next: 2 }));
    await docs.update<any>('switches', {}, () => ({ off: ['podcast_tema'], on: ['tareas'] }));
    await docs.update('pc', NO_PC, () => ({ devices: { torre: { at: '2026-12-30T10:00:00.000Z', report: { v: 2 } } }, jobs: [] }) as never);
    await docs.update<any>('cuerpo', {}, () => ({ water: [{ day: '2026-12-29', ml: 250 }] }));
  });
  const pushed = world.calls.length;
  const docs = await back();
  const chat = docs.read('chat', NO_CHAT);
  assert.deepEqual(chat.turns.map(({ id }) => id), ['antes', 'después']);
  assert.equal(chat.summary, 'Lo hablado en verano.\nLo de estos días.');
  assert.equal(chat.usage.tokens, 900);
  assert.deepEqual(docs.read<any>('memory', {}).facts.map(({ id }: any) => id), ['f1', 'f2']);
  const settings = docs.read('settings', FACTORY);
  assert.deepEqual(settings.automations.find(({ id }) => id === 'manana'), { ...manana, lastAt: '2026-12-30T07:30:00.000Z' }, 'su hora manda sobre la de fábrica');
  assert.equal(settings.policy.reserve, 55);
  assert.deepEqual(settings.look, { animal: 'pulpo' });
  assert.deepEqual(docs.read('failures', NO_FAILURES).list.map(({ id, n }) => [id, n]), [['a', 1], ['b', 2], ['z', 3]]);
  assert.equal(docs.read('failures', NO_FAILURES).next, 4);
  assert.deepEqual(docs.read<any>('switches', {}), { off: ['crucigramas', 'podcast_tema'], on: ['tareas'] });
  assert.equal(docs.read<any>('contacts', {}).contacts.length, 1, 'lo que solo estaba allí también llega');
  assert.deepEqual(docs.read<any>('pc', {}).left, ['viejo'], 'el que ha vuelto a hablar sigue conectado');
  assert.deepEqual(docs.read<any>('pc', {}).devices.torre, { at: '2026-12-30T10:00:00.000Z', report: { v: 2 }, name: 'La grande' });
  assert.deepEqual(docs.read<any>('cuerpo', {}).water, [{ day: '2026-12-28', ml: 800 }, { day: '2026-12-29', ml: 1750 }]);
  assert.ok(!world.calls.slice(pushed).some((one) => one.includes('push')), 'en Recordatorios no se toca nada');

  // Ya está leído: lo que él quite después no vuelve, y no se escribe otra vez.
  await docs.update<any>('memory', {}, () => ({ facts: [] }));
  resetCopies();
  const versions = async () => (await hers().docs()).map(({ id, version }) => [id, version]);
  const were = await versions();
  assert.deepEqual((await back()).read<any>('memory', {}).facts, []);
  assert.deepEqual(await versions(), were);
});

test('lo copiado antes de este arreglo ya estaba leído: lo que él quitó no vuelve', async () => {
  before('memory', { facts: [{ id: 'f1', text: 'Lo quitó ayer', at }] }, 7);
  await hers().putDocs([{ id: docId('memory'), version: 9, isShared: false, helen: { facts: [] } } as Raw]);
  assert.deepEqual((await back()).read<any>('memory', {}).facts, []);
});

test('la clave sembrada solo era una suplente: puede lo que podía la suya, y si él la quitó no vuelve', async () => {
  const key = { name: 'Muse', kind: 'agent', createdAt: at, expiresAt: '2027-03-01T00:00:00.000Z' };
  before('devices', { devices: [{ ...key, id: 'suya', scopes: ['ask', 'reminders:read'] }, { ...key, id: 'otra', scopes: ['ask'] }] }, 90);
  await alone((docs) =>
    docs.update<any>('devices', { devices: [] }, () => ({
      devices: [
        { ...key, id: 'suya', seeded: true, scopes: ['ask', 'reminders:read', 'tools:write'], lastUsedAt: '2026-12-30T09:00:00.000Z' },
        { ...key, id: 'renovada', renewedFrom: 'suya', scopes: ['ask', 'tools:write'] },
        { ...key, id: 'quitada', seeded: true, scopes: ['ask'] },
        { ...key, id: 'hija', renewedFrom: 'quitada', scopes: ['ask'] },
        { id: 'siri', name: 'Siri', kind: 'device', createdAt: at },
      ],
    })),
  );
  const keys = listKeys(await back());
  assert.deepEqual(keys.map(({ id, scopes }) => [id, scopes]), [['suya', ['ask', 'reminders:read']], ['otra', ['ask']], ['renovada', ['ask']], ['siri', undefined]]);
  assert.equal(keys[0]!.seeded, undefined);
  assert.equal(keys[0]!.lastUsedAt, '2026-12-30T09:00:00.000Z');
});

test('si lo de antes estaba cifrado, se junta abierto y se guarda cifrado; sin su llave espera a que ponga el código', async () => {
  const remote = new RemoteStore(token());
  await remote.load();
  await new StoreDocs(remote).update<any>('memory', {}, () => ({ facts: [{ id: 'f1', text: 'Secreto de antes', at }] }));
  const code = await sealAll(remote, new Date());
  await alone((docs) => docs.update<any>('memory', {}, () => ({ facts: [{ id: 'f2', text: 'Secreto de después', at }] })));
  const facts = (docs: StoreDocs) => docs.read<any>('memory', { facts: [] }).facts.map(({ id }: any) => id);

  // Un servidor que ha perdido el secreto: no se lee, y tampoco se pierde.
  const secret = process.env.HELEN_SECRET;
  process.env.HELEN_SECRET = 'otro-secreto-distinto-y-largo-de-verdad';
  forgetKeys();
  const store = both();
  await store.load();
  assert.equal(readable(store), false);
  assert.deepEqual(world.own('memory'), { facts: [{ id: 'f2', text: 'Secreto de después', at }] });
  assert.equal(await recover(store, code), true);
  resetCopies();
  assert.deepEqual(facts(await back()), ['f1', 'f2']);
  assert.equal(typeof world.own('memory')!.sealed, 'string');
  process.env.HELEN_SECRET = secret;
  forgetKeys();
});

test('dos servidores que lo juntan a la vez dejan lo mismo', async () => {
  before('memory', { facts: [{ id: 'f1', text: 'antes', at }] });
  await alone((docs) => docs.update<any>('memory', {}, () => ({ facts: [{ id: 'f2', text: 'después', at }] })));
  const two = await Promise.all([back(), back()]);
  for (const docs of two) assert.deepEqual(docs.read<any>('memory', {}).facts.map(({ id }: any) => id), ['f1', 'f2']);
  assert.deepEqual((await hers().docs()).map(({ version }) => version), [41]);
});

test('una adopción construida antes no pisa lo guardado entretanto, aunque su versión cuente más alto', async () => {
  const own = hers();
  // Lo recién guardado (conectar Philips) mientras otro servidor juntaba lo viejo.
  await own.putDocs([{ id: docId('philips'), version: 6, helen: { sealed: 'cuenta', email: 'eneko@example.com', devices: ['Dormitorio'] } } as Raw]);
  const winners = await own.putDocs(
    [{ id: docId('philips'), version: 401, helen: { pendingSealed: 'viejo' } } as Raw],
    new Map([[docId('philips'), 5]]),
  );
  assert.equal(winners.length, 1, 'vuelve lo que hay, no se pisa');
  assert.deepEqual(world.own('philips'), { sealed: 'cuenta', email: 'eneko@example.com', devices: ['Dormitorio'] });
});
