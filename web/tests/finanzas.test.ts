import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTable, understand } from '../src/lib/client/ledger.ts';
import type { Money, Movement } from '../src/lib/contract.ts';
import { balanceOf, euros, few, people, pots, stock, sumUp, tell } from '../src/lib/money.ts';
import { moneySheets } from '../src/lib/moneyBook.ts';
import { toXlsx } from '../src/lib/xlsx.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { buildState } from '../src/server/state.ts';
import { NO_MONEY, readMoney } from '../src/server/money.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { moneyMorning } from '../src/server/tools/finanzas.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import type { Channel } from '../src/lib/contract.ts';
import { NOW, token, World } from './fakes.ts';

const DAY = 86_400_000;
/** Intl writes amounts with a space that does not break. */
const plain = (text: string) => text.replaceAll('\u00a0', ' ');

async function open(options: { now?: Date; channel?: Channel; said?: string } = {}): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said: 'dinero', ...options });
}
type Line = Record<string, unknown>;
/** What he hears after one use of the tool. */
async function run(args: object, ctx?: Context): Promise<string> {
  const { done, result } = await runTool('finanzas', args, ctx ?? (await open()));
  return plain(done ?? (result as { error?: string }).error ?? JSON.stringify(result));
}
const note = (...lineas: Line[]) => run({ hacer: 'apuntar', lineas });
const money = (world: World): Money => ({ ...NO_MONEY, ...world.doc('money') });
const balance = (world: World, who: string) => balanceOf(who, money(world).movements);

test('a sale: paid, half paid and owed, and the sums are never his nor the model’s', async () => {
  const world = new World();
  assert.equal(await note({ tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20, cuantas: 2 }], a_deber: 10 }), 'Apuntado: dos de 20 € a Javi. Te ha dado 30 € y te debe 10 €.');
  assert.equal(await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 25 }], pagado: 0 }), 'Apuntado: una de 25 € a Ane. Te debe 25 €.');
  assert.equal(await note({ tipo: 'venta', quien: 'iker', tarjetas: [{ valor: 10, cuantas: 2 }], cuenta: 'bizum' }), 'Apuntado: dos de 10 € a Iker, 20 € en el banco.');
  assert.equal(await note({ tipo: 'venta', quien: 'javi', tarjetas: [{ valor: 25, precio: 23 }], pagado: 0 }), 'Apuntado: una de 25 € por 23 € a Javi. Te debe 33 € en total.');
  assert.equal(await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 5, cuantas: 1, marca: 'steam' }, { valor: 10 }], pagado: 20 }), 'Apuntado: una de 5 € de Steam y una de 10 € a Ane. Te ha dado 20 € y te debe 20 € en total.');
  assert.deepEqual([balance(world, 'Javi'), balance(world, 'Ane'), balance(world, 'Iker')], [3300, 2000, 0]);
  assert.deepEqual(money(world).movements[0], { ...money(world).movements[0], kind: 'venta', who: 'Javi', total: 4000, paid: 3000, cards: [{ value: 2000, count: 2 }], account: 'Efectivo', at: NOW.toISOString() });
  assert.match(await note({ tipo: 'venta', tarjetas: [{ valor: 20 }], pagado: 0 }), /quién se lo queda a deber/);
  assert.match(await note({ tipo: 'venta', quien: 'Ane' }), /por cuánto/);
  assert.equal(money(world).movements.length, 5, 'what cannot be understood is not written');
});

test('what is owed is paid, all or part of it, and nobody pays what he does not owe', async () => {
  const world = new World();
  await note({ tipo: 'me_deben', quien: 'Iker', importe: 20, concepto: 'tarjetas' }, { tipo: 'debo', quien: 'proveedor', importe: 40 });
  assert.equal(await note({ tipo: 'me_pagan_deuda', quien: 'Iker', importe: 10 }), 'Apuntado: Iker te ha pagado 10 €. Aún te debe 10 €.');
  assert.equal(await note({ tipo: 'me_pagan_deuda' }), 'Apuntado: Iker te ha pagado 10 €. Ya no te debe nada.', 'only one owes him: it is him, and all of it');
  assert.match(await note({ tipo: 'me_pagan_deuda', quien: 'Iker', importe: 5 }), /No hay apuntado que Iker le deba nada.*apunta antes una línea me_deben/);
  assert.match(await note({ tipo: 'me_pagan_deuda' }), /Nadie le debe/);
  assert.equal(await note({ tipo: 'pago_deuda', quien: 'mi proveedor', cuenta: 'ahorros' }), 'Apuntado: 40 € a tu proveedor. Ya no le debes nada.');
  assert.deepEqual(pots(money(world)).map(({ name, cents }) => [name, cents]), [['Efectivo', 2000], ['Banco', 0], ['Ahorros', -4000]]);
  await note({ tipo: 'me_deben', quien: 'Iker', importe: 5 }, { tipo: 'me_deben', quien: 'Ane', importe: 5 });
  assert.match(await note({ tipo: 'me_pagan_deuda' }), /¿Quién\? Le deben: Ane, Iker|Iker, Ane/);
  assert.equal(await note({ tipo: 'me_pagan_deuda', quien: 'Ane', importe: 7 }), 'Apuntado: Ane te ha pagado 7 €. Ahora le debes tú 2 €.');
});

