import assert from 'node:assert/strict';
import { test } from 'node:test';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { RemoteStore, type JournalEntry } from '../src/server/recordatorios.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

async function open(said: string): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said });
}
const use = async (said: string, args: object) => runTool('cuerpo', args, await open(said));
/** What he hears after one use of the tool. */
async function run(said: string, args: object): Promise<string> {
  const { done, result } = await use(said, args);
  return done ?? (result as { error?: string }).error ?? JSON.stringify(result);
}
const note = (said: string, args: object) => run(said, { hacer: 'apuntar', ...args });

const noon = (day: string) => `${day}T11:00:00.000Z`;
const body = (day: string, data: object, id = `app_${day}`): JournalEntry => ({ id, kind: 'body', at: noon(day), text: '', data: { id, date: day, ...data }, updatedAt: noon(day) });
const mood = (day: string, score: number, label: string, factors: string[] = [], note?: string): JournalEntry => ({ id: `mood-${day}`, kind: 'mood', at: noon(day), text: `Ánimo: ${label}`, data: { date: day, score, label, factors, energy: 3, ...(note ? { note } : {}) }, updatedAt: noon(day) });
/** What there is of a day, without the hour it was written at. */
const kept = (world: World, kind: string) => world.journal!.filter((entry) => entry.kind === kind && !entry.deleted).map(({ id, at, text, data: { createdAt: _, loggedAt: __, ...data } }) => ({ id, at, text, data }));

test('a figure goes in as the app writes it, one entry a day', async () => {
  const world = new World();
  assert.equal(await note('peso 74 con 3', { peso: 74.3 }), 'Apuntado: 74,3 kg.');
  assert.deepEqual(kept(world, 'body'), [{ id: 'body-2026-12-22', at: noon('2026-12-22'), text: 'Peso 74,3 kg', data: { id: 'body-2026-12-22', date: '2026-12-22', weight: 74.3 } }]);
  assert.equal(await note('mi cintura 82', { cintura: 82, nota: 'en ayunas' }), 'Apuntado: cintura 82 cm.');
  assert.equal(kept(world, 'body')[0]!.text, 'Peso 74,3 kg · Cintura 82 cm · en ayunas');
  assert.equal(await note('no, peso 74,8', { peso: 74.8 }), 'Apuntado: 74,8 kg en vez de 74,3.');

  // What he noted in the app that day is the same entry, and the later change wins there.
  world.journal!.push({ ...body('2026-12-21', { weight: 75, waist: 83 }, 'body_1_abc'), updatedAt: '2030-01-01T00:00:00.000Z' });
  assert.equal(await note('ayer pesaba 74 y medio y tenía 18 de grasa', { peso: 74.5, grasa: 18, cuando: 'ayer' }), 'Apuntado: ayer, 74,5 kg en vez de 75 y grasa 18 %.');
  assert.deepEqual(kept(world, 'body').find(({ id }) => id === 'body_1_abc'), { id: 'body_1_abc', at: noon('2026-12-21'), text: 'Peso 74,5 kg · Cintura 83 cm · Grasa 18 %', data: { id: 'body_1_abc', date: '2026-12-21', weight: 74.5, waist: 83, bodyFat: 18 } });
  assert.equal(world.journal!.length, 2);
  assert.match(await note('mañana peso 74', { peso: 74, cuando: 'mañana' }), /ya ha pasado/);
});

test('a figure he has not said is never written', async () => {
  const world = new World();
  assert.match(await note('apúntame el peso', { peso: 75 }), /^Falta la cifra/);
  assert.match(await note('peso 74', { peso: 74.3 }), /^Falta la cifra/);
  assert.match(await note('he bajado 2 kilos', { peso: 2 }), /^Argumentos no válidos/);
  assert.equal(world.journal!.length, 0);
  assert.equal(await note('hoy peso 74 kilos y 300 gramos', { peso: 74.3, cintura: 80 }), 'Apuntado: 74,3 kg.');
  assert.equal(world.journal![0]!.text, 'Peso 74,3 kg');
});

test('how he is: the words of the app, what he tells and an answer of hers', async () => {
  const world = new World();
  const outcome = await use('hoy estoy fatal, he dormido poco', { hacer: 'apuntar', animo: 'mal', motivos: ['sueño'], nota: 'he dormido poco' });
  assert.equal(outcome.done, undefined, 'a receipt is not an answer');
  assert.deepEqual(outcome.cards, [{ kind: 'lines', title: 'Apuntado', lines: [{ name: 'Ánimo', note: 'regular, sueño, he dormido poco' }], place: 'animo' }]);
  assert.deepEqual(kept(world, 'mood'), [{ id: 'mood-2026-12-22', at: noon('2026-12-22'), text: 'Ánimo: Regular · Sueño · he dormido poco', data: { date: '2026-12-22', score: 1, label: 'Regular', factors: ['Sueño'], note: 'he dormido poco' } }]);

  // Later on he is better: the day has one, and what he told is not lost. Nor what he set in the app.
  world.journal = [{ ...world.journal![0]!, data: { ...world.journal![0]!.data, energy: 2 } }];
  await use('ya estoy mejor', { hacer: 'apuntar', animo: 'bien', nota: 'me he echado la siesta', peso: 74 });
  assert.deepEqual(kept(world, 'mood')[0]!.data, { date: '2026-12-22', score: 4, label: 'Bien', factors: ['Sueño'], energy: 2, note: 'he dormido poco. me he echado la siesta' });
  assert.equal(kept(world, 'body').length, 0, 'he said no weight');

  // Telling her that he suffers is not a figure to read back.
  const hard = await use('peso 80, me doy asco', { hacer: 'apuntar', peso: 80 });
  assert.deepEqual([hard.done, hard.cards, kept(world, 'body').length], [undefined, undefined, 1]);
});

