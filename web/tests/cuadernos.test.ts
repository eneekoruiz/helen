import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogBook, LogEntry, LogField } from '../src/lib/contract.ts';
import { duration, inARow, inOrder, measure, often, periods, previous, shares, summary, tellEntry, toSheets, valueOf } from '../src/lib/logs.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { BOOKS } from '../src/server/books.ts';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { clockOf, readLogs } from '../src/server/logs.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { buildState } from '../src/server/state.ts';
import { logsMorning } from '../src/server/tools/cuadernos.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

const DAY = 86_400_000;
/** Amounts are written with spaces that do not break. */
const plain = (text: string) => text.replaceAll('\u00a0', ' ');

async function open(options: { now?: Date; said?: string } = {}): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said: 'mi cuaderno', ...options });
}
/** What he hears after one use of the tool. */
async function run(args: object, ctx?: Context): Promise<string> {
  const { done, result } = await runTool('cuadernos', args, ctx ?? (await open()));
  return plain(done ?? (result as { error?: string }).error ?? JSON.stringify(result));
}
/** "litros 38, tiempo hora y media" as the model passes it on. */
const said = (values: Record<string, unknown>, more: object = {}) => ({ valores: Object.entries(values).map(([columna, valor]) => ({ columna, valor })), ...more });
const note = (cuaderno: string, ...apuntes: object[]) => run({ hacer: 'apuntar', cuaderno, apuntes });
const books = (world: World): LogBook[] => world.doc('logs')?.books ?? [];
const fuel = () => run({ hacer: 'crear', cuaderno: 'gasolina', columnas: [{ nombre: 'litros', tipo: 'numero' }, { nombre: 'euros', tipo: 'euros' }, { nombre: 'kilómetros', tipo: 'numero', se_suma: false }] });
const study = (more: object = {}) => run({ hacer: 'crear', cuaderno: 'Estudio', columnas: [{ nombre: 'asignatura', tipo: 'texto' }, { nombre: 'tiempo', tipo: 'minutos' }], ...more });

test('a notebook is made of what he says, and filled in with whatever he tells later', async () => {
  const world = new World();
  assert.equal(await fuel(), 'Creado el cuaderno Gasolina, con litros, euros y kilómetros. Cuéntamelo cada vez y yo lo apunto.');
  assert.deepEqual(books(world)[0]!.fields, [{ key: 'litros', name: 'Litros', type: 'numero', unit: 'l' }, { key: 'euros', name: 'Euros', type: 'euros' }, { key: 'kilometros', name: 'Kilómetros', type: 'numero', unit: 'km', sum: false }]);
  assert.equal(await note('gasolina', said({ litros: '38,5', euros: '61 con 20', km: '45.210' })), 'Apuntado en Gasolina: 38,5 l, 61,20 €, 45.210 km.');
  assert.equal(await note('gasolina', said({ litros: 35 }, { cuando: 'el 10 de diciembre' })), 'Apuntado en Gasolina: 35 l, el 10 de diciembre. Este mes llevas 73,5 l y 61,20 € en 2 veces.', 'what he does not say stays empty and nobody asks');
  assert.deepEqual(books(world)[0]!.entries[1]!, { ...books(world)[0]!.entries[1]!, at: '2026-12-10T11:00:00.000Z', allDay: true, values: { litros: 35 } });
  // The model calls the same thing by other names, and something new gets its own column.
  assert.equal(await note('la gasolina', said({ coste: 40, 'litros de diésel': 20, gasolinera: 'repsol' })), 'Apuntado en Gasolina: 20 l, 40 €, Repsol. Este mes llevas 93,5 l y 101,20 € en 3 veces. He añadido la columna gasolinera.');
  assert.equal(books(world).length, 1);
  assert.match(await fuel(), /Ya tiene el cuaderno Gasolina \(litros, euros, kilómetros y gasolinera\).*usa cambiar/);
  assert.match(await note('gasolina', said({ litros: 'muchos' })), /«muchos» no encaja en la columna «Litros»/);
  assert.match(await note('gasolina', said({ litros: 5 }, { cuando: 'mañana' })), /ya ha pasado/);
  assert.equal(books(world)[0]!.entries.length, 3, 'what cannot be understood is not written');
});

