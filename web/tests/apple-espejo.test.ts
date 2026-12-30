import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyCapture, mirrors, planMirror, reconcile, whatCounts, type AppleSeen, type MirrorTask } from '../src/lib/appleMirror.ts';
import { applyAppleReport, appleMirrorView, appleRound, confirmAppleOps, NO_APPLE, setAppleMirror, syncAppleMirror } from '../src/server/appleMirror.ts';
import { readBackups } from '../src/server/backup.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { withOwnDb } from '../src/server/ownStore.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { tick } from '../src/server/tick.ts';
import { NOW, token, World } from './fakes.ts';

const task = (extra: Partial<MirrorTask>): MirrorTask => ({
  id: 't1', title: 'Dentista', listId: 'eventos', listName: 'Eventos', kind: 'events',
  due: '2026-12-23T09:00:00.000Z', done: false, priority: 'normal', ...extra,
});

test('espejo: suena lo que tiene fecha o es urgente; gimnasio, biblioteca y compra sin fecha no', () => {
  assert.equal(mirrors(task({})), true);
  assert.equal(mirrors(task({ due: null, priority: 'high' })), true);
  assert.equal(mirrors(task({ due: null, flagged: true })), true);
  assert.equal(mirrors(task({ due: null })), false);
  assert.equal(mirrors(task({ kind: 'gym', listId: 'gimnasio' })), false);
  assert.equal(mirrors(task({ kind: 'library' })), false);
  assert.equal(mirrors(task({ kind: 'shopping', due: null })), false);
  assert.equal(mirrors(task({ done: true })), false);
  assert.equal(mirrors(task({ deleted: true })), false);
});

test('espejo: el plan crea, actualiza, completa y borra sin duplicar lo ya encolado', () => {
  const now = NOW.toISOString();
  const first = planMirror([task({})], [], [], now);
  assert.deepEqual(first.ops.map((op) => op.op), ['crear']);
  assert.match(first.ops[0]!.payload!.notes, /helen:t1/);
  // Ya encolado: no se vuelve a encolar.
  const queued = [{ ...first.ops[0]!, id: 'q1', at: now, tries: 0, status: 'pendiente' as const }];
  assert.equal(planMirror([task({})], first.links, queued, now).ops.length, 0);
  // Espejado y cambiado en Helen: actualizar.
  const link = { taskId: 't1', appleId: 'a1', hash: 'viejo', state: 'espejado' as const, at: now };
  assert.deepEqual(planMirror([task({ title: 'Dentista nuevo' })], [link], [], now).ops.map((op) => op.op), ['actualizar']);
  // Completado en Helen: completar en Apple. Borrado en Helen: borrar el espejo.
  assert.deepEqual(planMirror([task({ done: true })], [link], [], now).ops.map((op) => op.op), ['completar']);
  assert.deepEqual(planMirror([task({ deleted: true })], [link], [], now).ops.map((op) => op.op), ['borrar']);
  assert.deepEqual(planMirror([], [link], [], now).ops.map((op) => op.op), ['borrar']);
  // Borrado en Apple antes (no_espejar): no vuelve a sonar.
  assert.equal(planMirror([task({})], [{ taskId: 't1', state: 'no_espejar', at: now }], [], now).ops.length, 0);
});

