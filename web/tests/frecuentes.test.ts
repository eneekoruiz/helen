import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { often } from '../src/server/frecuentes.ts';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { readSpots } from '../src/server/spots.ts';
import { buildState } from '../src/server/state.ts';
import { tick } from '../src/server/tick.ts';
import { token, World } from './fakes.ts';

/** Tuesday the 8th at noon, plus those days. */
const day = (n: number, clock = '12:00') => new Date(Date.parse(`2026-12-08T${clock}:00+01:00`) + n * 86_400_000);
const open = async (now: Date) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid', said: '' });
};
const HERE = { lat: 43.1, lon: -2.1 };
/** His iPhone tells it as he leaves: a few metres away each time. */
const stay = async (n: number, from: string, to: string, { lat, lon } = HERE, until = n) =>
  takeIn(await open(day(until, to)), hereBody.parse({ que: 'estancia', lat: lat + n * 0.0001, lon, exactitud: 40, desde: day(n, from).toISOString(), cuando: day(until, to).toISOString() }));
const start = () => {
  const world = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  return world;
};

test('a place that repeats is asked about once, and one tap makes it one of his, with the days he had been there', async () => {
  const world = start();
  await stay(0, '18:00', '19:15');
  await stay(0, '20:00', '21:15');
  await stay(2, '18:00', '19:15');
  await stay(3, '18:00', '18:10');
  assert.equal(world.messages.length, 0, 'two days, and one that was only passing by');
  await stay(4, '18:00', '19:15');
  assert.equal(world.messages.length, 1);
  assert.match(world.messages[0]!.text, /^Un sitio que repites\nHas estado 3 días en un sitio que no tengo guardado, 1 h 15 min cada vez\./);
  await stay(5, '18:00', '19:15');
  assert.equal(world.messages.length, 1, 'not every day');
  const [one] = (await buildState(await open(day(5, '20:00')))).places!.often!;
  assert.deepEqual([one!.days, one!.minutes, one!.type], [4, 75, 'otro']);
  await act(actionSchema.parse({ action: 'often', id: one!.id, type: 'deporte' }), await open(day(5, '20:00')));
  const doc = readSpots(await open(day(5, '20:00')));
  assert.deepEqual([doc.spots.map(({ name, type }) => [name, type]), doc.visits.length, doc.stays!.length], [[['gimnasio', 'deporte']], 5, 0]);
  // From then on it is one of his places: if nobody saw him arrive, this fills the gap, and only then.
  await stay(6, '18:00', '19:15');
  await takeIn(await open(day(7, '18:00')), hereBody.parse({ que: 'llego', sitio: 'gimnasio' }));
  await takeIn(await open(day(7, '19:15')), hereBody.parse({ que: 'salgo', sitio: 'gimnasio' }));
  await stay(7, '18:02', '19:15');
  assert.equal(readSpots(await open(day(7, '20:00'))).visits.length, 7);
  assert.deepEqual(often(await open(day(7, '20:00'))), []);
});

test('where he sleeps looks like his home, and what he does not want is left alone', async () => {
  const world = start();
  for (const n of [0, 1, 2]) await stay(n, '23:00', '08:00', HERE, n + 1);
  assert.match(world.messages.at(-1)!.text, /^¿Esta es tu casa\?/);
  const [home] = often(await open(day(3)));
  assert.equal(home!.type, 'casa');
  await act(actionSchema.parse({ action: 'often', id: home!.id }), await open(day(3)));
  for (const n of [4, 5, 6]) await stay(n, '23:00', '08:00', HERE, n + 1);
  assert.deepEqual([often(await open(day(8))).length, world.messages.length], [0, 1]);
  await assert.rejects(act(actionSchema.parse({ action: 'often', id: home!.id, type: 'casa' }), await open(day(8))), /ya no está/);
});

test('what has no name is forgotten after a month', async () => {
  const world = start();
  await stay(0, '18:00', '19:15');
  assert.equal(world.doc('spots').stays.length, 1);
  await tick(await open(day(31)));
  assert.equal(world.doc('spots').stays.length, 0);
});

test('a place needs where it is and since when', async () => {
  start();
  await assert.rejects(takeIn(await open(day(0)), hereBody.parse({ que: 'estancia', lat: 43, lon: -2 })), /Falta la ubicación, o desde cuándo/);
});
