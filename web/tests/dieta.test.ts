import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Attachment, ChatEvent, Diet, DietMeal, Meal, Moment } from '../src/lib/contract.ts';
import { dish, eatenAt, lookAt, lookOne, momentOf, sumUp, tell, timeOf } from '../src/lib/diet.ts';
import { toXlsx, type Sheet } from '../src/lib/xlsx.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { BOOKS, type Book } from '../src/server/books.ts';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { buildState } from '../src/server/state.ts';
import { dietMorning, dietNight } from '../src/server/tools/dieta.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { all, NOW, read, say, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
const option = (id: string, moment: Moment, kcal: number, days: number[] = [], text = id): DietMeal => ({ id, days, moment, text, kcal, protein: Math.round(kcal / 20) });
const diet = (meals: DietMeal[], extra: Partial<Diet> = {}): Diet => ({ id: 'd', name: 'Definición', from: '2026-12-01', meals, ...extra });
/** 2,000 a day: 400, 700, 200 and 700. */
const MENU = [option('avena', 'desayuno', 400), option('lentejas', 'comida', 700), option('yogur', 'merienda', 200), option('tortilla', 'cena', 600), option('merluza', 'cena', 800)];
const ate = (day: string, moment: Moment, kcal: number, extra: Partial<Meal> = {}): Meal => ({ id: `${day}${moment}${kcal}`, at: `${day}T12:00:00.000Z`, moment, text: moment, kcal, protein: 10, ...extra });
const day = (date: string, kcal: number) => [ate(date, 'desayuno', 400), ate(date, 'comida', 700), ate(date, 'merienda', 200), ate(date, 'cena', kcal - 1300)];

test('the hour says which meal it was, and the small hours belong to the day before', () => {
  const at = (iso: string) => [momentOf({ at: iso }, MADRID), eatenAt(iso, MADRID).day];
  assert.deepEqual(at('2026-12-22T14:30:00Z'), ['comida', '2026-12-22'], 'half past three');
  assert.deepEqual(at('2026-12-22T21:30:00Z'), ['cena', '2026-12-22'], 'half past ten');
  assert.deepEqual(at('2026-12-22T23:40:00Z'), ['cena', '2026-12-22'], 'twenty to one at night');
  assert.deepEqual(at('2026-12-23T02:00:00Z'), ['otro', '2026-12-22']);
  assert.deepEqual(at('2026-12-23T07:00:00Z'), ['desayuno', '2026-12-23']);
  assert.equal(momentOf({ at: '2026-12-22T17:00:00Z', moment: 'cena' }, MADRID), 'cena', 'what he says goes first');

  const said = (moment: Moment, now = NOW, on?: string) => timeOf(moment, now, MADRID, on).toISOString();
  assert.equal(said('comida'), NOW.toISOString());
  assert.equal(said('desayuno'), '2026-12-22T08:00:00.000Z', 'said at lunch time');
  assert.equal(said('cena', new Date('2026-12-22T08:00:00Z')), '2026-12-21T20:30:00.000Z', 'nobody has had dinner at nine in the morning');
  assert.equal(said('cena', new Date('2026-12-22T18:30:00Z')), '2026-12-22T18:30:00.000Z', 'but at half past seven some do');
  assert.equal(said('cena', NOW, '2026-12-20'), '2026-12-20T20:30:00.000Z');
});

test('what was planned: the option he ate, or the mean; the goal of the diet, or what its moments add up to', () => {
  const plan = (meals: Meal[], diets = [diet(MENU)]) => lookOne('2026-12-22', { meals, diets }, MADRID);
  assert.deepEqual(plan([]).plan, { kcal: 2000, protein: 100 });
  assert.equal(plan([ate('2026-12-22', 'cena', 600, { planned: 'tortilla' })]).plan!.kcal, 1900);
  assert.deepEqual(plan([], [diet(MENU, { kcal: 2200, protein: 150 })]).plan, { kcal: 2200, protein: 150 });
  assert.equal(plan([], [diet([option('x', 'cena', 500, [2])])]).plan, null, 'with only a dinner it says nothing about the whole day');
  assert.deepEqual(plan([], [diet([option('a', 'comida', 700, [2]), option('b', 'comida', 900, [3]), option('c', 'cena', 500)])]).slots.map(({ options }) => options.map(({ id }) => id)), [['a'], ['c']], 'a Tuesday');
});

