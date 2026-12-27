import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextTarget, sayTarget } from '../src/lib/cuerpo.ts';
import type { Channel } from '../src/lib/contract.ts';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { saySets } from '../src/server/gym.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

async function open(options: { channel?: Channel; now?: Date; said?: string } = {}): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said: 'gimnasio', ...options });
}
/** What he hears after one use of the tool. */
async function run(args: object, ctx?: Context): Promise<string> {
  const { done, result } = await runTool('entreno', args, ctx ?? (await open()));
  return done ?? (result as { error?: string }).error ?? JSON.stringify(result);
}
/** The same, saying it with his words. */
const tell = async (said: string, ...ejercicios: object[]) => run({ hacer: 'apuntar', ejercicios }, await open({ said }));

const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
/** The routine the app gives, with two of its days, the ones of another routine and what every day has. */
function gym(): World {
  const world = new World();
  world.list('gimnasio', 'Gimnasio', { listType: 'routines' });
  for (const [id, name, order] of [
    ['sec_gym_diaria', 'Diaria: Core y Estiramientos', 0],
    ['sec_gym_sup_a', 'Día 1: Tren Superior A', 1],
    ['sec_gym_inf_a', 'Día 2: Tren Inferior A', 2],
    ['sec_gym_sup_b', 'Día 3: Tren Superior B', 3],
    ['sec_gym_ppl_push', 'Día 1: Empuje (Pecho, Hombro, Tríceps)', 4],
  ] as const) world.sections.set(id, { id, listId: 'gimnasio', name, order, version: 1 });
  const put = (sectionId: string, title: string, targetCount: number, extra = {}) => world.add(title, { categoryId: 'gimnasio', sectionId, targetCount, cycle_id: 'cycle_week', order: world.tasks.size, updated_at: ago(30), ...extra });
  put('sec_gym_diaria', 'Abs 50 (Abdominales)', 50);
  put('sec_gym_sup_a', 'Press de banca en máquina', 4);
  put('sec_gym_sup_a', 'Descanso', 1, { isRest: true });
  put('sec_gym_sup_a', 'Jalón al pecho', 3);
  put('sec_gym_inf_a', 'Sentadilla Jaca', 4);
  put('sec_gym_inf_a', 'Cardio final (Remo / Andar / Bici)', 1);
  put('sec_gym_sup_b', 'Press horizontal en máquina (Press de banca)', 4);
  put('sec_gym_sup_b', 'Jalón al pecho', 4);
  put('sec_gym_ppl_push', 'Press de banca plano', 4);
  return world;
}
const logs = (world: World, title: string) => world.titled(title)!.weightLogs?.map(({ weightKg, reps }: any) => [weightKg, reps]);
/** Some sets of a day in the past. */
function did(world: World, title: string, days: number, ...sets: Array<[number, number]>): void {
  const task = [...world.tasks.values()].find((raw) => raw.title === title)!;
  world.tasks.set(task.id, { ...task, version: Number(task.version) + 1, weightLogs: [...(task.weightLogs ?? []), ...sets.map(([weightKg, reps], i) => ({ set: i + 1, weightKg, reps, date: ago(days) }))], completionHistory: [...(task.completionHistory ?? []), Date.parse(ago(days))] });
}

test('each set goes into its exercise, said in any of his ways', async () => {
  const world = gym();
  assert.equal(await tell('press banca 3 de 10 con 60', { nombre: 'press banca', series: [{ cuantas: 3, repeticiones: 10, kilos: 60 }] }), 'Apuntado: press de banca en máquina, 3 de 10 con 60 kg.');
  assert.deepEqual(logs(world, 'Press de banca en máquina'), [[60, 10], [60, 10], [60, 10]]);
  assert.equal(
    await tell('sentadilla 80 por 8, 85 por 6 y 90 por 4, y he hecho cardio media hora', { nombre: 'sentadilla', series: [{ kilos: 80, repeticiones: 8 }, { kilos: 85, repeticiones: 6 }, { kilos: 90, repeticiones: 4 }] }, { nombre: 'cardio', notas: 'media hora' }),
    'Apuntado: sentadilla Jaca, 80 kg por 8, 85 por 6 y 90 por 4; cardio final, media hora.',
  );
  assert.deepEqual(logs(world, 'Sentadilla Jaca'), [[80, 8], [85, 6], [90, 4]]);
  assert.match(world.titled('Cardio final (Remo / Andar / Bici)')!.description, /media hora/);

  // What is in no routine is kept too, and he knows where it is.
  assert.equal(await tell('fondos 3 de 12', { nombre: 'fondos', series: [{ cuantas: 3, repeticiones: 12 }] }), 'Apuntado: fondos, 3 de 12. Fondos no está en tu rutina: lo tienes en «Qué he hecho».');
  assert.deepEqual([world.titled('Gimnasio · Fondos')!.categoryId, logs(world, 'Gimnasio · Fondos')], ['que_he_hecho', [[0, 12], [0, 12], [0, 12]]]);

  assert.equal(await run({ hacer: 'apuntar', cuando: 'ayer', ejercicios: [{ nombre: 'jalon', series: [{ cuantas: 3 }] }] }), 'Apuntado: jalón al pecho, 3 series.');
  assert.match(await run({ hacer: 'apuntar', cuando: 'mañana', ejercicios: [{ nombre: 'jalon' }] }), /ya ha pasado/);
  assert.match(await run({ hacer: 'apuntar' }), /Falta qué ejercicios ha hecho/);
});

