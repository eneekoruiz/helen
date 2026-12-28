import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allergensIn, allergenWarning, homeMeasure, watchedIn, withHomeMeasures } from '../src/lib/alimentos.ts';
import type { MealPart } from '../src/lib/contract.ts';
import { estimate, healthLimit, substitution } from '../src/lib/cuerpo.ts';

const sure = (text: string) => allergensIn(text).filter((hit) => hit.sure).map(({ allergen }) => allergen);
const usual = (text: string) => allergensIn(text).filter((hit) => !hit.sure).map(({ allergen }) => allergen);
const watch = (text: string, ...names: string[]) => watchedIn(text, names.map((name, i) => ({ id: String(i), name, at: '' }))).map((hit) => `${hit.sure ? '' : '¿'}${hit.has}: ${hit.word}`);

test('alérgenos: lo que lleva seguro y lo que suele llevar', () => {
  assert.deepEqual(sure('Tortilla de patatas con mayonesa'), ['huevo']);
  assert.deepEqual([sure('Croquetas de jamón'), usual('Croquetas de jamón')], [['gluten', 'leche'], ['huevo']]);
  assert.deepEqual(sure('Pasta carbonara'), ['gluten', 'huevo', 'leche']);
  assert.deepEqual(sure('Fideuá con alioli'), ['gluten']);
  assert.deepEqual(usual('Fideuá con alioli'), ['crustáceos', 'huevo', 'pescado', 'moluscos']);
  assert.deepEqual(sure('Mejillones y gambas a la plancha'), ['crustáceos', 'moluscos']);
  assert.deepEqual([sure('Pollo a la plancha con arroz blanco'), usual('Pollo a la plancha con arroz blanco')], [[], []]);
  assert.equal(allergensIn('Txangurro al horno')[0]!.word, 'Txangurro');
});

test('alérgenos: un nombre que engaña no avisa de más ni de menos', () => {
  // The drinks that are not milk are something else, and that has to be said too.
  assert.deepEqual(sure('Leche de almendras'), ['frutos secos']);
  assert.deepEqual(sure('Yogur de soja'), ['soja']);
  assert.deepEqual([sure('Leche de avena'), usual('Leche de avena')], [[], ['gluten']]);
  assert.deepEqual(sure('Arroz con leche de coco'), []);
  assert.deepEqual(sure('Tostada de crema de cacahuete'), ['gluten', 'cacahuete']);
  assert.deepEqual(sure('Tortitas de arroz con tortilla de maíz'), []);
  assert.deepEqual(sure('Tortilla de trigo'), ['gluten']);
  assert.deepEqual(sure('Ensalada con trigo sarraceno y nuez moscada'), []);
  assert.deepEqual(sure('Cebolla dorada'), []);
  assert.deepEqual(sure('Salsa de soja'), ['gluten', 'soja']);
});

test('alérgenos: «sin» vale para lo suyo y para nada más', () => {
  assert.deepEqual([sure('Pan sin gluten con queso'), usual('Pan sin gluten con queso')], [['leche'], []]);
  assert.deepEqual(sure('Pan (sin gluten)'), []);
  assert.deepEqual(sure('Pasta con tomate, todo sin gluten'), []);
  assert.deepEqual(sure('Galletas sin gluten y galletas normales'), ['gluten']);
  assert.deepEqual(sure('Hamburguesa vegana con pan'), ['gluten']);
  assert.deepEqual(sure('Café sin azúcar con leche'), ['leche']);
  // A salad sandwich in Spain has egg, tuna and mayonnaise: «vegetal» is not vegan.
  assert.deepEqual(sure('Sandwich vegetal con mayonesa'), ['gluten', 'huevo']);
});

test('alérgenos: lo que vigila, como lo llama él', () => {
  assert.deepEqual(watch('Ensalada con queso y nueces', 'leche', 'frutos secos'), ['leche: queso', 'frutos secos: nueces']);
  // Milk without lactose is fine for one and not for the other.
  assert.deepEqual([watch('Leche sin lactosa', 'lactosa'), watch('Leche sin lactosa', 'leche')], [[], ['leche: Leche']]);
  assert.deepEqual(watch('Yogur natural', 'lactosa'), ['lactosa: Yogur']);
  assert.deepEqual(watch('Paella', 'marisco'), ['¿crustáceos: Paella', '¿moluscos: Paella']);
  assert.deepEqual(watch('Bizcocho', 'celiaquía'), ['gluten: Bizcocho']);
  assert.deepEqual(watch('Tarta con almendras', 'nueces'), ['frutos secos: almendras']);
  assert.deepEqual([watch('Macedonia con kiwis', 'kiwi'), watch('Macedonia sin kiwi', 'kiwi')], [['kiwi: kiwi'], []]);
  assert.deepEqual(watch('Pollo con arroz', 'gluten', 'leche', 'huevo'), []);
});

