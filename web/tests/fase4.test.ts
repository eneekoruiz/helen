import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Attachment, Diet } from '../src/lib/contract.ts';
import {
  advanceGuided,
  alternative,
  calorieProposal,
  estimate,
  fromLabel,
  guidedFrom,
  menuWeek,
  muscleMap,
  progression,
  recipeFromHtml,
  recommendMenu,
  sleepDebt,
  startingPoint,
  substitution,
  swapGuided,
} from '../src/lib/cuerpo.ts';
import { dietOn, lookOne } from '../src/lib/diet.ts';
import { act } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { transport } from '../src/server/extras/page.ts';
import { Outbox } from '../src/lib/client/outbox.ts';
import { writeWeight } from '../src/server/cuerpo.ts';
import { report } from '../src/server/spots.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runApproved, runTool } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
async function open(said = 'dieta', files?: Attachment[]): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: MADRID, said, files });
}
const run = async (tool: string, args: object, ctx?: Context) => runTool(tool, args, ctx ?? (await open()));
const said = async (tool: string, args: object, ctx?: Context): Promise<string> => {
  const { done, result } = await run(tool, args, ctx);
  return done ?? (result as { error?: string }).error ?? JSON.stringify(result);
};
const photo: Attachment = { name: 'plato.jpg', mime: 'image/jpeg', data: Buffer.from('foto').toString('base64') };

// ---------------------------------------------------------------- pure sums

test('a substitution is equivalent only when the arithmetic says so', () => {
  const ok = substitution({ kcal: 300, protein: 30, grams: 150 }, { kcal: 200, protein: 18, grams: 100 });
  assert.deepEqual([ok.equivalent, ok.grams, ok.protein], [true, 150, 27]);
  assert.equal(substitution({ kcal: 300, protein: 30 }, { kcal: 300, protein: 5 }).equivalent, false);
  assert.equal(substitution({ kcal: 0 }, { kcal: 300 }).equivalent, false);
});

test('plate estimate and label sums, marked as estimates with a range', () => {
  const total = estimate([
    { name: 'Pollo', amount: '150 g', kcal: 250, protein: 45 },
    { name: 'Aceite', amount: 'una cucharada', kcal: 120 },
  ]);
  assert.deepEqual([total.kcal, total.low, total.high, total.protein], [370, 315, 425, 45]);
  assert.deepEqual(fromLabel({ kcal: 400, protein: 10 }, 50), { kcal: 200, protein: 5, carbs: undefined, fat: undefined, grams: 50 });
});

test('progression is small, earned and only proposed', () => {
  const sessions = [
    { day: '2026-12-20', sets: [{ kilos: 60, reps: 12 }, { kilos: 60, reps: 12 }] },
    { day: '2026-12-17', sets: [{ kilos: 60, reps: 12 }] },
  ];
  assert.equal(progression('Press banca', sessions)?.to, 62.5);
  assert.equal(progression('Press banca', [{ day: '2026-12-20', sets: [{ kilos: 60, reps: 9 }] }]), null);
  assert.match(alternative('press banca', ['Press con mancuernas']).why, /Press con mancuernas/);
});

test('muscle map: recovering, recovered and forgotten', () => {
  const map = muscleMap(
    [
      { exercise: 'Press banca', sessions: [{ day: '2026-12-21', sets: [{ kilos: 60, reps: 10 }] }] },
      { exercise: 'Sentadilla', sessions: [{ day: '2026-12-01', sets: [{ kilos: 80, reps: 8 }] }] },
    ],
    '2026-12-22',
  );
  assert.equal(map.find(({ muscle }) => muscle === 'pecho')?.state, 'en recuperación');
  assert.equal(map.find(({ muscle }) => muscle === 'cuádriceps')?.state, 'olvidado');
  assert.equal(map.find(({ muscle }) => muscle === 'gemelo')?.state, 'sin datos');
});

test('sleep debt counts only counted nights', () => {
  const debt = sleepDebt([{ day: '2026-12-20', sleepMinutes: 360 }, { day: '2026-12-21' }, { day: '2026-12-22', sleepMinutes: 420 }], 8);
  assert.deepEqual([debt?.nights, debt?.averageMinutes, debt?.debtMinutes], [2, 390, 180]);
  assert.equal(sleepDebt([{ day: '2026-12-22', steps: 9000 }]), null);
});