test('the last one and the change in the week and in the month, with no opinion', async () => {
  const world = new World();
  const see = (said: string, args = {}) => run(said, { hacer: 'ver', ...args });
  assert.equal(await see('cuánto peso'), 'No tienes apuntado ni el peso ni ninguna medida.');
  world.journal = [body('2026-10-02', { weight: 77 })];
  assert.equal(await see('cuánto peso'), 'El 2 de octubre, 77 kg.');
  world.journal.push(body('2026-12-20', { weight: 74.6 }));
  assert.equal(await see('cuánto peso'), 'El 20 de diciembre, 74,6 kg: 2,4 menos que el 2 de octubre.');
  world.journal.push(body('2026-11-22', { weight: 75.5, waist: 84 }), body('2026-12-15', { weight: 74.8 }), body('2026-12-22', { weight: 74.3 }), body('2026-12-01', { waist: 84 }));
  assert.equal(await see('cuánto peso'), 'Hoy, 74,3 kg: 0,5 menos que una semana antes y 1,2 menos que un mes antes.');
  assert.equal(await see('cuánto mido de cintura', { que: 'cintura' }), 'El 1 de diciembre, cintura 84 cm: lo mismo que 9 días antes.');
  assert.equal(await see('mis medidas', { que: 'medidas' }), 'Lo último: peso 74,3 kg y cintura 84 cm.');
  assert.equal(await see('mi peso en diciembre', { cuando: 'en diciembre' }), 'El 15 de diciembre, 74,8 kg, y hoy, 74,3 kg: 0,5 menos.');
  assert.equal(await see('cuánto pesaba en noviembre', { cuando: 'noviembre' }), 'El 22 de noviembre, 75,5 kg.');
  assert.equal(await see('cuánto pesaba en septiembre', { cuando: 'septiembre' }), 'En esos días no hay nada apuntado. Lo más cercano: el 2 de octubre, 77 kg.');
  assert.equal(await see('cuánto mide mi brazo', { que: 'brazo' }), 'De brazo no tienes nada apuntado.');
  assert.match(await see('mi peso', { cuando: 'cuando sea' }), /No se entiende el periodo/);
});

test('how he has been', async () => {
  const world = new World();
  const see = (cuando?: string) => run('cómo he estado', { hacer: 'ver', que: 'animo', ...(cuando ? { cuando } : {}) });
  assert.equal(await see(), 'No has apuntado cómo estabas en la última semana.');
  world.journal = [mood('2026-12-01', 5, 'Increíble'), mood('2026-12-18', 4, 'Bien'), mood('2026-12-19', 4, 'Bien'), mood('2026-12-20', 2, 'Cansado', ['Sueño', 'Trabajo'], 'dos entregas'), mood('2026-12-21', 4, 'Bien')];
  assert.equal(await see(), '4 días apuntados en la última semana: 3 bien y 1 cansado.');
  assert.equal(await see('este mes'), '5 días apuntados: 1 increíble, 3 bien y 1 cansado.');
  assert.equal(await see('el domingo'), 'El 20 de diciembre: cansado, sueño, trabajo, dos entregas.');
  assert.equal(await see('en octubre'), 'No has apuntado cómo estabas esos días.');
});

test('it can be taken back, unless he has changed it since in the app', async () => {
  const world = new World();
  world.journal = [body('2026-12-22', { weight: 74.8 })];
  const talkTo = async (text: string, ...replies: World['replies']) => {
    world.replies = replies;
    const store = new RemoteStore(token());
    await store.load();
    return read(await all(talk({ request: { text }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW }))).text.trim();
  };
  // Every day the same words: no model is needed.
  assert.equal(await talkTo('peso 74,3'), 'Apuntado: 74,3 kg en vez de 74,8.');
  assert.equal(world.asked.length, 0);
  const weight = () => kept(world, 'body').map(({ data }) => data.weight);
  await talkTo('deshazlo', [call('deshacer')], say('Hecho, como estaba.'));
  assert.deepEqual(weight(), [74.8]);
  await talkTo('no, ponlo otra vez', [call('deshacer')], say('Puesto otra vez.'));
  assert.deepEqual(weight(), [74.3]);

  world.journal = [{ ...world.journal![0]!, data: { ...world.journal![0]!.data, weight: 73.9 }, updatedAt: '2030-01-01T00:00:00.000Z' }];
  await talkTo('deshazlo', [call('deshacer')], say('Eso ha cambiado en la aplicación.'));
  assert.deepEqual(weight(), [73.9]);
  assert.match(JSON.stringify(world.asked.at(-1)), /ya no se puede deshacer/);

  // Something new is taken away.
  world.journal = [];
  assert.equal(await talkTo('hoy peso 74 con 3 kilos'), 'Apuntado: 74,3 kg.');
  await talkTo('deshazlo', [call('deshacer')], say('Quitado.'));
  assert.deepEqual(weight(), []);
});

test('it is there when he talks about it, and says so when it cannot be kept', async () => {
  const world = new World();
  const offered = async (said: string) => toolDeclarations(await open(said)).some(({ name }) => name === 'cuerpo');
  for (const said of ['peso 74 con 3', 'mi cintura 82', 'hoy estoy fatal, he dormido poco', 'cuántos kilos he bajado este mes', 'me encuentro mucho mejor', 'cómo he estado esta semana']) assert.ok(await offered(said), said);
  for (const said of ['apunta dos kilos de patatas', 'está mal el recibo', 'qué tengo hoy', 'ponme una de brazo de gitano']) assert.ok(!(await offered(said)), said);
  world.journal = null;
  assert.match(await note('peso 74', { peso: 74 }), /no se ha apuntado/);
});