test('buying: from his savings, on credit, and the cost of last time', async () => {
  const world = new World();
  assert.match(await note({ tipo: 'compra_para_vender', tarjetas: [{ valor: 10, cuantas: 5 }] }), /cuánto le ha costado/);
  assert.equal(await note({ tipo: 'compra_para_vender', tarjetas: [{ valor: 10, cuantas: 5 }], importe: 40, cuenta: 'mis ahorros' }), 'Apuntado: cinco de 10 € por 40 €, de tus ahorros.');
  assert.equal(await note({ tipo: 'compra_para_vender', tarjetas: [{ valor: 10, cuantas: 3 }], pagado: 4 }), 'Apuntado: tres de 10 € por 24 €. Has pagado 4 € y le debes 20 € a tu proveedor.');
  assert.equal(await note({ tipo: 'compra_para_vender', tarjetas: [{ valor: 20, cuantas: 2, coste: 17.5 }], pagado: 0 }), 'Apuntado: dos de 20 € por 35 €. Le debes 55 € en total a tu proveedor.');
  assert.deepEqual(stock(money(world)).map(({ value, left }) => [value, left]), [[1000, 8], [2000, 2]]);
  assert.equal(await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 20 }] }), 'Apuntado: una de 20 € a Ane, 20 € en efectivo. Te queda una de 20 €.');
  assert.equal(await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 20 }] }), 'Apuntado: una de 20 € a Ane, 20 € en efectivo. No te queda ninguna de 20 €.');
  assert.equal(await run({ hacer: 'ver', que: 'tarjetas' }), 'Te quedan ocho de 10 €, y no te quedan de 20 €.');
  assert.equal(await run({ hacer: 'ver', que: 'ventas' }), 'En diciembre has vendido 2 tarjetas por 40 € y has ganado 5 €.');
});

test('what has been given and what is left are the price, and the same debt said twice is one', async () => {
  const world = new World();
  assert.equal(await note({ tipo: 'compra_para_vender', tarjetas: [{ valor: 5, cuantas: 10 }, { valor: 20, cuantas: 4 }], pagado: 60, a_deber: 50 }), 'Apuntado: diez de 5 € y cuatro de 20 € por 110 €. Has pagado 60 € y le debes 50 € a tu proveedor.');
  assert.equal(await note({ tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20, cuantas: 2 }], pagado: 0, a_deber: 10 }), 'Apuntado: dos de 20 € a Javi. Te ha dado 30 € y te debe 10 €.');
  assert.equal(await note({ tipo: 'me_deben', quien: 'Javi', importe: 10 }), 'Ya lo tenías apuntado: Javi te debe 10 €. Si es otra deuda igual, dime «10 € más».');
  assert.equal(await run({ hacer: 'apuntar', lineas: [{ tipo: 'me_deben', quien: 'Javi', importe: 10 }] }, await open({ said: 'javi me debe 10 euros más' })), 'Apuntado: Javi te debe 10 € más; te debe 20 € en total.');
  assert.equal(await note({ tipo: 'debo', quien: 'proveedor', importe: 50 }), 'Ya lo tenías apuntado: le debes 50 € a tu proveedor. Si es otra deuda igual, dime «50 € más».');
  assert.equal(money(world).movements.length, 3);
});

test('several things at once count on each other', async () => {
  const world = new World();
  await note({ tipo: 'me_deben', quien: 'Javi', importe: 15 });
  assert.equal(await note({ tipo: 'me_pagan_deuda', quien: 'Javi' }, { tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20 }], pagado: 5 }), 'Apuntado: Javi te ha pagado 15 €. Una de 20 € a Javi. Te ha dado 5 € y te debe 15 €.');
  assert.equal(balance(world, 'Javi'), 1500);
});

test('saying how things are now: an account, a debt, the cards left', async () => {
  const world = new World();
  assert.equal(await note({ tipo: 'saldo', cuenta: 'efectivo', importe: 120 }, { tipo: 'saldo', cuenta: 'ahorros', importe: 300 }), 'Apuntado: tienes 120 € en efectivo. Tienes 300 € en tus ahorros.');
  await note({ tipo: 'gasto', importe: '12 con 50', concepto: 'menú', categoria: 'comida' });
  assert.equal(await note({ tipo: 'saldo', cuenta: 'efectivo', importe: 100 }), 'Apuntado: tienes 100 € en efectivo.');
  assert.equal(await note({ tipo: 'saldo', cuenta: 'efectivo', importe: 100 }), 'Ya lo tenías así.');
  assert.equal(await note({ tipo: 'saldo', cuenta: 'PayPal', importe: 30 }), 'Apuntado: tienes 30 € en PayPal.');
  assert.match(await note({ tipo: 'gasto', importe: 3, cuenta: 'Revolut' }), /No tiene ninguna cuenta «Revolut»/);
  assert.equal(await run({ hacer: 'ver', que: 'cuentas' }), 'Tienes 100 € en efectivo, 300 € en tus ahorros y 30 € en PayPal.');

  assert.equal(await note({ tipo: 'me_deben', quien: 'Javi', importe: 20 }), 'Apuntado: Javi te debe 20 €.');
  assert.equal(await note({ tipo: 'me_deben', quien: 'Javi', importe: 30 }), 'Apuntado: Javi te debe 30 € más; te debe 50 € en total.');
  assert.equal(await note({ tipo: 'me_deben', quien: 'Javi', importe: 30, en_total: true }), 'Apuntado: Javi te debe 30 €.');
  assert.equal(await note({ tipo: 'debo', quien: 'proveedor', importe: 40, en_total: true }), 'Apuntado: le debes 40 € a tu proveedor.');
  assert.equal(await note({ tipo: 'perdono', quien: 'Javi' }), 'Apuntado: con Javi no hay nada pendiente.');

  assert.equal(await note({ tipo: 'saldo', tarjetas: [{ valor: 10, cuantas: 5 }, { valor: 20, cuantas: 3 }] }), 'Apuntado: te quedan cinco de 10 € y tres de 20 €.');
  await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 10 }] });
  assert.equal(await note({ tipo: 'saldo', tarjetas: [{ valor: 10, cuantas: 2 }] }), 'Apuntado: te quedan dos de 10 €.');
  assert.deepEqual(stock(money(world)).map(({ value, left }) => [value, left]), [[1000, 2], [2000, 3]]);
});

