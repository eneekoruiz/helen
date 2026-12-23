import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Channel, Turn } from '../src/lib/contract.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_CHAT } from '../src/server/docs.ts';
import { archive } from '../src/server/memory.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { talk } from '../src/server/chat.ts';
import { runTool } from '../src/server/tools/index.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

async function open(options: { channel?: Channel; now?: Date } = {}): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', ...options });
}
const search = async (args: object, ctx?: Context): Promise<any> => (await runTool('buscar_en_todo', args, ctx ?? (await open()))).result;
let count = 0;
const turn = (role: Turn['role'], text: string, at = NOW.toISOString()): Turn => ({ id: `turno-${(count += 1)}`, at, channel: 'telegram', role, text });

/** A few months of his life, spread over all the places where it ends up. */
function life(): World {
  const world = new World();
  world.list('citas', 'Citas', { listType: 'events' });
  world.list('hecho', 'Qué he hecho', { listType: 'que_he_hecho' });
  world.add('Dentista, revisión', { categoryId: 'citas', dueDate: '2026-05-14T15:30:00.000Z', status: 'completed', completionHistory: [Date.parse('2026-05-14T18:00:00Z')] });
  world.add('Dentista, empaste', { categoryId: 'citas', dueDate: '2026-11-12T16:30:00.000Z' });
  world.add('Dentista, revisión', { categoryId: 'citas', dueDate: '2027-05-13T15:30:00.000Z' });
  world.add('Pedir hora con el dentista', { status: 'completed', completionHistory: [Date.parse('2026-11-02T10:00:00Z')] });
  world.add('Cambiar el aceite del coche', { status: 'completed', completionHistory: [Date.parse('2026-08-20T10:00:00Z')], description: 'En el taller de Mikel' });
  world.add('Regar las plantas', { cycle_id: 'cycle_week', completionHistory: [Date.parse('2026-12-08T10:00:00Z'), Date.parse('2026-12-15T10:00:00Z')] });
  world.add('Cena en casa de Maider', { categoryId: 'hecho', created_at: '2026-12-19T21:00:00.000Z', people: ['Maider', 'Jon'], description: 'Hicimos lasaña' });
  world.lists.set('user_preferences_helen_contacts', { id: 'user_preferences_helen_contacts', version: 1, helen: { contacts: [{ id: 'c1', name: 'Iker', role: 'peluquero', phone: '+34600111222', birthday: '03-03' }] } });
  world.lists.set('user_preferences_helen_memory', { id: 'user_preferences_helen_memory', version: 1, helen: { facts: [{ id: 'd1', at: '2026-10-01T10:00:00.000Z', text: 'Es alérgico a las nueces' }] } });
  world.lists.set('user_preferences_helen_meals', { id: 'user_preferences_helen_meals', version: 1, helen: { meals: [{ id: 'm1', at: '2026-12-19T13:30:00.000Z', text: 'Paella', kcal: 700, protein: 30 }] } });
  world.lists.set('user_preferences_helen_diet', { id: 'user_preferences_helen_diet', version: 1, helen: { diets: [{ id: 'x1', name: 'Definición', from: '2026-12-01', meals: [{ id: 'p1', days: [1, 4], moment: 'comida', text: 'Lentejas con verduras', kcal: 690 }] }] } });
  world.lists.set('user_preferences_helen_money', {
    id: 'user_preferences_helen_money',
    version: 1,
    helen: {
      movements: [{ id: 'g1', at: '2026-12-10T12:00:00.000Z', kind: 'gasto', total: 2500, what: 'Regalo para Ane', category: 'ocio', account: 'Banco' }],
      fixed: [{ id: 'f1', kind: 'gasto', total: 599, what: 'Spotify', category: 'ocio', account: 'Banco', every: 'month', from: '2027-01-03', times: 0 }],
    },
  });
  world.lists.set('user_preferences_helen_logs', {
    id: 'user_preferences_helen_logs',
    version: 1,
    helen: { books: [{ id: 'l1', name: 'Gasolina', fields: [{ key: 'litros', name: 'Litros', type: 'numero', unit: 'l' }, { key: 'euros', name: 'Euros', type: 'euros' }], entries: [{ id: 'e1', at: '2026-12-05T18:00:00.000Z', values: { litros: 38, euros: 57.6 } }] }] },
  });
  world.journal = [
    ...[
      ['user', 'he quedado con iker el jueves a las cinco para lo del piso', '2026-12-15T17:00:00.000Z'],
      ['helen', 'Apuntado: el jueves a las 17:00 has quedado con Iker.', '2026-12-15T17:00:01.000Z'],
      ['user', 'en que quedé con iker', '2026-12-16T09:00:00.000Z'],
      ['user', 'pues al final le he regalado a ane unos pendientes', '2026-12-11T20:00:00.000Z'],
    ].map(([role, text, at], i) => ({ id: `talk-${i}`, kind: 'talk', at: at!, text: text!, data: { role }, updatedAt: at! })),
    { id: 'mood-2026-12-18', kind: 'mood', at: '2026-12-18T11:00:00.000Z', text: 'Ánimo: Cansado · Sueño · he dormido fatal', data: {}, updatedAt: '2026-12-18T11:00:00.000Z' },
  ];
  return world;
}

