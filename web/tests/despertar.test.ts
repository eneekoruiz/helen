import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Automation } from '../src/lib/contract.ts';
import { createContext } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { alive, readReglas } from '../src/server/reglas.ts';
import { readSettings } from '../src/server/settings.ts';
import { heIsHere, tick } from '../src/server/tick.ts';
import { runTool } from '../src/server/tools/index.ts';
import { token, World } from './fakes.ts';

const at = (clock: string, day = 22) => new Date(`2026-12-${day}T${clock}:00+01:00`);
const open = async (now: Date, said = '') => {
  resetCopies();
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid', said });
};
/** Only the good morning, as he had it: at half past eight. */
function world(change: Partial<Automation> = {}): World {
  const made = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  const automations = [{ id: 'manana', kind: 'manana', name: 'Buenos días', what: 'x', on: true, at: '08:30', days: [], lastAt: null, last: null, ...change }];
  made.list(docId('settings'), '', { helen: { automations, timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, gone: ['noche', 'repos', 'insistir', 'equilibrio', 'semana'] } });
  return made;
}
const tells = async (now: Date, que: string) => takeIn(await open(now), hereBody.parse({ que, cuando: now.toISOString() }));
beforeEach(() => resetCopies());

test('the good morning is not at an hour: it comes when he wakes up, once', async () => {
  const w = world();
  await tells(at('23:40', 21), 'movimiento');
  await tick(await open(at('08:31')));
  assert.deepEqual(w.messages, [], 'at half past eight he is still asleep');
  assert.equal(readSettings((await open(at('08:31'))).docs, at('08:31'), 'Europe/Madrid').automations[0]!.nextAt, null, 'and no hour is promised');

  await tells(at('09:12'), 'movimiento');
  assert.equal(w.messages.length, 1);
  assert.match((w.messages as Array<{ text: string }>)[0]!.text, /^Buenos días\nHola, Eneko\. Ya te has despertado\. Hoy no tienes nada apuntado\./);
  await tells(at('09:40'), 'movimiento');
  await tick(await open(at('09:45')));
  assert.equal(w.messages.length, 1);
  await tells(at('00:10', 23), 'movimiento');
  await tells(at('07:20', 23), 'despierto');
  assert.equal(w.messages.length, 2, 'and the next day, again');
});

test('opening her is enough: it is there when he looks, and his phone does not ring for it', async () => {
  const w = world();
  await alive(await open(at('23:50', 21)));
  await heIsHere(await open(at('07:05')));
  assert.match(w.doc('chat').turns.at(-1).text, /^Hola, Eneko\. Ya te has despertado\./);
  assert.deepEqual(w.messages, []);
  await heIsHere(await open(at('07:06')));
  await tick(await open(at('07:20')));
  assert.equal(w.doc('chat').turns.length, 1, 'said once');
});

test('a glass of water at five is not waking up, and coming home at six is not either', async () => {
  const w = world();
  await tells(at('23:00', 21), 'movimiento');
  await tells(at('05:20'), 'movimiento');
  await tells(at('05:24'), 'movimiento');
  assert.deepEqual(w.messages, []);
  await tells(at('08:10'), 'movimiento');
  assert.equal(w.messages.length, 1, 'then he does get up');

  // Up and about in the dark: ten minutes later he goes on.
  await tells(at('23:00', 22), 'movimiento');
  await tells(at('05:50', 23), 'movimiento');
  await tells(at('06:05', 23), 'movimiento');
  assert.equal(w.messages.length, 2);

  // He has been out all night: the last sign is an hour old.
  for (const clock of ['01:00', '03:30', '05:00', '06:00']) await tells(at(clock, 24), 'movimiento');
  assert.equal(w.messages.length, 2);
  await heIsHere(await open(at('12:45', 24)), false);
  assert.equal(w.messages.length, 3);
});

test('only on his days, and not twice when it had already been given', async () => {
  const w = world({ days: [6, 7] });
  await alive(await open(at('23:50', 21)));
  await heIsHere(await open(at('08:00')), false);
  assert.deepEqual(w.messages, [], 'a Tuesday');
  assert.equal(readReglas((await open(at('08:01'))).docs).woke, at('08:00').toISOString(), 'but she knows that he is up');

  const given = world({ lastAt: at('08:30').toISOString() });
  await heIsHere(await open(at('10:00')), false);
  assert.deepEqual(given.messages, []);
});

test('he says it and it changes: an hour, or when he wakes up', async () => {
  const w = world();
  const say = async (hora: string) => runTool('rutinas', { hacer: 'cambiar', nombre: 'buenos días', hora }, await open(at('12:00'), 'cambia la hora de los buenos días'));
  await say('a las 7 de la mañana');
  const [one] = w.doc('settings').automations;
  assert.deepEqual([one.at, one.wake], ['07:00', false]);
  await tick(await open(at('07:01', 23)));
  assert.equal(w.messages.length, 1);
  const { result } = await say('cuando me despierte');
  assert.equal(w.doc('settings').automations[0].wake, true);
  assert.match(JSON.stringify(result), /primera señal de vida/);
});