test('lending, moving money and paying for everyone', async () => {
  const world = new World();
  assert.equal(await note({ tipo: 'presto', quien: 'Ane', importe: 20 }), 'Apuntado: le has dejado 20 € a Ane.');
  assert.equal(await note({ tipo: 'me_prestan', quien: 'mi madre', importe: 50, cuenta: 'banco' }), 'Apuntado: tu madre te ha dejado 50 €.');
  assert.equal(await note({ tipo: 'traspaso', cuenta: 'ahorros', importe: 50 }), 'Apuntado: 50 € de tus ahorros a efectivo.');
  assert.equal(await note({ tipo: 'traspaso', destino: 'ahorros', importe: 10 }), 'Apuntado: 10 € de efectivo a tus ahorros.');
  assert.equal(await note({ tipo: 'gasto', importe: 60, concepto: 'la cena', categoria: 'ocio', entre: ['Iker', 'Jon'] }), 'Apuntado: 20 € de la cena. Le has dejado 20 € a Iker. Le has dejado 20 € a Jon.');
  assert.deepEqual([balance(world, 'Iker'), balance(world, 'Jon'), balance(world, 'Madre')], [2000, 2000, -5000]);
  assert.equal(pots(money(world)).find(({ name }) => name === 'Efectivo')!.cents, -2000 + 5000 - 1000 - 6000);
  // Ten euros between three do not lose a cent, and he is not one of the others.
  await note({ tipo: 'gasto', importe: 10, entre: ['Iker', 'Jon', 'yo'], cuando: 'esta noche' });
  assert.deepEqual(money(world).movements.slice(-3).map(({ total }) => total), [334, 333, 333]);
});

test('when it was, and when they will pay', async () => {
  const world = new World();
  await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 25 }], pagado: 0, cuando: 'ayer', paga_el: 'el viernes' });
  const [sale] = money(world).movements;
  assert.equal(sale!.at, '2026-12-21T11:00:00.000Z');
  const task = world.titled('Cobrar a Ane')!;
  assert.equal(task.dueDate, '2026-12-24T23:00:00.000Z');
  assert.match(await note({ tipo: 'gasto', importe: 5, cuando: 'mañana' }), /ya ha pasado/);
  assert.match(await note({ tipo: 'me_deben', quien: 'Leo', importe: 5, paga_el: 'ayer' }), /ya ha pasado/);
  assert.equal(balance(world, 'Leo'), 0, 'a day that makes no sense leaves nothing half done');
  assert.match(await run({ hacer: 'ver', que: 'deudas', quien: 'Ane' }), /^Ane te debe 25 €, desde ayer\.$/);
  await note({ tipo: 'me_pagan_deuda', quien: 'Ane' });
  assert.equal(world.titled('Cobrar a Ane')!.status, 'completed', 'once it is paid, the reminder is done');
});

test('correcting, deleting and taking it back', async () => {
  const world = new World();
  await note({ tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20, cuantas: 2 }], a_deber: 10 });
  await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 25 }], pagado: 0 });
  assert.equal(await run({ hacer: 'corregir', lineas: [{ tarjetas: [{ valor: 25, cuantas: 3 }] }] }), 'Cambiado: tres de 25 € a Ane. Te debe 75 €.');
  assert.equal(await run({ hacer: 'corregir', cual: 'la de Javi', lineas: [{ quien: 'Iker' }] }), 'Cambiado: dos de 20 € a Iker. Te ha dado 30 € y te debe 10 €.');
  await note({ tipo: 'venta', quien: 'Leo', tarjetas: [{ valor: 5 }] });
  assert.equal(await run({ hacer: 'corregir', quien: 'Iker', lineas: [{ quien: 'Iker' }] }), 'Cambiado: una de 5 € a Iker, 5 € en efectivo.', '“no, era a Iker” changes the last one, not something of Iker');
  assert.match(await run({ hacer: 'borrar', cual: 'una de 5' }), /^Borrado: Venta a Iker, 5 €/);
  assert.equal(await run({ hacer: 'corregir', cual: 'Iker', lineas: [{ a_deber: 0, cuenta: 'bizum' }] }), 'Cambiado: dos de 20 € a Iker, 40 € en el banco.');
  const gone = await runTool('finanzas', { hacer: 'borrar', quien: 'Ane' }, await open());
  assert.equal(plain(gone.done!), 'Borrado: Venta a Ane, 75 €.');
  const [card] = gone.cards!;
  assert.ok(card!.kind === 'money' && card.gone!.length === 1 && card.movements![0]!.who === 'Ane', 'the card can bring it back');
  assert.equal(money(world).movements.length, 1);
  assert.match(await run({ hacer: 'borrar', cual: 'lo del dentista' }), /No veo nada parecido.*Venta a Iker/);
  await note({ tipo: 'saldo', cuenta: 'efectivo', importe: 120 });
  await run({ hacer: 'corregir', lineas: [{ importe: 130 }] });
  assert.equal(pots(money(world))[0]!.cents, 13_000, 'correcting how much there is says how much there is');
});

