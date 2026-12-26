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

test('everything starts on, and the safety tools belong to no feature', async () => {
  world();
  const features = readFeatures(await open());
  assert.deepEqual(
    features.map(({ id, off }) => [id, off]),
    [
      ['compra', false],
      ['tareas', false],
      ['memoria', false],
      ['rutinas', false],
      ['sugerencias', false],
      ['avisos', false],
      ['copias', false],
      ['noche', false],
      ['equipo', false],
      ['modos', false],
      ['nutricion', false],
      ['profesora', false],
      ['iniciativa', false],
      ['informacion', false],
      ['despensa', false],
      ['casa_conectada', false],
      ['altavoz', false],
      ['reservas', false],
      ['llamadas_contacto', false],
      ['suscripciones', false],
      ['triaje', false],
      ['comparador', false],
      ['estilo', false],
      ['vigilancia_precios', false],
      ['importar_memoria', false],
      ['panel', false],
      ['viajes_buscar', false],
      ['seguimiento_vuelos', false],
      ['ahorro', false],
      ['factura_internet', false],
      ['seguro_coche', false],
      ['habitos', false],
      ['crucigramas', false],
      ['quiz_personalidad', false],
      ['podcast_tema', false],
      ['juegos_selfie', false],
      ['videos_generados', false],
      ['resumen_instagram', false],
      ['habitacion_3d', false],
      ['clonar_web', false],
      ['novedades_locales', false],
      ['tour_capacidades', false],
      ['supervisor_ia', false],
      ['apple_espejo', false],
      ['aprendizaje', false],
    ],
  );
  for (const tool of ['contrasena', 'cerrar_todo', 'parar_todo', 'reanudar_todo', 'permisos', 'equipo', 'fallo', 'deshacer', 'supervisor']) assert.equal(featureOf(tool), undefined, tool);
  assert.ok((await offered()).includes('compra'), 'shopping is on until he turns it off');
});

test('turning shopping off hides its tools and stops them, without deleting his list', async () => {
  const w = world();
  assert.equal((await runTool('compra', { poner: ['leche'] }, await open())).done, 'En la compra: Leche.');
  await setFeature(await open(), 'compra', false);

  const names = await offered();
  assert.ok(!names.includes('compra') && !names.includes('llenar_carro'), 'not offered to the model');
  const refused = await runTool('compra', { poner: ['huevos'] }, await open());
  assert.match((refused.result as { error: string }).error, /^La compra está apagada\./);
  assert.equal(w.titled('Huevos'), undefined, 'nothing was written');
  assert.ok(w.titled('Leche'), 'what he had stays');
  assert.ok((await offered()).includes('apuntar'), 'the rest goes on');

  await setFeature(await open(), 'compra', true);
  assert.ok((await offered()).includes('compra'));
  assert.equal((await runTool('compra', { poner: ['huevos'] }, await open())).done, 'En la compra: Huevos.');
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
  const w = world([{ id: 'manana', kind: 'manana', name: 'Buenos días', what: 'x', on: true, at: '08:30', days: [], lastAt: null, last: null }]);
  await setFeature(await open(), 'rutinas', false);
  await tick(await open(new Date('2026-12-22T07:31:00Z')));
  assert.deepEqual(w.messages, []);
  assert.equal(w.doc('settings').automations[0].lastAt, null, 'not even marked as run');

  await setFeature(await open(), 'rutinas', true);
  await tick(await open(new Date('2026-12-22T07:32:00Z')));
  assert.equal(w.messages.length, 1);
  assert.match(JSON.stringify(w.messages), /Buenos días/);
});