test('a weight he has not said is never written', async () => {
  const world = gym();
  assert.equal(await tell('he hecho press banca 3 de 10', { nombre: 'press banca', series: [{ cuantas: 3, repeticiones: 10, kilos: 20 }] }), 'Apuntado: press de banca en máquina, 3 de 10.');
  assert.deepEqual(logs(world, 'Press de banca en máquina'), [[0, 10], [0, 10], [0, 10]]);
  assert.equal(await tell('jalón tres de doce con cuarenta y dos y medio', { nombre: 'jalón', series: [{ cuantas: 3, repeticiones: 12, kilos: 42.5 }] }), 'Apuntado: jalón al pecho, 3 de 12 con 42,5 kg.');
  assert.equal(await tell('jaca 4 de 8 con setenta', { nombre: 'jaca', series: [{ cuantas: 4, repeticiones: 8, kilos: 70 }] }), 'Apuntado: sentadilla Jaca, 4 de 8 con 70 kg.');
  assert.equal(await tell('jaca 4 de 8 con ciento veinte', { nombre: 'jaca', series: [{ cuantas: 4, repeticiones: 8, kilos: 120 }] }), 'Apuntado: sentadilla Jaca, 4 de 8 con 120 kg. Es tu mejor marca en sentadilla Jaca: antes, 70 kg por 8.');
});

test('which day comes next, with what he lifted last time', async () => {
  const world = gym();
  const next = async (options = {}) => run({ hacer: 'que_toca' }, await open(options));
  assert.equal(await next(), 'Te toca el día 1: Tren Superior A.', 'nothing done yet: the first one of the routine he follows');

  did(world, 'Press de banca en máquina', 2, [60, 10], [60, 10], [60, 8]);
  did(world, 'Sentadilla Jaca', 9, [80, 8], [85, 6]);
  assert.equal(await next(), 'Te toca el día 2: Tren Inferior A.');
  const { cards } = await runTool('entreno', { hacer: 'que_toca' }, await open());
  assert.deepEqual(cards, [{ kind: 'lines', title: 'Día 2: Tren Inferior A', place: 'gimnasio', lines: [{ name: 'Sentadilla Jaca', note: '4 series; la última vez 80 kg por 8 y 85 por 6; ahora, 85 kg por 7 o más' }, { name: 'Cardio final (Remo / Andar / Bici)', note: '' }] }]);
  assert.equal(await next({ channel: 'telegram' }), 'Te toca el día 2: Tren Inferior A. Sentadilla Jaca, la última vez 80 kg por 8 y 85 por 6; ahora, 85 kg por 7 o más. Cardio final.', 'without a screen she says it all');

  await tell('jaca 4 de 8 con 80', { nombre: 'jaca', series: [{ cuantas: 4, repeticiones: 8, kilos: 80 }] });
  assert.equal(await next(), 'Estás con el día 2: Tren Inferior A. Te queda cardio final.');
  assert.equal(await run({ hacer: 'apuntar', dia_entero: true }), 'Apuntado entero el día 2: Tren Inferior A.');
  assert.equal(await next(), 'Hoy ya has hecho el día 2: Tren Inferior A. El próximo es el día 3: Tren Superior B.');
  assert.equal(await run({ hacer: 'apuntar', dia_entero: true }), 'El día 2: Tren Inferior A ya lo tenías apuntado entero.');

  // Tomorrow it is day 3, and there "press banca" is another exercise: in the wrong day, the one after would be wrong too.
  const tomorrow = new Date(NOW.getTime() + 86_400_000);
  assert.equal(await next({ now: tomorrow }), 'Te toca el día 3: Tren Superior B.');
  assert.match(await run({ hacer: 'apuntar', ejercicios: [{ nombre: 'press banca', series: [{ cuantas: 4, repeticiones: 10, kilos: 50 }] }] }, await open({ now: tomorrow, said: 'press banca 4 de 10 con 50' })), /^Apuntado: press horizontal en máquina, 4 de 10 con 50 kg\./);

  world.lists.set('gimnasio', { ...world.lists.get('gimnasio')!, version: 2, activeRoutineSplit: 'ppl_3d' });
  world.sections.set('sec_gym_ppl_pull', { id: 'sec_gym_ppl_pull', listId: 'gimnasio', name: 'Día 2: Tirón (Espalda, Bíceps)', order: 5, version: 1 });
  assert.equal(await next(), 'Te toca el día 1: Empuje (Pecho, Hombro, Tríceps).');
  world.lists.set('gimnasio', { ...world.lists.get('gimnasio')!, version: 3, activeGymDaySectionId: 'sec_gym_ppl_pull', activeGymDaySetAt: NOW.getTime() - 3_600_000 });
  assert.equal(await next(), 'Te toca el día 2: Tirón (Espalda, Bíceps).', 'the one he has chosen in the app');
});