test('each month is compared with its own diet', () => {
  const diets = [diet(MENU, { id: 'navidad', from: '2026-12-10', until: '2026-12-20', kcal: 3000 }), diet(MENU, { id: 'vieja', from: '2026-11-01', kcal: 2500 }), diet(MENU, { id: 'futura', from: '2027-01-07', kcal: 1000 })];
  const plans = ['2026-10-31', '2026-11-30', '2026-12-10', '2026-12-20', '2026-12-21', '2027-01-08'].map((date) => lookOne(date, { meals: [], diets }, MADRID).plan?.kcal);
  assert.deepEqual(plans, [undefined, 2500, 3000, 3000, 2500, 1000]);
});

test('a day without anything is not a day without eating, and half a day is compared by halves', () => {
  const meals = [...day('2026-12-14', 2000), ...day('2026-12-15', 2600), ate('2026-12-17', 'desayuno', 500), ate('2026-12-17', 'comida', 900), ...day('2026-12-19', 2060)];
  const days = lookAt('2026-12-14', '2026-12-20', { meals, diets: [diet(MENU)] }, MADRID);
  assert.deepEqual(days.map(({ noted, whole }) => [noted, whole]), [[true, true], [true, true], [false, false], [true, false], [false, false], [true, true], [false, false]]);
  assert.deepEqual(days[3]!.missing, ['cena']);
  assert.deepEqual([days[3]!.fair!.ate.kcal, days[3]!.fair!.plan.kcal], [1400, 1100], 'without his dinner on either side');
  const sums = sumUp(days);
  assert.deepEqual([sums.noted, sums.whole.length, Math.round(sums.ate.kcal), sums.plan!.kcal], [4, 3, 2220, 2000]);
  assert.deepEqual([sums.over, sums.under, sums.close], [2, 0, 2], 'three per cent more is not going over');
  assert.deepEqual(sums.moments.map(({ what, times, kcal }) => [what, times, kcal]), [['cena', 3, 660], ['comida', 4, 200], ['desayuno', 4, 100], ['merienda', 3, 0]]);
  assert.deepEqual([sums.whole[0]!.day, sums.whole.at(-1)!.day], ['2026-12-15', '2026-12-14']);
});

test('what adds more than planned, by its name', () => {
  const meals = [
    ate('2026-12-14', 'cena', 1200, { text: 'Pizza' }),
    ate('2026-12-15', 'cena', 1100, { text: 'pizza' }),
    ate('2026-12-16', 'cena', 600, { planned: 'tortilla', text: 'Tortilla' }),
    ate('2026-12-16', 'cena', 150, { text: 'Cerveza' }),
    ate('2026-12-16', 'otro', 200, { text: 'Patatas' }),
  ];
  const { foods, moments } = sumUp(lookAt('2026-12-14', '2026-12-20', { meals, diets: [diet(MENU)] }, MADRID));
  assert.deepEqual(foods, [{ what: 'Pizza', times: 2, kcal: 900 }, { what: 'Patatas', times: 1, kcal: 200 }, { what: 'Cerveza', times: 1, kcal: 150 }]);
  assert.deepEqual(moments.map(({ what }) => what), ['cena', 'otro']);
  // With only a goal, nobody has said how much goes in each meal.
  assert.deepEqual(sumUp(lookAt('2026-12-14', '2026-12-20', { meals: day('2026-12-14', 2600), diets: [diet([], { kcal: 2000 })] }, MADRID)).moments, []);
});

