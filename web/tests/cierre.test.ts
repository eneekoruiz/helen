import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext } from '../src/server/context.ts';
import { setLifeMode } from '../src/server/equipo.ts';
import { lifts } from '../src/server/gym.ts';
import { houseTool } from '../src/server/extras/house.ts';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { endLaundry, reglasNext, setRule, startLaundry } from '../src/server/reglas.ts';
import { runMeeting } from '../src/server/reunion.ts';
import { saveSpot } from '../src/server/spots.ts';
import { tick } from '../src/server/tick.ts';
import { NOW, token, World } from './fakes.ts';

const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const open = async (minutes = 0) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: at(minutes), timeZone: 'Europe/Madrid', said: '' });
};
const tells = async (minutes: number, told: object) => takeIn(await open(minutes), hereBody.parse(told));
const DAY = 24 * 60;
/** Two days of routine, and what he lifted at each of those minutes. */
function gym(done: Record<string, Array<[minutes: number, kilos: number, reps: number]>>): World {
  const world = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  world.list('gimnasio', 'Gimnasio', { listType: 'routines' });
  for (const [id, name, order] of [['sup', 'Día 1: Tren Superior A', 1], ['inf', 'Día 2: Tren Inferior A', 2]] as const) world.sections.set(id, { id, listId: 'gimnasio', name, order, version: 1 });
  const put = (sectionId: string, title: string) =>
    world.add(title, {
      categoryId: 'gimnasio', sectionId, targetCount: 3, cycle_id: 'cycle_week', updated_at: at(-30 * DAY).toISOString(),
      weightLogs: (done[title] ?? []).map(([minutes, weightKg, reps], i) => ({ set: i + 1, weightKg, reps, date: at(minutes).toISOString() })),
      completionHistory: (done[title] ?? []).map(([minutes]) => at(minutes).getTime()),
    });
  put('sup', 'Press de banca');
  put('sup', 'Jalón al pecho');
  put('inf', 'Sentadilla');
  return world;
}
const last = (world: World) => world.messages.at(-1)?.text;

test('as he leaves the gym: how long, what he has done, how much of the routine and what went up', async () => {
  const world = gym({ 'Press de banca': [[-7 * DAY, 57.5, 10], [40, 60, 10], [45, 60, 10], [50, 60, 8]], Sentadilla: [[-5 * DAY, 80, 8]] });
  await tells(30, { que: 'llego', sitio: 'gimnasio' });
  await tick(await open(60));
  assert.equal(last(world), undefined, 'nothing while he is there');
  await tells(102, { que: 'salgo', sitio: 'gimnasio' });
  assert.equal(last(world), 'Gimnasio: 1 h 12 min\nLlevas 1 de 2 ejercicios del día 1: Tren Superior A (50 %).\nPress de banca: 10, 10 y 8 con 60 kg\nHas subido en press de banca, de 57,5 kg por 10 a 60 kg por 10.\nSin apuntar: jalón al pecho. ¿Lo hiciste? Dímelo y lo apunto.');
  const told = world.messages.length;
  await tick(await open(110));
  assert.equal(world.messages.length, told, 'only once');
  // What the screen draws: the best of each day, and only what has been done more than once.
  assert.deepEqual(lifts(await open(110)), [{ name: 'Press de banca', days: [{ day: '2026-12-15', kilos: 57.5, reps: 10 }, { day: '2026-12-22', kilos: 60, reps: 10 }] }]);
});

test('with nothing noted it asks, once the phone has had time to send it, and never says that he has not trained', async () => {
  const world = gym({});
  await tells(0, { que: 'llego', sitio: 'gimnasio' });
  await tells(60, { que: 'salgo', sitio: 'gimnasio' });
  assert.equal(last(world), undefined);
  assert.ok(reglasNext(await open(60)).includes(at(65).getTime()));
  await tick(await open(66));
  assert.match(last(world)!, /^Gimnasio: 1 h\nNo tengo nada apuntado de hoy\. ¿Qué has hecho\?/);
});

test('a short visit, another kind of place, or one that Muse tells, says nothing', async () => {
  const world = gym({});
  await tells(0, { que: 'llego', sitio: 'gimnasio' });
  await tells(10, { que: 'salgo', sitio: 'gimnasio' });
  await tells(20, { que: 'llego', sitio: 'biblioteca' });
  await tells(90, { que: 'salgo', sitio: 'biblioteca' });
  await tick(await open(100));
  await setRule(await open(100), 'cierre', { by: 'muse' });
  await tells(110, { que: 'llego', sitio: 'gimnasio' });
  await tells(170, { que: 'salgo', sitio: 'gimnasio' });
  await tick(await open(180));
  assert.equal(last(world), undefined);
});

