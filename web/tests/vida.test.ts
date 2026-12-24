import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Money, Movement } from '../src/lib/contract.ts';
import { allowance } from '../src/lib/nudges.ts';
import { act } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { fitting, minutesOf } from '../src/server/extras/freetime.ts';
import { isPrivate, meetingTimes, readLives } from '../src/server/extras/lives.ts';
import { NO_MONEY } from '../src/server/money.ts';
import { doubled, overUsual, priceChanges, setNudge, studyingSince, tickLives, tickMoney, tickRest } from '../src/server/nudges.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { dayOf, wall } from '../src/server/time.ts';
import { runTool } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const day = (at: string) => dayOf(at, 'Europe/Madrid');
const plain = (text: string) => text.replaceAll('\u00a0', ' ');

async function open(now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid', said: 'dinero' });
}
let ids = 0;
const line = (kind: Movement['kind'], total: number, at: string, extra: Partial<Movement> = {}): Movement => ({ id: `m${(ids += 1)}`, at: `${at}T10:00:00Z`, kind, total, account: 'Banco', ...extra });
const money = (movements: Movement[], extra: Partial<Money> = {}): Money => ({ ...NO_MONEY, movements, ...extra });

test('what he can spend a day counts what came in, what is fixed and still to pay, and what goes to a goal', () => {
  const rent = { id: 'f', kind: 'gasto' as const, total: 10_000, every: 'month' as const, from: '2026-12-28', times: 0, account: 'Banco' };
  const lines = [line('ingreso', 60_000, '2026-12-01'), line('gasto', 20_000, '2026-12-10'), line('traspaso', 3_000, '2026-12-02', { to: 'Ahorros' }), line('gasto', 99_000, '2026-11-30')];
  const goals = [{ id: 'g', name: 'Ahorros', total: 9_000, by: '2027-01-31' }];
  // 9.000 by January with 3.000 there: 6.000 left and 3.000 put this month, 4.500 for December.
  assert.deepEqual(allowance(money(lines, { fixed: [rent], goals }), '2026-12-22', day), { free: 60_000 - 20_000 - 10_000 - 4_500, days: 10, fixed: 10_000, saving: 4_500 });
  assert.equal(allowance(money([]), '2026-12-22', day), null, 'with nothing noted there is nothing to say');
  assert.deepEqual(allowance(money([line('ajuste', 5_000, '2026-11-02')]), '2026-12-31', day), { free: 5_000, days: 1, fixed: 0, saving: 0 }, 'what he has counted, when nothing has come in');
});

test('a category is compared with the three months before at the same day, and only when it matters', () => {
  const food = (at: string, total: number) => line('gasto', total, at, { category: 'comida' });
  const before = [food('2026-09-05', 3_000), food('2026-10-05', 3_000), food('2026-11-05', 3_000), food('2026-11-28', 90_000)];
  assert.deepEqual(overUsual(money([...before, food('2026-12-03', 6_000)]), '2026-12-22', day), [{ category: 'comida', more: 3_000 }], 'what was spent after the 22nd does not count');
  assert.deepEqual(overUsual(money([...before, food('2026-12-03', 4_900)]), '2026-12-22', day), [], 'less than 20 €');
  assert.deepEqual(overUsual(money([...before.slice(1), food('2026-12-03', 9_000)]), '2026-12-22', day), [], 'without three months there is no usual');
});

test('a charge twice and a fixed price that changes are seen', () => {
  const twice = [line('gasto', 1_299, '2026-12-21', { what: 'Cine Sol' }), line('gasto', 1_299, '2026-12-22', { what: 'cine sol' })];
  assert.equal(doubled(money(twice), NOW, []).length, 1);
  assert.deepEqual(doubled(money(twice), NOW, ['cine sol|1299']), [], 'he said it is normal');
  assert.deepEqual(doubled(money([twice[0]!, line('gasto', 1_299, '2026-12-18', { what: 'Cine Sol' })]), NOW, []), [], 'more than two days apart');
  const fixed = [{ id: 'f', kind: 'gasto' as const, total: 1_299, what: 'Música', every: 'month' as const, from: '2026-11-22', times: 2 }];
  const paid = [line('gasto', 1_099, '2026-11-22', { what: 'Música' }), line('gasto', 1_299, '2026-12-22', { what: 'Música' })];
  assert.deepEqual(priceChanges(money(paid, { fixed }), NOW).map(({ before, after }) => [before, after]), [[1_099, 1_299]]);
});

test('each money notice goes out once, and not at all when it is off', async () => {
  const world = new World();
  const ctx = await open();
  const lines = [line('gasto', 1_200, '2026-12-22', { what: 'Cine' }), line('gasto', 1_200, '2026-12-22', { what: 'Cine' })];
  await ctx.docs.update('money', NO_MONEY, () => money(lines));
  await setNudge(ctx, 'repetido', false);
  await tickMoney(ctx);
  assert.equal(world.pushed.length, 0);
  await setNudge(ctx, 'repetido', true);
  await tickMoney(ctx);
  await tickMoney(ctx);
  assert.equal(world.pushed.length, 1);
  assert.match(world.pushed[0].title, /dos veces en Cine/);
});