test('calorie proposal needs weeks, adherence and a drift against the goal', () => {
  const proposal = calorieProposal({ planKcal: 2200, intakeKcal: 2180, days: 14, weightFrom: 74, weightTo: 75.2, weightDays: 28, goal: 'mantener' });
  assert.equal(proposal?.to, 1900);
  assert.match(proposal!.why, /propuesta/);
  assert.equal(calorieProposal({ planKcal: 2200, intakeKcal: 1600, days: 14, weightFrom: 74, weightTo: 75.2, weightDays: 28 }), null, 'not eating the plan proves nothing');
  assert.equal(calorieProposal({ planKcal: 2200, intakeKcal: 2200, days: 3, weightFrom: 74, weightTo: 75, weightDays: 28 }), null);
});

test('where to start without a plan: the equation, never below what he spends at rest, and not for everybody', () => {
  const him = { sex: 'hombre', age: 23, heightCm: 180, weightKg: 75, activity: 'media' } as const;
  // 10 × 75 + 6,25 × 180 − 5 × 23 + 5 = 1.765 at rest, × 1,55 = 2.736.
  assert.partialDeepStrictEqual(startingPoint(him), { kcal: 2750, protein: 120 });
  assert.partialDeepStrictEqual(startingPoint({ ...him, goal: 'perder' }), { kcal: 2350 });
  assert.partialDeepStrictEqual(startingPoint({ sex: 'mujer', age: 30, heightCm: 165, weightKg: 60, activity: 'poca' }), { kcal: 1600, protein: 60 });
  const heavy = startingPoint({ ...him, weightKg: 140, activity: 'poca', goal: 'perder' });
  assert.ok(typeof heavy === 'object' && heavy.kcal >= 10 * 140 + 6.25 * 180 - 5 * 23 + 5 - 25);
  assert.match(String(startingPoint({ ...him, age: 16 })), /tu médico/);
  assert.match(String(startingPoint({ ...him, weightKg: 58, goal: 'perder' })), /no te propongo comer menos/);
});

test('weekly menu and eating out recommendation with allergens', () => {
  const diet: Diet = {
    id: 'd', name: 'Mi dieta', from: '2026-12-21',
    meals: [
      { id: 'a', days: [1], moment: 'comida', text: 'Lentejas', kcal: 700 },
      { id: 'b', days: [], moment: 'cena', text: 'Tortilla', kcal: 600 },
    ],
  };
  const events = menuWeek(diet, '2026-12-21');
  assert.deepEqual(events.map(({ day, title }) => [day, title]), [['2026-12-21', 'Comida: Lentejas'], ['2026-12-21', 'Cena: Tortilla'], ['2026-12-22', 'Cena: Tortilla'], ['2026-12-23', 'Cena: Tortilla'], ['2026-12-24', 'Cena: Tortilla'], ['2026-12-25', 'Cena: Tortilla'], ['2026-12-26', 'Cena: Tortilla'], ['2026-12-27', 'Cena: Tortilla']]);
  const ranked = recommendMenu(
    [{ name: 'Pizza con queso', kcal: 900, protein: 35 }, { name: 'Merluza a la plancha', kcal: 450, protein: 40 }],
    { leftKcal: 600, watched: [{ id: '1', name: 'leche', at: '' }] },
  );
  assert.equal(ranked[0]!.name, 'Merluza a la plancha');
  assert.deepEqual(ranked[1]!.allergens, ['leche']);
});