test('asking: debts, a month, a person, and nothing invented', async () => {
  const world = new World();
  assert.equal(await run({ hacer: 'ver', que: 'deudas' }), 'Nadie te debe nada, y tú tampoco debes nada.');
  assert.match(await run({ hacer: 'ver', que: 'tarjetas' }), /Todavía no sé cuántas/);
  await note(
    { tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20 }], pagado: 0, cuando: 'el 3 de noviembre' },
    { tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 25 }], pagado: 10 },
    { tipo: 'debo', quien: 'proveedor', importe: 40 },
    { tipo: 'gasto', importe: 38.9, concepto: 'el súper' },
    { tipo: 'gasto', importe: 12.5, concepto: 'menú', categoria: 'comida' },
  );
  assert.equal(await run({ hacer: 'ver', que: 'deudas' }), 'Te deben 35 €: Javi 20 € y Ane 15 €. Tú le debes 40 € a tu proveedor.');
  assert.equal(await run({ hacer: 'ver', que: 'ventas' }), 'En diciembre has vendido una tarjeta por 25 €. No cuento una venta porque no sé lo que te costó.');
  assert.equal(await run({ hacer: 'ver', que: 'ventas', cuando: 'noviembre' }), 'En noviembre has vendido una tarjeta por 20 €. No cuento una venta porque no sé lo que te costó.');
  assert.match(await run({ hacer: 'ver', que: 'ventas', cuando: 'este año' }), /^Este año has vendido 2 tarjetas por 45 €\./);
  assert.equal(await run({ hacer: 'ver', que: 'gastos' }), 'En diciembre has gastado 51,40 €: 38,90 € en compra y 12,50 € en comida.');
  assert.equal(await run({ hacer: 'ver', que: 'gastos', cuando: 'el mes pasado' }), 'El mes pasado no has apuntado ningún gasto.');
  const { result, done } = await runTool('finanzas', { hacer: 'ver', que: 'historial', quien: 'Javi' }, await open());
  assert.equal(done, undefined, 'a question about the history is for the model to answer');
  assert.deepEqual(JSON.parse(plain(JSON.stringify(result))).movimientos, ['el 3 de noviembre: Venta a Javi, 20 € (una de 20 €, quedó a deber 20 €)']);
  assert.equal(money(world).movements.length, 5);
});

test('a question with more to it gets the details, for the model to answer', async () => {
  void new World();
  await note(
    { tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 20, cuantas: 2 }], cuando: 'ayer' },
    { tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 25 }], pagado: 0 },
    { tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 5 }] },
  );
  const look = async (said: string, args: object) => {
    const { result, done } = await runTool('finanzas', { hacer: 'ver', ...args }, await open({ said }));
    return { done, result: JSON.parse(plain(JSON.stringify(result))) };
  };
  const best = await look('quién me compra más', { que: 'ventas' });
  assert.equal(best.done, undefined);
  assert.deepEqual([best.result.por_persona, best.result.por_dia, best.result.por_tarjeta], [{ Ane: '45 €', Javi: '25 €' }, { hoy: '30 €', ayer: '40 €' }, ['una de 5 €', 'dos de 20 €', 'una de 25 €']]);
  assert.deepEqual((await look('desde cuándo me debe dinero la gente', { que: 'deudas' })).result.detalle, ['Javi: 25 €, te debe desde hoy']);
  assert.ok((await look('cuánto he vendido este mes', { que: 'ventas' })).done, 'the usual question is answered at once');
});

test('prices, the cap and a better name', async () => {
  const world = new World();
  assert.equal(await run({ hacer: 'precios', lineas: [{ tarjetas: [{ valor: 25, precio: 23, coste: 20 }] }] }), 'Guardado: las de 25 € las vendes a 23 € y te cuestan 20 €.');
  assert.equal(await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 25, cuantas: 2 }] }), 'Apuntado: dos de 25 € por 46 € a Ane, en efectivo.');
  assert.equal(await run({ hacer: 'ver', que: 'ventas' }), 'En diciembre has vendido 2 tarjetas por 46 € y has ganado 6 €.');
  assert.equal(await run({ hacer: 'tope', tope: 20 }), 'Vale: te aviso si pasas de 20 € al mes.');
  assert.equal(await note({ tipo: 'gasto', importe: 25, concepto: 'cascos' }), 'Apuntado: 25 € de cascos. Te has pasado del tope de 20 €.');
  assert.equal(world.pushed.length, 1);
  await note({ tipo: 'gasto', importe: 1 });
  assert.equal(world.pushed.length, 1, 'he is told once a month');
  await note({ tipo: 'debo', quien: 'proveedor', importe: 40 });
  assert.equal(await run({ hacer: 'renombrar', quien: 'mi proveedor', nombre: 'Unai' }), 'Hecho: ahora tu proveedor es Unai.');
  assert.equal(balance(world, 'Unai'), -4000);
  assert.equal(await note({ tipo: 'pago_deuda', quien: 'el proveedor', importe: 10 }), 'Apuntado: 10 € a Unai. Aún le debes 30 €.');
});

