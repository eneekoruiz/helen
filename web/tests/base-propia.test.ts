import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { forgetKeys, readable, recover, sealAll } from '../src/server/cipher.ts';
import { docId, NO_CHAT, NO_PC, StoreDocs } from '../src/server/docs.ts';
import { searchEntries } from '../src/server/demo.ts';
import { env } from '../src/server/env.ts';
import { NO_FAILURES } from '../src/server/failures.ts';
import { listKeys } from '../src/server/keys.ts';
import { INBOX } from '../src/server/lists.ts';
import { OwnDb, SplitStore, isHidden, tursoClient } from '../src/server/ownStore.ts';
import { RemoteStore, resetCopies, type Journal, type JournalEntry, type Raw } from '../src/server/recordatorios.ts';
import { FACTORY } from '../src/server/settings.ts';
import { StoreTasks } from '../src/server/tasks.ts';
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
  assert.deepEqual(store.away, { waiting: 0 });
  await store.write(() => ({ tasks: [{ id: 't1', title: 'Pan' } as Raw] }));
  assert.deepEqual([store.away, store.data.tasks.get('t1')?.title], [{ waiting: 1 }, 'Pan'], 'lo que apunta se ve y espera');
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
  assert.deepEqual((await hers().docs()).map(({ id, version }) => [id, version]).slice(0, -1), [['user_preferences_helen_devices', 7]], 'his lists stay where they are; the other one is who he is');
  // And with Recordatorios down afterwards, the door still has her keys.
  world.down = true;
  resetCopies();
  const store = both();
  const data = await store.load();
  assert.equal(store.degraded, true);
  assert.equal(data.lists.get('user_preferences_helen_devices')?.version, 7);
});

test('varias cosas a la vez se guardan todas o ninguna, y si su base falla lo dice sin enseñar nada', async () => {
  const sql = tursoClient(env.ownDb.url!, env.ownDb.token!);
  await hers().putDocs([{ id: 'a', version: 1 } as Raw]);
  const put = (id: string): [string, string[]] => ['INSERT INTO helen_docs (account_id, id, version, updated_at, body) VALUES (?, ?, 1, ?, ?)', ['eneko', id, '2026-12-30', '{}']];
  await assert.rejects(sql.run([put('b'), put('a')]), /UNIQUE/);
  assert.deepEqual((await hers().docs()).map(({ id }) => id), ['a'], 'la que sí cabía tampoco se queda a medias');
  await sql.run([put('b'), put('c')]);
  assert.equal((await hers().docs()).length, 3);
  const before = world.calls.length;
  await hers().putDocs(['x', 'y', 'z'].map((id) => ({ id, version: 1 }) as Raw));
  assert.equal(world.calls.length - before, 1, 'un solo viaje');
  const error = await new OwnDb(tursoClient('https://otra.turso.io', 'token-malo'), 'eneko').docs().catch((one: unknown) => one);
  assert.match(String(error), /no contesta ahora mismo/);
  await assert.rejects(tursoClient('http://helen-prueba.turso.io', 'token-de-turso').run([['SELECT 1']]), /libsql:/, 'la llave no viaja en abierto');
});

const entry = (id: string, kind: string, day: string, text: string, extra: object = {}): JournalEntry => ({ id, kind, at: `${day}T11:00:00.000Z`, text, data: {}, updatedAt: `${day}T12:00:00.000Z`, ...extra });