test('it is said in a sentence or two, without telling him off', () => {
  const said = (meals: Meal[], [from, to]: [string, string], label: string, diets = [diet(MENU)], now = NOW) => tell(lookAt(from, to, { meals, diets }, MADRID), label, now, MADRID);
  const LAST: [string, string] = ['2026-12-14', '2026-12-20'];
  const week = (kcals: number[]) => kcals.flatMap((kcal, i) => (kcal ? day(`2026-12-${14 + i}`, kcal) : []));
  assert.equal(said(week([2100, 2000, 2050, 2200, 2100, 2900, 2300]), LAST, 'La semana pasada'), 'La semana pasada comiste 2.240 kcal de media, unas 240 más de lo previsto. Te pasaste sobre todo en las cenas; el sábado fue el día más alto.');
  assert.equal(said(week([1700, 0, 1800, 0, 1900]), LAST, 'La semana pasada'), 'La semana pasada comiste 1.800 kcal de media en los 3 días que hay completos, unas 200 menos de lo previsto. Te quedaste corto sobre todo en las cenas; el lunes fue el día más bajo.');
  assert.equal(said(week([2000, 2010]), LAST, 'La semana pasada'), 'La semana pasada comiste 2.010 kcal de media en los 2 días que hay completos, justo lo previsto.');
  assert.equal(said([], LAST, 'La semana pasada'), 'La semana pasada no hay nada apuntado.');
  assert.equal(said(week([2400]), LAST, 'La semana pasada'), 'La semana pasada solo hay un día completo, el lunes: unas 2.400 kcal, 400 más de lo previsto. Te pasaste sobre todo en las cenas.');
  assert.equal(said(week([2400, 2000]), LAST, 'La semana pasada', []), 'La semana pasada comiste 2.200 kcal de media en los 2 días que hay completos.', 'without a diet');
  assert.equal(said([ate('2026-12-14', 'cena', 900)], LAST, 'La semana pasada'), 'La semana pasada no hay ningún día completo. En lo apuntado, de media, unas 200 más de lo previsto. Te pasaste sobre todo en las cenas.');

  const THIS: [string, string] = ['2026-12-21', '2026-12-27'];
  assert.equal(said([...day('2026-12-21', 2100), ate('2026-12-22', 'desayuno', 390)], THIS, 'Esta semana'), 'Esta semana solo hay un día completo, el lunes: unas 2.100 kcal, 100 más de lo previsto. Te pasas un poco en las cenas.');
  const TODAY: [string, string] = ['2026-12-22', '2026-12-22'];
  assert.equal(said([ate('2026-12-22', 'desayuno', 350), ate('2026-12-22', 'comida', 620)], TODAY, 'Hoy'), 'Hoy llevas unas 970 kcal de 2.000.');
  assert.equal(said([ate('2026-12-22', 'comida', 620)], TODAY, 'Hoy'), 'Hoy llevas unas 620 kcal de 2.000. Falta el desayuno.', 'dinner is not missing at lunch time');
  assert.equal(said(day('2026-12-22', 2500), TODAY, 'Hoy'), 'Hoy has comido unas 2.500 kcal, 500 más de lo previsto. Te pasas sobre todo en la cena.');
  assert.equal(said([ate('2026-12-21', 'desayuno', 400), ate('2026-12-21', 'comida', 900)], ['2026-12-21', '2026-12-21'], 'Ayer'), 'Ayer apuntaste unas 1.300 kcal. Falta la cena. En lo demás, unas 200 más de lo previsto.');
});

test('a dish inside a sentence loses the grams', () => {
  assert.equal(dish('Avena (40 g) con leche desnatada (200 ml), plátano y nueces'), 'avena con leche desnatada, plátano y nueces');
  assert.equal(dish('150 g de pechuga de pollo con 60 g arroz integral.'), 'pechuga de pollo con arroz integral');
  assert.equal(dish('2 huevos y 3 galletas'), '2 huevos y 3 galletas');
  assert.equal(dish('Ensalada de tomate, lechuga, atún y maíz con un poco de aceite', 30), 'ensalada de tomate, lechuga…');
});

// ---------------------------------------------------------------- by voice

async function open(said = 'he comido', now = NOW, files?: Attachment[]): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said, files });
}
/** What he hears, or what the model is told is missing. */
async function use(tool: string, args: object, ctx?: Context): Promise<string> {
  const { done, result } = await runTool(tool, args, ctx ?? (await open()));
  return done ?? (result as { error?: string }).error ?? JSON.stringify(result);
}
const eat = async (item: object, said?: string, now?: Date) => use('comidas', { apuntar: [{ kcal: 300, proteina_g: 15, ...item }] }, await open(said, now));
const plate = (momento: Moment, que: string, kcal: number, dias: string[] = []) => ({ momento, que, kcal, proteina_g: Math.round(kcal / 20), dias });
const WEEKLY = [plate('desayuno', 'Avena (40 g) con leche', 400), plate('comida', '80 g de lentejas con verduras', 700), plate('merienda', 'Yogur con nueces', 200), plate('cena', 'Tortilla francesa', 600), plate('cena', 'Merluza con patata', 800)];
const last = (world: World): Meal => world.doc('meals').meals.at(-1);

test('what he eats is noted with its kcal, and with a diet she says how the day goes', async () => {
  const world = new World();
  assert.equal(await eat({ que: 'dos huevos y una tostada', kcal: 320 }), 'Apuntado: dos huevos y una tostada, unas 320 kcal.');
  assert.deepEqual(last(world), { id: last(world).id, at: NOW.toISOString(), moment: 'comida', text: 'Dos huevos y una tostada', kcal: 320, protein: 15, about: true });
  await use('dieta', { hacer: 'guardar', comidas: WEEKLY });
  assert.equal(await eat({ que: 'un yogur', kcal: 120 }, 'me he comido un yogur de 120 calorías'), 'Apuntado: un yogur, 120 kcal. Llevas 440 de 2.000.');
  assert.equal(last(world).about, undefined, 'the figure is his');
  assert.equal(await eat({ que: 'Pizza', momento: 'cena', cuando: 'ayer', kcal: 900 }), 'Apuntado: pizza, unas 900 kcal.', 'the diet begins today: yesterday had none');
  assert.equal(last(world).at, '2026-12-21T20:30:00.000Z');
  assert.match(await eat({ kcal: 0 }), /Falta qué ha comido/);
  assert.match(await eat({ que: 'pan', cuando: 'cuando los astros' }), /No se entiende cuándo/);
  assert.match(await use('comidas', { apuntar: [{ que: 'pan' }] }), /kcal/, 'the model always has to work them out');
  assert.equal(await use('comidas', { apuntar: [{ que: 'pan', kcal: 80, proteina_g: 3 }, { que: 'queso', kcal: 110, proteina_g: 7 }] }), 'Apuntado: pan y queso, unas 190 kcal en total. Llevas 630 de 2.000.');
});

