/** Things he said that went wrong. Each one stays here, so that it does not happen again. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_CONTACTS, NO_MEMORY } from '../src/server/docs.ts';
import { readMoney } from '../src/server/money.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { shortcut } from '../src/server/shortcuts.ts';
import { runTool } from '../src/server/tools/index.ts';
import { digits, understandWhen } from '../src/server/when.ts';
import { NOW, token, World } from './fakes.ts';

const around = { now: NOW, timeZone: 'Europe/Madrid' };
async function ctx(said = ''): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { ...around, said });
}
const quick = async (said: string) => shortcut(said, await ctx(said));
const local = (at?: Date | string) => (at ? new Date(at).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16) : null);
const when = (words: string, extra = {}) => local(understandWhen(words, { ...around, ...extra })?.at);

test('«me he gastado 47 con 30 en gasolina» is money, even if there is a notebook of petrol', async () => {
  const world = new World();
  await runTool('cuadernos', { hacer: 'crear', cuaderno: 'Gasolina', columnas: [{ nombre: 'Euros', tipo: 'euros' }] }, await ctx('quiero llevar la gasolina'));
  const spent = async (said: string) => {
    const answer = await quick(said);
    const line = readMoney(await ctx()).movements.at(-1);
    return answer && [line!.kind, line!.total, line!.what];
  };
  assert.deepEqual(await spent('Me he gastado 47 con 30 en gasolina'), ['gasto', 4730, 'gasolina']);
  assert.deepEqual(await spent('he gastado 12,5 en el menú del día'), ['gasto', 1250, 'menu del dia']);
  assert.deepEqual(await spent('me he gastado veinte euros con cinco en un libro'), ['gasto', 2005, 'libro']);
  assert.equal(world.asked.length, 0, 'and it does not need the model');
  // With anything more in it, it is for the model.
  for (const said of ['me he gastado 30 en cenar con Ane', 'he gastado 20 en gasolina ayer', 'he gastado 5 en pan y 3 en leche']) assert.equal(await quick(said), null, said);
});

test('«quiero ahorrar mil euros para el verano» knows when the summer is', async () => {
  new World();
  assert.match((await quick('Quiero ahorrar mil euros para el verano'))!.text, /1000|1\.000/);
  const { goals } = readMoney(await ctx());
  assert.deepEqual(goals!.map(({ total, by }) => [total, by]), [[100_000, '2027-06-21']]);
  await quick('quiero ahorrar 300 euros para una bici');
  assert.deepEqual(readMoney(await ctx()).goals!.map(({ name }) => name).at(-1), 'Bici');
});

test('dates that count from another date, seasons and Easter', () => {
  assert.equal(when('una semana antes del 15 de marzo'), '2027-03-08 00:00');
  assert.equal(when('dos días antes del 3 de febrero a las 10'), '2027-02-01 10:00');
  assert.equal(when('una hora antes del 3 de febrero a las 10'), '2027-02-03 09:00');
  assert.equal(when('la víspera de Reyes'), '2027-01-05 00:00');
  assert.equal(when('un mes después de Navidad'), '2027-01-25 00:00');
  // Before what? It is not a week before today.
  assert.equal(when('una semana antes'), null);
  assert.equal(when('una semana antes', { from: new Date('2027-03-15T00:00:00+01:00') }), '2027-03-08 00:00');
  assert.deepEqual(['el verano', 'la primavera que viene', 'semana santa'].map((words) => when(words)), ['2027-06-21 00:00', '2027-03-20 00:00', '2027-03-25 00:00']);
  assert.equal(when('antes de cenar'), '2026-12-22 20:00');
  assert.deepEqual(['mil quinientos', 'doscientas cincuenta y tres', 'dos mil veintisiete', 'cien'].map(digits), ['1500', '253', '2027', '100']);
});

test('«tengo examen el 15 de marzo, avísame una semana antes»', async () => {
  const world = new World();
  await runTool('apuntar', { cosas: [{ titulo: 'Examen de Redes', cuando: 'el 15 de marzo' }, { titulo: 'Preparar el examen', cuando: 'una semana antes' }] }, await ctx());
  assert.equal(local(world.titled('Preparar el examen')!.dueDate), '2027-03-08 00:00');
  const alone = await runTool('apuntar', { cosas: [{ titulo: 'Preparar el examen', cuando: 'una semana antes' }] }, await ctx());
  assert.match(JSON.stringify(alone.result), /¿Antes de qué\?/);
});

test('a dinner at nine is in the evening, and a doctor at nine is not', async () => {
  const world = new World();
  await runTool('apuntar', { cosas: [{ titulo: 'Cena con Ane', cuando: 'el viernes a las nueve' }, { titulo: 'Médico', cuando: 'el viernes a las nueve' }, { titulo: 'Comida en casa de mi abuela', cuando: 'el domingo a las 2' }, { titulo: 'Desayuno con Nerea', cuando: 'el sábado a las 9' }] }, await ctx());
  assert.deepEqual(['Cena con Ane', 'Médico', 'Comida en casa de mi abuela', 'Desayuno con Nerea'].map((title) => local(world.titled(title)!.dueDate)?.slice(11)), ['21:00', '09:00', '14:00', '09:00']);
  assert.equal(when('el viernes a las nueve de la mañana', { about: 'Cena' }), '2026-12-25 09:00', 'he knows best');
});

test('«ya he comprado el pan» without bread on the list is not a mistake', async () => {
  const world = new World();
  await runTool('compra', { poner: ['Leche'] }, await ctx());
  assert.equal((await quick('Ya he comprado el pan'))!.text, 'No estaba en la lista, así que no hay nada que tachar: pan.');
  assert.equal((await quick('ya he comprado la leche y el pan'))!.text, 'Tachado: Leche. No estaba en la lista, así que no hay nada que tachar: pan.');
  assert.equal(world.titled('Leche')!.status, 'completed');
});

test('«ya no soy vegetariano» takes the place of what she knew', async () => {
  new World();
  await runTool('memoria', { guardar: ['Es vegetariano', 'Le gusta el café'] }, await ctx());
  await runTool('memoria', { guardar: ['Ya no es vegetariano'] }, await ctx());
  assert.deepEqual((await ctx()).docs.read('memory', NO_MEMORY).facts.map(({ text }) => text), ['Le gusta el café', 'Ya no es vegetariano']);
});

test('«borra a Javi de los contactos»', async () => {
  new World();
  await runTool('guardar_contacto', { nombre: 'Javi', telefono: '600112233' }, await ctx());
  assert.equal((await quick('Borra a Javi de los contactos'))!.text, 'Javi ya no está en tus contactos.');
  assert.equal((await ctx()).docs.read('contacts', NO_CONTACTS).contacts.length, 0);
});