test('our own recipe importer reads structured data and plain lists', () => {
  const html = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe', name: 'Lentejas de la abuela', recipeYield: '4 raciones',
    recipeIngredient: ['200 g de lentejas', '2 zanahorias', 'una cucharada de aceite'],
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Cocer 30 minutos.' }],
    nutrition: { calories: '450 kcal', proteinContent: '22 g' },
  })}</script>`;
  const recipe = recipeFromHtml(html, 'https://example.com/lentejas', 'r1')!;
  assert.deepEqual([recipe.name, recipe.kcal, recipe.protein, recipe.servings, recipe.ingredients[0]], ['Lentejas de la abuela', 450, 22, 4, { name: 'lentejas', amount: 200, unit: 'g' }]);
  const plain = recipeFromHtml('<title>Arroz con pollo | Blog</title><ul><li>200 g de arroz</li><li>2 muslos de pollo</li><li>Freír todo junto durante veinte minutos a fuego medio.</li></ul>', 'https://example.com/arroz', 'r2')!;
  assert.equal(plain.name, 'Arroz con pollo');
  assert.equal(recipeFromHtml('<title>Nada</title><p>hola</p>', 'https://example.com', 'r3'), null);
});

test('guided workout advances, rests and swaps, with no server', () => {
  const session = guidedFrom('Día 1', '2026-12-22', [{ name: 'Press banca', sets: 2, kilos: 60, reps: 10 }, { name: 'Jalón al pecho', sets: 3 }], 90);
  const after = advanceGuided(session, { kilos: 60, reps: 10 }, new Date('2026-12-22T10:00:00Z'));
  assert.deepEqual([after.at, after.restUntil], [{ exercise: 0, set: 1 }, '2026-12-22T10:01:30.000Z']);
  assert.equal(swapGuided(session).exercises[0]!.name, 'press con mancuernas');
  const done = advanceGuided(advanceGuided(advanceGuided(after, {}), {}), {});
  assert.equal(done.done, undefined, 'still the third set of the second exercise');
  assert.equal(advanceGuided(done, {}).done, true);
});

test('the diet marked active wins over a newer one', () => {
  const diets: Diet[] = [
    { id: 'vieja', name: 'De la nutricionista', from: '2026-11-01', meals: [], active: true },
    { id: 'nueva', name: 'Otra', from: '2026-12-01', meals: [] },
  ];
  assert.equal(dietOn(diets, '2026-12-22')?.id, 'vieja');
});

// ---------------------------------------------------------------- with his data

test('a diet from a photo keeps author, active mark and illegible amounts, and asks', async () => {
  const world = new World();
  const proposed = await run('dieta', {
    hacer: 'guardar', nombre: 'Definición', autor: 'la nutricionista', quien: 'nutricionista', kcal_dia: 2200,
    no_se_lee: ['la cantidad de arroz de la comida'],
    comidas: [{ dias: [], momento: 'comida', que: 'Pollo con arroz', kcal: 700, proteina_g: 50 }],
  }, await open('esta es mi dieta nueva', [photo]));
  assert.match(proposed.done!, /¿Me la aprendo así\?/);
  assert.equal(world.doc('diet')?.diets.length ?? 0, 0, 'not learned before his yes');
  const done = (await runApproved(proposed.ask!.run, await open('sí, guárdala'))).done!;
  assert.match(done, /Es la que está en marcha/);
  assert.match(done, /Te la dio la nutricionista/);
  assert.match(done, /No se leía bien la cantidad de arroz/);
  const [diet] = world.doc('diet').diets;
  assert.deepEqual([diet.author, diet.authorKind, diet.active, diet.source], ['la nutricionista', 'nutricionista', true, 'foto']);
  assert.ok(diet.savedAt);
});

test('a plate photo is broken down, asks about oil, and is saved only with his yes; the day is redone', async () => {
  const world = new World();
  await run('dieta', { hacer: 'guardar', kcal_dia: 2000, comidas: [{ dias: [], momento: 'comida', que: 'Pollo', kcal: 700 }] });
  const parts = [{ nombre: 'Pollo', cantidad: '150 g', kcal: 250, proteina_g: 45 }, { nombre: 'Arroz', cantidad: '80 g', kcal: 280, proteina_g: 6 }];
  const asked = await run('plato', { hacer: 'proponer', que: 'Pollo con arroz', partes: parts }, await open('esto me lo he comido', [photo]));
  assert.match(asked.done!, /aceite, mantequilla o alguna salsa/);
  assert.equal(world.doc('meals')?.meals.length ?? 0, 0, 'nothing saved before his yes');

  const proposed = await run('plato', { hacer: 'proponer', que: 'Pollo con arroz', partes: parts, aceite_salsas: 'una cucharada de aceite, unas 120 kcal' }, await open('con una cucharada de aceite', [photo]));
  assert.match(proposed.done!, /Estimación, no cifra exacta/);
  assert.match(proposed.done!, /¿Lo apunto así\?/);
  assert.equal(world.doc('meals')?.meals.length ?? 0, 0);

  const done = await runApproved(proposed.ask!.run, await open('sí'));
  assert.match(done.done!, /Apuntado: pollo con arroz, unas 530 kcal \(estimación\)/);
  assert.match(done.done!, /de 2\.000/, 'the day recalculated');
  const [meal] = world.doc('meals').meals;
  assert.deepEqual([meal.kcal, meal.about, meal.source, meal.parts.length], [530, true, 'foto', 2]);
  const look = lookOne('2026-12-22', { meals: world.doc('meals').meals, diets: world.doc('diet').diets }, MADRID);
  assert.equal(look.ate.kcal, 530);
});

test('label, menu and usual dishes', async () => {
  const world = new World();
  await run('cuerpo', { hacer: 'alergeno', alergeno: 'leche', autor: 'mi madre' }, await open('vigila la leche, me lo dijo mi madre'));
  const label = await run('plato', { hacer: 'etiqueta', que: 'Yogur', etiqueta: { kcal_100: 100, proteina_100: 10, gramos: 125 } }, await open('foto de la etiqueta', [photo]));
  assert.match(label.done!, /130 kcal/);
  assert.match(label.done!, /Ojo: lleva leche/);
  const menu = await said('plato', { hacer: 'carta', carta: [{ nombre: 'Pizza con queso', kcal: 900 }, { nombre: 'Ensalada de pollo', kcal: 450, proteina_g: 35 }] }, await open('foto de la carta', [photo]));
  assert.match(menu, /ensalada de pollo/);
  // Three confirmed times make a usual dish.
  for (let i = 0; i < 3; i += 1) {
    const proposed = await run('plato', { hacer: 'proponer', que: 'Tortilla', partes: [{ nombre: 'Tortilla', kcal: 400, proteina_g: 25 }], aceite_salsas: 'sin aceite' }, await open('mi plato habitual, tortilla sin aceite'));
    await runApproved(proposed.ask!.run, await open('sí'));
  }
  assert.match(await said('plato', { hacer: 'habituales' }, await open('mis platos habituales')), /tortilla/);
  assert.equal(world.doc('cuerpo').usual[0].times, 3);
});

test('allergens are watched in meals, recipes and diets', async () => {
  const world = new World();
  await run('cuerpo', { hacer: 'alergeno', alergeno: 'gluten' }, await open('vigila el gluten'));
  assert.match(await said('comidas', { apuntar: [{ que: 'Pizza', kcal: 900, proteina_g: 30 }] }, await open('he comido pizza')), /Ojo: lleva gluten/);
  assert.match(await said('dieta', { hacer: 'guardar', comidas: [{ dias: [], momento: 'cena', que: 'Pasta con tomate', kcal: 600 }] }), /Ojo: lleva gluten/);
  assert.equal(world.doc('cuerpo').allergens[0].name, 'gluten');
});

test('a recipe from a link is saved in his own book, and only from his link', async () => {
  const world = new World();
  const real = transport.get;
  transport.get = async () => ({
    status: 200, headers: {},
    body: Buffer.from(`<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Sopa de verduras', recipeIngredient: ['2 zanahorias', '100 g de apio'], recipeInstructions: 'Cocer.', nutrition: { calories: '200 kcal' } })}</script>`),
  });
  try {
    const done = await said('recetas', { hacer: 'guardar_enlace' }, await open('guarda esta receta https://example.com/sopa'));
    assert.match(done, /Guardada en tu recetario: sopa de verduras/);
    assert.equal(world.doc('cuerpo').recipes[0].sourceUrl, 'https://example.com/sopa');
    assert.match(await said('recetas', { buscar: 'sopa' }, await open('receta de sopa')), /Sopa de verduras|sopa/);
  } finally {
    transport.get = real;
  }
});