test('«he comido» is not always lunch, and dinner after midnight is of the day before', async () => {
  const world = new World();
  const evening = new Date('2026-12-22T17:10:00Z');
  await eat({ que: 'un plátano', momento: 'comida', kcal: 100 }, 'he comido un plátano', evening);
  assert.equal(last(world).moment, 'merienda');
  await eat({ que: 'lentejas', momento: 'comida', kcal: 600 }, 'hoy he comido lentejas', evening);
  assert.deepEqual([last(world).moment, last(world).at], ['comida', '2026-12-22T13:30:00.000Z']);
  await eat({ que: 'fruta', momento: 'comida', kcal: 80 }, 'para comer fruta', evening);
  assert.equal(last(world).moment, 'comida');
  await eat({ que: 'tortilla', cuando: 'ayer para cenar', momento: 'cena' });
  assert.equal(last(world).at, '2026-12-21T20:30:00.000Z');
  const late = new Date('2026-12-22T23:50:00Z');
  await eat({ que: 'pasta' }, 'he cenado pasta', late);
  assert.match(await use('comidas', { ver: 'hoy' }, await open('qué he comido hoy', late)), /^Hoy: lentejas, fruta, un plátano y pasta\. Hoy has comido unas 1\.080 kcal\.$/);
});

test('«lo que tocaba» is copied from his diet, and with several options he has to say which', async () => {
  const world = new World();
  assert.match(await eat({ segun_dieta: true }), /No tiene ninguna dieta/);
  await use('dieta', { hacer: 'guardar', comidas: WEEKLY });
  assert.equal(await eat({ segun_dieta: true, kcal: 1 }), 'Apuntado: lentejas con verduras, unas 700 kcal. Llevas 700 de 2.000.');
  const [lunch] = world.doc('diet').diets[0].meals.filter(({ moment }: DietMeal) => moment === 'comida');
  assert.equal(last(world).planned, lunch.id);
  assert.match(await eat({ segun_dieta: true, momento: 'cena' }), /Ese día no había ninguna dieta/, 'at lunch time, dinner is the one of yesterday');
  const at = (time: string) => new Date(`2026-12-22T${time}:00Z`);
  assert.equal(await eat({ segun_dieta: true }, 'he comido lo que tocaba', at('16:10')), 'Apuntado: yogur con nueces, unas 200 kcal. Llevas 900 de 2.000.');
  assert.match(await eat({ segun_dieta: true, momento: 'cena' }, 'he cenado lo de la dieta', at('20:30')), /varias opciones.*tortilla francesa o merluza con patata/);
  assert.equal(await eat({ segun_dieta: true, momento: 'cena', que: 'la segunda' }, 'he cenado la segunda', at('20:31')), 'Apuntado: merluza con patata, unas 800 kcal. Llevas 1.700 de 2.100.');
  assert.match(await eat({ segun_dieta: true, momento: 'media_manana' }), /no tiene nada a media mañana/);
});

test('correcting the last one, or the one he names', async () => {
  const world = new World();
  await eat({ que: 'un huevo', kcal: 80 });
  await eat({ que: 'pizza', cuando: 'ayer por la noche', kcal: 900 });
  assert.equal(await use('comidas', { corregir: { que: 'media pizza', kcal: 450, proteina_g: 20 } }), 'Cambiado: media pizza, unas 450 kcal.');
  assert.match(await use('comidas', { corregir: { cual: 'huevo', que: 'dos huevos' } }), /Di también las kcal/);
  assert.equal(await use('comidas', { corregir: { cual: 'huevo', que: 'dos huevos', kcal: 160 } }), 'Cambiado: dos huevos, unas 160 kcal.');
  assert.equal(await use('comidas', { corregir: { cual: 'huevos', kcal: 200 } }, await open('eran 200 kcal')), 'Cambiado: dos huevos, 200 kcal.');
  await use('comidas', { corregir: { cual: 'huevos', momento: 'desayuno' } });
  assert.deepEqual(world.doc('meals').meals.map(({ text, moment, kcal }: Meal) => [text, moment, kcal]), [['Dos huevos', 'desayuno', 200], ['Media pizza', 'cena', 450]]);
  assert.match(await use('comidas', { corregir: { cual: 'sushi', kcal: 1 } }), /Lo último: Media pizza; Dos huevos/);
  assert.equal(await use('comidas', { borrar: 'la cena de ayer' }), 'Quitado de lo que has comido: media pizza.');
  assert.equal(world.doc('meals').meals.length, 1);
});

