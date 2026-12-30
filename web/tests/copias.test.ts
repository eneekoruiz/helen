import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupBeat, EXCLUDED, EXPORT_DOCS, exportAll, makeBackup, readBackups, restoreBackup } from '../src/server/backup.ts';
import { forgetKeys, sealAll } from '../src/server/cipher.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId, NO_CONTACTS, NO_MEMORY } from '../src/server/docs.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { buildStatus } from '../src/server/status.ts';
import type { DocName } from '../src/server/tool.ts';
import { NOW, token, World } from './fakes.ts';

/** A new document does not compile until it is in one of the two lists. */
type Forgotten = Exclude<DocName, (typeof EXPORT_DOCS)[number] | (typeof EXCLUDED)[number]['name']>;

async function open(now = NOW): Promise<Context> {
  resetCopies();
  forgetKeys();
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid' });
}

test('the export brings his documents decrypted and no credential of any kind', async () => {
  const w = new World();
  w.list('casa', 'Casa');
  w.add('Regar las plantas', { categoryId: 'casa' });
  w.sections.set('s1', { id: 's1', list_id: 'casa', name: 'Salón', version: 1 });
  w.preferences = { timeZone: 'Europe/Madrid', apiToken: 'token-secreto', nested: { password: 'clave-secreta', theme: 'dark' } };
  w.journal = [{ id: 'j1', kind: 'body', at: NOW.toISOString(), text: '80 kg', data: {}, updatedAt: NOW.toISOString() }];
  for (const [name, doc] of [
    ['memory', { facts: [{ id: 'f1', text: 'Es alérgico a las nueces', at: NOW.toISOString() }] }],
    ['access', { sessions: [{ id: 'sesion-secreta' }] }],
    ['google', { refresh: 'refresh-secreto' }],
    ['vault', { key: 'llave-secreta' }],
    ['devices', { keys: ['aparato-secreto'] }],
    ['backup', { list: [{ id: 'vieja', at: NOW.toISOString(), bytes: 1, why: 'auto', data: 'copia-secreta' }] }],
  ] as const)
    w.list(docId(name), '', { helen: doc });
  w.list('user_preferences_otra', '', { helen: { algo: 'oculto' } });

  const ctx = await open();
  await sealAll(ctx.store, NOW);
  const keys = w.doc('keys');
  assert.equal(typeof w.doc('memory').sealed, 'string', 'locked at rest');

  const file = await exportAll(await open());
  assert.equal(file.format, 'helen-export');
  assert.equal((file.documents.memory as any).facts[0].text, 'Es alérgico a las nueces', 'decrypted in the export');
  for (const name of ['access', 'google', 'vault', 'devices', 'backup', 'identity', 'meross'] as const) assert.equal(file.documents[name], undefined, name);
  const forgotten: [Forgotten] extends [never] ? true : Forgotten = true;
  assert.ok(forgotten, 'each one is exported or said to be out');
  assert.deepEqual(file.recordatorios.lists.map(({ id }) => id), ['casa'], 'no hidden rows');
  assert.deepEqual(file.recordatorios.tasks.map(({ title }) => title), ['Regar las plantas']);
  assert.deepEqual(file.recordatorios.sections.map(({ id }) => id), ['s1']);
  assert.deepEqual(file.recordatorios.preferences, { timeZone: 'Europe/Madrid', nested: { theme: 'dark' } });
  assert.equal(file.journal.length, 1);
  assert.ok(file.excluded.some(({ name, why }) => name === 'google' && why.length > 10), 'the manifest says what is out and why');
  const text = JSON.stringify(file);
  for (const secret of ['sesion-secreta', 'refresh-secreto', 'llave-secreta', 'aparato-secreto', 'copia-secreta', keys.server, keys.recovery, 'token-secreto', 'clave-secreta'])
    assert.ok(!text.includes(secret), secret);
});

test('the daily copy is made only when it is due, and only three are kept', async () => {
  const w = new World();
  w.add('Algo');
  const ctx = await open();
  assert.equal(await backupBeat(ctx), true, 'none yet');
  assert.equal(await backupBeat(ctx), false, 'just made');
  assert.equal(readBackups(ctx.docs).length, 1);
  assert.equal(readBackups(ctx.docs)[0]!.why, 'auto');
  assert.ok(!('data' in readBackups(ctx.docs)[0]!), 'the list never carries what a copy holds');

  const tomorrow = await open(new Date(NOW.getTime() + 25 * 3_600_000));
  assert.equal(await backupBeat(tomorrow), true, 'a day old');
  for (let i = 0; i < 3; i += 1) await makeBackup(tomorrow, 'manual');
  const kept = readBackups(tomorrow.docs);
  assert.equal(kept.length, 3, 'the oldest goes');
  assert.ok(kept.every(({ why }) => why === 'manual'));
});

