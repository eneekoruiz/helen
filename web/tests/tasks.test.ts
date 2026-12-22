import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { likeness, refOf } from '../src/server/tasks.ts';
import { NOW, token, World } from './fakes.ts';

async function open(world: World, now = NOW) {
  const store = new RemoteStore(token());
  await store.load();
  void world;
  return createContext(store, { now, timeZone: 'Europe/Madrid' });
}

test('sees tasks the way the app shows them', async () => {
  const world = new World();
  world.list('compras', 'Compras');
  world.list('limpieza', 'Limpieza');
  world.list('gimnasio', 'Gimnasio');
  world.list('primeros_pasos', 'Primeros pasos');
  world.sections.set('sec_limpieza_semanal', { id: 'sec_limpieza_semanal', name: 'Semanales', listId: 'limpieza' });
  world.add('Leche', { categoryId: 'compras' });
  world.add('[M] Limpiar el horno', { categoryId: 'limpieza', dueDate: '2026-12-21T23:00:00.000Z' });
  world.add('Fregar', { categoryId: 'limpieza', sectionId: 'sec_limpieza_semanal', completionHistory: [Date.parse('2026-12-21T10:00:00Z')] });
  world.add('Aspirar', { categoryId: 'limpieza', sectionId: 'sec_limpieza_semanal', completionHistory: [Date.parse('2026-12-20T10:00:00Z')] });
  world.add('Llamar al banco', { dueDate: '2026-12-22T08:00:00.000Z', priority: 'medium' });
  world.add('Sentadilla', { categoryId: 'gimnasio' });
  world.add('Borrada', { deleted_at: '2026-12-01T00:00:00Z' });
  world.add('En pausa', { isPaused: true });
  world.add('Descanso', { isRest: true });
  world.add('Toca el botón', { categoryId: 'primeros_pasos' });
  world.add('Huérfana', { categoryId: 'lista-que-ya-no-existe' });
  const { tasks } = await open(world);
  const seen = Object.fromEntries(tasks.all().map((task) => [task.title, task]));
  assert.deepEqual(Object.keys(seen).sort(), ['Aspirar', 'Fregar', 'Huérfana', 'Leche', 'Limpiar el horno', 'Llamar al banco', 'Sentadilla']);
  assert.equal(seen['Limpiar el horno']!.repeats, 'month');
  assert.equal(seen['Limpiar el horno']!.allDay, true);
  assert.equal(seen['Limpiar el horno']!.overdue, undefined, 'a whole day is not late until it ends');
  assert.equal(seen['Llamar al banco']!.overdue, true);
  assert.equal(seen['Fregar']!.done, true, 'done this week');
  assert.equal(seen['Aspirar']!.done, false, 'last Sunday was another week');
  assert.equal(seen['Huérfana']!.list, 'Bandeja de entrada');
  assert.equal(tasks.kind('compras'), 'shopping');
  assert.equal(tasks.kind('gimnasio'), 'gym');
});

test('finds what he means, and says so when it is not clear', async () => {
  const world = new World();
  world.add('Llamar al dentista', { dueDate: '2026-12-24T16:00:00.000Z' });
  world.add('Comprar entradas del concierto');
  world.add('Poner la lavadora');
  world.add('Pagar el dentista');
  const { tasks } = await open(world);
  assert.deepEqual(tasks.find(['lavadoras']).map(({ title }) => title), ['Poner la lavadora']);
  assert.deepEqual(tasks.find(['lo de las entradas']).map(({ title }) => title), ['Comprar entradas del concierto']);
  assert.deepEqual(tasks.find(['Llamar al dentista']).map(({ title }) => title), ['Llamar al dentista']);
  assert.throws(() => tasks.find(['dentista']), /No está claro.*Llamar al dentista.*Pagar el dentista/s);
  assert.deepEqual(tasks.find([refOf('t4')]).map(({ title }) => title), ['Pagar el dentista']);
  assert.throws(() => tasks.find(['el coche']), /No hay ninguna tarea/);
  assert.throws(() => tasks.find(['lavadora'], { done: true }), /no está hecha/);
  assert.ok(likeness('Leche', 'leche') > likeness('Leche de avena', 'leche'));
  assert.ok(likeness('Pagar el recibo del seguro', 'he pagado el seguro') >= 0.6);
  assert.ok(likeness('Matrícula del segundo cuatrimestre', 'el seguro') < 0.45);
});