test('a diet from a photo: what it says, what it lacks and since when', async () => {
  const world = new World();
  const photo = { name: 'dieta.jpg', mime: 'image/jpeg', data: 'aa==' };
  const save = async (args: object, said = 'esta es mi dieta nueva', files = [photo]) => {
    const out = await runTool('dieta', { hacer: 'guardar', ...args }, await open(said, NOW, files));
    // From a photo she asks first; his yes is what saves it.
    const done = out.ask ? await runApproved(out.ask.run, await open('sí, guárdala')) : out;
    return done.done ?? JSON.stringify(done.result);
  };
  assert.equal(await save({ comidas: WEEKLY }), 'Guardada tu dieta, desde hoy: la semana entera, unas 2.000 kcal al día. Es la que está en marcha.');
  assert.match(await save({}), /No has leído ninguna comida/);
  const half = [plate('comida', 'Pollo con arroz', 700, ['lunes', 'martes']), plate('cena', 'Sopa', 400, ['lunes', 'martes'])];
  assert.equal(await save({ comidas: half, nombre: 'Volumen', kcal_dia: 2200, desde: 'el lunes' }), 'Guardada tu dieta «Volumen», empieza el lunes: 2 días, 2.200 kcal al día. De miércoles, jueves, viernes, sábado y domingo no pone nada.');
  // The second page, a moment later, completes the first one.
  const rest = [plate('comida', 'Lentejas', 700, ['miercoles', 'jueves', 'viernes', 'sabado', 'domingo']), plate('cena', 'Pescado', 400, ['miercoles', 'jueves', 'viernes', 'sabado', 'domingo'])];
  assert.equal(await save({ comidas: rest, desde: 'el lunes' }), 'Guardada tu dieta «Volumen», empieza el lunes: la semana entera, 2.200 kcal al día.');
  assert.deepEqual(world.doc('diet').diets.map(({ name, from, meals }: Diet) => [name, from, meals.length]), [['Mi dieta', '2026-12-22', 5], ['Volumen', '2026-12-28', 4]]);
  assert.equal(await save({ kcal_dia: 1900, proteina_dia_g: 140, desde: 'noviembre' }, 'mi dieta desde noviembre son 1900 kcal', []), 'Guardada tu dieta, desde el 1 de noviembre: 1.900 kcal y 140 g de proteína al día. Es la que está en marcha.');
  assert.equal(world.doc('diet').diets.at(-1).from, '2026-11-01', 'not next November');
});

test('the dishes add up to what the diet says a day is', async () => {
  const world = new World();
  await use('dieta', { hacer: 'guardar', comidas: WEEKLY, kcal_dia: 2200 });
  const total = () => lookOne('2026-12-22', { meals: [], diets: world.doc('diet').diets }, MADRID).slots.reduce((sum, { plan }) => sum + plan!.kcal, 0);
  assert.equal(total(), 2200, 'following it to the letter is not eating less');
  await use('dieta', { hacer: 'guardar', comidas: WEEKLY, kcal_dia: 2060 });
  assert.equal(total(), 2000, 'close enough: its own figures are left alone');
  await use('dieta', { hacer: 'guardar', comidas: WEEKLY, kcal_dia: 4000 });
  assert.equal(total(), 2000, 'half of the diet is missing: no yogurt has 400 kcal');
});