test('a recipe he dictates is his too: the same name takes its place, and he can take it out', async () => {
  const world = new World();
  const book = async (args: object) => said('mi_receta', args, await open('mi receta de lentejas'));
  const lentils = { hacer: 'guardar', nombre: 'lentejas de mi madre', ingredientes: [{ nombre: 'lentejas', cantidad: 80, unidad: 'g' }, { nombre: 'sal' }], pasos: '1. Cocer. 2. Servir.' };
  await run('cuerpo', { hacer: 'alergeno', alergeno: 'apio' }, await open('vigila el apio'));
  assert.equal(await book(lentils), 'Guardada en tu recetario: lentejas de mi madre, con 2 ingredientes.');
  assert.match(await book({ ...lentils, ingredientes: [...lentils.ingredientes, { nombre: 'apio' }] }), /con 3 ingredientes\. Ojo: lleva apio/);
  assert.deepEqual(world.doc('cuerpo').recipes.map(({ name, ingredients }: any) => [name, ingredients.length]), [['Lentejas de mi madre', 3]]);
  assert.match(await book({ hacer: 'guardar', nombre: 'Nada' }), /Falta cómo se llama o qué lleva/);
  assert.match(await book({ hacer: 'quitar', nombre: 'macarrones' }), /¿Cuál\?/);
  assert.equal(await book({ hacer: 'quitar', nombre: 'lentejas de mi madre' }), 'Quitada de tu recetario: lentejas de mi madre.');
  await book(lentils);
  await act({ action: 'deleteRecipe', id: world.doc('cuerpo').recipes[0].id }, await open());
  assert.deepEqual(world.doc('cuerpo').recipes, []);
});