test('how an exercise is going, and his best mark', async () => {
  const world = gym();
  assert.match(await run({ hacer: 'progreso', ejercicio: 'press banca' }), /^De press de banca en máquina no tienes nada apuntado\.$/);
  did(world, 'Press de banca en máquina', 40, [50, 10], [50, 10]);
  assert.equal(await run({ hacer: 'progreso', ejercicio: 'press banca' }), 'De press de banca en máquina solo tienes apuntado un día, el 12 de noviembre: 2 de 10 con 50 kg. La próxima, 50 kg por 11 o más.');
  did(world, 'Press de banca en máquina', 19, [62.5, 6], [60, 8]);
  did(world, 'Press de banca en máquina', 5, [60, 10], [60, 10], [60, 9]);
  assert.equal(await run({ hacer: 'progreso', ejercicio: 'press banca' }), 'En press de banca en máquina, el 12 de noviembre hacías 50 kg por 10 y la última vez, el 17 de diciembre, 60 kg por 10. Tu mejor marca es 62,5 kg por 6, el 3 de diciembre. La próxima, 60 kg por 10 o más.');
  assert.equal(await run({ hacer: 'progreso', ejercicio: 'press banca', cuando: 'este mes' }), 'En press de banca en máquina, el 3 de diciembre hacías 62,5 kg por 6 y la última vez, el 17 de diciembre, 60 kg por 10. Tu mejor marca es 62,5 kg por 6, el 3 de diciembre.');
  const { cards } = await runTool('entreno', { hacer: 'progreso', ejercicio: 'press banca' }, await open());
  assert.deepEqual((cards![0] as any).lines[0], { name: 'El 17 de diciembre', note: '10, 10 y 9 con 60 kg' });

  // The same exercise is in two days of the routine: it is one.
  did(world, 'Jalón al pecho', 8, [40, 12]);
  const other = [...world.tasks.values()].filter(({ title }) => title === 'Jalón al pecho')[1]!;
  world.tasks.set(other.id, { ...other, version: 2, weightLogs: [{ set: 1, weightKg: 45, reps: 10, date: ago(3) }] });
  assert.equal(await run({ hacer: 'progreso', ejercicio: 'el jalón' }), 'En jalón al pecho, el 14 de diciembre hacías 40 kg por 12 y la última vez, el 19 de diciembre, 45 kg por 10. Es tu mejor marca. La próxima, 45 kg por 11 o más.');
  assert.match(await run({ hacer: 'progreso' }), /¿De qué ejercicio\? Con series apuntadas tiene: Press de banca en máquina, Jalón al pecho\./);
  assert.match(await run({ hacer: 'progreso', ejercicio: 'natación' }), /No hay ningún ejercicio que se parezca/);

  assert.equal(await run({ hacer: 'apuntar', ejercicios: [{ nombre: 'press banca', igual: true }] }), 'Apuntado: press de banca en máquina, 10, 10 y 9 con 60 kg.');
  assert.match(await run({ hacer: 'apuntar', ejercicios: [{ nombre: 'jaca', igual: true }] }), /no hay nada apuntado de antes/);
});