test('the weekly meeting asks about what is empty instead of taking it as not done, and lets him be on holiday', async () => {
  const world = gym({ 'Press de banca': [[-20 * DAY, 60, 10]] });
  world.list('limpieza', 'Limpieza');
  world.add('Fregar el suelo', { categoryId: 'limpieza', cycle_id: 'cycle_month', completionHistory: [Date.parse('2026-11-20T10:00:00Z')] });
  await tells(-2 * DAY, { que: 'llego', sitio: 'gimnasio' });
  await tells(-2 * DAY + 60, { que: 'salgo', sitio: 'gimnasio' });
  const { summary, lines } = await runMeeting(await open());
  assert.match(summary, /Lo que falta por apuntar, dímelo/);
  assert.deepEqual(lines.map(({ persona, text }) => [persona, text]), [
    ['coach', 'Has ido un día al gimnasio y no hay ningún entreno apuntado. ¿Hiciste algo, aunque fuera poco, y se quedó sin apuntar?'],
    ['casa', 'No hay nada apuntado de Limpieza en siete días. ¿Hiciste algo, aunque fuera el plan de emergencia?'],
  ]);
  await setLifeMode(await open(), 'vacaciones');
  assert.deepEqual((await runMeeting(await open())).lines, []);
});

test('as he gets home: one notice with what can be done there, the washing machine in it, once a day and only after being out', async () => {
  const world = gym({});
  await saveSpot(await open(), { name: 'casa', type: 'casa', radius: 150 });
  world.list('limpieza', 'Limpieza');
  world.add('Fregar el suelo', { categoryId: 'limpieza', cycle_id: 'cycle_month', completionHistory: [Date.parse('2026-11-20T10:00:00Z')] });
  await houseTool.run({ hacer: 'cada', que: 'regar las plantas', cada_dias: 3 }, await open(-5 * DAY));
  await tells(-8 * 60, { que: 'llego', sitio: 'casa' });
  await startLaundry(await open(-60), 45);
  // Out for ten minutes: that is not getting home.
  await tells(-50, { que: 'salgo', sitio: 'casa' });
  await tells(-40, { que: 'llego', sitio: 'casa' });
  assert.equal(last(world), undefined);
  await tells(-30, { que: 'salgo', sitio: 'casa' });
  await tells(50, { que: 'llego', sitio: 'casa' });
  assert.equal(last(world), 'Ya estás en casa\nEn un rato te quitas esto de encima:\n– Tender la lavadora\n– Regar las plantas\n– Fregar el suelo');
  const told = world.messages.length;
  await tick(await open(55));
  assert.equal(world.messages.length, told, 'the washing machine does not come again on its own');
  await tick(await open(85));
  assert.match(last(world)!, /¿Has tendido ya\?/, 'but it insists as always');
  // Once a day.
  await endLaundry(await open(88));
  await tells(90, { que: 'salgo', sitio: 'casa' });
  await tells(200, { que: 'llego', sitio: 'casa' });
  assert.match(last(world)!, /¿Has tendido ya\?/);
});

test('with nothing else to do at home, the washing machine goes on telling itself, and a bad day is left alone', async () => {
  const world = gym({});
  await saveSpot(await open(), { name: 'casa', type: 'casa', radius: 150 });
  await tells(-300, { que: 'llego', sitio: 'casa' });
  await startLaundry(await open(-200), 60);
  await tells(-190, { que: 'salgo', sitio: 'casa' });
  await tells(-60, { que: 'llego', sitio: 'casa' });
  assert.match(last(world)!, /^La lavadora\nYa estás en casa: acabó hace 1 h 20 min/);
  await endLaundry(await open(-59));
  await houseTool.run({ hacer: 'cada', que: 'regar las plantas', cada_dias: 3 }, await open(-5 * DAY));
  await setLifeMode(await open(-50), 'dia_malo');
  await tells(-50, { que: 'salgo', sitio: 'casa' });
  await tells(30, { que: 'llego', sitio: 'casa' });
  assert.match(last(world)!, /^La lavadora/);
});