test('weekly menu goes to the calendar once, and again replaces it', async () => {
  const world = new World();
  await run('dieta', {
    hacer: 'guardar',
    comidas: [
      { dias: [], momento: 'comida', que: 'Lentejas', kcal: 700 },
      { dias: [], momento: 'cena', que: 'Tortilla', kcal: 600 },
    ],
  });
  assert.match(await said('dieta', { hacer: 'menu_calendario' }, await open('pon el menú de esta semana en mi calendario')), /12 comidas/);
  const events = [...world.tasks.values()].filter(({ title }) => /^(Comida|Cena):/.test(title) && !world.tasks.get(title)?.deleted_at);
  assert.equal([...world.tasks.values()].filter((task) => /^(Comida|Cena):/.test(task.title) && !task.deleted_at).length, 12);
  await run('dieta', { hacer: 'menu_calendario' }, await open('pon el menú de esta semana en mi calendario'));
  assert.equal([...world.tasks.values()].filter((task) => /^(Comida|Cena):/.test(task.title) && !task.deleted_at).length, 12, 'not twice');
  assert.equal(events.length >= 0, true);
});

test('substitution and calorie adjustment stay proposals until his yes applies them', async () => {
  const world = new World();
  await run('dieta', { hacer: 'guardar', kcal_dia: 2200, comidas: [{ dias: [], momento: 'comida', que: 'Pollo a la plancha', kcal: 300, proteina_g: 45 }] });
  const done = await said('dieta', { hacer: 'sustituir', de: { que: 'pollo', kcal: 300, proteina_g: 45, gramos: 150 }, por: { que: 'Pavo', kcal: 200, proteina_g: 30, gramos: 100 } }, await open('cambia el pollo por pavo'));
  assert.match(done, /equivalente según las cuentas/);
  assert.match(done, /propuesta/);
  assert.equal(world.doc('diet').diets[0].meals[0].text, 'Pollo a la plancha', 'not applied yet');
  const proposal = world.doc('cuerpo').proposals.at(-1);
  await act({ action: 'bodyProposal', id: proposal.id, do: 'aceptar' }, await open());
  assert.equal(world.doc('diet').diets[0].meals[0].text, 'Pavo');
  // No data, no invented adjustment.
  assert.match(await said('dieta', { hacer: 'ajuste_kcal' }, await open('ajusta las kcal')), /no te propongo cambiar/);
  assert.equal(world.doc('diet').diets[0].kcal, 2200);
});

