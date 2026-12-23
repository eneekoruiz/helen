import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST as signIn } from '../src/app/api/session/route.ts';
import type { ChatEvent, ChatRequest } from '../src/lib/contract.ts';
import { actionsRoute } from '../src/server/actionsRoute.ts';
import { talk } from '../src/server/chat.ts';
import { chatRoute } from '../src/server/chatRoute.ts';
import { MODELS } from '../src/server/gemini.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { all, call, EMAIL, NOW, read, say, token, World } from './fakes.ts';

/** What he said without connection, when it gets to the server. NOW is Tuesday 22, 14:20 in Madrid. */
async function arrives(request: Partial<ChatRequest>, saidAt?: string, now = NOW) {
  const store = new RemoteStore(token());
  await store.load();
  const { text, of } = read(await all<ChatEvent>(talk({ request, store, channel: 'web', timeZone: 'Europe/Madrid', now, saidAt: saidAt ? new Date(saidAt) : undefined })));
  return { text: text.replaceAll('\u00a0', ' ').trim(), of };
}
const NIGHT = '2026-12-21T22:50:00.000Z'; // Monday, 23:50
const note = (titulo: string, cuando: string) => call('apuntar', { cosas: [{ titulo, cuando }] });

test('«mañana» counts from when he said it, and is told from now', async () => {
  const world = new World();
  world.replies = [[note('Dentista', 'mañana a las 17')], say('Hoy a las cinco.')];
  const { text } = await arrives({ id: 'mensaje-1', text: 'mañana a las 17 dentista, que no se me olvide' }, NIGHT);
  assert.equal(text, 'Apuntado: Dentista, hoy a las 17:00.');
  assert.equal(world.titled('Dentista')!.dueDate, '2026-12-22T16:00:00.000Z');
  assert.match(world.asked[0]!.body.contents.at(-1).parts[0].text, /Ahora: martes 22 de diciembre de 2026, 14:20.*\nEsto lo dijo sin conexión ayer a las 23:50/);
  const [his, hers] = world.doc('chat').turns;
  assert.deepEqual([his.id, his.at, hers.at], ['mensaje-1', NIGHT, '2026-12-22T13:20:00.001Z']);
});

test('what has gone by while it waited is noted all the same, and he is told', async () => {
  const world = new World();
  world.replies = [[note('Sacar la pizza', 'en media hora')], say('.')];
  assert.equal((await arrives({ text: 'en media hora sacar la pizza' }, '2026-12-22T12:00:00.000Z')).text, 'Apuntado: Sacar la pizza, hoy a las 13:30. Eso ya ha pasado.');
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Llamar al taller', cuando: 'en una hora' }, { titulo: 'Pagar el seguro', cuando: 'el jueves' }] })], say('.')];
  assert.match((await arrives({ text: 'en una hora el taller y el jueves el seguro' }, '2026-12-22T12:00:00.000Z')).text, /De eso ya ha pasado: Llamar al taller\.$/);
  world.replies = [[call('temporizador', { duracion: '10 minutos' })], say('.')];
  assert.equal((await arrives({ text: 'avísame en 10 minutos' }, '2026-12-22T13:00:00.000Z')).text, 'Lo de 10 minutos ya ha pasado: acababa a las 14:10.');
  assert.equal(world.doc('settings')?.timers?.length ?? 0, 0);
  world.replies = [[call('temporizador', { duracion: '30 minutos' })], say('.')];
  assert.equal((await arrives({ text: 'avísame en 30 minutos' }, '2026-12-22T13:00:00.000Z')).text, 'Te aviso a las 14:30.', 'the ten minutes left, not thirty more');

  // Without having waited, an hour that is gone is asked about, as always.
  world.replies = [[note('Correr', 'hoy a las 09:00')], say('Las nueve ya han pasado. ¿Para mañana?')];
  assert.match((await arrives({ text: 'hoy a las 9 correr' })).text, /¿Para mañana\?$/);
});

