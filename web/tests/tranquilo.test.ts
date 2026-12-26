import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, type Context } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { asleep, quietSent, wakeUp } from '../src/server/notices.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { readQuiet, setQuiet } from '../src/server/settings.ts';
import { NOW, token, World } from './fakes.ts';

const at = (iso: string) => new Date(iso);
async function open(now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, channel: 'cron', timeZone: 'Europe/Madrid' });
}
function world(): World {
  const made = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  made.list(docId('settings'), '', { helen: { automations: [], timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, gone: ['manana', 'noche', 'repos', 'insistir', 'equilibrio', 'semana'] } });
  return made;
}

test('his own quiet hours hold notices, and wakeUp lets them go together', async () => {
  const w = world();
  assert.deepEqual(readQuiet((await open()).docs), { from: '23:00', to: '08:00' }, 'the factory ones until he sets his');
  await setQuiet((await open()).docs, { from: '22:00', to: '09:30' });

  // 08:45 in Madrid: quiet by his hours, though the factory ones would have ended at 08:00.
  const early = await open(at('2026-12-22T07:45:00Z'));
  assert.equal(asleep(early), true);
  assert.equal(asleep({ now: early.now, timeZone: early.timeZone }), false, 'without his documents, the factory hours');
  await early.notify({ id: 'a', title: 'Codex ha terminado', text: 'Los tests' });
  await early.notify({ id: 'b', title: 'Encargo a Claude', text: 'No ha podido' });
  await early.notify({ id: 'horno', title: 'Temporizador', text: 'Se acabó el tiempo: el horno.', loud: true });
  assert.deepEqual(w.messages.map(({ text }) => text), ['Temporizador\nSe acabó el tiempo: el horno.'], 'the loud one rings anyway');

  await wakeUp(await open(at('2026-12-22T08:15:00Z'))); // 09:15, still quiet
  assert.equal(w.messages.length, 1);
  await wakeUp(await open(at('2026-12-22T08:31:00Z'))); // 09:31
  assert.deepEqual(w.messages.map(({ text }) => text).slice(1), ['Mientras dormías\nCodex ha terminado: Los tests\n\nEncargo a Claude: No ha podido']);
  assert.equal(quietSent(await open(at('2026-12-22T08:31:00Z'))), 1, 'what waited counts as one');
});

test('past the daily maximum notices wait for the next day', async () => {
  const w = world();
  await setQuiet((await open()).docs, { from: '23:00', to: '08:00', max: 2 });
  const ctx = await open();
  await ctx.notify({ id: 'a', title: 'Uno', text: 'a' });
  await ctx.notify({ id: 'b', title: 'Dos', text: 'b' });
  await ctx.notify({ id: 'c', title: 'Tres', text: 'c' });
  await ctx.notify({ id: 'horno', title: 'Temporizador', text: 'Se acabó el tiempo: el horno.', loud: true });
  assert.deepEqual(w.messages.map(({ text }) => text), ['Uno\na', 'Dos\nb', 'Temporizador\nSe acabó el tiempo: el horno.'], 'the loud one is not counted');

  await wakeUp(await open(at('2026-12-22T15:00:00Z')));
  assert.equal(w.messages.length, 3, 'the same day it stays held');
  await wakeUp(await open(at('2026-12-23T08:00:00Z'))); // next day, 09:00 in Madrid
  assert.deepEqual(w.messages.map(({ text }) => text).slice(3), ['Tres\nc']);
  assert.equal(quietSent(await open(at('2026-12-23T08:00:00Z'))), 1);
});

test('in a meeting notices wait, and go out when it ends', async () => {
  const w = world();
  w.list('eventos', 'Eventos');
  // 14:00 to 15:00 in Madrid; NOW is 14:20.
  w.add('Reunión', { categoryId: 'eventos', dueDate: '2026-12-22T13:00:00.000Z' });
  const ctx = await open();
  await ctx.notify({ id: 'a', title: 'Codex ha terminado', text: 'Los tests' });
  await ctx.notify({ id: 'horno', title: 'Temporizador', text: 'Se acabó el tiempo: el horno.', loud: true });
  assert.deepEqual(w.messages.map(({ text }) => text), ['Temporizador\nSe acabó el tiempo: el horno.']);

  await wakeUp(await open(at('2026-12-22T13:30:00Z')));
  assert.equal(w.messages.length, 1, 'still in the meeting');
  await wakeUp(await open(at('2026-12-22T14:01:00Z')));
  assert.deepEqual(w.messages.map(({ text }) => text).slice(1), ['Codex ha terminado\nLos tests']);
});

test('a whole-day appointment is no meeting', async () => {
  const w = world();
  w.list('eventos', 'Eventos');
  w.add('Cumpleaños', { categoryId: 'eventos', dueDate: '2026-12-21T23:00:00.000Z' });
  assert.equal(await (await open()).notify({ id: 'a', title: 'Algo', text: 'sin prisa' }), true);
  assert.deepEqual(w.messages.map(({ text }) => text), ['Algo\nsin prisa']);
});