test('espejo: reconciliar distingue espejo, captura y huérfano; clasificar manda la lista de Apple y luego las palabras', () => {
  const seen = [
    { appleId: 'a1', title: 'Dentista', notes: 'helen:t1', completed: true },
    { appleId: 'a2', title: 'Comprar leche' },
    { appleId: 'a3', title: 'Fantasma', notes: 'helen:noexiste' },
  ];
  const sorted = reconcile(seen, [{ taskId: 't1', appleId: 'a1', state: 'espejado', at: '' }], [task({})]);
  assert.deepEqual(sorted.map((one) => one.kind), ['espejo', 'captura', 'huerfano']);
  assert.equal(sorted[0]!.kind === 'espejo' && sorted[0].action, 'completado_en_apple');
  const lists = [
    { id: 'compras', name: 'Compra', kind: 'shopping' },
    { id: 'eventos', name: 'Eventos', kind: 'events' },
    { id: 'gimnasio', name: 'Gimnasio', kind: 'gym' },
  ];
  assert.equal(classifyCapture({ appleId: 'x', title: 'Leche', listName: 'Compra' }, lists).listId, 'compras');
  assert.equal(classifyCapture({ appleId: 'x', title: 'Comprar pan' }, lists).listId, 'compras');
  assert.equal(classifyCapture({ appleId: 'x', title: 'Cita con el dentista' }, lists).listId, 'eventos');
  assert.equal(classifyCapture({ appleId: 'x', title: 'Pensar en ello' }, lists).listId, 'inbox');
  assert.equal(classifyCapture({ appleId: 'x', title: 'Press banca', listName: 'Gimnasio' }, lists).listId, 'inbox');
});

async function open(world: World, now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, channel: 'web', timeZone: 'Europe/Madrid', said: '' });
}

test('espejo: apagado no encola nada; encendido encola, Helen confirma con ID y no se duplica', async () => {
  const world = new World();
  world.list('eventos', 'Eventos', { listType: 'events' });
  world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  world.list('gimnasio', 'Gimnasio', { listType: 'gym' });
  world.add('Press banca', { categoryId: 'gimnasio', dueDate: '2026-12-23T18:00:00.000Z' });
  const ctx = await open(world);
  await setAppleMirror(ctx, false);
  assert.equal((await syncAppleMirror(ctx)).length, 0, 'apagado no encola');
  await setAppleMirror(ctx, true);
  const queue = await syncAppleMirror(ctx);
  assert.equal(queue.length, 1, 'solo el dentista, no el gimnasio');
  assert.equal(queue[0]!.op, 'crear');
  assert.equal((await syncAppleMirror(ctx)).length, 1, 'sin duplicados al re-sincronizar');
  // Sin ID de Apple no cuenta como hecho.
  assert.deepEqual(await confirmAppleOps(ctx, [{ opId: queue[0]!.id }]), { done: 0, failed: 1 });
  const again = await syncAppleMirror(ctx);
  assert.equal(again.length, 1, 'se reencola tras el fallo');
  assert.deepEqual(await confirmAppleOps(ctx, [{ opId: again[0]!.id, appleId: 'apple-1' }]), { done: 1, failed: 0 });
  const view = appleMirrorView(ctx);
  assert.equal(view.on, true);
  assert.equal(view.mirrored, 1);
  assert.equal(view.pending, 0);
  assert.equal((await syncAppleMirror(ctx)).length, 0, 'espejado y sin cambios: nada que hacer');
});

