import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, type Context } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { featureOf, readFeatures, setFeature } from '../src/server/switches.ts';
import { tick } from '../src/server/tick.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

async function open(now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, channel: 'cron', timeZone: 'Europe/Madrid' });
}
/** A world with Telegram where the routines are quiet unless a test wants them. */
function world(routines: object[] = []): World {
  const made = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  made.list(docId('settings'), '', {
    helen: { automations: routines, timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, gone: ['manana', 'noche', 'repos', 'insistir', 'equilibrio', 'semana'] },
  });
  return made;
}
const offered = async () => toolDeclarations(await open()).map(({ name }) => name);

test('everything he uses starts on, and the safety tools belong to no feature', async () => {
  world();
  const features = readFeatures(await open());
  assert.deepEqual(features.filter(({ off }) => off).map(({ id }) => id), ['compra', 'despensa', 'apple_espejo'], 'only what he does not use yet waits for him');
  assert.equal(new Set(features.map(({ id }) => id)).size, features.length);
  for (const tool of ['contrasena', 'cerrar_todo', 'parar_todo', 'reanudar_todo', 'permisos', 'equipo', 'fallo', 'deshacer', 'supervisor']) assert.equal(featureOf(tool), undefined, tool);
  assert.ok((await offered()).includes('compra'), 'his shopping list is always there');
  for (const on of [true, false, true]) {
    await setFeature(await open(), 'compra', on);
    assert.equal(readFeatures(await open()).find(({ id }) => id === 'compra')!.off, !on);
  }
});

test('turning a feature off hides its tools and stops them, without deleting what he had', async () => {
  const w = world();
  await runTool('memoria', { guardar: ['Es celíaco'] }, await open());
  await setFeature(await open(), 'memoria', false);
  assert.ok(!(await offered()).includes('memoria'), 'not offered to the model');
  const refused = await runTool('memoria', { guardar: ['Le gusta el café'] }, await open());
  assert.match((refused.result as { error: string }).error, /^La memoria está apagada\./);
  assert.equal(w.doc('memory').facts.length, 1, 'nothing was written and nothing was lost');
  assert.ok((await offered()).includes('apuntar'), 'the rest goes on');
  await setFeature(await open(), 'memoria', true);
  assert.ok((await offered()).includes('memoria'));
});

test('with notices off the quiet ones are dropped and the loud ones still ring', async () => {
  const w = world();
  await setFeature(await open(), 'avisos', false);
  const ctx = await open();
  assert.equal(await ctx.notify({ id: 'suave', title: 'Algo', text: 'sin prisa' }), false);
  assert.deepEqual(w.messages, []);
  assert.deepEqual(w.doc('nudges').held, [], 'not held for later either');
  assert.equal(await ctx.notify({ id: 'horno', title: 'Temporizador', text: 'Se acabó el tiempo: el horno.', loud: true }), true);
  assert.deepEqual(w.messages.map(({ text }) => text), ['Temporizador\nSe acabó el tiempo: el horno.']);

  // What was dropped while they were off is not told when he turns them back on.
  await setFeature(await open(), 'avisos', true);
  assert.equal(await (await open()).notify({ id: 'suave', title: 'Algo', text: 'sin prisa' }), false);
  assert.equal(w.messages.length, 1);
});

test('with routines off the heartbeat runs none of them, and they come back when turned on', async () => {
  const w = world([{ id: 'manana', kind: 'manana', name: 'Buenos días', what: 'x', on: true, at: '08:30', wake: false, days: [], lastAt: null, last: null }]);
  await setFeature(await open(), 'rutinas', false);
  await tick(await open(new Date('2026-12-22T07:31:00Z')));
  assert.deepEqual(w.messages, []);
  assert.equal(w.doc('settings').automations[0].lastAt, null, 'not even marked as run');

  await setFeature(await open(), 'rutinas', true);
  await tick(await open(new Date('2026-12-22T07:32:00Z')));
  assert.equal(w.messages.length, 1);
  assert.match(JSON.stringify(w.messages), /Buenos días/);
});