test('the first piece of data comes with the notebook, or the notebook with the first piece of data', async () => {
  const world = new World();
  assert.equal(await study({ apuntes: [said({ asignatura: 'Redes', tiempo: 'hora y media' })] }), 'Creado el cuaderno Estudio, con asignatura y tiempo. Apuntado: Redes, 1 h 30 min.');
  assert.equal(await note('Sueño', said({ horas: '7 horas y media' }, { cuando: 'hoy' })), 'No llevabas nada de eso, así que he creado el cuaderno Sueño, con horas. Apuntado: 7 h 30 min.');
  assert.deepEqual(books(world)[1]!.fields, [{ key: 'horas', name: 'Horas', type: 'minutos' }]);
  assert.equal(await run({ hacer: 'crear', cuaderno: 'Correr', meta: { cantidad: 3, cada: 'semana' } }), 'Creado el cuaderno Correr. Al menos 3 veces a la semana. Cuéntamelo cada vez y yo lo apunto.');
  assert.equal(await run({ hacer: 'apuntar', cuaderno: 'correr' }), 'Apuntado en Correr. Esta semana llevas 1 de 3.', 'there may be nothing more to say than that it happened');
  assert.equal(await run({ hacer: 'apuntar', cuaderno: 'correr', apuntes: [{ cuando: 'ayer' }, {}] }), 'Apuntado en Correr: ayer. Esta semana llevas 3 de 3: meta cumplida.');
});

test('the columns get the type and the unit that their name asks for, whatever the model says', async () => {
  const world = new World();
  await run({
    hacer: 'crear',
    cuaderno: 'Cosas',
    columnas: [{ nombre: 'minutos', tipo: 'numero' }, { nombre: 'precio del litro', tipo: 'numero' }, { nombre: 'temperatura', tipo: 'numero', unidad: 'grados' }, { nombre: 'devuelto', tipo: 'si_no' }, { nombre: 'a quién' }, { nombre: 'páginas', tipo: 'numero' }, { nombre: 'Constructor', tipo: 'texto' }],
  });
  assert.deepEqual(
    books(world)[0]!.fields.map(({ key, type, unit, sum }) => [key, type, unit, sum]),
    [['minutos', 'minutos', undefined, undefined], ['precio_del_litro', 'euros', undefined, false], ['temperatura', 'numero', '°C', false], ['devuelto', 'si_no', undefined, undefined], ['a_quien', 'texto', undefined, undefined], ['paginas', 'numero', undefined, undefined], ['constructor_2', 'texto', undefined, undefined]],
  );
  assert.equal(await note('cosas', said({ minutos: 50, 'precio del litro': '1,459', temperatura: 37.2, devuelto: false, 'a quién': 'iker', páginas: 1 })), 'Apuntado en Cosas: 50 min, 1,459 €, 37,2 °C, devuelto: no, Iker, 1 página.');
});

test('numbers and times however he says them', () => {
  const read = (type: LogField['type'], text: string | number, name = 'Tiempo', sum?: false) => valueOf({ name, type, ...(sum === false ? { sum } : {}) }, text);
  for (const [text, value] of [['12 con 5', 12.5], ['61 euros con 20', 61.2], ['1.299,90 €', 1299.9], ['45.210 km', 45_210], ['0.125', 0.125], ['menos 3 grados', -3], ['1 200', 1200], ['nada', null]] as const) assert.equal(read('numero', text), value, text);
  assert.deepEqual([read('euros', '1.459', 'Precio', false), read('euros', '1.459', 'Total')], [1.459, 1459]);
  for (const [text, minutes] of [['1 h 30 min', 90], ['1h30', 90], ['1:45', 105], ['2 horas', 120], ['1 h y media', 90], ['2,5 h', 150], ['45', 45], ['90 minutos', 90], [1.5, 90], [40, 40]] as const) assert.equal(read('minutos', text), minutes, String(text));
  assert.deepEqual([read('minutos', '8', 'Horas'), read('minutos', 8, 'Horas'), read('minutos', '30 min', 'Horas')], [480, 480, 30]);
  assert.deepEqual([valueOf({ name: 'Hecho', type: 'si_no' }, 'sí'), valueOf({ name: 'Hecho', type: 'si_no' }, 'no'), valueOf({ name: 'Hecho', type: 'si_no' }, 'quizá')], [true, false, null]);
  assert.deepEqual([duration(450), duration(45), duration(120), duration(0)].map(plain), ['7 h 30 min', '45 min', '2 h', '0 min']);
});