test('espejo: completar en Apple completa en Helen, la captura entra clasificada una sola vez y si lo cambian los dos manda Helen', async () => {
  const world = new World();
  world.list('eventos', 'Eventos', { listType: 'events' });
  world.list('compras', 'Compra');
  const dentista = world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  const ctx = await open(world);
  await setAppleMirror(ctx, true);
  const [create] = await syncAppleMirror(ctx);
  await confirmAppleOps(ctx, [{ opId: create!.id, appleId: 'apple-1' }]);

  const report = await applyAppleReport(ctx, {
    seen: [
      { appleId: 'apple-1', title: 'Dentista', notes: `helen:${dentista}`, completed: true },
      { appleId: 'apple-2', title: 'Comprar leche' },
      { appleId: 'apple-3', title: 'Fantasma', notes: 'helen:noexiste' },
    ],
  });
  assert.deepEqual(report.completed, [dentista]);
  assert.equal(world.titled('Dentista')?.status, 'completed');
  assert.equal(report.captured.length, 1);
  assert.equal(report.captured[0]!.listId, 'compras');
  assert.equal(world.titled('Comprar leche')?.categoryId, 'compras');
  assert.deepEqual(report.orphans, ['apple-3']);
  // La misma captura otra vez: no entra dos veces.
  const repeat = await applyAppleReport(ctx, { seen: [{ appleId: 'apple-2', title: 'Comprar leche' }] });
  assert.equal(repeat.captured.length, 0);
  assert.equal([...world.tasks.values()].filter((t) => t.title === 'Comprar leche').length, 1);

  // Editado en Apple y también en Helen: manda Helen, queda conflicto visible y se reescribe el espejo.
  const examen = world.add('Examen', { categoryId: 'eventos', dueDate: '2026-12-24T09:00:00.000Z' });
  await ctx.store.load();
  const queue = await syncAppleMirror(ctx);
  const createExamen = queue.find((op) => op.taskId === examen)!;
  await confirmAppleOps(ctx, [{ opId: createExamen.id, appleId: 'apple-9' }]);
  await ctx.tasks.change(examen, { title: 'Examen final' });
  const edited = await applyAppleReport(ctx, {
    seen: [{ appleId: 'apple-9', title: 'Examen cambiado en Apple', notes: `helen:${examen}`, due: '2026-12-24T09:00:00.000Z' }],
  });
  assert.equal(edited.conflicts, 1);
  assert.ok(world.titled('Examen final'));
  assert.ok(appleMirrorView(ctx).conflicts.length >= 1);
  assert.ok(appleMirrorView(ctx).queue.some((op) => op.op === 'actualizar' && op.taskId === examen));

  // Borrado en Apple: la tarea sigue en Helen y deja de espejarse.
  await applyAppleReport(ctx, { seen: [], gone: ['apple-9'] });
  assert.ok(world.titled('Examen final'));
  assert.equal((await syncAppleMirror(ctx)).filter((op) => op.taskId === examen && op.op === 'crear').length, 0);
});

/** What the app does in his iPhone: his reminders, and each thing that Helen asks for done in them. */
class Phone {
  all: Array<AppleSeen & { completed: boolean }> = [];
  private next = 1;
  ctx: Context;
  constructor(ctx: Context) {
    this.ctx = ctx;
  }
  write(title: string, extra: Partial<AppleSeen> = {}): string {
    const appleId = `iphone-${this.next++}`;
    this.all.push({ appleId, title, due: null, allDay: false, completed: false, ...extra });
    return appleId;
  }
  /** `drops`: the connection goes before he can tell how it went. */
  async round({ drops = false } = {}): Promise<string[]> {
    const ops = await appleRound(this.ctx, { seen: this.all.map((one) => ({ ...one })) });
    const results = ops.map(({ id, op, appleId, payload }) => {
      const there = this.all.find((one) => one.appleId === appleId);
      if (op === 'borrar') this.all = this.all.filter((one) => one !== there);
      if (op === 'completar' && there) there.completed = true;
      if (op === 'borrar' || op === 'completar') return { opId: id };
      const { title, notes, due, allDay } = payload!;
      if (!there) return { opId: id, appleId: this.write(title, { notes, due, allDay }) };
      Object.assign(there, { title, notes, due, allDay });
      return { opId: id, appleId };
    });
    if (results.length && !drops) await appleRound(this.ctx, { results });
    return ops.map(({ op }) => op);
  }
  titles = () => this.all.filter(({ completed }) => !completed).map(({ title }) => title);
}

async function mirrored(world: World) {
  world.list('eventos', 'Eventos', { listType: 'events' });
  world.list('compras', 'Compra');
  const ctx = await open(world);
  await setAppleMirror(ctx, true);
  return { ctx, phone: new Phone(ctx) };
}