test('the questions he really asks find what answers them, wherever it is', async () => {
  void life();
  // The closest to today goes first, and it is clear which ones are still to come.
  assert.deepEqual((await search({ que: 'cuándo fui al dentista por última vez' })).encontrado, {
    tareas_y_citas: [
      'hace 40 días, el 12 de noviembre a las 17:30: Dentista, empaste, cita',
      'hace 50 días, el 2 de noviembre: Pedir hora con el dentista, hecho',
      'dentro de 142 días, el 13 de mayo a las 17:30: Dentista, revisión, cita',
      'hace 222 días, el 14 de mayo a las 17:30: Dentista, revisión, cita',
    ],
  });
  // His own question of the other day answers nothing.
  assert.deepEqual((await search({ que: 'en qué quedé con Iker' })).encontrado, {
    contactos: ['Iker, peluquero, +34600111222, cumple años el 3 de marzo'],
    hablado: ['hace 7 días, el 15 de diciembre: tú: Apuntado: el jueves a las 17:00 has quedado con Iker.', 'hace 7 días, el 15 de diciembre: él: he quedado con iker el jueves a las cinco para lo del piso'],
  });
  assert.deepEqual((await search({ que: 'regalo Ane' })).encontrado, {
    cuentas: ['hace 12 días, el 10 de diciembre: Regalo para Ane, 25 €, ocio'],
    hablado: ['hace 11 días, el 11 de diciembre: él: pues al final le he regalado a ane unos pendientes'],
  });
  const only = async (que: string) => Object.entries((await search({ que })).encontrado as Record<string, string[]>).map(([where, items]) => [where, ...items]);
  assert.deepEqual(await only('coche'), [['tareas_y_citas', 'hace 124 días, el 20 de agosto: Cambiar el aceite del coche, En el taller de Mikel, hecho']]);
  assert.deepEqual(await only('nueces'), [['lo_que_sabes_de_el', 'hace 82 días, el 1 de octubre: Es alérgico a las nueces']]);
  assert.deepEqual(await only('lentejas'), [['dieta', 'Lentejas con verduras: la comida de lunes y jueves en su dieta']]);
  assert.deepEqual(await only('Spotify'), [['lo_que_se_repite_en_sus_cuentas', 'Spotify, 5,99 € el día 3 de cada mes']]);
  assert.deepEqual(await only('gasolina'), [['cuadernos', 'hace 17 días, el 5 de diciembre: Gasolina, 38 l, 57,60 €']]);
  assert.deepEqual(await only('dormido'), [['hablado', 'hace 4 días, el 18 de diciembre: Ánimo: Cansado · Sueño · he dormido fatal']]);
  assert.deepEqual(await only('plantas'), [['tareas_y_citas', 'hace 7 días, el 15 de diciembre: Regar las plantas, hecho', 'Regar las plantas, pendiente']]);
});