test('«dos horas» that arrives as a 2 is two hours', async () => {
  const world = new World();
  await study();
  await run({ hacer: 'apuntar', cuaderno: 'estudio', apuntes: [said({ asignatura: 'Redes', tiempo: 2 })] }, await open({ said: 'he estudiado dos horas de redes, apúntalo en el cuaderno' }));
  await run({ hacer: 'apuntar', cuaderno: 'estudio', apuntes: [said({ asignatura: 'redes', tiempo: 20 })] }, await open({ said: 'he estudiado veinte minutos de redes, apúntalo en el cuaderno' }));
  assert.deepEqual(books(world)[0]!.entries.map(({ values }) => values), [{ asignatura: 'Redes', tiempo: 120 }, { asignatura: 'Redes', tiempo: 20 }]);
});

test('correcting, deleting and taking it back, without keeping a copy of the whole notebook', async () => {
  const world = new World();
  await fuel();
  await note('gasolina', said({ litros: 38, euros: 60 }, { cuando: 'el lunes' }), said({ litros: 30, euros: 50 }));
  assert.equal(await run({ hacer: 'corregir', apuntes: [said({ litros: 40 })] }), 'Cambiado en Gasolina: 40 l, 50 €. Este mes llevas 78 l y 110 € en 2 veces.');
  assert.equal(await run({ hacer: 'corregir', cual: 'el del lunes', apuntes: [said({ euros: 65 }, { cuando: 'el domingo' })] }), 'Cambiado en Gasolina: 38 l, 65 €, el 20 de diciembre. Este mes llevas 78 l y 115 € en 2 veces.');
  assert.match(await run({ hacer: 'corregir', cual: 'el del dentista', apuntes: [said({ euros: 1 })] }), /No veo nada de «el del dentista».*hoy: 40 l, 50 €/);
  const ctx = await open();
  const gone = await runTool('cuadernos', { hacer: 'borrar', cual: '65 euros' }, ctx);
  assert.equal(plain(gone.done!), 'Borrado de Gasolina: el 20 de diciembre: 38 l, 65 €.');
  assert.deepEqual([gone.cards![0]!.kind, books(world)[0]!.entries.length], ['log', 1]);

  // What a turn leaves to take back is what it touched, not the thousands that were there.
  const undo = ctx.docs.undo();
  assert.deepEqual(undo.map(({ field, drop, put }) => [field, drop.length, put.length]), [[`books ${books(world)[0]!.id}`, 0, 1]]);
  const { back } = await (await open()).docs.revert(undo);
  assert.deepEqual([back.map(plain), books(world)[0]!.entries.length], [['Gasolina: 38 l, 65 €'], 2]);

  const adding = await open();
  await run({ hacer: 'apuntar', cuaderno: 'gasolina', apuntes: [said({ propina: 1 })] }, adding);
  const again = await (await open()).docs.revert(adding.docs.undo());
  assert.deepEqual([again.gone, books(world)[0]!.entries.length, books(world)[0]!.fields.length], [['Gasolina: 1 propina'], 2, 3], 'the column that came with it goes too');
});