test('changing one thing leaves the other days as they were', async () => {
  const world = new World();
  await use('dieta', { hacer: 'guardar', comidas: WEEKLY });
  const dinners = () => world.doc('diet').diets[0].meals.filter(({ moment }: DietMeal) => moment === 'cena').map(({ text, days }: DietMeal) => `${text} ${days.join('')}`).sort();
  assert.equal(await use('dieta', { hacer: 'cambiar', comidas: [{ ...plate('cena', 'Tortilla de patata', 500, ['martes']), en_vez_de: 'merluza' }] }), 'Cambiado en tu dieta: los martes para cenar, tortilla de patata en vez de merluza, unas 500 kcal.');
  assert.deepEqual(dinners(), ['Merluza con patata 134567', 'Tortilla de patata 2', 'Tortilla francesa ']);
  await use('dieta', { hacer: 'cambiar', comidas: [plate('cena', 'Pizza', 900, ['sabado'])] });
  assert.deepEqual(dinners(), ['Merluza con patata 13457', 'Pizza 6', 'Tortilla de patata 2', 'Tortilla francesa 123457']);
  await use('dieta', { hacer: 'cambiar', comidas: [{ ...plate('cena', 'Sopa', 300), otra_opcion: true }] });
  assert.equal(dinners().length, 5);
  assert.equal(await use('dieta', { hacer: 'cambiar', comidas: [{ momento: 'merienda' }] }), 'Cambiado en tu dieta: fuera la merienda todos los días.');
  assert.ok(!world.doc('diet').diets[0].meals.some(({ moment }: DietMeal) => moment === 'merienda'));
  assert.match(await use('dieta', { hacer: 'cambiar', comidas: [{ que: 'x', en_vez_de: 'sushi', kcal: 1 }] }), /No veo «sushi».*Hay: todos los días, Avena/);
  assert.equal(await use('dieta', { hacer: 'cambiar', kcal_dia: 2100 }), 'Cambiado en tu dieta: 2.100 kcal al día.');
  assert.match(await use('dieta', { hacer: 'cambiar' }), /Falta qué/);
});

test('what he is meant to eat today, tomorrow or for dinner', async () => {
  const world = new World();
  assert.match(await use('dieta', { hacer: 'ver' }), /No tiene ninguna dieta guardada.*recetas/);
  await use('dieta', { hacer: 'guardar', comidas: [...WEEKLY.slice(1), plate('desayuno', 'Tostada', 300, ['martes'])] });
  const aloud = async () => use('dieta', { hacer: 'ver' }, createContext((await open()).store, { now: NOW, timeZone: MADRID, said: 'qué me toca comer', channel: 'alexa' }));
  assert.equal(await aloud(), 'Hoy te toca: para desayunar, tostada; para comer, lentejas con verduras; para merendar, yogur con nueces; para cenar, tortilla francesa o merluza con patata.');
  assert.equal(await use('dieta', { hacer: 'ver' }), 'Hoy te toca: para comer, lentejas con verduras; para cenar, tortilla francesa o merluza con patata.', 'the rest is on the screen');
  await eat({ que: 'tostada', momento: 'desayuno' });
  await eat({ segun_dieta: true });
  assert.equal(await use('dieta', { hacer: 'ver' }), 'Te queda: para cenar, tortilla francesa o merluza con patata. Llevas 1.000 de 1.900.');
  assert.equal(await use('dieta', { hacer: 'ver', momento: 'cena' }), 'Para cenar puedes elegir: tortilla francesa o merluza con patata.');
  assert.equal(await use('dieta', { hacer: 'ver', momento: 'comida', cuando: 'mañana' }), 'Mañana, para comer te toca lentejas con verduras, unas 700 kcal.');
  assert.equal(await use('dieta', { hacer: 'ver', momento: 'desayuno', cuando: 'mañana' }), 'Mañana tu dieta no tiene nada para desayunar.');
  void world;
});

test('how it goes: this week or, when it has just begun, the last one', async () => {
  const world = new World();
  world.list('user_preferences_helen_meals', '', { helen: { meals: [...day('2026-12-14', 2100), ...day('2026-12-16', 2600), ...day('2026-12-18', 2300)] } });
  const ask = async (args: object = {}, said = 'cómo voy con la dieta') => use('dieta', { hacer: 'comparar', ...args }, await open(said));
  assert.equal(await ask(), 'La semana pasada comiste 2.330 kcal de media en los 3 días que hay completos. No tengo tu dieta para compararlo: mándame una foto o un PDF y la guardo.');
  world.list('user_preferences_helen_diet', '', { helen: { diets: [diet(MENU)] } });
  assert.equal(await ask(), 'La semana pasada comiste 2.330 kcal de media en los 3 días que hay completos, unas 330 más de lo previsto. Te pasaste sobre todo en las cenas; el miércoles fue el día más alto.');
  assert.match(await ask({ cuando: 'esta semana' }), /^Esta semana no has apuntado nada/);
  assert.match(await ask({ cuando: 'diciembre' }), /^En diciembre llevas 2\.330 kcal de media en los 3 días .* el miércoles 16 fue el día más alto\.$/);
  assert.match(await ask({ cuando: 'el miércoles' }), /^El 16 de diciembre comiste unas 2\.600 kcal, 600 más de lo previsto\. Te pasaste sobre todo en la cena\.$/);
  const details = JSON.parse(await ask({}, 'cuánta proteína como de media con la dieta'));
  assert.deepEqual([details.media_al_dia.proteina_g, details.dias, details.por_momento.Cena], [40, { por_encima: 2, por_debajo: 0, en_su_sitio: 1 }, '+333 kcal de media, 3 veces']);
  assert.match(await ask({ cuando: 'mañana' }), /No se entiende el periodo/);
  assert.equal(await use('dieta', { hacer: 'quitar' }), 'Quitada la dieta «Definición». Lo que has comido sigue apuntado.');
});

