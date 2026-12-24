import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { callsEnabled } from '../../src/server/gestiones/index.ts';
import { callRoute, twilioSignature, webhookId } from '../../src/server/gestiones/calls.ts';
import { EMAIL, NOW, say, World } from '../fakes.ts';
import { contacts, errand, model, open, run, yes } from './setup.ts';

const BASE = 'https://helen.example.com';
const TOKEN = 'token-de-prueba';
/** What was asked of Twilio. */
let dialled: URLSearchParams[] = [];
let refuse = false;

function scene(): World {
  const world = new World();
  Object.assign(process.env, {
    TWILIO_ACCOUNT_SID: 'ACprueba',
    TWILIO_AUTH_TOKEN: TOKEN,
    TWILIO_FROM: '+34943999999',
    HELEN_URL: BASE,
    RECORDATORIOS_EMAIL: EMAIL,
    RECORDATORIOS_PASSWORD: 'una-clave-de-prueba',
  });
  contacts(world);
  const rest = globalThis.fetch;
  globalThis.fetch = (async (input: any, init: any) => {
    if (!String(input).startsWith('https://api.twilio.com/')) return rest(input, init);
    dialled.push(init.body);
    return Response.json({ sid: 'CA1' }, { status: refuse ? 400 : 201 });
  }) as typeof fetch;
  return world;
}
beforeEach(() => {
  // The webhooks go by the real clock, and the slot of these tests would pass.
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: NOW });
  dialled = [];
  refuse = false;
});

async function call(): Promise<void> {
  const { ask } = await run('pedir_cita', { contacto: 'el dentista', motivo: 'una limpieza', cuando: 'el jueves' });
  assert.match(ask.detail, /«Hola, soy Helen, la asistente virtual de Eneko\. Llamo para pedir cita/);
  await yes(ask);
}

/** A webhook as Twilio sends it, signed. */
async function hook(world: World, form: Record<string, string>, { turn = 0, kind = 'voice' as const as 'voice' | 'status', signature = '' } = {}) {
  const id = webhookId(errand(world).id);
  const path = `/api/llamadas/${id}${kind === 'status' ? '/estado' : turn ? `?t=${turn}` : ''}`;
  const req = new Request(`http://internal:3000${path}`, {
    method: 'POST',
    headers: { 'x-twilio-signature': signature || twilioSignature(TOKEN, `${BASE}${path}`, form) },
    body: new URLSearchParams(form),
  });
  const res = await callRoute(kind)(req, { params: Promise.resolve({ id }) });
  return { status: res.status, xml: await res.text() };
}

test('calls are on only with the three variables', () => {
  scene();
  assert.ok(callsEnabled());
  delete process.env.TWILIO_FROM;
  assert.ok(!callsEnabled());
});

test('the call is placed without recording, with answering machine detection and five minutes at most', async () => {
  const world = scene();
  await call();
  const form = dialled[0]!;
  assert.deepEqual(
    [form.get('To'), form.get('From'), form.get('Record'), form.get('MachineDetection'), form.get('TimeLimit')],
    ['+34943000111', '+34943999999', 'false', 'Enable', '300'],
  );
  assert.equal(form.get('Url'), `${BASE}/api/llamadas/${webhookId(errand(world).id)}`);
  assert.equal(errand(world).status, 'waiting');
});

test('the webhook rejects a wrong signature and a made up errand', async () => {
  const world = scene();
  await call();
  assert.equal((await hook(world, { AnsweredBy: 'human' }, { signature: 'mal' })).status, 403);
  const req = new Request(`${BASE}/api/llamadas/otra.firma`, { method: 'POST', headers: { 'x-twilio-signature': twilioSignature(TOKEN, `${BASE}/api/llamadas/otra.firma`, {}) } });
  assert.equal((await callRoute('voice')(req, { params: Promise.resolve({ id: 'otra.firma' }) })).status, 403);
  delete process.env.TWILIO_AUTH_TOKEN;
  assert.equal((await hook(world, {})).status, 403);
});

test('she introduces herself, talks in turns and closes inside the slots', async () => {
  const world = scene();
  await call();
  const first = await hook(world, { AnsweredBy: 'human' });
  assert.match(first.xml, /<Gather input="speech" language="es-ES" speechTimeout="auto"/);
  assert.match(first.xml, /<Say voice="Polly\.Lucia-Neural" language="es-ES">Hola, soy Helen, la asistente virtual de Eneko\./);
  assert.ok(first.xml.includes(`action="${BASE}/api/llamadas/`));

  world.replies.push(model({ say: '¿Y por la tarde <quizá>?', state: 'sigue' }));
  const second = await hook(world, { SpeechResult: 'por la mañana está lleno' }, { turn: 1 });
  assert.match(second.xml, /tarde &#60;quizá&#62;/);

  world.replies.push(model({ say: 'da igual', state: 'cerrada', slot: '2026-12-24T17:00' }));
  const third = await hook(world, { SpeechResult: 'a las cinco sí' }, { turn: 2 });
  assert.match(third.xml, /Perfecto, queda el jueves 24 de diciembre a las 17:00.*<Hangup\/>/);
  assert.equal(errand(world).status, 'done');
  assert.ok(world.titled('Cita con Clínica Sol: una limpieza'));
});

test('a time outside the slots is not accepted on the phone either', async () => {
  const world = scene();
  await call();
  await hook(world, { AnsweredBy: 'human' });
  world.replies.push(model({ say: 'Genial', state: 'cerrada', slot: '2026-12-28T10:00' }));
  const out = await hook(world, { SpeechResult: 'mejor el lunes' }, { turn: 1 });
  assert.match(out.xml, /consultarla con Eneko/);
  assert.equal(errand(world).status, 'needs_you');
});

test('answering machine, silence, a broken model and an unanswered call end safely', async () => {
  for (const [steps, expected] of [
    [[{ AnsweredBy: 'machine_start' }], /contestador/],
    [[{}, { SpeechResult: '' }, { SpeechResult: '' }], /no se oía/],
  ] as const) {
    const world = scene();
    await call();
    let last = '';
    for (const [turn, form] of steps.entries()) last = (await hook(world, form as Record<string, string>, { turn })).xml;
    assert.match(last, /<Hangup\/>/);
    assert.match(errand(world).detail, expected);
  }
  const world = scene();
  await call();
  await hook(world, {});
  world.replies.push(say('esto no es json'));
  assert.match((await hook(world, { SpeechResult: 'eh' }, { turn: 1 })).xml, /que os llame él.*<Hangup\/>/);

  const other = scene();
  await call();
  assert.equal((await hook(other, { CallStatus: 'no-answer' }, { kind: 'status' })).status, 204);
  assert.deepEqual([errand(other).status, errand(other).detail], ['needs_you', 'No lo han cogido. ¿Lo intento más tarde?']);
});

test('three calls a day at most, and a refusal from Twilio is told', async () => {
  const world = scene();
  await call();
  for (let i = 0; i < 2; i += 1) {
    const out = await run('responder_gestion', { accion: 'aceptar', cuando: 'el jueves a las 5' });
    await yes(out.ask);
  }
  const out = await run('responder_gestion', { accion: 'aceptar', cuando: 'el jueves a las 5' });
  assert.match((await yes(out.ask)).error, /tope/);
  assert.equal(dialled.length, 3);
  assert.equal(errand(world).status, 'needs_you');

  const again = scene();
  refuse = true;
  const { ask } = await run('pedir_cita', { contacto: 'el dentista', motivo: 'una limpieza' }, await open());
  assert.match((await yes(ask)).error, /Twilio/);
  assert.equal(errand(again).status, 'needs_you');
});
