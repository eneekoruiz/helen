import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { DemoStore } from '../src/server/demo.ts';
import { lastRecap, newRecap, recap } from '../src/server/recap.ts';
import { shortcut } from '../src/server/shortcuts.ts';
import type { Store } from '../src/server/recordatorios.ts';

const at = (iso: string) => ({ now: new Date(iso), timeZone: 'Europe/Madrid' });
const demo = (iso = '2026-12-23T09:00:00+01:00', said = '') => {
  const now = new Date(iso);
  return createContext(new DemoStore(undefined, now, 'Europe/Madrid') as unknown as Store, { now, timeZone: 'Europe/Madrid', said });
};

test('which one is the last that has finished', () => {
  const last = (iso: string) => (['week', 'month', 'year'] as const).map((length) => lastRecap(length, at(iso)));
  assert.deepEqual(last('2026-12-23T09:00:00+01:00'), ['2026-12-14', '2026-11', '2026'], 'the year, when there is little of it left');
  assert.deepEqual(last('2026-12-20T17:59:00+01:00'), ['2026-12-07', '2026-11', '2026']);
  assert.deepEqual(last('2026-12-20T18:00:00+01:00'), ['2026-12-14', '2026-11', '2026'], 'the week, from Sunday evening');
  assert.deepEqual(last('2026-12-31T19:00:00+01:00'), ['2026-12-21', '2026-12', '2026']);
  assert.deepEqual(last('2027-01-01T00:30:00+01:00'), ['2026-12-21', '2026-12', '2026']);
  assert.deepEqual(last('2026-11-20T12:00:00+01:00'), ['2026-11-09', '2026-10', '2025']);
});

test('what each one is called', () => {
  const ctx = demo();
  const name = (id: string) => Object.values((({ id: same, title, when }) => ({ same, title, when }))(recap(ctx, id)));
  assert.deepEqual(name('2026-12-14'), ['2026-12-14', 'Tu semana', 'Del 14 al 20 de diciembre']);
  assert.deepEqual(name('2026-12-30'), ['2026-12-28', 'Tu semana', 'Del 28 de diciembre al 3 de enero']);
  assert.deepEqual(name('2026-11'), ['2026-11', 'Tu noviembre', 'Todo noviembre de 2026']);
  assert.deepEqual(name('2026'), ['2026', 'Tu 2026', 'De enero a diciembre']);
  assert.equal(recap(ctx, 'mensual').id, '2026-11');
});

test('what he has done, one thing per page', () => {
  const { pages, others } = recap(demo(), '2026-12-14');
  const [done, waited] = pages;
  assert.equal(Number(done!.big), done!.bars!.reduce((sum, { value }) => sum + value, 0), 'the bars add up to the number');
  assert.deepEqual(done!.bars!.map(({ name }) => name).join(''), 'LMXJVSD');
  assert.equal(waited!.text, 'Pasar la ITV');
  assert.match(waited!.big, /^6\d días$/);
  assert.ok(pages.some(({ is, big }) => is === 'gastados' && big.endsWith('€')));
  assert.ok(pages.every(({ big, is }) => big && is));
  assert.deepEqual(others.map(({ title }) => title), ['Tu noviembre', 'Tu 2026']);

  const year = recap(demo(), '2026').pages;
  assert.equal(year[0]!.bars!.length, 12);
  assert.ok(year.some(({ is }) => is === 'Regar las plantas'));
  assert.ok(year.some(({ big, is, text }) => /\d\sh/.test(big) && is === 'Estudio' && /Lo que más, /.test(text ?? '')), 'his notebooks too');
  assert.deepEqual(recap(demo(), '2019').pages, [], 'nothing noted, nothing to tell');
});

test('she says once that there is a new one, and only while it is new', async () => {
  const ctx = demo();
  assert.deepEqual(newRecap(ctx), { id: '2026', title: 'Tu 2026' });
  const done = await act(actionSchema.parse({ action: 'recap', id: '2026' }), ctx);
  assert.equal(done?.recap?.title, 'Tu 2026');
  assert.equal(newRecap(ctx)?.id, '2026-12-14', 'and then the next one');
  await act(actionSchema.parse({ action: 'recap', id: '2026-12-14' }), ctx);
  assert.equal(newRecap(ctx), undefined);
  assert.equal(newRecap(demo('2026-11-19T09:00:00+01:00')), undefined, 'by Thursday the week is old news');
  assert.deepEqual(newRecap(demo('2026-11-15T19:00:00+01:00')), { id: '2026-11-09', title: 'Tu semana' });
  for (const id of ['', '26', '2026-13', '2026-12-14T00:00', '../2026']) assert.ok(!actionSchema.safeParse({ action: 'recap', id }).success, id);
});

test('asked in his own words, without the model', async () => {
  const card = async (said: string) => {
    const answer = await shortcut(said, demo(undefined, said));
    const found = answer?.cards.find((item) => item.kind === 'recap');
    return found?.kind === 'recap' ? found.recap.id : null;
  };
  assert.equal(await card('hazme el repaso de la semana'), '2026-12-14');
  assert.equal(await card('a ver elen mi resumen del año porfa'), '2026');
  assert.equal(await card('el repaso de esta semana'), '2026-12-21');
  assert.equal(await card('resumen del mes pasado'), '2026-11');
  assert.match((await shortcut('hazme el repaso de la semana', demo(undefined, 'hazme el repaso de la semana')))!.text, /^Tu semana: has hecho \d+ cosas, has ganado [\d,]+\s€, has gastado [\d,]+\s€ y has entrenado 2 días\.$/);
  assert.equal(await shortcut('hazme un resumen de este pdf', demo()), null);
});