test('espejo con el iPhone: lo que ya tenía allí no entra, lo que escribe después sí, y se queda quieto cuando todo coincide', async () => {
  const world = new World();
  world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  const { phone } = await mirrored(world);
  phone.write('Regar las plantas');
  assert.deepEqual(await phone.round(), ['crear']);
  assert.deepEqual(phone.titles(), ['Regar las plantas', 'Dentista']);
  assert.equal(world.titled('Regar las plantas'), undefined);
  phone.write('Cita con el banco', { due: '2026-12-29T10:00:00.000Z' });
  phone.write('Comprar pilas');
  assert.deepEqual(await phone.round(), ['completar', 'actualizar'], 'la compra pasa a Helen y la cita se queda sonando, ya con su marca');
  assert.equal(world.titled('Cita con el banco')?.dueDate, '2026-12-29T10:00:00.000Z');
  assert.equal(world.titled('Comprar pilas')?.categoryId, 'compras');
  assert.deepEqual(phone.titles(), ['Regar las plantas', 'Dentista', 'Cita con el banco']);
  assert.deepEqual(await phone.round(), [], 'nada que hacer');
});

test('espejo con el iPhone: si cambia la hora allí, cambia en Helen; y lo que cambia Helen no parece cambiado por él', async () => {
  const world = new World();
  const id = world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  const { ctx, phone } = await mirrored(world);
  await phone.round();
  phone.all[0]!.due = '2026-12-23T11:30:00.000Z';
  await phone.round();
  assert.equal(world.tasks.get(id)?.dueDate, '2026-12-23T11:30:00.000Z');
  await ctx.tasks.change(id, { title: 'Dentista con Ana' });
  await phone.round();
  assert.deepEqual(phone.titles(), ['Dentista con Ana']);
  assert.deepEqual(appleMirrorView(ctx).conflicts, []);
});