test('«deshazlo» after noting something, in the conversation', async () => {
  const world = new World();
  await fuel();
  await note('gasolina', ...Array.from({ length: 40 }, (_, i) => said({ litros: i + 1 }, { cuando: `hace ${i + 1} días` })).slice(0, 31));
  const tell = async (text: string, ...replies: World['replies']) => {
    world.replies = replies;
    const { store } = await open();
    return plain(read(await all(talk({ request: { text }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW }))).text);
  };
  assert.match(await tell('he echado 40 litros', [call('cuadernos', { hacer: 'apuntar', cuaderno: 'Gasolina', apuntes: [said({ litros: 40 })] })]), /^Apuntado en Gasolina: 40 l\./);
  assert.equal(books(world)[0]!.entries.length, 32);
  assert.ok(JSON.stringify(world.doc('chat').undo).length < 300, 'what there was before is not copied');
  assert.equal(await tell('deshazlo', [call('deshacer')], say('Quitado.')), 'Quitado.');
  assert.equal(books(world)[0]!.entries.length, 31);
});

test('a whole notebook only goes with his yes, and comes back with everything', async () => {
  const world = new World();
  await fuel();
  await note('gasolina', said({ litros: 38 }), said({ litros: 30 }));
  await study();
  const ctx = await open();
  const { ask, done } = await runTool('cuadernos', { hacer: 'borrar', cuaderno: 'gasolina', entero: true }, ctx);
  assert.deepEqual([ask!.question, ask!.detail, done, books(world).length], ['¿Borro el cuaderno Gasolina?', 'Se van también sus 2 apuntes', undefined, 2]);
  const outcome = await runApproved(ask!.run, ctx);
  assert.deepEqual([outcome.done, books(world).map(({ name }) => name)], ['Borrado el cuaderno Gasolina.', ['Estudio']]);
  await (await open()).docs.revert(ctx.docs.undo());
  assert.deepEqual(books(world).map(({ name, entries }) => [name, entries.length]), [['Estudio', 0], ['Gasolina', 2]]);
  assert.match(await runTool('cuadernos_borrar_ok', { id: 'x' }, ctx).then(({ result }) => JSON.stringify(result)), /No existe/, 'the model cannot skip the question');
});

test('its name, its columns and its goal can change, and what was noted stays', async () => {
  const world = new World();
  await fuel();
  await note('gasolina', said({ litros: 38 }));
  assert.equal(await run({ hacer: 'cambiar', cuaderno: 'gasolina', nombre: 'coche', columnas: [{ antes: 'litros', nombre: 'gasoil' }, { nombre: 'lavado', tipo: 'si_no' }], meta: { cantidad: '100 euros', cada: 'mes', como_mucho: true } }), 'Cambiado en Gasolina: litros ahora es gasoil; columna nueva, lavado; meta, como mucho 100 € al mes; ahora se llama Coche.');
  const [car] = books(world);
  assert.deepEqual([car!.name, car!.fields[0], car!.goal, car!.entries[0]!.values], ['Coche', { key: 'litros', name: 'Gasoil', type: 'numero', unit: 'l' }, { field: 'euros', amount: 100, per: 'month', way: 'como_mucho' }, { litros: 38 }]);
  assert.equal(await run({ hacer: 'cambiar', cuaderno: 'coche', meta: { cantidad: 0 } }), 'Cambiado en Coche: sin meta.');
  assert.equal(books(world)[0]!.goal, undefined);
  assert.match(await run({ hacer: 'cambiar', cuaderno: 'coche', columnas: [{ antes: 'peaje', nombre: 'autopista' }] }), /no tiene la columna «peaje»/);
  assert.match(await run({ hacer: 'cambiar', cuaderno: 'coche', meta: { cantidad: 3, columna: 'kilómetros' } }), /no se suma/);
  assert.match(await run({ hacer: 'cambiar', cuaderno: 'coche' }), /Falta qué hay que cambiar/);
});