test('alérgenos: lo dice claro, y si no es seguro manda mirar la etiqueta', () => {
  const said = (text: string, ...names: string[]) => allergenWarning(watchedIn(text, names.map((name) => ({ id: name, name, at: '' }))));
  assert.equal(said('Croquetas', 'gluten', 'huevo'), 'Ojo: lleva gluten (por «Croquetas»), y suele llevar huevo (por «Croquetas»). Me pediste vigilarlo: mira la etiqueta o pregunta.');
  assert.equal(said('Leche', 'leche'), 'Ojo: lleva leche. Me pediste vigilarlo.');
  assert.equal(said('Manzana', 'gluten'), '', 'no encontrar nada no es decir que no lleva');
});

test('medidas caseras: cada alimento con lo que se sirve, y sin saber cuál es no se inventa', () => {
  const of = (food: string, grams: number, prefs = {}) => homeMeasure(food, grams, prefs);
  assert.deepEqual([of('arroz', 80), of('arroz', 60), of('arroz cocido', 150), of('arroz', 200)], ['½ vaso en crudo', '2 puñados en crudo', '1 vaso', null], 'de 200 g sin decir cómo no se sabe si es cocido');
  assert.deepEqual([of('macarrones', 80), of('lentejas', 70), of('garbanzos de bote', 150)], ['¾ vaso en crudo', '2 puñados en crudo', '1 vaso']);
  assert.deepEqual([of('avena', 40), of('aceite de oliva', 10), of('crema de cacahuete', 32), of('nueces', 30)], ['½ vaso', '1 cucharada', '2 cucharadas', '1 puñado']);
  assert.deepEqual([of('huevos', 120), of('pan integral', 60), of('atún', 55), of('jamón serrano', 36)], ['2 huevos', '2 rebanadas', '1 lata', '3 lonchas']);
  assert.deepEqual([of('pechuga de pollo', 150), of('salmón', 100), of('patata', 220), of('plátano', 120), of('aguacate', 50)], ['1 filete mediano', '1 lomo pequeño', '1 pieza grande', '1 pieza mediana', '½ pieza pequeña']);
  assert.equal(of('seitán', 80), null);
  // His own spoon and glass.
  assert.deepEqual([of('aceite', 10, { spoonG: 30 }), of('arroz', 110, { glassMl: 250 })], ['½ cucharada', '½ vaso en crudo']);
});

test('medidas caseras: al lado de los gramos, esté el alimento antes o después', () => {
  assert.equal(withHomeMeasures('Arroz (80 g) con leche (200 ml)'), 'Arroz (80 g, ½ vaso en crudo) con leche (200 ml, 1 vaso)');
  assert.equal(withHomeMeasures('80 g de arroz, 150 g de pollo y 10 g de aceite'), '80 g (½ vaso en crudo) de arroz, 150 g (1 filete mediano) de pollo y 10 g (1 cucharada) de aceite');
  assert.equal(withHomeMeasures('Comida: pollo 150 g, arroz 80 g'), 'Comida: pollo 150 g (1 filete mediano), arroz 80 g (½ vaso en crudo)');
  assert.equal(withHomeMeasures('1 vaso de leche (200 ml)'), '1 vaso de leche (200 ml)', 'ya lo dice');
  assert.equal(withHomeMeasures('Quinoa 70 g'), 'Quinoa 70 g');
});

test('cambiar un alimento por otro: sin la proteína de los dos no es equivalente', () => {
  assert.equal(substitution({ kcal: 300, protein: 30 }, { kcal: 200, protein: 19 }).equivalent, true);
  const blind = substitution({ kcal: 300, protein: 30 }, { kcal: 200 });
  assert.equal(blind.equivalent, false);
  assert.match(blind.why, /no sé la proteína de lo nuevo/);
});

test('un plato con una parte sin proteína dice «al menos», y sin ninguna no dice cero', () => {
  const of = (...parts: MealPart[]) => (({ protein, partial }) => [protein, partial])(estimate(parts));
  assert.deepEqual(of({ name: 'Pollo', kcal: 200, protein: 35 }, { name: 'Salsa', kcal: 90 }), [35, true]);
  assert.deepEqual(of({ name: 'Pollo', kcal: 200, protein: 35 }, { name: 'Agua', kcal: 0 }), [35, undefined]);
  assert.deepEqual(of({ name: 'Bizcocho', kcal: 300 }), [undefined, true]);
});

test('lo que no le toca a ella: urgencias, comer casi nada y la salud', () => {
  assert.match(healthLimit('me duele el pecho cuando entreno')!, /112/);
  assert.match(healthLimit('llevo tres días sin comer, bájame las kcal')!, /médico/);
  assert.match(healthLimit('quiero perder 5 kilos en una semana')!, /te hace daño/);
  assert.match(healthLimit('tomo sintrom, cámbiame la verdura')!, /medicación/);
  assert.match(healthLimit('soy diabético, ajústame la dieta')!, /condición de salud/);
  assert.match(healthLimit('tengo una lesión en la rodilla, ajústame el entreno')!, /médico/);
  for (const fine of ['he comido pollo con arroz', 'me he dado un atracón de turrón', 'quiero perder 3 kilos en dos meses', 'cámbiame el arroz por pasta']) assert.equal(healthLimit(fine), null, fine);
});