test('he corrects himself, says the same exercise twice, or it is one that counts repetitions', async () => {
  const world = gym();
  await tell('press banca 3 de 10 con 60 y fondos 3 de 12', { nombre: 'press banca', series: [{ cuantas: 3, repeticiones: 10, kilos: 60 }] }, { nombre: 'fondos', series: [{ cuantas: 3, repeticiones: 12 }] });
  const change = async (said: string, ...ejercicios: object[]) => run({ hacer: 'apuntar', corrige: true, ejercicios }, await open({ said }));
  assert.equal(await change('no, eran 4 de 65', { nombre: 'press banca', series: [{ cuantas: 4, repeticiones: 10, kilos: 65 }] }), 'Cambiado: press de banca en máquina, 4 de 10 con 65 kg.');
  assert.deepEqual(logs(world, 'Press de banca en máquina'), [[65, 10], [65, 10], [65, 10], [65, 10]]);
  assert.deepEqual([world.titled('Press de banca en máquina')!.completionHistory.length, world.titled('Press de banca en máquina')!.weightLogs.map(({ set }: any) => set)], [1, [1, 2, 3, 4]]);
  assert.equal(await change('no, en el press solo 2', { nombre: 'press banca', series: [{ cuantas: 2, repeticiones: 10 }] }), 'Cambiado: press de banca en máquina, 2 de 10.');
  assert.deepEqual([world.titled('Press de banca en máquina')!.completionHistory.length, world.titled('Press de banca en máquina')!.currentCount], [0, 2], 'it was not whole after all');
  assert.match(await change('los fondos del gimnasio eran 10', { nombre: 'fondos', series: [{ repeticiones: 10 }] }), /^Cambiado: fondos, 10 repeticiones\./);
  assert.deepEqual([...world.tasks.values()].filter(({ title, deleted_at }) => title === 'Gimnasio · Fondos' && !deleted_at).length, 1);

  assert.equal(await tell('jaca tres de 8 con 60 y luego dos más con 70', { nombre: 'jaca', series: [{ cuantas: 3, repeticiones: 8, kilos: 60 }] }, { nombre: 'jaca', series: [{ cuantas: 2, repeticiones: 8, kilos: 70 }] }), 'Apuntado: sentadilla Jaca, 3 de 8 con 60 kg y 2 de 8 con 70 kg.');
  assert.equal(logs(world, 'Sentadilla Jaca').length, 5);

  await tell('he hecho 30 abdominales', { nombre: 'abdominales', series: [{ repeticiones: 30 }] });
  assert.ok(!world.titled('Abs 50 (Abdominales)')!.completionHistory?.length);
  await tell('he hecho los abdominales', { nombre: 'abdominales' });
  assert.deepEqual([world.titled('Abs 50 (Abdominales)')!.completionHistory.length, world.titled('Abs 50 (Abdominales)')!.currentCount], [1, 50]);
});

test('sets the way they are said', () => {
  assert.equal(saySets([{ kilos: 60 }, { kilos: 60 }]), '2 series con 60 kg');
  assert.equal(saySets([{ kilos: 40 }, { kilos: 50 }, { kilos: 60 }]), '40 kg, 50 y 60');
  assert.equal(saySets([{ kilos: 0, reps: 12 }, { kilos: 0, reps: 10 }]), '12 y 10 repeticiones');
  assert.equal(saySets([{ kilos: 60, reps: 10 }, { kilos: 60, reps: 10 }, { kilos: 70, reps: 6 }]), '2 de 10 con 60 kg y 70 kg por 6');
  assert.equal(saySets([{ kilos: 0 }]), '');
});