test('two people with the same first name are not mixed up', async () => {
  const world = new World();
  await note({ tipo: 'me_deben', quien: 'Javi García', importe: 5 });
  assert.equal(await note({ tipo: 'me_deben', quien: 'Javi', importe: 6 }), 'Apuntado: Javi García te debe 6 € más; te debe 11 € en total.');
  await note({ tipo: 'me_deben', quien: 'Javi López', importe: 5 });
  assert.match(await note({ tipo: 'me_deben', quien: 'Javi', importe: 5 }), /¿Cuál de ellos\? Hay: Javi García, Javi López/);
  assert.equal(people(money(world).movements).length, 2);
});

test('the Echo writes it down but does not say it, unless he lets it', async () => {
  const world = new World();
  const echo = () => open({ channel: 'alexa' });
  assert.equal(await run({ hacer: 'apuntar', lineas: [{ tipo: 'me_deben', quien: 'Javi', importe: 20 }] }, await echo()), 'Apuntado en tus cuentas.');
  assert.equal(balance(world, 'Javi'), 2000);
  const { result, done, cards } = await runTool('finanzas', { hacer: 'ver', que: 'deudas' }, await echo());
  assert.match(done!, /por el altavoz no digo tus cuentas/);
  assert.ok(!/Javi|20/.test(JSON.stringify([result, done, cards ?? []])), 'no name and no amount reaches the speaker');
  assert.match(plain(world.pushed[0].text), /Javi te debe 20 €/);
  assert.equal(world.pushed[0].sensitive, true);
  assert.ok(!/Javi/.test(await run({ hacer: 'apuntar', lineas: [{ tipo: 'me_pagan_deuda', quien: 'Ane' }] }, await echo())));
  const { movements: _, ...settings } = money(world);
  await act({ action: 'setMoney', settings: { ...settings, aloud: true } }, await open());
  assert.match(await run({ hacer: 'ver', que: 'deudas' }, await echo()), /Javi te debe 20 €/);
});

test('the good morning tells how the month went and what has been owed for too long', async () => {
  void new World();
  await note(
    { tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20, coste: 17 }], pagado: 0, cuando: 'el 1 de diciembre' },
    { tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 10 }], pagado: 0 },
    { tipo: 'gasto', importe: 7 },
  );
  assert.equal(moneyMorning(await open()), '', 'on a normal day it says nothing');
  assert.equal(plain(moneyMorning(await open({ now: new Date('2026-12-28T07:00:00Z') }))), 'Javi te debe 20 € desde hace más de dos semanas.');
  assert.equal(plain(moneyMorning(await open({ now: new Date('2027-01-01T07:00:00Z') }))), 'En diciembre vendiste 30 €, ganaste 3 € y gastaste 7 €.');
});

test('it is only offered when he is talking about money, and the model knows with whom he has accounts', async () => {
  void new World();
  const offered = async (said: string) => toolDeclarations(await open({ said })).some(({ name }) => name === 'finanzas');
  for (const said of ['Le he vendido a Ane una de 25', 'iker me ha pagado', 'cuánto me debe javi', 'quién me debía algo', 'he pagado al proveedor', 'cuántas de veinte me quedan', 'he gastado doce en el menú', 'pon 50 de los ahorros', 'cómo van las ventas', 'quién me compra más', 'ya estoy en paz con Javi', 'Ane me dio diez pavos', 'Leo se lleva dos'])
    assert.ok(await offered(said), said);
  for (const said of ['qué tengo mañana', 'pon leche en la compra', 'recuérdame llamar al dentista']) assert.ok(!(await offered(said)), said);
  await note({ tipo: 'me_deben', quien: 'Javi', importe: 20 });
  assert.ok(await offered('no, bórrame lo último de javi'), 'someone of his accounts is enough');
  assert.match(situation(await open()), /Cuentas pendientes con: Javi/);
});