test('what he tells about somebody is kept on their contact and reminded once, without anything private', async () => {
  const world = new World();

  const ctx0 = await open();
  ctx0.docs.read('contacts', { contacts: [] });
  Object.assign(ctx0, { said: 'le he dicho a Mikel que le paso los apuntes' });
  await runTool('de_otros', { hacer: 'guardar', quien: 'Mikel', tipo: 'promesa', texto: 'pasarle los apuntes', cuando: 'hoy' }, ctx0);
  assert.deepEqual((await open()).docs.read('contacts', { contacts: [] as Array<{ name: string }> }).contacts.map(({ name }) => name), ['Mikel']);
  const later = await open(new Date(NOW.getTime() + DAY));
  await later.docs.update('lives', { items: [] as ReturnType<typeof readLives> }, ({ items }) => ({ items: [...items, { id: 's', who: 'Javi', kind: 'suyo' as const, text: 'tenía médico', date: '2026-12-22', at: NOW.toISOString() }] }));
  await tickLives(later);
  await tickLives(later);
  assert.equal(world.pushed.length, 2);
  assert.ok(world.pushed.some(({ body, text }) => /apuntes/.test(text ?? body)));
  assert.doesNotMatch(JSON.stringify(world.pushed), /médico/);
  assert.ok(isPrivate('le operan el lunes'));
  await act({ action: 'saveContact', contact: { id: later.docs.read('contacts', { contacts: [] as Array<{ id: string }> }).contacts[0]!.id, name: 'Mikel Ruiz' } }, later);
  assert.ok(readLives(later).some(({ who }) => who === 'Mikel Ruiz'), 'it follows the new name');
});

test('before seeing somebody, what is pending with them; before a birthday, the ideas', async () => {
  const world = new World();
  const ctx = await open();
  await ctx.docs.update('contacts', { contacts: [] as object[] }, () => ({ contacts: [{ id: 'c', name: 'Ane Soto', birthday: '12-27' }] }));
  await ctx.docs.update('lives', { items: [] as object[] }, () => ({ items: [{ id: 'r', who: 'Ane Soto', kind: 'regalo', text: 'aquel libro', at: NOW.toISOString() }] }));
  ctx.calendar.between = async () => [{ id: 'e', title: 'Café con Ane', start: new Date(NOW.getTime() + HOUR).toISOString(), end: new Date(NOW.getTime() + 2 * HOUR).toISOString() }];
  await tickLives(ctx);
  await tickLives(ctx);
  assert.equal(world.pushed.length, 2);
  assert.match(JSON.stringify(world.pushed), /cumple de Ane Soto/);
  assert.match(JSON.stringify(world.pushed), /Antes de ver a Ane/);
});

test('three times to meet, on different days and clear of what he has', async () => {
  new World();
  const ctx = await open();
  ctx.calendar.between = async () => [{ id: 'e', title: 'Clase', start: '2026-12-22T16:00:00Z', end: '2026-12-22T21:00:00Z' }];
  const times = await meetingTimes(ctx, { from: NOW, to: new Date(NOW.getTime() + 14 * DAY) }, 90);
  assert.equal(new Set(times.map((at) => day(at.toISOString()))).size, 3);
  for (const at of times) assert.ok(wall(at, 'Europe/Madrid').hh >= 11 && day(at.toISOString()) !== '2026-12-22');
});

test('what fits in the time he has, the urgent first', async () => {
  const world = new World();
  world.add('Estudiar redes');
  world.add('Llamar al casero', { dueDate: '2026-12-22' });
  world.add('Ordenar el cuarto');
  const ctx = await open();
  assert.equal(minutesOf({ title: 'Leer 45 min' }), 45);
  assert.deepEqual(fitting(ctx, 40).map(({ title }) => title), ['Llamar al casero', 'Ordenar el cuarto']);
});

test('a break is offered after ninety minutes of study, once', async () => {
  const now = NOW.getTime();
  assert.equal(studyingSince([[now - 100 * 60_000, now - 50 * 60_000], [now - 45 * 60_000, now + 1]], now), now - 100 * 60_000);
  assert.equal(studyingSince([[now - 200 * 60_000, now - 150 * 60_000], [now - 10 * 60_000, now + 1]], now), now - 10 * 60_000, 'a long stop starts again');
  const world = new World();
  const ctx = await open();
  ctx.calendar.between = async () => [{ id: 'e', title: 'Estudiar', start: new Date(now - 2 * HOUR).toISOString(), end: new Date(now + HOUR).toISOString() }];
  await tickRest(ctx);
  await tickRest(ctx);
  assert.equal(world.pushed.length, 1);
});

test('asked what he can spend, she says it herself', async () => {
  new World();
  const ctx = await open();
  await ctx.docs.update('money', NO_MONEY, () => money([line('ingreso', 30_000, '2026-12-01')]));
  const { done } = await runTool('finanzas', { hacer: 'ver', que: 'margen' }, ctx);
  assert.equal(plain(done!), 'Puedes gastar unos 30 € al día hasta fin de mes.');
});