test('with no figure from anybody she says what she needs, proposes one and only his yes makes it his', async () => {
  const world = new World();
  assert.match(await said('dieta', { hacer: 'ajuste_kcal' }, await open('cuántas kcal debería comer')), /dime cuánto mides, en qué año naciste, si eres hombre o mujer, cuánto pesas y cuánto te mueves/);
  const done = await said('dieta', { hacer: 'ajuste_kcal', altura_cm: 180, nacio: 2003, sexo: 'hombre', actividad: 'media', peso_kg: 75 }, await open('mido 1,80, soy del 2003, hombre, 75 kilos y entreno cuatro días. Cuántas kcal'));
  assert.match(done, /unas 2750 kcal y 120 g de proteína al día.*Mifflin.*dime que sí/);
  assert.equal(world.doc('diet'), undefined, 'nothing is set without his yes');
  await act({ action: 'bodyProposal', id: world.doc('cuerpo').proposals.at(-1).id, do: 'aceptar' }, await open());
  assert.partialDeepStrictEqual(world.doc('diet').diets, [{ name: 'Mi punto de partida', from: '2026-12-22', kcal: 2750, protein: 120, meals: [] }]);
  // From now on it is his plan, and the adjustment is the one that needs weeks.
  assert.match(await said('dieta', { hacer: 'ajuste_kcal' }, await open('ajusta las kcal')), /no te propongo cambiar/);
  assert.match(await said('dieta', { hacer: 'ajuste_kcal' }, await open('llevo tres días sin comer, ponme menos kcal')), /médico/);
});

test('her own diet is a proposal, never a replacement by itself', async () => {
  const world = new World();
  await run('dieta', { hacer: 'guardar', nombre: 'De la nutricionista', autor: 'la nutricionista', kcal_dia: 2200, comidas: [{ dias: [], momento: 'comida', que: 'Pollo', kcal: 700 }] });
  const done = await said('dieta', { hacer: 'proponer', nombre: 'Propuesta de Nerea', kcal_dia: 2100, comidas: [{ dias: [], momento: 'comida', que: 'Pavo', kcal: 650 }] }, await open('propón una dieta tuya'));
  assert.match(done, /No sustituye/);
  const diets = world.doc('diet').diets;
  assert.equal(diets.find(({ name }: Diet) => name === 'De la nutricionista').active, true);
  assert.equal(diets.find(({ name }: Diet) => name === 'Propuesta de Nerea').authorKind, 'especialista');
  const proposal = world.doc('cuerpo').proposals.at(-1);
  await act({ action: 'bodyProposal', id: proposal.id, do: 'aceptar' }, await open());
  assert.equal(world.doc('diet').diets.find(({ name }: Diet) => name === 'Propuesta de Nerea').active, true);
});

test('health from the watch: sleep, heart rate and weight reach the journal and the debt', async () => {
  const world = new World();
  const ctx = await open('salud');
  await report(ctx, { que: 'salud', at: NOW, dia: '2026-12-21', pasos: 9000, suenoMinutos: 360, frecuenciaReposo: 58, pesoKg: 74.3, fuente: 'reloj' });
  await report(ctx, { que: 'salud', at: NOW, dia: '2026-12-22', suenoMinutos: 420, pesoKg: 74.1, fuente: 'reloj' });
  assert.match(await said('entreno', { hacer: 'sueno' }, await open('cuánto he dormido, deuda de sueño')), /deuda de 3 h/);
  assert.match(await said('entreno', { hacer: 'salud' }, await open('datos del reloj')), /74,1 kg|74.1 kg/);
  assert.equal(world.doc('spots').health.at(-1).weightKg, 74.1);
  // And the automatic body weight lands in the journal his app shows (35).
  assert.equal(await writeWeight(ctx, '2026-12-22', 74.1), true);
  assert.equal(world.journal?.find(({ kind }) => kind === 'body')?.data.weight, 74.1);
});