test('whatever he notes, what he has and what is owed is what the lines say, and Excel gives back the same', async () => {
  const world = new World();
  // Always the same sequence: a test that fails has to fail again.
  let seed = 7;
  const pick = <T,>(items: readonly T[]): T => items[(seed = (seed * 48_271) % 2_147_483_647) % items.length]!;
  const names = ['Ane', 'Javi', 'Iker', 'proveedor'];
  let cash = 0;
  const owed: Record<string, number> = {};
  for (let i = 0; i < 120; i += 1) {
    const [quien, importe] = [pick(names), pick([5, 12.5, 20, 33.33])];
    const who = quien === 'proveedor' ? 'Proveedor' : quien;
    const cents = Math.round(importe * 100);
    const tipo = pick(['venta', 'compra_para_vender', 'me_deben', 'debo', 'presto', 'me_prestan', 'gasto', 'ingreso', 'me_pagan_deuda', 'pago_deuda'] as const);
    const paid = pick([0, Math.min(cents, 500), cents]);
    const before = money(world).movements.length;
    await note({ tipo, quien, importe, cuenta: pick(['efectivo', 'banco', 'ahorros']), ...(tipo === 'venta' || tipo === 'compra_para_vender' ? { pagado: paid / 100, concepto: 'cosas' } : {}) });
    if (money(world).movements.length === before) continue; // Paying what is not owed is not noted.
    const [moved, debt] = { venta: [paid, cents - paid], compra_para_vender: [-paid, paid - cents], me_deben: [0, cents], debo: [0, -cents], presto: [-cents, cents], me_prestan: [cents, -cents], gasto: [-cents, 0], ingreso: [cents, 0], me_pagan_deuda: [cents, -cents], pago_deuda: [-cents, cents] }[tipo] as [number, number];
    cash += moved;
    owed[who] = (owed[who] ?? 0) + debt;
  }
  const { movements, accounts } = money(world);
  assert.ok(movements.length > 80);
  const sum = (list: Movement[]) => pots({ accounts, movements: list }).reduce((total, { cents }) => total + cents, 0);
  assert.equal(sum(movements), cash);
  for (const [who, cents] of Object.entries(owed)) assert.equal(balanceOf(who, movements), cents, who);
  const back = await understand(await readTable(new File([await toXlsx(moneySheets(money(world)))], 'cuentas.xlsx')));
  assert.deepEqual([back.bad, back.unknown, back.movements.length], [[], [], movements.length]);
  assert.equal(sum(back.movements), cash);
  for (const [who, cents] of Object.entries(owed)) assert.equal(balanceOf(who, back.movements), cents, `${who}, from Excel`);
});

test('the buttons: what they save is checked the same way', async () => {
  const world = new World();
  const tap = async (request: unknown) => act(actionSchema.parse(request), await open());
  const at = NOW.toISOString();
  await tap({ action: 'saveMovements', movements: [{ at, kind: 'venta', who: 'javi', total: 4000, paid: 1000, cards: [{ value: 2000, count: 2 }] }] });
  const [sale] = money(world).movements;
  assert.deepEqual([sale!.who, sale!.account, balance(world, 'Javi')], ['Javi', 'Efectivo', 3000]);
  await tap({ action: 'saveMovements', movements: [{ ...sale, paid: undefined }] });
  assert.equal(balance(world, 'Javi'), 0);
  assert.equal(money(world).movements.length, 1);

  await assert.rejects(tap({ action: 'saveMovements', movements: [{ at, kind: 'venta', total: 4000, paid: 1000 }] }), /de quién es la deuda/);
  await assert.rejects(tap({ action: 'saveMovements', movements: [{ at, kind: 'gasto', total: 0 }] }), /cuánto es/);
  await assert.rejects(tap({ action: 'saveMovements', movements: [{ at: '2030-01-01T00:00:00Z', kind: 'gasto', total: 5 }] }), /fecha/);
  await assert.rejects(tap({ action: 'saveMovements', movements: [{ at, kind: 'traspaso', total: 5, account: 'Banco', to: 'banco' }] }), /cuenta/);
  await assert.rejects(tap({ action: 'saveMovements', movements: [{ at, kind: 'gasto', total: 1.5 }] }));
  await assert.rejects(tap({ action: 'saveMovements', movements: [{ at, kind: 'regalo', total: 5 }] }));
  assert.equal(money(world).movements.length, 1);

  await tap({ action: 'deleteMovements', ids: [sale!.id] });
  assert.equal(money(world).movements.length, 0);
  // The way back of the message that says it has been deleted.
  await tap({ action: 'saveMovements', movements: [sale] });
  assert.deepEqual(money(world).movements, [sale]);
  await tap({ action: 'renamePerson', from: 'Javi', to: 'Javi García' });
  const state = await buildState(await open());
  assert.deepEqual([state.money.movements[0]!.who, state.money.usual], ['Javi García', 'Efectivo']);
});

test('adding up: a debt starts again when it is settled, and what is not known is not counted', () => {
  const line = (days: number, kind: Movement['kind'], total: number, extra: Partial<Movement> = {}): Movement => ({ id: `${days}${kind}`, at: new Date(NOW.getTime() - days * DAY).toISOString(), kind, total, account: 'Efectivo', ...extra });
  const movements = [
    line(1, 'venta', 2000, { who: 'Ane', paid: 0, cards: [{ value: 2000, count: 1 }] }),
    line(20, 'venta', 1000, { who: 'Ane', paid: 0, cards: [{ value: 1000, count: 1 }] }),
    line(10, 'cobro', 1000, { who: 'Ane' }),
    line(30, 'compra', 9000, { who: 'Proveedor', cards: [{ value: 1000, count: 5 }, { value: 2500, count: 2 }] }),
  ];
  assert.equal(people(movements).find(({ who }) => who === 'Ane')!.since, movements[0]!.at);
  const sums = sumUp(movements, { movements, prices: [] });
  assert.deepEqual([sums.sold, sums.cards, sums.earned, sums.blind], [3000, 2, 100, 1]);
  assert.deepEqual(stock({ movements }).map(({ value, left, counted }) => [value, left, counted]), [[1000, 4, true], [2000, -1, false], [2500, 2, true]]);
  assert.equal(plain(`${euros(1250)} ${euros(4000)} ${few([{ value: 500, count: 12 }])}`), '12,50 € 40 € 12 de 5 €');
  assert.deepEqual([tell(movements[0]!).title, tell(movements[0]!).way, tell(line(1, 'traspaso', 5, { to: 'Banco' })).title], ['Venta a Ane', 1, 'De Efectivo a Banco']);
});

