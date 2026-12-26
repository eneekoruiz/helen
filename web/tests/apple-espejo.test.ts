import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyCapture, mirrors, planMirror, reconcile, type MirrorTask } from '../src/lib/appleMirror.ts';
import { applyAppleReport, appleMirrorView, confirmAppleOps, setAppleMirror, syncAppleMirror } from '../src/server/appleMirror.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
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
  assert.match(first.ops[0]!.payload!.notes, /ellen:t1/);
  // Ya encolado: no se vuelve a encolar.
  const queued = [{ ...first.ops[0]!, id: 'q1', at: now, tries: 0, status: 'pendiente' as const }];
  assert.equal(planMirror([task({})], first.links, queued, now).ops.length, 0);
  // Espejado y cambiado en Ellen: actualizar.
  const link = { taskId: 't1', appleId: 'a1', hash: 'viejo', state: 'espejado' as const, at: now };
  assert.deepEqual(planMirror([task({ title: 'Dentista nuevo' })], [link], [], now).ops.map((op) => op.op), ['actualizar']);
  // Completado en Ellen: completar en Apple. Borrado en Ellen: borrar el espejo.
  assert.deepEqual(planMirror([task({ done: true })], [link], [], now).ops.map((op) => op.op), ['completar']);
  assert.deepEqual(planMirror([task({ deleted: true })], [link], [], now).ops.map((op) => op.op), ['borrar']);
  assert.deepEqual(planMirror([], [link], [], now).ops.map((op) => op.op), ['borrar']);
  // Borrado en Apple antes (no_espejar): no vuelve a sonar.
  assert.equal(planMirror([task({})], [{ taskId: 't1', state: 'no_espejar', at: now }], [], now).ops.length, 0);
});

test('espejo: reconciliar distingue espejo, captura y huérfano; clasificar manda la lista de Apple y luego las palabras', () => {
  const seen = [
    { appleId: 'a1', title: 'Dentista', notes: 'ellen:t1', completed: true },
    { appleId: 'a2', title: 'Comprar leche' },
    { appleId: 'a3', title: 'Fantasma', notes: 'ellen:noexiste' },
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

async function open(world: World): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, channel: 'web', timeZone: 'Europe/Madrid', said: '' });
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

test('espejo: completar en Apple completa en Ellen, la captura entra clasificada una sola vez y editar en Apple pierde', async () => {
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
      { appleId: 'apple-1', title: 'Dentista', notes: `ellen:${dentista}`, completed: true },
      { appleId: 'apple-2', title: 'Comprar leche' },
      { appleId: 'apple-3', title: 'Fantasma', notes: 'ellen:noexiste' },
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

  // Editado en Apple: manda Ellen, queda conflicto visible y se reescribe el espejo.
  const examen = world.add('Examen', { categoryId: 'eventos', dueDate: '2026-12-24T09:00:00.000Z' });
  await ctx.store.load();
  const queue = await syncAppleMirror(ctx);
  const createExamen = queue.find((op) => op.taskId === examen)!;
  await confirmAppleOps(ctx, [{ opId: createExamen.id, appleId: 'apple-9' }]);
  const edited = await applyAppleReport(ctx, {
    seen: [{ appleId: 'apple-9', title: 'Examen cambiado en Apple', notes: `ellen:${examen}`, due: '2026-12-24T09:00:00.000Z' }],
  });
  assert.equal(edited.conflicts, 1);
  assert.equal(world.titled('Examen')?.title, 'Examen');
  assert.ok(appleMirrorView(ctx).conflicts.length >= 1);
  assert.ok(appleMirrorView(ctx).queue.some((op) => op.op === 'actualizar' && op.taskId === examen));

  // Borrado en Apple: la tarea sigue en Ellen y deja de espejarse.
  await applyAppleReport(ctx, { seen: [], gone: ['apple-9'] });
  assert.ok(world.titled('Examen'));
  assert.equal((await syncAppleMirror(ctx)).filter((op) => op.taskId === examen && op.op === 'crear').length, 0);
});