test('restoring puts back a document and a task, and deletes nothing newer', async () => {
  const w = new World();
  w.list('casa', 'Casa');
  const task = w.add('Regar las plantas', { categoryId: 'casa' });
  let ctx = await open();
  await ctx.docs.update('memory', NO_MEMORY, () => ({ facts: [{ id: 'f1', text: 'Lo de antes', at: NOW.toISOString() }] }));
  const copy = await makeBackup(ctx, 'manual');

  // After the copy: the memory changes, the task is deleted, and new things appear.
  ctx = await open();
  await ctx.docs.update('memory', NO_MEMORY, () => ({ facts: [{ id: 'f2', text: 'Lo de después', at: NOW.toISOString() }] }));
  await ctx.docs.update('contacts', NO_CONTACTS, () => ({ contacts: [{ id: 'c1', name: 'Ane', phone: '+34600112233' }] }));
  await ctx.store.write((data) => ({ tasks: [{ ...data.tasks.get(task)!, deleted_at: NOW.toISOString() }] }));
  await ctx.store.write(() => ({ tasks: [{ id: 'nueva', type: 'task', title: 'Nueva de después', status: 'pending', categoryId: 'casa' }] }));
  await ctx.store.write((data) => ({ lists: [{ ...data.lists.get('casa')!, name: 'Casa cambiada' }] }));

  const done = await restoreBackup(ctx, copy.id);
  assert.ok(done.documents >= 1 && done.tasks === 1 && done.lists === 1);
  assert.deepEqual(ctx.docs.read('memory', NO_MEMORY).facts.map(({ text }) => text), ['Lo de antes']);
  assert.equal(ctx.store.data.tasks.get(task)!?.deleted_at, null, 'the deleted task is back');
  assert.equal(ctx.store.data.tasks.get(task)!?.title, 'Regar las plantas');
  assert.equal(ctx.store.data.lists.get('casa')!?.name, 'Casa');
  assert.equal(ctx.store.data.tasks.get('nueva')?.title, 'Nueva de después', 'what came after the copy stays');
  assert.equal(ctx.docs.read('contacts', NO_CONTACTS).contacts.length, 1, 'a document the copy did not have stays');
  await assert.rejects(restoreBackup(ctx, 'no-existe'), /ya no está/);
});

test('the status lines say what works, what is off and what has broken', async () => {
  const w = new World();
  w.add('Algo');
  w.list(docId('team'), '', {
    helen: {
      correo: { off: true, fails: [] },
      dinero: { fails: ['2026-12-22T10:00:00.000Z'], why: 'no responde', until: '2026-12-22T20:00:00.000Z' },
    },
  });
  w.list(docId('failures'), '', {
    helen: {
      next: 3,
      list: [
        { id: 'a', n: 1, at: '2026-12-20T10:00:00.000Z', last: '2026-12-20T10:00:00.000Z', count: 1, kind: 'herramienta', key: 'x', what: 'Uno', status: 'abierto', since: '2026-12-20T10:00:00.000Z', convo: [], did: [] },
        { id: 'b', n: 2, at: '2026-12-21T10:00:00.000Z', last: '2026-12-21T10:00:00.000Z', count: 1, kind: 'herramienta', key: 'y', what: 'Dos', status: 'arreglado', since: '2026-12-21T10:00:00.000Z', convo: [], did: [] },
      ],
    },
  });
  w.list(docId('suggestions'), '', { helen: { list: [{ status: 'pendiente', at: '2026-12-22T09:00:00.000Z' }, { status: 'descartada' }] } });
  w.list(docId('settings'), '', { helen: { automations: [], timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, quiet: { from: '13:00', to: '15:00', max: 5 } } });
  w.list(docId('nudges'), '', { helen: { told: {}, held: [], taps: {}, sent: { day: '2026-12-22', n: 1 } } });

  Object.assign(process.env, { RECORDATORIOS_EMAIL: 'eneko@example.com', RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
  const ctx = await open();
  const lines = new Map((await buildStatus(ctx)).map((line) => [line.id, line]));
  assert.equal(lines.get('recordatorios')?.how, 'bien');
  assert.equal(lines.get('google')?.how, 'apagado');
  assert.equal(lines.get('telegram')?.how, 'apagado');
  assert.equal(lines.get('modelo')?.how, 'bien');
  assert.equal(lines.get('equipo')?.how, 'mal');
  assert.match(lines.get('equipo')!.detail, /Dinero apartado/);
  assert.match(lines.get('equipo')!.detail, /Correo apagado/);
  assert.equal(lines.get('equipo')?.since, '2026-12-22T10:00:00.000Z');
  assert.equal(lines.get('fallos')?.how, 'mal');
  assert.match(lines.get('fallos')!.detail, /1 fallo abierto/);
  assert.equal(lines.get('fallos')?.since, '2026-12-20T10:00:00.000Z');
  assert.equal(lines.get('ordenadores')?.how, 'sin_datos');
  assert.equal(lines.get('copias')?.how, 'sin_datos');
  assert.match(lines.get('sugerencias')!.detail, /1 sugerencia espera/);
  assert.equal(lines.get('avisos')?.how, 'apagado');
  assert.match(lines.get('avisos')!.detail, /Modo tranquilo/);
  assert.match(lines.get('avisos')!.detail, /1 aviso ha salido/);

  await makeBackup(ctx, 'manual');
  const after = new Map((await buildStatus(ctx)).map((line) => [line.id, line]));
  assert.equal(after.get('copias')?.how, 'bien');
  assert.equal(after.get('copias')?.since, NOW.toISOString());

  delete process.env.RECORDATORIOS_PASSWORD;
  const alone = (await buildStatus(ctx)).find(({ id }) => id === 'avisos')!;
  assert.equal(alone.how, 'mal', 'nobody looks at the clock with everything closed, and it is said');
  assert.match(alone.detail, /RECORDATORIOS_PASSWORD/);
  delete process.env.RECORDATORIOS_EMAIL;
});