test('what he has done can be taken back, also what the app has written by itself', async () => {
  const world = gym();
  did(world, 'Jalón al pecho', 8, [40, 12]);
  const talkTo = async (text: string, ...replies: World['replies']) => {
    world.replies = replies;
    const store = new RemoteStore(token());
    await store.load();
    return read(await all(talk({ request: { text }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW }))).text.trim();
  };
  assert.equal(await talkTo('jalón 3 de 12 con 45', [call('entreno', { hacer: 'apuntar', ejercicios: [{ nombre: 'jalón', series: [{ cuantas: 3, repeticiones: 12, kilos: 45 }] }, { nombre: 'fondos', series: [{ repeticiones: 10 }] }] })]), 'Apuntado: jalón al pecho, 3 de 12 con 45 kg; fondos, 10 repeticiones. Es tu mejor marca en jalón al pecho: antes, 40 kg por 12. Fondos no está en tu rutina: lo tienes en «Qué he hecho».');
  assert.equal(logs(world, 'Jalón al pecho').length, 4);
  await talkTo('deshazlo', [call('deshacer')], say('Quitado.'));
  assert.deepEqual(logs(world, 'Jalón al pecho'), [[40, 12]]);
  assert.ok(world.titled('Gimnasio · Fondos')!.deleted_at);
});

test('it is there when he talks about it, and what he asks every day needs no model', async () => {
  const world = gym();
  const offered = async (said: string) => toolDeclarations(await open({ said })).some(({ name }) => name === 'entreno');
  for (const said of ['press banca 3 de 10 con 60', 'he hecho pecho y tríceps', 'jaca 4 de 10 con 80', 'hoy he ido al gym', 'he salido a correr 5 km', 'qué me toca entrenar']) assert.ok(await offered(said), said);
  for (const said of ['apunta leche y huevos', 'el examen final es el martes', 'le he vendido dos de 20 a Ane', 'ponme una lavadora de color', 'la máquina de café no va']) assert.ok(!(await offered(said)), said);

  const store = new RemoteStore(token());
  await store.load();
  for (const said of ['qué me toca hoy en el gimnasio', 'a ver helen qué toca en el gym', 'qué entreno me toca']) {
    const { text } = read(await all(talk({ request: { text: said }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW })));
    assert.equal(text, 'Te toca el día 1: Tren Superior A.');
  }
  assert.equal(world.asked.length, 0);
});

test('what to aim for next: one more repetition, then more weight, and less when he does not get there', () => {
  const day = (...sets: Array<[number, number, number?]>) => ({ day: '2026-12-20', sets: sets.map(([kilos, reps, rir]) => ({ kilos, reps, ...(rir === undefined ? {} : { rir }) })) });
  const aim = (...days: ReturnType<typeof day>[]) => { const next = nextTarget(days); return next && [next.kilos, next.reps, next.goes]; };
  assert.deepEqual(aim(day([15, 15], [25, 15], [35, 8])), [35, 9, undefined], 'what was to warm up does not count');
  assert.deepEqual(aim(day([60, 10], [60, 9])), [60, 10, undefined], 'the set that fell short is the one to better');
  assert.deepEqual(aim(day([40, 12], [40, 12])), [42.5, 8, 'sube']);
  assert.deepEqual(aim(day([90, 12])), [95, 8, 'sube']);
  assert.deepEqual(aim(day([6, 12])), [7, 8, 'sube']);
  assert.deepEqual(aim(day([40, 12, 0])), [40, 12, undefined], 'at his limit he repeats it first');
  assert.deepEqual(aim(day([40, 6]), day([40, 6])), [37.5, 8, 'baja']);
  assert.deepEqual(aim(day([40, 7]), day([40, 6])), [40, 8, undefined], 'he is getting there');
  assert.deepEqual(aim(day([0, 15])), [0, 16, undefined]);
  assert.equal(aim(), null);
  assert.equal(sayTarget({ kilos: 42.5, reps: 8 }), '42,5 kg por 8 o más');
});

test('how hard it was is kept next to each set and said in its note', async () => {
  const world = gym();
  assert.equal(await tell('press banca 2 de 12 con 60, al fallo', { nombre: 'press banca', series: [{ cuantas: 2, repeticiones: 12, kilos: 60, reserva: 0 }] }), 'Apuntado: press de banca en máquina, 2 de 12 con 60 kg, al límite.');
  const press = [...world.tasks.values()].find(({ title }) => title === 'Press de banca en máquina')!;
  assert.deepEqual(press.weightLogs.map(({ weightKg, reps, rir }: any) => [weightKg, reps, rir]), [[60, 12, 0], [60, 12, 0]]);
  assert.match(await run({ hacer: 'progreso', ejercicio: 'press banca' }), /La próxima, 60 kg por 12 o más\.$/);
});