test('asking: the usual question is answered at once and a finer one gets the sums done', async () => {
  void new World();
  assert.equal(await run({ hacer: 'ver' }), 'Todavía no llevas ningún cuaderno. Dime qué quieres llevar y lo empiezo.');
  await study({ meta: { cantidad: '10 horas', cada: 'semana' } });
  await note(
    'estudio',
    said({ asignatura: 'Redes', tiempo: '2 h' }, { cuando: 'el 30 de noviembre' }),
    said({ asignatura: 'Redes', tiempo: '3 h' }, { cuando: 'el 15 de diciembre' }),
    said({ asignatura: 'Sistemas Operativos', tiempo: '1 h' }, { cuando: 'ayer' }),
    said({ asignatura: 'redes', tiempo: '90 min' }),
  );
  assert.equal(await run({ hacer: 'ver', cuaderno: 'estudio' }), 'Esta semana llevas 2 h 30 min de 10 h. La última vez, hoy; más o menos cada 7 días.');
  assert.equal(await run({ hacer: 'ver', cuaderno: 'estudio', cuando: 'este mes' }), 'Este mes llevas 5 h 30 min en 3 veces. Sobre todo, Redes: 4 h 30 min.');
  assert.equal(await run({ hacer: 'ver', cuaderno: 'estudio', cuando: 'este mes', cual: 'redes' }), 'Redes: este mes llevas 4 h 30 min en 2 veces.');
  assert.equal(await run({ hacer: 'ver', cuando: 'el mes pasado' }), 'El mes pasado fueron 2 h en una vez.');
  assert.equal(await run({ hacer: 'ver', cuando: 'octubre' }), 'En octubre no hay nada apuntado.');
  assert.equal(await run({ hacer: 'ver', cuando: 'últimos 10 días' }), 'En los últimos 10 días llevas 5 h 30 min en 3 veces. Sobre todo, Redes: 4 h 30 min.');
  assert.match(await run({ hacer: 'ver', cuando: 'cuando los romanos' }), /No se entiende el periodo/);

  const look = async (words: string, args: object) => {
    const { result, done } = await runTool('cuadernos', { hacer: 'ver', ...args }, await open({ said: words }));
    return { done, result: JSON.parse(plain(JSON.stringify(result))) };
  };
  const last = await look('cuándo estudié sistemas por última vez en el cuaderno', { cuaderno: 'Estudio', cual: 'sistemas' });
  assert.deepEqual([last.done, last.result.ultima_vez], [undefined, 'ayer: Sistemas Operativos, 1 h']);
  const more = await look('qué asignatura he estudiado más, mira el cuaderno', { cuaderno: 'Estudio', cuando: 'diciembre' });
  assert.deepEqual(more.result.columnas, {
    asignatura: { Redes: '4 h 30 min en 2 veces', 'Sistemas Operativos': '1 h en una vez' },
    tiempo: { suma: '5 h 30 min', media: '1 h 50 min', mayor: '3 h, el 15 de diciembre', menor: '1 h, ayer', ultima: '1 h 30 min, hoy' },
  });
  assert.equal(more.result.periodo_anterior, '2 h en una vez');
  await fuel();
  assert.match(await run({ hacer: 'ver' }), /^Llevas 2 cuadernos: Estudio, lo último hoy; Gasolina, todavía vacío\.$/);
});

test('without saying which notebook, it is the one whose columns he names or the last one he used', async () => {
  const world = new World();
  await fuel();
  await study();
  assert.match(await run({ hacer: 'apuntar', apuntes: [said({ litros: 40 })] }), /^Apuntado en Gasolina/);
  assert.match(await run({ hacer: 'corregir', apuntes: [said({ nota: 'x' })] }), /¿En qué cuaderno\? Tiene: Gasolina, Estudio/);
  assert.match(await run({ hacer: 'ver', cuaderno: 'plantas' }), /No tiene ningún cuaderno «plantas»/);
  assert.equal(books(world).length, 2);
});

