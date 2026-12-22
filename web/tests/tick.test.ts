import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Automation, PcReport } from '../src/lib/contract.ts';
import { GET as avisos } from '../src/app/api/avisos/route.ts';
import { createContext } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { tick } from '../src/server/tick.ts';
import { call, EMAIL, NOW, say, token, World } from './fakes.ts';

const at = (iso: string) => new Date(iso);
async function open(now = NOW) {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, channel: 'cron' });
}
const beat = async (now = NOW) => tick(await open(now));
/** A world where the routines are quiet unless a test wants them, and he has Telegram. */
function world(routines: Array<Partial<Automation>> = [], timers: object[] = []): World {
  const made = new World();
  process.env.TELEGRAM_BOT_TOKEN = '1:prueba';
  process.env.TELEGRAM_OWNER_ID = '7';
  const automations = routines.map((item) => ({ id: item.kind, name: item.kind, what: 'x', on: true, at: '08:30', days: [], lastAt: null, last: null, ...item }));
  made.list(docId('settings'), '', { helen: { automations, timers, policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, gone: ['manana', 'noche', 'repos', 'insistir', 'semana'] } });
  return made;
}

test('a timer rings once, everywhere and at any hour', async () => {
  const night = at('2026-12-22T02:00:00Z');
  const w = world([], [{ id: 'horno', label: 'el horno', endsAt: '2026-12-22T01:59:50.000Z' }, { id: 'luego', label: 'luego', endsAt: '2026-12-22T03:00:00.000Z' }]);
  const report: PcReport = { device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', can: ['notify'] };
  w.list(docId('pc'), '', { helen: { devices: { torre: { report, at: night.toISOString() } }, jobs: [] } });
  // The workflow, a computer and the web at the same time, each with its own copy.
  const beats = await Promise.all([open(night), open(night), open(night)]);
  await Promise.all(beats.map((ctx) => tick(ctx)));
  assert.deepEqual(w.messages.map(({ text }) => text), ['Temporizador\nSe acabó el tiempo: el horno.']);
  assert.deepEqual(w.doc('pc').jobs.map(({ action, arg }: any) => [action, arg]), [['notify', 'Se acabó el tiempo: el horno.']]);
  assert.deepEqual(w.doc('settings').timers.map(({ id }: any) => id), ['luego']);
});

test('what has an hour is told when it comes, with what he can do about it', async () => {
  const w = world();
  w.list('eventos', 'Eventos');
  w.list(docId('contacts'), '', { helen: { contacts: [{ id: 'c', name: 'Iker', role: 'peluquero', phone: '+34600112233' }] } });
  w.add('Pedir cita en la peluquería', { dueDate: '2026-12-22T13:15:00.000Z' });
  w.add('Cena con Ane', { categoryId: 'eventos', dueDate: '2026-12-22T14:00:00.000Z' });
  w.add('Esta mañana', { dueDate: '2026-12-22T09:00:00.000Z' });
  w.add('Hoy sin hora', { dueDate: '2026-12-21T23:00:00.000Z' });
  w.add('Dentro de un rato', { dueDate: '2026-12-22T13:40:00.000Z' });
  await beat();
  await beat();
  assert.equal(w.messages.length, 2);
  const [cut, dinner] = w.messages;
  assert.equal(cut!.text, 'Pedir cita en la peluquería\nEra para las 14:15. ¿Te la pido yo?');
  assert.deepEqual(cut!.buttons.map(({ text }) => text), ['Sí, pídela', 'Hecho', 'En una hora']);
  assert.match(dinner!.text, /^Cena con Ane, a las 15:00\n/);
  const taps = Object.values(w.doc('nudges').taps) as any[];
  assert.ok(taps.some(({ say }) => say === 'Pídeme cita con Iker'));
  assert.ok(cut!.buttons.every(({ callback_data }) => Buffer.byteLength(callback_data) <= 64));
  assert.deepEqual(w.pushed, []);

  delete process.env.TELEGRAM_BOT_TOKEN;
  await beat(at('2026-12-22T13:41:00Z'));
  assert.deepEqual(w.pushed, [], 'his app already rings for what has an hour');
});

test('at night she is quiet and tells it all together in the morning', async () => {
  const w = world();
  const late = await open(at('2026-12-22T01:00:00Z'));
  await late.notify({ id: 'a', title: 'Codex ha terminado', text: 'Los tests' });
  await late.notify({ id: 'a', title: 'Codex ha terminado', text: 'Los tests' });
  await late.notify({ id: 'b', title: 'Encargo a Claude', text: 'No ha podido', buttons: [{ label: 'Mira por qué', say: 'por qué' }] });
  await beat(at('2026-12-22T06:59:00Z'));
  assert.equal(w.messages.length, 0);
  await beat(at('2026-12-22T07:01:00Z'));
  await beat(at('2026-12-22T07:02:00Z'));
  assert.deepEqual(w.messages.map(({ text }) => text), ['Mientras dormías\nCodex ha terminado: Los tests\n\nEncargo a Claude: No ha podido']);
  assert.equal(w.messages[0]!.buttons.length, 1);
});

test('without Telegram it goes through his app, and a private thing only says so', async () => {
  const w = world();
  delete process.env.TELEGRAM_BOT_TOKEN;
  assert.equal(await (await open()).notify({ id: 'x', title: 'Codex ha terminado', text: 'algo', sensitive: true }), true);
  assert.deepEqual(w.pushed.map(({ title, sensitive }) => [title, sensitive]), [['Codex ha terminado', true]]);
});

test('good morning: once, at its hour, and never at noon', async () => {
  const w = world([{ kind: 'manana', name: 'Buenos días' }]);
  w.add('Llamar al banco', { dueDate: '2026-12-22T10:00:00.000Z' });
  w.add('Factura', { dueDate: '2026-12-19T23:00:00.000Z' });
  w.list(docId('contacts'), '', { helen: { contacts: [{ id: 'c', name: 'Ane', birthday: '1999-12-22' }] } });
  await beat(at('2026-12-22T07:29:00Z'));
  assert.equal(w.messages.length, 0);
  await beat(at('2026-12-22T07:31:00Z'));
  await beat(at('2026-12-22T07:32:00Z'));
  assert.equal(w.messages.length, 1);
  assert.match(w.messages[0]!.text, /^Buenos días\nBuenos días\. Para hoy: llamar al banco a las 11:00\. Se te ha pasado factura\. Hoy cumple años Ane\.$/i);
  assert.equal(w.messages[0]!.buttons[0].text, 'Ayúdame con lo atrasado');
  const [saved] = w.doc('settings').automations;
  assert.deepEqual([saved.lastAt, saved.last], ['2026-12-22T07:31:00.000Z', 'Buenos días. Para hoy: llamar al banco a las 11:00. Se te ha pasado Factura. Hoy cumple años Ane.']);
  assert.equal(w.doc('chat').turns.at(-1).channel, 'cron', 'it stays in the conversation, to answer it');
  await beat(at('2026-12-23T11:00:00Z'));
  assert.equal(w.messages.length, 1, 'three hours late is no good morning');
  assert.equal(w.asked.length, 0, 'none of this spends on the model');
});

test('one switched on after its hour waits until the next day', async () => {
  const w = world([{ kind: 'manana', since: '2026-12-22T08:00:00.000Z' } as Partial<Automation>]);
  await beat(at('2026-12-22T08:01:00Z'));
  assert.equal(w.messages.length, 0);
  await beat(at('2026-12-23T07:30:00Z'));
  assert.equal(w.messages.length, 1);
});

test('she insists with the cleaning only when there is a reason', async () => {
  const dirty = (lastAt: string | null = null) => {
    const w = world([{ kind: 'insistir', at: '14:00', lastAt }]);
    w.list('limpieza', 'Limpieza');
    for (const title of ['Baño', 'Cocina', 'Suelos', 'Cristales']) w.add(title, { categoryId: 'limpieza', cycle_id: 'cycle_month', completionHistory: [Date.parse('2026-11-20T10:00:00Z')] });
    return w;
  };
  let w = dirty();
  await beat();
  assert.equal(w.messages[0]!.text, 'La limpieza\nLlevas 32 días sin limpiar. ¿Empiezas hoy por una sola: Baño?');
  assert.deepEqual(w.messages[0]!.buttons.map(({ text }) => text), ['Solo lo imprescindible']);
  w = dirty('2026-12-21T13:00:00.000Z');
  await beat();
  assert.equal(w.messages.length, 0, 'far from the end of the month, not every day');
  await beat(at('2026-12-28T13:20:00Z'));
  assert.match(w.messages[0]!.text, /Quedan 3 días de mes y faltan 4\. Con estas \d cumples: /);

  const clean = world([{ kind: 'insistir', at: '14:00' }]);
  await beat();
  assert.equal(clean.messages.length, 0);
  assert.equal(clean.doc('settings').automations[0].last, 'No había nada que decir');
});

test('his own orders go through the whole of her, and what needs a yes asks for it', async () => {
  const w = world([{ kind: 'orden', id: 'suya', name: 'Repaso', what: 'Borra lo hecho', at: '14:00' }]);
  w.add('Uno', { dueDate: '2026-12-22T21:00:00.000Z' });
  w.add('Dos', { dueDate: '2026-12-22T21:00:00.000Z' });
  w.replies = [say('Hoy te quedan dos cosas.')];
  await beat();
  assert.match(JSON.stringify(w.asked[0]!.body.contents.at(-1)), /Borra lo hecho/);
  assert.deepEqual(w.messages.map(({ text }) => text), ['Repaso\nHoy te quedan dos cosas.']);

  w.list(docId('settings'), '', { version: 99, helen: { ...w.doc('settings'), automations: [{ ...w.doc('settings').automations[0], lastAt: null }] } });
  w.replies = [[call('rutinas', { hacer: 'ver' })], { status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }];
  await beat(at('2026-12-22T13:30:00Z'));
  assert.equal(w.messages.length, 1, 'a failure is written down, not sent');
  assert.ok(w.doc('settings').automations[0].last.length > 5);
});

test('the scheduled call: only with its key, and it tells nothing', async () => {
  const w = world([], [{ id: 't', label: 'té', endsAt: new Date(Date.now() - 1000).toISOString() }]);
  const get = (key?: string) => avisos(new Request('https://helen.example/api/avisos', { headers: key ? { authorization: `Bearer ${key}` } : {} }), undefined);
  assert.equal((await get('x')).status, 401, 'without a key of its own nobody gets in');
  process.env.CRON_SECRET = 'clave-del-cron';
  assert.equal((await get()).status, 401);
  assert.equal((await get('otra')).status, 401);
  assert.equal((await get('clave-del-cron')).status, 503, 'and it needs his account');
  process.env.RECORDATORIOS_EMAIL = EMAIL;
  process.env.RECORDATORIOS_PASSWORD = 'una-clave-de-prueba';
  const done = await get('clave-del-cron');
  assert.deepEqual([done.status, await done.json()], [200, { ok: true }]);
  assert.equal(w.messages.length, 1);
});

test('the bot is pointed here once, and only from production', async () => {
  const w = world();
  process.env.RECORDATORIOS_EMAIL = EMAIL;
  process.env.RECORDATORIOS_PASSWORD = 'x';
  process.env.VERCEL_PROJECT_PRODUCTION_URL = 'helen.example';
  process.env.VERCEL_ENV = 'preview';
  await beat();
  assert.equal(w.telegram.length, 0);
  process.env.VERCEL_ENV = 'production';
  await beat();
  await beat();
  assert.equal(w.telegram.length, 1);
  const { method, body } = w.telegram[0]!;
  assert.deepEqual([method, body.url], ['setWebhook', 'https://helen.example/api/telegram']);
  assert.match(body.secret_token, /^[\w-]{20,256}$/);
  process.env.TELEGRAM_BOT_TOKEN = '2:otro';
  await beat();
  assert.equal(w.telegram.length, 2, 'another bot, another registration');
});