test('a day without more words, a period that is only close, and what is nowhere', async () => {
  void life();
  const saturday = await search({ cuando: 'el sábado' });
  assert.deepEqual(saturday.encontrado, { que_ha_hecho: ['hace 3 días, el 19 de diciembre: Cena en casa de Maider, Hicimos lasaña, con Maider y Jon'], comidas: ['hace 3 días, el 19 de diciembre: Paella, 700 kcal'] });
  const close = await search({ que: 'dentista', cuando: 'hace un mes' });
  assert.match(close.ojo, /«hace un mes» no hay nada/);
  assert.ok(close.encontrado.tareas_y_citas.length);
  assert.deepEqual(Object.keys((await search({ que: 'dentista', cuando: 'en noviembre' })).encontrado), ['tareas_y_citas']);
  assert.match((await search({ que: 'submarinos' })).nada, /sin inventar/);
  assert.match((await search({})).error, /Falta qué buscar/);
  assert.match((await search({ cuando: 'cuando las ranas críen pelo' })).error, /No se entiende el periodo/);
});

test('one place that does not answer does not hide the rest, and the Echo does not tell his accounts', async () => {
  const world = life();
  const ctx = await open();
  world.down = true;
  const half = await search({ que: 'Ane' }, ctx);
  assert.deepEqual(Object.keys(half.encontrado), ['cuentas']);
  assert.match(half.sin_mirar, /hablado/);
  world.down = false;
  assert.ok(!('cuentas' in ((await search({ que: 'Ane' }, await open({ channel: 'alexa' }))).encontrado ?? {})));
  world.journal = null;
  assert.deepEqual(Object.keys((await search({ que: 'Ane' })).encontrado), ['cuentas'], 'a Recordatorios without a journal is not a failure');
});

test('what they say is kept word by word, but never a password, a code or a card', async () => {
  const world = new World();
  const ctx = await open();
  await archive(ctx, [turn('user', 'apunta que el casero viene el martes'), { ...turn('helen', 'Apuntado para el martes.'), cards: [{ kind: 'link', label: 'x', href: 'https://x.example' }], files: ['nota.pdf'] }]);
  assert.deepEqual(world.journal!.map(({ kind, at, text, data }) => ({ kind, at, text, data })), [
    { kind: 'talk', at: NOW.toISOString(), text: 'apunta que el casero viene el martes', data: { role: 'user', channel: 'telegram', turn: 'turno-1' } },
    { kind: 'talk', at: NOW.toISOString(), text: 'Apuntado para el martes.', data: { role: 'helen', channel: 'telegram', turn: 'turno-2' } },
  ]);
  const before = world.journal!.length;
  for (const secret of ['la contraseña de netflix es patata123', 'mi clave del wifi es pepito', 'el pin es 4821', 'la tarjeta 4539 1488 0343 6467', 'me ha llegado el código 482913', '482 913', 'tu password es hola'])
    await archive(ctx, [turn('user', secret), turn('helen', 'Vale.')]);
  assert.equal(world.journal!.length, before, 'neither that nor what she answers');

  // Said without its name, right after talking about it.
  await ctx.docs.update('chat', NO_CHAT, (doc) => ({ ...doc, turns: [turn('user', 'guárdame una contraseña'), turn('helen', '¿De qué es y cuál es?')] }));
  await archive(ctx, [turn('user', 'de netflix, patata123'), turn('helen', 'Guardada.')]);
  assert.equal(world.journal!.length, before);
  for (const fine of ['el código del TFG ya compila', 'el 2027 me voy a Lisboa', 'le debo 1500 euros a mi tío']) await archive(ctx, [turn('user', fine)]);
  assert.equal(world.journal!.length, before, 'a password was said four turns ago: that is still too close');
});

test('keeping it never gets in his way', async () => {
  const world = new World();
  const ctx = await open();
  world.journal = null;
  await archive(ctx, [turn('user', 'hola')]);
  world.down = true;
  await archive(ctx, [turn('user', 'hola otra vez')]);
  await archive(ctx, []);
});

test('in the conversation: she looks and answers with what she has found', async () => {
  const world = life();
  world.replies = [[call('buscar_en_todo', { que: 'dentista' })], say('El 12 de noviembre, para el empaste.')];
  const store = new RemoteStore(token());
  await store.load();
  const seen = read(await all(talk({ request: { text: 'cuándo fui al dentista por última vez' }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW })));
  assert.equal(seen.text, 'El 12 de noviembre, para el empaste.');
  assert.equal(seen.of('status')[0]!.label, 'Haciendo memoria');
  const heard = world.asked[1]!.body.contents.at(-1).parts[0].functionResponse.response;
  assert.match(heard.encontrado.tareas_y_citas[0], /^hace 40 días, el 12 de noviembre/);
});