test('what repeats is noted by itself, once each time, and changing or ending it leaves the past alone', async () => {
  const world = new World();
  assert.equal(await note({ tipo: 'gasto', importe: 10, concepto: 'Spotify', repite: 'mensual', cuando: 'el día 1' }), 'Lo apunto yo sola: 10 € de Spotify el día 1 de cada mes, desde el 1 de enero.');
  assert.equal(money(world).movements.length, 0, 'nothing yet');
  assert.equal(await note({ tipo: 'me_deben', quien: 'Iker', importe: 5, concepto: 'Netflix', repite: 'mensual' }, { tipo: 'gasto', importe: 3, concepto: 'pan' }), 'Apuntado: 3 € de pan. Y yo sola: 5 € más que te debe Iker el día 22 de cada mes, desde hoy.');
  assert.equal(balanceOf('Iker', readMoney(await open()).movements), 500, 'the one of today is already there');

  const later = { now: new Date('2027-03-02T09:00:00Z') };
  const shown = readMoney(await open(later));
  assert.deepEqual(shown.movements.filter(({ what }) => what === 'Spotify').map(({ at, category }) => [at.slice(0, 10), category]), [['2027-01-01', 'ocio'], ['2027-02-01', 'ocio'], ['2027-03-01', 'ocio']]);
  assert.equal(balanceOf('Iker', shown.movements), 1500);
  assert.equal(await run({ hacer: 'ver', que: 'fijos' }, await open(later)), 'Al mes se te van 10 €: 10 € de Spotify. 5 € más que te debe Iker el día 22 de cada mes.');
  assert.equal(plain(moneyMorning(await open({ now: new Date('2027-01-01T07:00:00Z') }))), 'Hoy he apuntado Spotify, 10 €. En diciembre gastaste 3 €.');

  // The first change after its day writes it down, and it is not noted twice.
  await run({ hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: 2, concepto: 'café' }] }, await open(later));
  assert.equal(money(world).movements.filter(({ what }) => what === 'Spotify').length, 3);
  assert.equal(await run({ hacer: 'borrar' }, await open(later)), 'Borrado: café, 2 €.', 'the last one is the last he noted himself');
  assert.equal(await run({ hacer: 'corregir', cual: 'Spotify', lineas: [{ importe: 12 }] }, await open({ ...later, said: 'spotify ahora son 12' })), 'Cambiado: 12 € de Spotify el día 1 de cada mes. Lo anterior sigue como estaba.');
  await run({ hacer: 'borrar', cual: 'Spotify' }, await open({ now: new Date('2027-04-10T09:00:00Z'), said: 'borra lo de spotify de este mes' }));
  const spring = readMoney(await open({ now: new Date('2027-05-02T09:00:00Z') })).movements.filter(({ what }) => what === 'Spotify');
  assert.deepEqual(spring.map(({ at, total }) => [at.slice(5, 10), total]).sort(), [['01-01', 1000], ['02-01', 1000], ['03-01', 1000], ['05-01', 1200]], 'the one of April does not come back');

  assert.match(await run({ hacer: 'borrar', cual: 'spotify' }, await open({ now: new Date('2027-05-02T09:00:00Z'), said: 'ya no pago spotify' })), /^Quitado: 12 € de Spotify el día 1 de cada mes\. Lo anterior sigue/);
  assert.equal(readMoney(await open({ now: new Date('2027-09-02T09:00:00Z') })).movements.filter(({ what }) => what === 'Spotify').length, 4);
  assert.match(await run({ hacer: 'borrar', que: 'fijos', cual: 'gimnasio' }), /No hay nada fijo que se llame «gimnasio»\. Hay: Iker te debe/);
});

test('saying again what repeats changes it, and other rhythms', async () => {
  const world = new World();
  await note({ tipo: 'gasto', importe: 30, concepto: 'gimnasio', repite: 'mensual', cuando: 'el día 5' });
  await note({ tipo: 'gasto', importe: 35, concepto: 'Gimnasio', repite: 'mensual' });
  assert.deepEqual(money(world).fixed.map(({ total, from }) => [total, from]), [[3500, '2027-01-05']]);
  assert.match(await note({ tipo: 'ingreso', importe: 20, concepto: 'la paga', repite: 'semanal', cuando: 'los viernes' }), /20 € de la paga que te entran cada viernes, desde el viernes\./);
  assert.match(await note({ tipo: 'traspaso', destino: 'ahorros', importe: 50, repite: 'mensual', cuando: 'el día 31' }), /50 € de efectivo a tus ahorros el día 31 de cada mes/);
  assert.equal(await run({ hacer: 'ver', que: 'fijos' }), 'Al mes se te van unos 35 €: 35 € de Gimnasio. Te entran unos 87 €: 20 € de la paga. 50 € de efectivo a tus ahorros el día 31 de cada mes.');
  const spring = readMoney(await open({ now: new Date('2027-03-31T20:00:00Z') })).movements;
  assert.deepEqual(spring.filter(({ kind }) => kind === 'traspaso').map(({ at }) => at.slice(0, 10)), ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  assert.match(await note({ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 20 }], repite: 'mensual' }), /no se repiten solas/);
  assert.match(await note({ tipo: 'gasto', importe: 5, concepto: 'x', repite: 'mensual', cuando: 'cuando pueda' }), /No se entiende «cuando pueda»/);
});