test('su diario está entero en su base: con Recordatorios caído no falta nada, y al volver cada uno recibe lo del otro', async () => {
  world.journal = [entry('b1', 'body', '2026-10-02', 'Peso 77 kg'), entry('m1', 'mood', '2026-10-03', 'Ánimo: Bien'), entry('t1', 'talk', '2026-10-04', 'Me voy a Lisboa en abril')];
  const ids = async (journal: Journal) => (await journal.search({})).map(({ id }) => id);
  const first = both();
  await first.load();
  assert.deepEqual(await ids(first.journal), ['t1', 'm1', 'b1'], 'lo de siempre ya está aquí');
  assert.equal(await first.journal.note([entry('b2', 'body', '2026-12-20', 'Peso 74 kg'), entry('t2', 'talk', '2026-12-21', 'Hola')]), 2);
  assert.deepEqual(world.journal.map(({ id }) => id), ['b1', 'm1', 't1', 'b2'], 'su app enseña el peso; la conversación es solo de Helen');

  world.down = true;
  resetCopies();
  const alone = both();
  await alone.load();
  await alone.journal.note([entry('b3', 'body', '2026-12-29', 'Peso 73 kg'), { ...entry('b1', 'body', '2026-10-02', '', { deleted: true }), updatedAt: '2026-12-29T12:00:00.000Z' }]);
  assert.deepEqual(await ids(alone.journal), ['b3', 't2', 'b2', 't1', 'm1']);

  world.down = false;
  resetCopies();
  world.journal = [...world.journal, entry('b4', 'body', '2026-12-30', 'Peso 72 kg, desde la app'), entry('m1', 'mood', '2026-10-03', 'Ánimo: Regular')].filter((one) => one.id !== 'm1' || one.text.includes('Regular'));
  world.journal = world.journal.map((one) => (one.id === 'm1' ? { ...one, updatedAt: '2026-12-30T08:00:00.000Z' } : one));
  const later = both();
  await later.load();
  assert.deepEqual(await ids(later.journal), ['b4', 'b3', 't2', 'b2', 't1', 'm1']);
  assert.equal((await later.journal.search({ kind: 'mood' }))[0]!.text, 'Ánimo: Regular', 'lo que cambia en la app también');
  await later.settle();
  assert.deepEqual(world.journal.filter(({ deleted }) => !deleted).map(({ id }) => id).sort(), ['b2', 'b3', 'b4', 'm1', 't1']);
  const before = world.calls.filter((one) => one === 'POST /api/journal').length;
  await later.settle();
  assert.equal(world.calls.filter((one) => one === 'POST /api/journal').length, before, 'lo que ya tiene no se le manda otra vez');
});

test('una entrada que Recordatorios no admite no deja a las demás esperando para siempre', async () => {
  const store = both();
  await store.load();
  assert.equal(await store.journal.note([entry('b1', 'body', '2026-12-01', 'uno'), entry('b2', 'body', '2026-12-02', 'dos', { data: { notes: 'x'.repeat(9000) } }), entry('b3', 'body', '2026-12-03', 'tres')]), 3);
  assert.deepEqual(world.journal!.map(({ id }) => id).sort(), ['b1', 'b3']);
  assert.equal((await hers().waiting()).length, 0);
  assert.equal((await store.journal.search({})).length, 3, 'aquí están las tres');
});