test('it is only offered when it is about his notebooks, and the model knows what he has', async () => {
  const world = new World();
  const offered = async (words: string) => toolDeclarations(await open({ said: words })).some(({ name }) => name === 'cuadernos');
  for (const words of ['quiero llevar las horas que estudio', 'apunta cada vez que echo gasolina', 'lleva la cuenta de las veces que salgo a correr', 'lleva un control de cuándo riego las plantas', 'cuántas veces he ido al cine', 'hazme un registro de la luz']) assert.ok(await offered(words), words);
  for (const words of ['qué tengo mañana', 'pon leche en la compra', 'he gastado 20 euros en la cena', 'avísame en 10 minutos']) assert.ok(!(await offered(words)), words);
  await fuel();
  await study({ apuntes: [said({ asignatura: 'Redes', tiempo: 90 })] });
  for (const words of ['he echado 40 litros', 'he estudiado hora y media', 'cuánto llevo de redes', 'hoy he gastado mucho gasoil']) assert.ok(await offered(words), words);
  for (const words of ['avísame en 10 minutos', 'he gastado 20 euros en la cena', 'qué tengo mañana']) assert.ok(!(await offered(words)), words);
  world.lists.set('user_preferences_helen_chat', { id: 'user_preferences_helen_chat', version: 1, helen: { turns: [{ id: 'a', at: NOW.toISOString(), channel: 'web', role: 'user', text: 'he echado 40 litros' }], usage: { day: '', tokens: 0 } } });
  assert.ok(await offered('no, eran 45'), 'he is still talking about it');
  assert.match(situation(await open()), /Cuadernos: Gasolina \(litros, euros, kilómetros\); Estudio \(asignatura, tiempo\)/);
});

test('the same words sent twice by a bad connection are noted once', async () => {
  const world = new World();
  await fuel();
  const words = 'he echado 40 litros';
  await run({ hacer: 'apuntar', cuaderno: 'gasolina', apuntes: [said({ litros: 40 })] }, await open({ said: words }));
  world.lists.set('user_preferences_helen_chat', { id: 'user_preferences_helen_chat', version: 1, helen: { turns: [{ id: 'a', at: NOW.toISOString(), channel: 'web', role: 'user', text: words }], usage: { day: '', tokens: 0 } } });
  assert.match(await run({ hacer: 'apuntar', cuaderno: 'gasolina', apuntes: [said({ litros: 40 })] }, await open({ said: words, now: new Date(NOW.getTime() + 30_000) })), /ya está apuntado/);
  assert.equal(books(world)[0]!.entries.length, 1);
});

test('on Monday morning, one sentence about the notebooks with a goal', async () => {
  void new World();
  const monday = (iso = '2026-12-28T07:00:00Z') => open({ now: new Date(iso) });
  await study({ meta: { cantidad: '10 horas', cada: 'semana' }, apuntes: [said({ tiempo: '2 h' }), said({ tiempo: '3 h' }, { cuando: 'ayer' })] });
  await run({ hacer: 'crear', cuaderno: 'Café', meta: { cantidad: 1, cada: 'dia', como_mucho: true }, apuntes: [{}, {}] });
  await fuel();
  assert.equal(plain(logsMorning(await monday())), 'La semana pasada: Estudio, 5 h de 10 h; Café, 6 de 7 días.');
  assert.equal(logsMorning(await monday('2026-12-29T07:00:00Z')), '', 'and nothing on any other day');
});