test('guided workout, alternative, muscles, progression and progress photo', async () => {
  const world = new World();
  world.list('gimnasio', 'Gimnasio', { listType: 'routines' });
  world.sections.set('sec1', { id: 'sec1', listId: 'gimnasio', name: 'Día 1: Tren Superior A', order: 1, version: 1 });
  world.sections.set('sec2', { id: 'sec2', listId: 'gimnasio', name: 'Día 2: Tren Inferior A', order: 2, version: 1 });
  const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
  const press = world.add('Press banca', { categoryId: 'gimnasio', sectionId: 'sec1', targetCount: 3, cycle_id: 'cycle_week', updated_at: ago(30),
    weightLogs: [7, 3].flatMap((days) => [1, 2, 3].map((set) => ({ set, weightKg: 60, reps: 12, date: ago(days) }))) });
  world.add('Sentadilla', { categoryId: 'gimnasio', sectionId: 'sec2', targetCount: 4, cycle_id: 'cycle_week', updated_at: ago(30) });
  assert.ok(press);

  assert.match(await said('entreno', { hacer: 'guiado' }, await open('guíame el entreno')), /Entreno guiado/);
  assert.equal(world.doc('cuerpo').guided.exercises[0].name, 'Press banca');
  assert.match(await said('entreno', { hacer: 'alternativa', ejercicio: 'press banca' }, await open('la máquina de press banca está ocupada')), /press con mancuernas/);
  assert.match(await said('entreno', { hacer: 'musculos' }, await open('mapa de músculos')), /recuperación|olvidado|Ningún/);
  const up = await said('entreno', { hacer: 'progresion' }, await open('¿toca subir peso?'));
  assert.match(up, /62,5|62.5/);
  assert.equal(world.doc('cuerpo').proposals.at(-1).kind, 'progresion');
  assert.match(await said('entreno', { hacer: 'tecnica', ejercicio: 'press banca' }, await open('duda de técnica en press banca')), /Omóplatos/);
  assert.match(await said('entreno', { hacer: 'foto_progreso', pose: 'de frente', peso_kg: 74 }, await open('guarda esta foto de progreso', [photo])), /en privado/);
  assert.equal(world.doc('cuerpo').photos.length, 1);
  assert.match(await said('entreno', { hacer: 'comparar_fotos' }, await open('compara las fotos de progreso')), /Solo hay una/);
  // Pain stops the coaching and sends him to the doctor.
  assert.match(await said('entreno', { hacer: 'tecnica', ejercicio: 'press banca', nota: 'me duele el hombro' }, await open('me duele el hombro en press banca')), /médico/);
});

test('meal states, water and preferences from the buttons', async () => {
  const world = new World();
  await run('dieta', { hacer: 'guardar', comidas: [{ dias: [], momento: 'cena', que: 'Tortilla', kcal: 600 }] });
  await act({ action: 'mealState', day: '2026-12-22', moment: 'cena', state: 'saltada' }, await open());
  assert.equal(world.doc('meals').meals.at(-1).state, 'saltada');
  await act({ action: 'water', day: '2026-12-22', ml: 500 }, await open());
  await act({ action: 'water', day: '2026-12-22', ml: 500 }, await open());
  assert.equal(world.doc('cuerpo').water[0].ml, 500, 'sent twice from the queue counts once');
  assert.match(await said('cuerpo', { hacer: 'preferencias', objetivo: 'perder', cucharada_g: 20 }, await open('mi objetivo es perder y mi cucharada son 20 gramos')), /objetivo de perder/);
  assert.match(await said('cuerpo', { hacer: 'agua', agua_ml: 250 }, await open('he bebido un vaso de agua')), /750 ml/);
});

test('turned off, Nerea and Unai do not run', async () => {
  const world = new World();
  await act({ action: 'persona', id: 'nutricionista', off: true } as never, await open());
  assert.match(await said('dieta', { hacer: 'ver' }, await open('qué me toca comer')), /apagada/);
  await act({ action: 'feature', id: 'nutricion', on: false } as never, await open());
  assert.match(await said('entreno', { hacer: 'que_toca' }, await open('qué toca en el gimnasio')), /apagados/);
  assert.ok(world);
});

test('the guided workout queues offline and leaves once', async () => {
  const kept: any[] = [];
  const sent: any[] = [];
  const outbox = new Outbox(
    {
      kept: async () => [...kept],
      keep: async (item) => void kept.push(item),
      drop: async (id) => void kept.splice(kept.findIndex((one) => one.id === id), 1),
      empty: async () => void (kept.length = 0),
      alone: async (job) => job(),
    },
    async (item) => {
      sent.push(item);
      return 'sent';
    },
    () => undefined,
  );
  const session = guidedFrom('Día 1', '2026-12-22', [{ name: 'Press banca', sets: 1, kilos: 60, reps: 10 }]);
  await outbox.add({ id: 'guiado-1', at: NOW.toISOString(), who: 'eneko@example.com', act: { action: 'guided', session: advanceGuided(session, { kilos: 60, reps: 10 }) } });
  await outbox.flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].act.session.done, true);
  assert.equal(outbox.size, 0);
});