test('the buttons write the same things, and nothing that makes no sense', async () => {
  const world = new World();
  const tap = async (request: unknown) => act(actionSchema.parse(request), await open());
  await tap({ action: 'saveDiet', diet: { name: 'Mía', from: '2026-12-22', meals: MENU } });
  await tap({ action: 'saveMeal', meal: { id: 'a', at: '2026-12-22T15:00:00+01:00', moment: 'cena', text: ' Tortilla ', kcal: 600, about: true, planned: 'tortilla' } });
  assert.deepEqual(last(world), { id: 'a', at: '2026-12-22T14:00:00.000Z', moment: 'cena', text: 'Tortilla', kcal: 600, about: true, planned: 'tortilla' });
  const state = await buildState(await open());
  assert.deepEqual([state.diets[0]!.meals.length, state.meals.length], [5, 1]);
  for (const bad of [
    { action: 'saveMeal', meal: { at: 'ayer', text: 'x' } },
    { action: 'saveMeal', meal: { at: NOW.toISOString(), text: '' } },
    { action: 'saveMeal', meal: { at: NOW.toISOString(), text: 'x', kcal: -1 } },
    { action: 'saveDiet', diet: { name: 'x', from: '2026-02-30', meals: MENU } },
    { action: 'saveDiet', diet: { name: 'x', from: '2026-12-22', meals: [{ ...MENU[0], days: [8] }] } },
    { action: 'saveDiet', diet: { name: 'x', from: '2026-12-22', meals: MENU, file: { id: 'x', url: 'javascript:alert(1)' } } },
  ])
    assert.equal(actionSchema.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 80));
  await assert.rejects(tap({ action: 'saveMeal', meal: { at: '2026-12-25T10:00:00Z', text: 'x' } }), /de hoy o de antes/);
  await assert.rejects(tap({ action: 'saveDiet', diet: { name: 'x', from: '2026-12-22', meals: [] } }), /necesita comidas/);
  await assert.rejects(tap({ action: 'saveDiet', diet: { name: 'x', from: '2026-12-22', until: '2026-12-01', meals: MENU } }), /antes de empezar/);
  await tap({ action: 'deleteMeal', id: 'a' });
  await tap({ action: 'deleteDiet', id: state.diets[0]!.id });
  assert.deepEqual([world.doc('meals').meals, world.doc('diet').diets], [[], []]);
});

// ---------------------------------------------------------------- without asking the model

const diets = (world: World, ...list: Diet[]) => world.list('user_preferences_helen_diet', '', { helen: { diets: list } });
const noted = (world: World, meals: Meal[]) => world.list('user_preferences_helen_meals', '', { helen: { meals } });

test('what he asks every day about eating is answered at once', async () => {
  const world = new World();
  const ask = async (text: string) => {
    const store = new RemoteStore(token());
    await store.load();
    return read(await all<ChatEvent>(talk({ request: { text }, store, channel: 'web', timeZone: MADRID, now: NOW }))).text;
  };
  diets(world, diet(MENU));
  noted(world, [ate('2026-12-22', 'desayuno', 400), ...day('2026-12-21', 2500)]);
  assert.equal(await ask('A ver Helen, ¿qué me toca comer hoy?'), 'Te queda: para comer, lentejas; para cenar, tortilla o merluza. Llevas 400 de 2.000.');
  assert.equal(await ask('¿Qué ceno hoy?'), 'Para cenar puedes elegir: tortilla o merluza.');
  assert.equal(await ask('qué me toca desayunar mañana'), 'Mañana, para desayunar te toca avena, unas 400 kcal.');
  assert.equal(await ask('cuántas kcal llevo'), 'Hoy llevas unas 400 kcal de 2.000.');
  assert.equal(await ask('cómo voy con la dieta'), 'Esta semana solo hay un día completo, el lunes: unas 2.500 kcal, 500 más de lo previsto. Te pasas sobre todo en las cenas.');
  assert.equal(world.asked.length, 0);
  diets(world);
  world.replies = [say('Mira esta receta.')];
  await ask('¿Qué ceno hoy?');
  assert.equal(world.asked.length, 1, 'without a diet it is a question for the model');
});