test('the buttons: what they save is checked the same way, and the cards follow it', async () => {
  const world = new World();
  await fuel();
  const { cards } = await runTool('cuadernos', { hacer: 'apuntar', cuaderno: 'gasolina', apuntes: [said({ litros: 38 })] }, await open());
  world.lists.set('user_preferences_helen_chat', { id: 'user_preferences_helen_chat', version: 1, helen: { turns: [{ id: 'a', at: NOW.toISOString(), channel: 'web', role: 'helen', text: 'Apuntado.', cards }], usage: { day: '', tokens: 0 } } });
  const tap = async (request: unknown) => act(actionSchema.parse(request), await open());
  const card = async () => (await buildState(await open())).turns[0]!.cards![0] as Extract<NonNullable<typeof cards>[number], { kind: 'log' }>;
  const [car] = books(world);
  const [old] = car!.entries;
  await tap({ action: 'saveEntry', book: car!.id, entry: { ...old, values: { litros: 40, euros: 60.5 } } });
  assert.deepEqual([books(world)[0]!.entries.length, (await card()).entries[0]!.values], [1, { euros: 60.5, litros: 40 }]);
  const at = NOW.toISOString();
  await assert.rejects(tap({ action: 'saveEntry', book: car!.id, entry: { at, values: { litros: 'cuarenta' } } }), /«Litros» no vale/);
  await assert.rejects(tap({ action: 'saveEntry', book: car!.id, entry: { at: '2030-01-01T00:00:00Z', values: {} } }), /fecha/);
  await assert.rejects(tap({ action: 'saveEntry', book: 'otro', entry: { at, values: {} } }), /ya no está/);
  await tap({ action: 'deleteEntry', book: car!.id, id: old!.id });
  assert.deepEqual([books(world)[0]!.entries.length, (await card()).gone], [0, [old!.id]]);
  // The way back of the message that says it has been deleted.
  await tap({ action: 'saveEntry', book: car!.id, entry: old });
  assert.deepEqual([books(world)[0]!.entries, (await card()).gone], [[old], []]);

  const { entries: _, ...shape } = books(world)[0]!;
  await assert.rejects(tap({ action: 'saveLogBook', book: { ...shape, fields: [{ ...shape.fields[0], type: 'texto' }] } }), /otra clase/);
  await assert.rejects(tap({ action: 'saveLogBook', book: { ...shape, goal: { field: 'kilometros', amount: 5, per: 'week', way: 'al_menos' } } }), /columna que se suma/);
  await assert.rejects(tap({ action: 'saveLogBook', book: { ...shape, fields: [...shape.fields, { ...shape.fields[0], key: 'otra' }] } }), /dos columnas/);
  await tap({ action: 'saveLogBook', book: { ...shape, name: 'Coche', fields: shape.fields.slice(1) } });
  assert.deepEqual([books(world)[0]!.name, books(world)[0]!.entries[0]!.values], ['Coche', {}], 'a column goes with what there was in it');
  await tap({ action: 'deleteLogBook', id: car!.id });
  assert.equal(books(world).length, 0);
});

const field = (key: string, type: LogField['type'], more: Partial<LogField> = {}): LogField => ({ key, name: key.charAt(0).toUpperCase() + key.slice(1), type, ...more });
/** One entry so many days before today. */
const entry = (days: number, values: LogEntry['values'] = {}, more: Partial<LogEntry> = {}): LogEntry => ({ id: `${days} ${JSON.stringify(values)}`, at: new Date(NOW.getTime() - days * DAY).toISOString(), values, ...more });
const clock = clockOf({ now: NOW, timeZone: 'Europe/Madrid' });

test('adding up: what is summed, what goes up and down, and how one week follows another', () => {
  const car: LogBook = { id: 'c', name: 'Coche', fields: [field('litros', 'numero', { unit: 'l' }), field('kilómetros', 'numero', { unit: 'km', sum: false })], entries: [entry(1, { litros: 30.1, kilómetros: 45_210 }), entry(13, { litros: 40.2, kilómetros: 44_570 }), entry(25, { litros: 35 })] };
  const all = inOrder(car, clock);
  assert.deepEqual(all.map(({ day }) => day), ['2026-11-27', '2026-12-09', '2026-12-21']);
  assert.deepEqual(summary(car, all, clock.today).map(plain), ['Este mes llevas 70,3 l en 2 veces.', 'El mes pasado fueron 35 l en una vez.', 'Kilómetros: 45.210 km, 640 km más que el 9 de diciembre.', 'La última vez, ayer; más o menos cada 12 días.']);
  assert.deepEqual([measure(car.fields[0]!, all)!.sum, measure(car.fields[1]!, all.slice(0, 1))], [105.3, null]);
  assert.equal(often(all.slice(1)), '');
  const fever: LogBook = { id: 'f', name: 'Fiebre', fields: [field('temperatura', 'numero', { unit: '°C', sum: false })], entries: [entry(0, { temperatura: 37.2 }), entry(0.2, { temperatura: 38 })] };
  assert.deepEqual(summary(fever, inOrder(fever, clock), clock.today).map(plain), ['Temperatura: 37,2 °C, 0,8 °C menos que antes.', 'La última vez, hoy.'], 'how many times he took it is not what he wants to know');
  assert.deepEqual([previous({ from: '2026-03-01', to: '2026-04-01' }), previous({ from: '2026-12-21', to: '2026-12-28' })], [{ from: '2026-02-01', to: '2026-03-01' }, { from: '2026-12-14', to: '2026-12-21' }]);
  assert.deepEqual(periods(all, 'week', clock.today).map(({ from, entries }) => [from, entries.length]), [['2026-11-23', 1], ['2026-11-30', 0], ['2026-12-07', 1], ['2026-12-14', 0], ['2026-12-21', 1]]);
  assert.equal(plain(tellEntry(car, { values: {}, note: 'con el coche de Ane' })), 'con el coche de Ane');
});