test('espejo con el iPhone: completar allí algo que se repite vale una vez, y la siguiente suena en otro', async () => {
  const world = new World();
  const id = world.add('Pagar el alquiler', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z', cycle_id: 'cycle_weekly' });
  const { phone } = await mirrored(world);
  await phone.round();
  phone.all[0]!.completed = true;
  await phone.round();
  const next = world.tasks.get(id)!.dueDate;
  assert.equal(next, '2026-12-30T09:00:00.000Z');
  assert.deepEqual([await phone.round(), phone.titles()], [[], []], 'esta semana ya está');
  phone.ctx = await open(world, new Date('2026-12-29T09:00:00.000Z'));
  assert.deepEqual(await phone.round(), ['crear']);
  for (let again = 0; again < 3; again++) assert.deepEqual(await phone.round(), []);
  assert.deepEqual([world.tasks.get(id)!.dueDate, phone.titles()], [next, ['Pagar el alquiler']], 'el que completó sigue allí y no vuelve a contar');
});

test('espejo con el iPhone: con Recordatorios caído no se quita nada, y al volver todo sigue en su sitio', async () => {
  const world = new World();
  world.ownDb();
  world.list('eventos', 'Eventos', { listType: 'events' });
  world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  const DAY = 86_400_000;
  /** Another server, another day. */
  const look = async (days = 0) => {
    resetCopies();
    const store = withOwnDb(new RemoteStore(token()), 'helen');
    await store.load();
    return createContext(store, { now: new Date(NOW.getTime() + days * DAY), timeZone: 'Europe/Madrid' });
  };
  const phone = new Phone(await look());
  await setAppleMirror(phone.ctx, true);
  await phone.round();
  await tick(phone.ctx);
  const [good] = readBackups(phone.ctx.docs);
  assert.deepEqual([phone.titles(), Boolean(good)], [['Dentista'], true]);

  world.down = true;
  for (let day = 1; day <= 4; day += 1) {
    phone.ctx = await look(day);
    await tick(phone.ctx);
    assert.deepEqual([await phone.round(), phone.titles()], [[], ['Dentista']]);
  }
  await assert.rejects(applyAppleReport(phone.ctx, { seen: [] }), /No borres ni cambies nada/);
  assert.ok(readBackups(phone.ctx.docs).every(({ partial }) => !partial), 'the copies of those days have his tasks, the last ones she saw');

  // A version from before had already left it in the list of things to take off.
  const { appleId } = phone.all[0]!;
  await phone.ctx.docs.update('apple', NO_APPLE, (doc) => ({ ...doc, links: [], queue: [{ id: 'q1', op: 'borrar' as const, taskId: `huerfano:${appleId}`, appleId, at: NOW.toISOString(), tries: 0, status: 'pendiente' as const }] }));
  world.down = false;
  phone.ctx = await look(5);
  await phone.round();
  assert.deepEqual([await phone.round(), phone.titles()], [[], ['Dentista']]);
});

test('espejo con el iPhone: si se corta antes de contarlo no lo escribe dos veces, y lo que borra allí deja de sonar', async () => {
  const world = new World();
  world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  const { phone } = await mirrored(world);
  await phone.round({ drops: true });
  await phone.round();
  await phone.round();
  assert.deepEqual(phone.titles(), ['Dentista']);
  phone.all = [];
  assert.deepEqual(await phone.round(), []);
  assert.ok(world.titled('Dentista'), 'en Helen sigue');
});

test('espejo con el iPhone: una copia que cambia es suya, y muchos de golpe no entran', async () => {
  const world = new World();
  world.add('Dentista', { categoryId: 'eventos', dueDate: '2026-12-23T09:00:00.000Z' });
  const { ctx, phone } = await mirrored(world);
  await phone.round();
  const [mirror] = phone.all;
  phone.write('Dentista de mi madre', { notes: mirror!.notes, due: '2026-12-30T09:00:00.000Z' });
  phone.write('Dentista', { notes: mirror!.notes, due: mirror!.due });
  await phone.round();
  assert.ok(world.titled('Dentista de mi madre'));
  assert.deepEqual(phone.titles(), ['Dentista', 'Dentista de mi madre']);
  const before = world.tasks.size;
  for (let i = 0; i < 40; i++) phone.write(`Viejo ${i}`);
  await phone.round();
  assert.equal(world.tasks.size, before);
  assert.match(appleMirrorView(ctx).conflicts[0]!.what, /40 recordatorios de golpe/);
  assert.deepEqual(await phone.round(), []);
});

test('espejo con el iPhone: de todo el día vale el día esté donde esté, y las listas que puede compartir no se tocan', async () => {
  const world = new World();
  const id = world.add('Fianza', { categoryId: 'eventos', dueDate: '2026-12-22T23:00:00.000Z' });
  const { phone } = await mirrored(world);
  await phone.round();
  phone.all[0]!.due = '2026-12-23T17:00:00.000Z';
  assert.deepEqual(await phone.round(), []);
  assert.equal(world.tasks.get(id)!.dueDate, '2026-12-22T23:00:00.000Z');

  const lists = [
    { id: 'l1', title: 'Recordatorios', source: 'iCloud', writable: true, isDefault: true },
    { id: 'l2', title: 'Casa con mamá', source: 'iCloud', writable: true, isDefault: false },
    { id: 'l3', title: 'Helen', source: 'iCloud', writable: true, isDefault: false },
  ];
  const one = (id: string, listId: string, extra = {}) => ({ id, title: id, listId, list: listId, priority: 0, completed: false, ...extra });
  const seen = whatCounts({ lists, reminders: [one('a', 'l1'), one('b', 'l2'), one('c', 'l2', { notes: 'helen:t1' }), one('d', 'l3')], done: [one('e', 'l1', { completed: true, due: Date.parse('2026-12-22T23:00:00.000Z'), allDay: true })] });
  assert.deepEqual(seen.map(({ appleId }) => appleId), ['a', 'c', 'd', 'e']);
  assert.equal(seen.at(-1)!.due, '2026-12-23T11:00:00.000Z');
});
