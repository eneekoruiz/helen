import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runTool } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const ctx = async () => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, {
    now: NOW,
    timeZone: 'Europe/Madrid',
    channel: 'agent',
    agent: { keyId: 'clavedemuse1', name: 'Muse', scopes: ['tools:read', 'tools:write'] },
    live: true,
  });
};
const result = async (name: string, args: object, c: Awaited<ReturnType<typeof ctx>>) => {
  const out = await runTool(name, args, c);
  assert.equal(out.ask, undefined, `${name} no debería esperar su sí`);
  return out.result as any;
};

test('apuntar en lote es idempotente: reintentar no duplica y dice qué ya estaba, con ref', async () => {
  const world = new World();
  const lote = { cosas: [{ titulo: 'Analítica anual', repite: 'anual' }, { titulo: 'Revisión de ITS', repite: 'anual' }, { titulo: 'Analítica anual', repite: 'anual' }] };
  const first = await result('apuntar', lote, await ctx());
  assert.equal(first.apuntado.length, 2, 'el repetido dentro del lote tampoco duplica');
  assert.equal(first.ya_estaba.length, 1);
  assert.match(first.apuntado[0].ref, /^#/);
  const again = await result('apuntar', lote, await ctx());
  assert.equal(again.apuntado.length, 0);
  assert.equal(again.ya_estaba.length, 3);
  assert.equal(world.tasks.size, 2);
});

test('ver_tareas pagina con limite/desde y breve gasta poco', async () => {
  const world = new World();
  for (let i = 1; i <= 25; i++) world.add(`Cosa ${String(i).padStart(2, '0')}`, { dueDate: '2026-12-23T08:00:00.000Z' });
  const page1 = await result('ver_tareas', { buscar: 'Cosa', limite: 10, breve: true }, await ctx());
  assert.equal(page1.total, 25);
  assert.equal(page1.tareas.length, 10);
  assert.equal(page1.siguiente_desde, 10);
  assert.deepEqual(Object.keys(page1.tareas[0]).sort(), ['cuando', 'ref', 'titulo']);
  const page3 = await result('ver_tareas', { buscar: 'Cosa', limite: 10, desde: 20, breve: true }, await ctx());
  assert.equal(page3.tareas.length, 5);
  assert.equal(page3.siguiente_desde, undefined);
});

test('cambiar_tareas hace cambios distintos por tarea en una llamada, por ref, y avisa del que falla', async () => {
  const world = new World();
  world.add('Llamar al dentista');
  world.add('Pagar el dentista');
  const seen = await result('ver_tareas', { buscar: 'dentista', breve: true }, await ctx());
  const [a, b] = seen.tareas;
  const out = await result(
    'cambiar_tareas',
    {
      cambios: [
        { cual: a.ref, titulo: 'Llamar a la dentista', urgente: true },
        { cual: b.ref, cuando: 'mañana' },
        { cual: 'no existe esto', titulo: 'Nada' },
      ],
    },
    await ctx(),
  );
  assert.equal(out.cambiado.length, 2);
  assert.equal(out.sin_cambiar.length, 1);
  const titles = [...world.tasks.values()].map(({ title }) => title).sort();
  assert.deepEqual(titles, ['Llamar a la dentista', 'Pagar el dentista']);
});

test('completar_tareas en lote devuelve refs', async () => {
  const world = new World();
  world.add('Sacar la basura');
  world.add('Regar las plantas');
  const out = await result('completar_tareas', { cuales: ['basura', 'plantas'] }, await ctx());
  assert.equal(out.hecho.length, 2);
  assert.ok(out.hecho.every(({ ref }: any) => /^#/.test(ref)));
});
