import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActionRequest } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { keep } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_CONTACTS, NO_MEMORY } from '../src/server/docs.ts';
import { readHistory, record, undoOne } from '../src/server/history.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runTool } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const HOUR = 3_600_000;
async function ctx(hours = 0, said = ''): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: new Date(NOW.getTime() + hours * HOUR), timeZone: 'Europe/Madrid', said });
}
/** A button, as the route does it. */
async function tap(request: ActionRequest, hours = 0): Promise<string | null> {
  const c = await ctx(hours);
  await act(actionSchema.parse(request), c);
  return record(c, 'boton');
}
const lines = async () => readHistory(await ctx()).map(({ what, by, undone, can }) => [by, what, undone ? 'deshecho' : can ? 'se puede' : 'no']);

test('what he says, what he taps and what she does alone stay written, each with its way back', async () => {
  const world = new World();
  const c = await ctx(0, 'apunta comprar pan');
  await c.tasks.add([{ title: 'Comprar pan' }, { title: 'Llamar a Ane' }]);
  await keep(c, [{ id: 'a', at: NOW.toISOString(), channel: 'web', role: 'user', text: 'apunta comprar pan y llamar a Ane' }]);
  const id = world.titled('Comprar pan')!.id;
  await tap({ action: 'move', id, due: new Date(NOW.getTime() + 24 * HOUR).toISOString() });
  await tap({ action: 'delete', id: world.titled('Llamar a Ane')!.id });
  assert.deepEqual(await lines(), [
    ['boton', 'Borrado: Llamar a Ane.', 'se puede'],
    ['boton', 'Cambiado: Comprar pan.', 'se puede'],
    ['voz', 'Apuntado: Comprar pan y Llamar a Ane.', 'se puede'],
  ]);
  // Any of them, not only the last one. What has been touched since then stays.
  const [gone, , first] = readHistory(await ctx());
  await undoOne(await ctx(), gone!.id);
  assert.ok(!world.titled('Llamar a Ane')!.deleted_at);
  await assert.rejects(async () => undoOne(await ctx(), first!.id), /ha cambiado después/);
  await assert.rejects(async () => undoOne(await ctx(), gone!.id), /ya está deshecho/);
  assert.equal((await lines())[0]![2], 'deshecho');
});

test('taking back something old does not step on what he changed later', async () => {
  new World();
  const made = await tap({ action: 'saveContact', contact: { name: 'Iker', phone: '600111222' } });
  const iker = async () => (await ctx()).docs.read('contacts', NO_CONTACTS).contacts;
  const [{ id }] = (await iker()) as [{ id: string }];
  const changed = await tap({ action: 'saveContact', contact: { id, name: 'Iker', phone: '600333444' } });
  await tap({ action: 'saveContact', contact: { id, name: 'Iker', phone: '600555666' } });
  await assert.rejects(async () => undoOne(await ctx(), changed!), /ha cambiado después/);
  await assert.rejects(async () => undoOne(await ctx(), made!), /ha cambiado después/);
  assert.equal((await iker())[0]!.phone, '+34600555666');
  const last = readHistory(await ctx())[0]!;
  await undoOne(await ctx(), last.id);
  assert.equal((await iker())[0]!.phone, '+34600333444');
  await undoOne(await ctx(), changed!);
  assert.equal((await iker())[0]!.phone, '+34600111222', 'and now the one before can be taken back too');
});

test('undoing is written as well, so it can be done again', async () => {
  new World();
  const id = await tap({ action: 'saveContact', contact: { name: 'Nerea' } });
  const c = await ctx();
  await act({ action: 'undo', id: id! }, c);
  const again = await record(c, 'boton', { head: 'Deshecho' });
  assert.equal(c.docs.read('contacts', NO_CONTACTS).contacts.length, 0);
  assert.deepEqual((await lines())[0], ['boton', 'Deshecho. Borrado: Nerea.', 'se puede']);
  await undoOne(await ctx(), again!);
  assert.equal((await ctx()).docs.read('contacts', NO_CONTACTS).contacts[0]!.name, 'Nerea');
});

test('by voice: the last thing, or one of before by its words', async () => {
  const world = new World();
  const add = async (title: string, said: string) => {
    const c = await ctx(0, said);
    await c.tasks.add([{ title }]);
    await keep(c, [{ id: title, at: NOW.toISOString(), channel: 'web', role: 'user', text: said }]);
  };
  await add('Dentista', 'apunta dentista');
  await add('Comprar pilas', 'apunta comprar pilas');
  const out = await runTool('deshacer', { cual: 'lo del dentista' }, await ctx(0, 'deshaz lo del dentista'));
  assert.equal(out.done, 'Deshecho. Era esto: Apuntado: Dentista.');
  assert.ok(world.titled('Dentista')!.deleted_at);
  assert.match(JSON.stringify((await runTool('deshacer', { cual: 'la boda' }, await ctx(0, 'deshaz lo de la boda'))).result), /No encuentro nada de eso/);
  const told = await runTool('historial', { dia: 'hoy' }, await ctx(0, '¿qué has hecho hoy?'));
  assert.match(JSON.stringify(told.result), /Comprar pilas[\s\S]+deshecho/);
  assert.equal((await runTool('historial', { dia: 'ayer' }, await ctx(0, '¿qué has hecho ayer?'))).done, 'Ayer no cambié nada.');
});

test('it does not grow for ever, and something huge is told without its way back', async () => {
  new World();
  const c = await ctx();
  await c.docs.update('memory', NO_MEMORY, () => ({ facts: Array.from({ length: 200 }, (_, i) => ({ id: `f${i}`, text: 'x'.repeat(300), at: NOW.toISOString() })) }));
  const d = await ctx();
  await d.docs.update('memory', NO_MEMORY, () => ({ facts: [] }));
  assert.equal(await record(d, 'voz'), null);
  assert.deepEqual((await lines())[0]!.slice(1), [`Borrado: ${'x'.repeat(60)}, ${'x'.repeat(60)}, ${'x'.repeat(60)} y 197 más.`, 'no']);
  for (let i = 0; i < 90; i += 1) await record(await ctx(), 'voz', { what: `Enviado ${i}.` });
  assert.equal(readHistory(await ctx()).length, 50);
});