test('what he saves for: how much is missing, and when it gets there', async () => {
  void new World();
  assert.equal(await run({ hacer: 'meta', nombre: 'el viaje', tope: 500, cuando: 'para julio' }), 'Vale: para Viaje quieres llegar a 500 €; dime cuánto llevas y voy contando.');
  assert.equal(await note({ tipo: 'traspaso', destino: 'viaje', importe: 120 }), 'Apuntado: 120 € de efectivo a Viaje. Te faltan 380 € para los 500 €, unos 61 € al mes hasta julio.');
  assert.equal(await run({ hacer: 'ver', que: 'cuentas' }, await open({ said: 'cuánto me falta para el viaje' })), 'Tienes 120 € en Viaje: te faltan 380 € para los 500 €, unos 61 € al mes hasta julio.');
  assert.equal(await note({ tipo: 'ingreso', importe: 400, cuenta: 'viaje' }), 'Apuntado: 400 €, en Viaje. Ya tienes los 500 € que querías.');
  assert.equal(await run({ hacer: 'meta', nombre: 'viaje', tope: 0 }), 'Quitada la meta de Viaje.');
  await note({ tipo: 'saldo', cuenta: 'ahorros', importe: 300 });
  assert.equal(await run({ hacer: 'meta', tope: 1000 }), 'Vale: te faltan 700 € para los 1000 €.');
  assert.match(await run({ hacer: 'ver', que: 'cuentas' }), /300 € en tus ahorros.*Para tu meta te faltan 700 € para los 1000 €\./);
});

test('ways of saying it that are not what they seem', async () => {
  const world = new World();
  await note({ tipo: 'me_deben', quien: 'Jon', importe: 15 }, { tipo: 'debo', quien: 'Unai', importe: 40 }, { tipo: 'saldo', tarjetas: [{ valor: 10, cuantas: 5 }] });
  const cash = () => pots(money(world))[0]!.cents;
  assert.equal(await run({ hacer: 'apuntar', lineas: [{ tipo: 'perdono', quien: 'Jon' }] }, await open({ said: 'jon ya está en paz conmigo' })), 'Apuntado: Jon te ha pagado 15 €. Ya no te debe nada.');
  assert.equal(await run({ hacer: 'apuntar', lineas: [{ tipo: 'me_pagan_deuda', quien: 'Unai' }] }, await open({ said: 'con unai estoy en paz' })), 'Apuntado: 40 € a Unai. Ya no le debes nada.');
  assert.equal(cash(), 1500 - 4000);
  assert.equal(await note({ tipo: 'tarjeta_usada_regalada_o_perdida', tarjetas: [{ valor: 10 }], concepto: 'rota' }), 'Apuntado: te quedan cuatro de 10 €.');
  assert.equal(cash(), 1500 - 4000, 'a card that breaks does not move money');
  assert.match(await note({ tipo: 'tarjeta_usada_regalada_o_perdida', tarjetas: [{ valor: 25 }] }), /No se sabe cuántas tenía de 25 €/);
  await note({ tipo: 'gasto', importe: 12, concepto: 'menú' }, { tipo: 'gasto', importe: 5, concepto: 'bus' }, { tipo: 'compra_para_vender', tarjetas: [{ valor: 10, cuantas: 2 }], importe: 16 });
  assert.equal(await run({ hacer: 'ver', que: 'gastos' }, await open({ said: 'cuánto he gastado en comida este mes' })), 'En diciembre has gastado 12 € en comida, de 17 € en total.');
  assert.equal(await run({ hacer: 'ver', que: 'gastos', cual: 'bus' }), 'En diciembre has gastado 5 € en bus, de 17 € en total.');
  assert.equal(await run({ hacer: 'ver', que: 'gastos' }, await open({ said: 'cuánto me he gastado en tarjetas' })), 'En diciembre has comprado dos de 10 € por 16 €.');
});

test('a reminder in his own words is closed too when he is paid, and only then', async () => {
  const world = new World();
  world.add('Cobrarle a Jon los 15 €');
  world.add('Cobrarle a Jonathan');
  world.add('Pagarle a Jon la entrada');
  await note({ tipo: 'me_deben', quien: 'Jon', importe: 15 });
  assert.equal(world.titled('Cobrarle a Jon los 15 €')!.status, 'pending');
  await note({ tipo: 'me_pagan_deuda', quien: 'Jon' });
  assert.deepEqual(['Cobrarle a Jon los 15 €', 'Cobrarle a Jonathan', 'Pagarle a Jon la entrada'].map((title) => world.titled(title)!.status), ['completed', 'pending', 'pending']);
});
