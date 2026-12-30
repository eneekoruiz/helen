/** Recordatorios does not answer: what she sees of his tasks is of before, or nothing. Nowhere does she say there is nothing to do. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { backupBeat, makeBackup, readBackups, restoreBackup } from '../src/server/backup.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { env } from '../src/server/env.ts';
import { ownerToken } from '../src/server/identity.ts';
import { OwnDb, SplitStore, tursoClient } from '../src/server/ownStore.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { runRoutine } from '../src/server/routines.ts';
import { shortcut } from '../src/server/shortcuts.ts';
import { buildState } from '../src/server/state.ts';
import { runTool } from '../src/server/tools/index.ts';
import { EMAIL, token, World } from './fakes.ts';

let world: World;
beforeEach(() => {
  world = new World();
  world.ownDb();
});
async function open(said = '', now = at(12)): Promise<Context> {
  resetCopies();
  const store = new SplitStore(new RemoteStore(token()), new OwnDb(tursoClient(env.ownDb.url!, env.ownDb.token!), 'eneko'), 'helen');
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid', said });
}
const NOTHING = /nada apuntado|nada en la lista/;
/** Today, with the day half gone. */
const at = (hour: number) => new Date(new Date().setHours(hour, 0, 0, 0));
const dueToday = () => world.add('Pagar el seguro', { dueDate: at(18).toISOString() });
const v2 = (path: string, init: RequestInit = {}) => new Request(`https://helen.example/api/agent/v2/${path}`, { ...init, headers: { authorization: `Bearer ${ownerToken(EMAIL)}`, 'content-type': 'application/json' } });
const morning = async (ctx: Context) => (await runRoutine(ctx, { id: 'm', name: 'Buenos días', kind: 'manana', hour: '08:00', days: [], on: true, lastAt: null } as unknown as Parameters<typeof runRoutine>[1]))!.text;

test('sin ninguna copia de sus tareas no dice que no haya nada, por ningún canal', async () => {
  dueToday();
  world.down = true;
  const ctx = await open('qué tengo hoy');
  for (const text of [(await shortcut('qué tengo hoy', ctx))!.text, (await shortcut('qué me falta por comprar', ctx))!.text, await morning(ctx)]) {
    assert.doesNotMatch(text, NOTHING);
    assert.match(text, /no sé cuáles tienes/);
  }
  assert.match(situation(ctx), /no sé cuáles tienes.*se guarda y llega a su app cuando vuelva/);
  const { result, done } = await runTool('ver_tareas', { cuando: 'hoy' }, ctx);
  assert.match(JSON.stringify([result, done]), /no sé cuáles tienes/);

  const state = await buildState(ctx);
  assert.match(state.away!, /no sé cuáles tienes/);
  const line = state.status!.find(({ id }) => id === 'recordatorios')!;
  assert.deepEqual([line.how, /cargados/.test(line.detail)], ['mal', false]);

  const health = await (await agentV2Routes.health(v2('health'), undefined)).json();
  assert.deepEqual([health.recordatorios.reachable, health.recordatorios.waiting], [false, 0]);
  assert.match((await (await agentV2Routes.listReminders(v2('reminders'), undefined)).json()).aviso, /no sé cuáles tienes/);
});