test('adds with the alert the app needs, and never twice', async () => {
  const world = new World();
  world.list('uni', 'Universidad');
  const { tasks } = await open(world);
  const input = { title: 'Entregar práctica', due: '2026-12-23T17:30:00.000Z', list: 'la universidad', priority: 'high' as const };
  const [task] = await tasks.add([input]);
  const raw = world.tasks.get(task!.id)!;
  assert.equal(raw.categoryId, 'uni');
  assert.equal(raw.priority, 'high');
  assert.equal(raw.alerts[0].time, '18:30');
  assert.equal(raw.version, 1);
  await tasks.add([input]);
  assert.equal(world.tasks.size, 1);
  const [whole] = await tasks.add([{ title: 'Regalo', due: '2026-12-30T11:00:00.000Z', allDay: true }]);
  assert.equal(world.tasks.get(whole!.id)!.dueDate, '2026-12-29T23:00:00.000Z');
  assert.deepEqual(world.tasks.get(whole!.id)!.alerts, []);
});

test('completing something that repeats moves it on, and going back leaves it as it was', async () => {
  const world = new World();
  const weekly = world.add('Sacar la basura', { cycle_id: 'cycle_week', dueDate: '2026-12-01T20:00:00.000Z', completionHistory: [] });
  const once = world.add('Llamar', {});
  const child = world.add('Buscar el número', { parentId: once });
  const { tasks } = await open(world);
  await tasks.setDone([weekly], true);
  assert.equal(world.tasks.get(weekly)!.status, 'pending');
  assert.equal(world.tasks.get(weekly)!.dueDate, '2026-12-29T20:00:00.000Z', 'three weeks late: the next one is after today');
  assert.equal(tasks.all().find(({ id }) => id === weekly)!.done, true);
  await tasks.setDone([weekly], false);
  assert.equal(world.tasks.get(weekly)!.dueDate, '2026-12-22T20:00:00.000Z');
  assert.deepEqual(world.tasks.get(weekly)!.completionHistory, []);
  await tasks.setDone([once], true);
  assert.equal(world.tasks.get(once)!.status, 'completed');
  assert.equal(world.tasks.get(once)!.completed_at, undefined, 'the app could not undo it with this set');
  assert.equal(world.tasks.get(child)!.status, 'completed');
});

test('deletes to the bin with what hangs from it, and brings it all back', async () => {
  const world = new World();
  const parent = world.add('Viaje');
  const child = world.add('Billetes', { parentId: parent });
  const before = world.add('Hotel', { parentId: parent, deleted_at: '2026-12-01T00:00:00.000Z' });
  const { tasks } = await open(world);
  await tasks.remove([parent]);
  assert.ok(world.tasks.get(parent)!.deleted_at && world.tasks.get(child)!.deleted_at);
  await tasks.restore([parent]);
  assert.equal(world.tasks.get(parent)!.deleted_at, undefined);
  assert.equal(world.tasks.get(child)!.deleted_at, undefined);
  assert.ok(world.tasks.get(before)!.deleted_at, 'what he had deleted before stays deleted');
});

test('someone else writing at the same time loses nothing', async () => {
  const world = new World();
  const id = world.add('Informe');
  const { tasks } = await open(world);
  world.meanwhile = () => {
    world.meanwhile = undefined;
    world.tasks.set(id, { ...world.tasks.get(id)!, description: 'desde el móvil', version: 5 });
  };
  await tasks.change(id, { title: 'Informe final' });
  assert.equal(world.tasks.get(id)!.title, 'Informe final');
  assert.equal(world.tasks.get(id)!.description, 'desde el móvil');
  assert.equal(world.tasks.get(id)!.version, 6);
  const [entry] = tasks.undo();
  assert.equal(entry!.before!.description, 'desde el móvil');
});

test('undo puts back exactly what a turn changed, unless it changed again', async () => {
  const world = new World();
  const moved = world.add('Dentista', { dueDate: '2026-12-24T16:00:00.000Z', alerts: [{ id: 'a', type: 'before', offsetMinutes: 60 }] });
  const gone = world.add('Notas');
  const ctx = await open(world);
  await ctx.tasks.change(moved, { due: '2026-12-25T16:00:00.000Z' });
  await ctx.tasks.remove([gone]);
  const [made] = await ctx.tasks.add([{ title: 'Nueva' }]);
  const entries = ctx.tasks.undo();
  const { items, skipped } = await (await open(world)).tasks.revert(entries);
  assert.equal(items.length, 3);
  assert.equal(skipped, 0);
  assert.equal(world.tasks.get(moved)!.dueDate, '2026-12-24T16:00:00.000Z');
  assert.equal(world.tasks.get(moved)!.alerts.length, 1);
  assert.equal(world.tasks.get(gone)!.deleted_at, undefined);
  assert.ok(world.tasks.get(made!.id)!.deleted_at);
  const later = await (await open(world)).tasks.revert(entries);
  assert.equal(later.skipped, 3, 'a second time there is nothing of that turn left');
});