test('what he spent, ate or finished was then, not when it arrives', async () => {
  const world = new World();
  world.add('Tomar la pastilla', { cycle_id: 'cycle_day', dueDate: '2026-12-21T08:00:00.000Z' });
  world.replies = [[call('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: 12, concepto: 'Taxi' }] })], say('.')];
  await arrives({ text: 'he gastado 12 en un taxi' }, NIGHT);
  assert.equal(world.doc('money').movements[0].at, NIGHT);
  world.replies = [[call('comidas', { apuntar: [{ que: 'Pizza', momento: 'cena', kcal: 900, proteina_g: 30 }] })], say('.')];
  await arrives({ text: 'he cenado pizza' }, NIGHT);
  assert.match(world.doc('meals').meals[0].at, /^2026-12-21T2/);
  world.replies = [[call('completar_tareas', { cuales: ['pastilla'] })], say('.')];
  await arrives({ text: 'ya me he tomado la pastilla' }, NIGHT);
  const { completionHistory, dueDate } = world.titled('Tomar la pastilla')!;
  assert.deepEqual([completionHistory, dueDate], [[Date.parse(NIGHT)], '2026-12-22T08:00:00.000Z'], 'today’s is still to do');
});

test('«qué tengo hoy» said yesterday is not answered as if it was today', async () => {
  const world = new World();
  world.replies = [say('Ayer no te quedaba nada.')];
  await arrives({ text: 'qué tengo hoy' }, NIGHT);
  assert.equal(world.asked.length, 1);
  await arrives({ text: 'qué tengo hoy' }, '2026-12-22T10:00:00.000Z');
  assert.equal(world.asked.length, 1, 'the same day it needs no model');
});

test('a message that comes twice gets the answer it had, and nothing is done again', async () => {
  const world = new World();
  world.add('Uno');
  world.add('Dos');
  world.replies = [[note('Pan', 'el jueves')], [call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  const first = await arrives({ id: 'mensaje-1', text: 'apunta pan el jueves' });
  const again = await arrives({ id: 'mensaje-1', text: 'apunta pan el jueves' });
  assert.equal(again.text, first.text);
  assert.equal(again.of('heard')[0]!.text, 'apunta pan el jueves');
  assert.equal((again.of('card')[0]!.card as any).items[0].title, 'Pan');
  assert.deepEqual(again.of('done')[0]!.turn.id, first.of('done')[0]!.turn.id);
  assert.deepEqual([world.asked.length, world.tasks.size, world.doc('chat').turns.length], [1, 3, 2]);

  // A question comes back with its buttons, until he answers it.
  const asked = await arrives({ id: 'mensaje-2', text: 'borra uno y dos' });
  const [{ ask }] = (await arrives({ id: 'mensaje-2', text: 'borra uno y dos' })).of('ask');
  assert.equal(ask.id, asked.of('ask')[0]!.ask.id);
  const yes = { id: 'mensaje-3', confirm: { id: ask.id, ok: true } };
  assert.equal((await arrives(yes)).text, 'Borrado: Uno y Dos.');
  assert.equal((await arrives(yes)).text, 'Borrado: Uno y Dos.', 'and not that it was no longer pending');
  assert.equal((await arrives({ id: 'mensaje-2', text: 'borra uno y dos' })).of('ask').length, 0);
});

test('sent again before the first time has ended, it waits for it; if that one failed, it is done then', async () => {
  const world = new World();
  world.thinks = 30;
  world.replies = [[note('Pan', 'el jueves')]];
  const answers = await Promise.all([1, 2, 3].map(() => arrives({ id: 'mensaje-1', text: 'apunta pan el jueves' })));
  assert.equal(new Set(answers.map(({ of }) => of('done')[0]!.turn.id)).size, 1);
  assert.equal(world.asked.length, 1);

  world.replies = [...MODELS.map(() => ({ status: 503 })), [note('Leche', 'el jueves')]];
  const [lost, done] = await Promise.allSettled([1, 2].map(() => arrives({ id: 'mensaje-2', text: 'apunta leche el jueves' })));
  assert.equal(lost!.status, 'rejected');
  assert.equal(done!.status, 'fulfilled');
  assert.ok(world.titled('Leche'));
});

test('what he ticked without connection was done then, and coming twice it counts once', async () => {
  const world = new World();
  const id = world.add('Regar las plantas', { cycle_id: 'cycle_week', dueDate: new Date(Date.now() - 3_600_000).toISOString() });
  const cookie = (await signIn(new Request('https://helen.example/api/session', { method: 'POST', headers: { origin: 'https://helen.example' }, body: JSON.stringify({ email: EMAIL, password: 'una-clave-de-prueba' }) }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  const at = new Date(Date.now() - 40 * 60_000).toISOString();
  const tick = async (body: object) => (await actionsRoute(() => undefined)(new Request('https://helen.example/api/actions', { method: 'POST', headers: { origin: 'https://helen.example', cookie }, body: JSON.stringify({ action: 'complete', id, ...body }) }), undefined)).status;
  assert.equal(await tick({ at }), 200);
  const { completionHistory, dueDate } = world.tasks.get(id)!;
  assert.deepEqual(completionHistory, [Date.parse(at)]);
  assert.equal(await tick({ at }), 200);
  assert.deepEqual([world.tasks.get(id)!.completionHistory, world.tasks.get(id)!.dueDate], [completionHistory, dueDate]);
  assert.equal(await tick({ at: 'ayer' }), 400);
});

test('the moment and the id are checked at the door', async () => {
  const world = new World();
  const ORIGIN = 'https://helen.example';
  const post = (path: string, body: object, cookie = '') => new Request(ORIGIN + path, { method: 'POST', headers: { origin: ORIGIN, cookie }, body: JSON.stringify(body) });
  const cookie = (await signIn(post('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  const sends = async (body: object) => {
    world.replies = [say('Vale.')];
    const response = await chatRoute(() => undefined)(post('/api/chat', { text: 'hola', timeZone: 'Europe/Madrid', ...body }, cookie), undefined);
    await response.text();
    return response.status === 200 ? world.doc('chat').turns.at(-2) : response.status;
  };
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  assert.equal((await sends({ id: 'mensaje-1', at: ago(6) })).at.slice(0, 16), ago(6).slice(0, 16));
  for (const at of [ago(8), ago(-1)]) assert.equal((await sends({ at })).at.slice(0, 15), ago(0).slice(0, 15), `${at} says nothing`);
  assert.equal(await sends({ at: 'ayer' }), 400);
  assert.equal(await sends({ id: '<script>' }), 400);
});