test('su diario se busca aquí igual que en Recordatorios: sin tildes, por días, por tipo y lo último primero', async () => {
  const words = ['Café con Ane', 'CAFÉ solo', 'cafe', 'Dentista el martes', 'peso 74,5 kg', 'peso 74.5 kg', '100 % seguro', 'niño', 'otra_cosa', 'Txakurra eta katua'];
  const entries = Array.from({ length: 1300 }, (_, i) => entry(`e${i}`, ['talk', 'body', 'mood'][i % 3]!, new Date(Date.UTC(2023, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), `${words[i % words.length]} ${i}`, i % 50 ? {} : { deleted: true }));
  const { journal } = hers();
  assert.equal(await journal.note(entries), 1300);
  for (const query of [
    {}, { limit: 2000 }, { q: 'cafe', limit: 700 }, { q: 'CAFÉ ane' }, { q: '74,5' }, { q: '%' }, { q: '100 %' }, { q: 'nino' }, { q: 'otra_cosa' }, { q: 'no está' }, { q: 'dentista 73', limit: 5 },
    { kind: 'body,mood', limit: 30 }, { kind: 'talk', from: new Date('2024-02-01T00:00:00Z'), to: new Date('2024-03-01T00:00:00Z') }, { q: 'katua', from: new Date('2026-01-01T00:00:00Z') },
  ])
    assert.deepEqual((await journal.search(query)).map(({ id }) => id), searchEntries(entries, query).map(({ id }) => id), JSON.stringify(query));
});

/** Alguien la abre, hace algo con sus tareas y se va. */
async function visit<T>(job: (tasks: StoreTasks, store: SplitStore) => Promise<T> | T, { fresh = true, store = both() } = {}): Promise<T> {
  if (fresh) resetCopies();
  await store.load();
  return job(new StoreTasks(store, new Date(), 'Europe/Madrid'), store);
}

test('con Recordatorios caído ve sus últimas tareas y las cambia; al volver llega cada cambio, sin pisar lo que hizo en la app', async () => {
  const uni = world.add('Entregar la práctica', { categoryId: 'uni', priority: 'none', description: 'Con portada', completionHistory: [] });
  const gym = world.add('Correr', { cycle_id: 'cycle_day', completionHistory: [1000] });
  const gone = world.add('Llamar a Ane');
  const same = world.add('Comprar pilas');
  world.add('Tirada hace un mes', { deleted_at: '2026-11-01T00:00:00.000Z' });
  world.list('uni', 'Uni');
  await visit((_, store) => store.settle());

  world.down = true;
  const calls = () => world.calls.filter((one) => one !== 'TURSO').length;
  const asked = calls();
  await visit(async (tasks, store) => {
    assert.deepEqual(tasks.all().map(({ title, list }) => [title, list]), [['Entregar la práctica', 'Uni'], ['Correr', INBOX.name], ['Llamar a Ane', INBOX.name], ['Comprar pilas', INBOX.name]]);
    assert.ok(store.degraded && store.away!.seen && store.away!.waiting === 0);
    await tasks.change(uni, { priority: 'high' });
    await tasks.setDone([gym], true);
    await tasks.change(gone, { title: 'Llamar a Ane por la tarde' });
    await tasks.add([{ title: 'Pagar el seguro' }]);
  });
  assert.equal(calls() - asked, 1, 'a quien no contesta se le pregunta una vez, no con cada mensaje');
  await visit(async (tasks, store) => {
    assert.equal(calls() - asked, 1, 'el siguiente tampoco lo espera');
    assert.equal(store.away!.waiting, 4);
    assert.deepEqual(tasks.all().map(({ title, priority, done }) => [title, priority, done]).at(0), ['Entregar la práctica', 'high', false], 'otro mensaje ve lo que cambió en el anterior');
    const [fresh] = tasks.all().filter(({ title }) => title === 'Pagar el seguro');
    await tasks.setDone([fresh!.id], true);
    await tasks.remove([same]);
  }, { fresh: false });

  // Mientras, en la app del móvil cambia las mismas tareas.
  world.down = false;
  Object.assign(world.tasks.get(uni)!, { description: 'Con portada e índice', version: 9 });
  Object.assign(world.tasks.get(gym)!, { completionHistory: [1000, 2000], version: 9 });
  Object.assign(world.tasks.get(gone)!, { deleted_at: '2026-12-30T00:00:00.000Z', version: 9 });
  await visit(async (tasks, store) => {
    assert.deepEqual([store.degraded, store.away], [false, null]);
    assert.deepEqual(tasks.all().map(({ title }) => title).sort(), ['Correr', 'Entregar la práctica', 'Pagar el seguro']);
  });
  const now = world.tasks.get(uni)!;
  assert.deepEqual([now.priority, now.description], ['high', 'Con portada e índice'], 'cada uno cambió una cosa y valen las dos');
  const runs: number[] = world.tasks.get(gym)!.completionHistory;
  assert.deepEqual([runs.slice(0, 2), runs.length], [[1000, 2000], 3], 'cuentan las veces de los dos sitios');
  assert.ok(world.tasks.get(gone)!.deleted_at, 'lo que tiró allí no vuelve');
  assert.ok(world.tasks.get(same)!.deleted_at, 'lo que tiró aquí se va');
  assert.equal(world.titled('Pagar el seguro')?.status, 'completed');
  const pushes = () => world.calls.filter((one) => one.includes('/push')).length;
  const pushed = pushes();
  await visit(() => undefined);
  assert.equal(pushes(), pushed, 'una vez y ya está');
});

test('si no llega a entrar, espera; y dos servidores que lo mandan a la vez no lo apuntan dos veces', async () => {
  world.down = true;
  await visit((tasks) => tasks.add([{ title: 'Pagar el seguro' }]));
  world.down = false;
  world.meanwhile = () => {
    throw new Error('se corta a medias');
  };
  await visit((tasks, store) => assert.deepEqual([store.degraded, tasks.all().length], [false, 0]));
  world.meanwhile = undefined;
  resetCopies();
  await Promise.all([both().load(), both().load()]);
  assert.deepEqual([...world.tasks.values()].map(({ title }) => title), ['Pagar el seguro']);
  await visit((tasks) => assert.equal(tasks.all().length, 1));
});

test('si Recordatorios deja de contestar mientras apunta algo, no se pierde ni se repite', async () => {
  const press = world.add('Press banca', { categoryId: 'gym', targetCount: 3, weightLogs: [], completionHistory: [] });
  await visit(async (tasks, store) => {
    await tasks.add([{ title: 'Pagar el seguro' }]);
    world.down = true;
    await tasks.add([{ title: 'Llamar a Ane' }]);
    await store.mcp('log_workout', { date: '2026-12-30T10:00:00.000Z', entries: [{ exercise: 'Press banca', taskId: press, sets: [{ weightKg: 60, reps: 8 }] }] });
    assert.deepEqual([store.away!.waiting, tasks.all().map(({ title }) => title).sort()], [2, ['Llamar a Ane', 'Pagar el seguro', 'Press banca']]);
  });
  world.down = false;
  // It did get there, but the answer was lost.
  const { is } = world.own('meantime').waiting.find((one: any) => one.is.title === 'Llamar a Ane');
  world.tasks.set(is.id, { ...is });
  await visit((tasks) => assert.equal(tasks.all().length, 3));
  assert.equal(world.tasks.get(press)!.weightLogs.length, 1);
});

test('lo que cambia mientras se entrega lo de antes no se da por entregado', async () => {
  world.down = true;
  await visit((tasks) => tasks.add([{ title: 'Primera' }]));
  resetCopies();
  const other = both();
  await other.load();
  world.down = false;
  resetCopies();
  // Another server still thinks that it is down, and he tells it something at that very moment.
  world.meanwhile = () => {
    world.meanwhile = undefined;
    return new StoreTasks(other, new Date(), 'Europe/Madrid').add([{ title: 'Segunda' }]);
  };
  await both().load();
  await visit((tasks) => assert.deepEqual(tasks.all().map(({ title }) => title).sort(), ['Primera', 'Segunda']));
});

test('dos canales que cambian tareas a la vez con Recordatorios caído no se pisan', async () => {
  world.add('Correr');
  await visit((_, store) => store.settle());
  world.down = true;
  resetCopies();
  const [a, b] = [both(), both()];
  await Promise.all([a.load(), b.load()]);
  await visit((tasks) => tasks.add([{ title: 'Desde el móvil' }]), { fresh: false, store: a });
  await new StoreTasks(b, new Date(), 'Europe/Madrid').add([{ title: 'Desde Alexa' }]);
  await visit((tasks) => assert.deepEqual(tasks.all().map(({ title }) => title), ['Correr', 'Desde el móvil', 'Desde Alexa']));
});

test('la copia de sus tareas va cifrada si lo demás lo está, y sin su llave no se ve pero tampoco cierra la puerta', async () => {
  world.add('Cita con la psicóloga');
  await visit(async (_, store) => {
    await store.settle();
    await sealAll(store, new Date());
    await store.settle();
  });
  assert.ok(!JSON.stringify(world.turso!.prepare('SELECT body FROM helen_docs').all()).includes('text'), 'ninguna copia queda abierta');
  world.down = true;
  await visit((tasks) => assert.deepEqual(tasks.all().map(({ title }) => title), ['Cita con la psicóloga']));
  process.env.HELEN_SECRET = 'otro-secreto';
  forgetKeys();
  await visit((tasks, store) => assert.deepEqual([store.degraded, tasks.all().length], [true, 0]));
});

test('una vez que ha entrado con su cuenta, Helen ve sus tareas aunque nadie traiga la sesión; si se cierra allí, deja de usarla', async () => {
  world.add('Correr');
  await both().load();
  assert.ok(!JSON.stringify(world.turso!.prepare('SELECT body FROM helen_docs').all()).includes(token()), 'su sesión no queda escrita tal cual');
  const alone = () => visit((tasks, store) => [store.degraded, tasks.all().length], { store: new SplitStore(null, hers(), 'helen') });
  assert.deepEqual(await alone(), [false, 1], 'su propia sesión, Telegram, Alexa o una clave de agente');
  world.refuse = 1;
  assert.deepEqual(await alone(), [true, 0]);
  const pulls = () => world.calls.filter((one) => one.includes('/pull')).length;
  const asked = pulls();
  assert.deepEqual(await alone(), [true, 0]);
  assert.equal(pulls(), asked, 'la que ya no vale no se prueba otra vez');
  await both().load();
  assert.deepEqual(await alone(), [false, 1], 'vuelve a entrar y vuelve a verlas');
});

test('lo del gimnasio también se apunta con Recordatorios caído', async () => {
  const press = world.add('Press banca', { categoryId: 'gym', targetCount: 2, weightLogs: [], completionHistory: [] });
  await visit((_, store) => store.settle());
  world.down = true;
  const date = '2026-12-30T10:00:00.000Z';
  await visit(async (_, store) => {
    const done = await store.mcp('log_workout', { date, entries: [{ exercise: 'Press banca', taskId: press, sets: [{ weightKg: 60, reps: 8 }, { weightKg: 60, reps: 7 }] }] });
    assert.equal(done.logged[0].matched, 'Press banca');
    await assert.rejects(store.mcp('manage_app_mode', { action: 'set', mode: 'vacaciones' }), /no responde ahora mismo/);
  });
  world.down = false;
  await visit(() => undefined);
  assert.equal(world.tasks.get(press)!.weightLogs.length, 2);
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
  assert.deepEqual((await hers().docs()).filter(({ id }) => id === docId('memory')).map(({ version }) => version), [41]);
});