test('how many in a row: this one counts when it is done, and a limit only when it is over', () => {
  const book = (goal: LogBook['goal'], ...days: number[]): [LogBook, ReturnType<typeof inOrder>, string] => {
    const made: LogBook = { id: 'b', name: 'B', fields: [], ...(goal ? { goal } : {}), entries: days.map((ago) => entry(ago)) };
    return [made, inOrder(made, clock), clock.today];
  };
  assert.equal(inARow(...book(undefined, 1, 2, 3, 5)), '3 días seguidos', 'today is not over');
  assert.equal(inARow(...book(undefined, 0, 1)), '');
  // Today is Tuesday: this week has two days.
  assert.equal(inARow(...book({ amount: 2, per: 'week', way: 'al_menos' }, 0, 3, 4, 9, 10, 16)), '2 semanas seguidas');
  assert.equal(inARow(...book({ amount: 1, per: 'day', way: 'como_mucho' }, 0, 1, 2, 2, 5)), '');
  assert.equal(inARow(...book({ amount: 1, per: 'day', way: 'como_mucho' }, 0, 1, 5, 5, 6)), '4 días seguidos', 'a day with nothing is within the limit');
  assert.equal(inARow(...book({ amount: 1, per: 'day', way: 'como_mucho' }, 0, 0, 1)), '', 'and broken today');
});

test('the hours of each subject, and an Excel with what he noted and what it comes to', async () => {
  const study: LogBook = { id: 'e', name: 'Estudio', fields: [field('asignatura', 'texto'), field('tiempo', 'minutos'), field('hecho', 'si_no')], entries: [entry(0, { asignatura: 'Redes', tiempo: 90, hecho: true }), entry(1, { asignatura: 'SO', tiempo: 60 }, { allDay: true }), entry(8, { asignatura: 'Redes', tiempo: 30, hecho: false }, { note: 'poco' })] };
  assert.deepEqual(shares(study, study.fields[0]!, inOrder(study, clock)), [{ name: 'Redes', value: 120, times: 2 }, { name: 'SO', value: 60, times: 1 }]);
  const [notes, sums] = toSheets(study, clock);
  assert.deepEqual([notes!.head, notes!.rows.at(-1)], [['Fecha', 'Hora', 'Asignatura', 'Tiempo', 'Hecho', 'Nota'], [{ value: '2026-12-22', as: 'date' }, '14:20', 'Redes', { value: 90 / 1440, as: 'time' }, 'Sí', undefined]]);
  assert.equal(notes!.rows[1]![1], null, 'the hour he did not say is not made up');
  assert.deepEqual(sums!.head, ['Cada', 'Desde', 'Veces', 'Tiempo', 'Hecho: sí']);
  assert.deepEqual(sums!.rows, [['Mes', { value: '2026-12-01', as: 'date' }, 3, { value: 180 / 1440, as: 'time' }, 1], ['Semana', { value: '2026-12-14', as: 'date' }, 1, { value: 30 / 1440, as: 'time' }, 0], ['Semana', { value: '2026-12-21', as: 'date' }, 2, { value: 150 / 1440, as: 'time' }, 1]]);

  void new World();
  await fuel();
  assert.deepEqual(BOOKS.flatMap((of) => of), BOOKS.flat());
  const ctx = await open();
  assert.equal(BOOKS.flatMap((of) => of(ctx)).filter(({ folder }) => folder === 'Cuadernos').length, 0, 'an empty notebook is not worth a file');
  await note('gasolina', said({ litros: 38 }));
  assert.deepEqual(BOOKS.flatMap((of) => of(ctx)).filter(({ folder }) => folder === 'Cuadernos').map(({ name, sheets }) => [name, sheets.length]), [['Gasolina', 2]]);
  assert.equal(readLogs(ctx.docs).length, 1);
});