test('con la copia las enseña y dice de cuándo son; lo que apunta, que llegará cuando vuelva', async () => {
  dueToday();
  await (await open()).store.settle!();
  world.down = true;
  const ctx = await open('qué tengo hoy');
  assert.match((await shortcut('qué tengo hoy', ctx))!.text, /^Hoy tienes pagar el seguro.* tus tareas son las de hoy a las? \d/i);
  assert.match(await morning(ctx), /Pagar el seguro.*tus tareas son las de hoy/i);

  const { done } = await runTool('apuntar', { cosas: [{ titulo: 'Llamar al dentista' }] }, ctx);
  assert.match(done!, /^Apuntado: .*dentista.*llegará a la app cuando vuelva\.$/i);
  assert.match((await buildState(ctx)).away!, /Un cambio tuyo espera/);
  // What is hers is saved as ever, and says nothing of this.
  assert.doesNotMatch(JSON.stringify(await runTool('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: 12, concepto: 'café' }] }, ctx)), /Recordatorios/);
  const made = await agentV2Routes.createReminder(v2('reminders', { method: 'POST', body: JSON.stringify({ title: 'Regar' }) }), undefined);
  assert.match((await made.json()).aviso, /llegará a la app/);

  world.down = false;
  const back = await open('qué tengo hoy');
  assert.doesNotMatch(situation(back), /no contesta/);
  assert.deepEqual([(await buildState(back)).away, back.tasks.all().length], [undefined, 3]);
});

test('lo que apunta a ciegas va a sus listas de siempre y no repite lo que ya tenía', async () => {
  world.list('lista9', 'La compra de casa', { color: '#123456' });
  world.add('Leche', { categoryId: 'lista9' });
  world.down = true;
  const ctx = await open();
  await runTool('compra', { poner: ['leche', 'pan'] }, ctx);
  assert.deepEqual(ctx.tasks.lists().map(({ name }) => name), ['Bandeja de entrada', 'Compras']);
  // What cannot be seen is not told to be deleted.
  for (const answer of [
    await agentV2Routes.updateReminder(v2('reminders/t1', { method: 'PATCH', body: JSON.stringify({ title: 'Leche entera' }) }), { params: Promise.resolve({ id: 't1' }) }),
    await agentV2Routes.deleteReminder(v2('reminders/t1', { method: 'DELETE' }), { params: Promise.resolve({ id: 't1' }) }),
  ])
    assert.deepEqual([answer.status, /no significa que no exista/.test((await answer.json()).message)], [503, true]);

  world.down = false;
  const back = await open();
  assert.deepEqual(back.tasks.lists().map(({ name, pending }) => [name, pending]), [['Bandeja de entrada', 0], ['La compra de casa', 2]]);
  assert.deepEqual([world.lists.get('lista9')!.color, back.tasks.all().map(({ title }) => title).sort()], ['#123456', ['Leche', 'Pan']]);
});

test('la copia sin sus tareas no le quita el sitio a ninguna entera, y la entera se hace en cuanto vuelven', async () => {
  world.add('Pagar el seguro');
  const day = (n: number) => new Date(at(12).getTime() + n * 86_400_000);
  for (const n of [0, 1, 2]) assert.equal(await backupBeat(await open('', day(n))), true);
  world.turso!.exec(`DELETE FROM helen_docs WHERE account_id = 'eneko tasks'`);
  world.down = true;
  for (const n of [3, 4]) {
    const ctx = await open('', day(n));
    assert.equal(ctx.store.away!.seen, undefined);
    assert.equal(await backupBeat(ctx), true);
    assert.equal(await backupBeat(ctx), false, 'una al día');
    assert.deepEqual(readBackups(ctx.docs).map(({ partial }) => partial), [true, undefined, undefined, undefined]);
  }
  world.down = false;
  const ctx = await open('', day(4));
  assert.equal(await backupBeat(ctx), true, 'no espera al día siguiente');
  assert.deepEqual(readBackups(ctx.docs).map(({ partial }) => partial), [undefined, undefined, undefined]);
});

test('una copia con muchas tareas no se restaura a medias mientras Recordatorios no contesta', async () => {
  for (let n = 0; n < 501; n += 1) world.add(`Tarea ${n}`);
  const { id } = await makeBackup(await open(), 'manual');
  world.down = true;
  const ctx = await open();
  await ctx.docs.update<any>('memory', {}, () => ({ facts: [{ id: 'f1', text: 'nuevo', at: new Date().toISOString() }] }));
  await assert.rejects(restoreBackup(ctx, id), /No he tocado nada/);
  assert.equal(ctx.docs.read<any>('memory', {}).facts.length, 1);
  world.down = false;
  assert.equal((await restoreBackup(await open(), id)).tasks, 501);
});