test('she knows what he is meant to eat, and only offers these tools when he talks about food', async () => {
  const world = new World();
  const names = async (said: string, files?: Attachment[]) => toolDeclarations(await open(said, NOW, files)).map(({ name }) => name).filter((name) => name === 'dieta' || name === 'comidas');
  assert.deepEqual(await names('qué tengo hoy'), []);
  for (const said of ['me he zampado una pizza', 'acabo de cenar', 'cuántas calorías llevo', 'qué me toca comer', 'he merendado', 'cambia mi dieta']) assert.deepEqual(await names(said), ['comidas', 'dieta'], said);
  assert.deepEqual(await names('', [{ name: 'a.jpg', mime: 'image/jpeg', data: '' }]), ['comidas', 'dieta']);
  world.list('user_preferences_helen_chat', '', { helen: { turns: [{ id: 'h', at: NOW.toISOString(), channel: 'cron', role: 'helen', text: 'Me falta la cena.' }], usage: { day: '', tokens: 0 } } });
  assert.deepEqual(await names('unos macarrones'), ['comidas', 'dieta'], 'he is answering her');

  assert.ok(!situation(await open()).includes('Hoy en su dieta'));
  diets(world, diet(MENU));
  noted(world, [ate('2026-12-22', 'desayuno', 400)]);
  assert.match(situation(await open()), /\nHoy en su dieta: desayuno, avena \(apuntado\); comida, lentejas; merienda, yogur; cena, tortilla o merluza\n/);
});

test('in the good morning, what there is to eat; at the end of the day, how it went or what is missing', async () => {
  const world = new World();
  const night = async (meals: Meal[]) => {
    noted(world, meals);
    return dietNight(await open('', new Date('2026-12-22T21:00:00Z')));
  };
  assert.deepEqual([dietMorning(await open()), await night(day('2026-12-22', 2000))], ['', ''], 'without a diet, nothing new');
  diets(world, diet(MENU));
  assert.equal(dietMorning(await open()), 'Para comer, lentejas; para cenar, tortilla o merluza.');
  assert.equal(await night(day('2026-12-22', 2000).slice(0, 3)), 'Hoy llevas unas 1.300 kcal de 2.000. Me falta la cena.');
  assert.equal(await night(day('2026-12-22', 2400)), 'Hoy has comido unas 2.400 kcal, 400 más de lo previsto. Te pasas sobre todo en la cena.');
  assert.equal(await night(day('2026-12-21', 2000)), 'Hoy no me has dicho qué has comido.');
  assert.equal(await night(day('2026-12-10', 2000)), '', 'he has stopped noting: she does not insist');
});

// ---------------------------------------------------------------- the Excel

test('the Excel has the week, what he ate and how the two compare, with his dates and not those of the server', async () => {
  const world = new World();
  const meals = [...day('2026-12-14', 2600), ate('2026-12-15', 'comida', 700), { id: 'x', at: '2026-12-21T23:30:00.000Z', text: '=Pizza', kcal: 900, protein: 30, about: true as const }];
  noted(world, meals);
  const book = () => BOOKS.flatMap((make) => make(ctx)).filter(({ folder }) => folder === 'Dieta');
  let ctx = await open();
  assert.deepEqual(book(), [], 'without a diet nobody asked for one');
  diets(world, diet(MENU));
  ctx = await open();
  const [{ name, always, sheets }] = (book()) as [Book];
  assert.deepEqual([name, always, sheets.map((sheet) => [sheet.name, sheet.rows.length])], ['Dieta y comidas', true, [['Dieta', 35], ['Comidas', 6], ['Comparación', 3], ['Resumen', 3]]]);
  const [menu, eaten, compared, summary] = sheets as [Sheet, Sheet, Sheet, Sheet];
  assert.deepEqual(menu.rows[0], ['Lunes', 'Desayuno', 'avena', 400, 20]);
  assert.deepEqual(eaten.rows.at(-1), [{ value: '2026-12-22', as: 'date' }, '0:30', 'Cena', '=Pizza', 900, 30, 'sí'], 'half past midnight in Madrid');
  assert.deepEqual(compared.rows[0], [{ value: '2026-12-14', as: 'date' }, 'lunes', 2000, 2600, 600, '']);
  assert.deepEqual(compared.rows[1]!.slice(2), [700, 700, 0, 'desayuno y cena']);
  assert.deepEqual(summary.rows.map(([period, days, whole, kcal]) => [period, days, whole, kcal]), [['Diciembre de 2026', 3, 1, 2600], ['Semana del 21 de diciembre', 1, 0, 900], ['Semana del 14 de diciembre', 2, 1, 2600]]);
  for (const sheet of sheets) for (const row of sheet.rows) assert.equal(row.length, sheet.head.length, sheet.name);
  assert.ok((await toXlsx(sheets)).length > 1000);
});
