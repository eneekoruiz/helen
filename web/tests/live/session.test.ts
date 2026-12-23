import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LiveAudio } from '../../src/lib/live/audio.ts';
import { LiveSession } from '../../src/lib/live/session.ts';
import { say } from '../fakes.ts';
import { fakeLive } from './fake-live.ts';
import { liveWorld } from './world.ts';

const until = async (condition: () => unknown, what = 'condition') => {
  for (let i = 0; i < 400; i += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`never happened: ${what}`);
};

function fakeAudio() {
  const audio = {
    chunk: (_: ArrayBuffer) => {},
    played: [] as number[],
    flushed: 0,
    sounding: false,
    closed: false,
  };
  const port: LiveAudio = {
    start: async (onChunk) => void (audio.chunk = onChunk),
    play: (pcm) => {
      audio.played.push(pcm.length);
      audio.sounding = true;
    },
    flush: () => {
      audio.flushed += 1;
      audio.sounding = false;
    },
    playing: () => audio.sounding,
    meter: () => (audio.sounding ? { level: 0.5, viseme: 'a' } : { level: 0, viseme: 'sil' }),
    close: () => void (audio.closed = true),
  };
  return { audio, port };
}

async function start(options: { silenceMs?: number; only?: string } = {}) {
  const live = liveWorld();
  const google = await fakeLive();
  const { audio, port } = fakeAudio();
  const session = new LiveSession({ timeZone: 'Europe/Madrid', audio: () => port, fetch: live.browser, socket: () => new WebSocket(google.url), ...options });
  const seen: Record<string, any[]> = {};
  for (const name of ['state', 'heard', 'said', 'card', 'ask', 'answered', 'turn', 'error'] as const) {
    seen[name] = [];
    session.on(name, (value: unknown) => seen[name]!.push(value));
  }
  await session.start();
  const server = () => google.connections.at(-1)!;
  const content = (serverContent: object) => server().send({ serverContent });
  const responses = () => google.connections.flatMap((c) => c.received).flatMap((m) => m.toolResponse?.functionResponses ?? []);
  const end = () => {
    session.close();
    google.close();
  };
  return { ...live, google, audio, session, seen, server, content, responses, end };
}

const voice = { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(4800).toString('base64') } }] } };

test('sends the microphone, plays her voice, stops when he talks over her and keeps what was said', async () => {
  const it = await start();
  assert.equal(it.server().received[0].setup.model, 'models/gemini-4-live');
  it.audio.chunk(new ArrayBuffer(1280));
  await until(() => it.server().received[1], 'audio');
  assert.equal(it.server().received[1].realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
  assert.equal(Buffer.from(it.server().received[1].realtimeInput.audio.data, 'base64').length, 1280);

  it.content({ inputTranscription: { text: 'qué tengo' } });
  it.content({ inputTranscription: { text: ' hoy' } });
  it.content(voice);
  it.content({ outputTranscription: { text: 'Hoy tienes dos cosas' } });
  await until(() => it.session.state === 'speaking' && it.session.level.current === 0.5, 'speaking');
  assert.equal(it.session.viseme.current, 'a');
  assert.equal(it.seen.heard!.at(-1), 'qué tengo hoy');
  it.content({ interrupted: true });
  await until(() => it.audio.flushed === 1 && it.session.state !== 'speaking', 'interrupted');

  it.session.send('mejor mañana');
  await until(() => it.server().received.at(-1).realtimeInput?.text === 'mejor mañana', 'typed');
  it.content({ outputTranscription: { text: 'Mañana nada.' } });
  it.content({ turnComplete: true });
  await until(() => it.world.doc('chat').turns.length === 4, 'saved');
  assert.deepEqual(it.world.doc('chat').turns.map((t: any) => t.text), ['qué tengo hoy', 'Hoy tienes dos cosas', 'mejor mañana', 'Mañana nada.']);
  assert.equal(it.seen.turn!.length, 4);
  it.end();
  assert.ok(it.audio.closed);
  await until(() => it.world.doc('chat').live.open.length === 0, 'minutes given back');
});

test('trying her voice: she says it without the microphone, leaves and nothing is written', async () => {
  const it = await start({ only: 'Hola, soy Helen.' });
  await until(() => it.server().received[1], 'the sentence');
  assert.match(it.server().received[1].realtimeInput.text, /Di solo esto: «Hola, soy Helen\.»/);
  it.content(voice);
  it.content({ outputTranscription: { text: 'Hola, soy Helen.' } });
  it.content({ turnComplete: true });
  await until(() => it.session.state === 'speaking', 'speaking');
  it.audio.sounding = false;
  await until(() => it.session.state === 'closed', 'closed');
  await until(() => it.world.doc('chat').live.open.length === 0, 'minutes given back');
  assert.deepEqual([it.world.doc('chat').turns ?? [], it.seen.error], [[], []]);
  it.end();
});

test('a spoken yes, heard after the question, does it once; anything earlier does not count', async () => {
  const it = await start();
  it.world.add('Leche vieja');
  it.world.add('Leche de avena');
  const alive = () => [...it.world.tasks.values()].filter((task) => !task.deleted_at).length;
  const ask = (id: string, name: string, args: object = {}) => it.server().send({ toolCall: { functionCalls: [{ id, name, args }] } });

  it.content({ inputTranscription: { text: 'bórralas' } });
  ask('1', 'borrar_tareas', { cuales: ['leche vieja', 'leche de avena'] });
  await until(() => it.responses().length === 1, 'tool answered');
  assert.ok(it.responses()[0].response.falta_su_si);
  assert.equal(it.seen.ask!.length, 1);
  // The model jumps the gun: his request is not his answer.
  ask('2', 'responder_pregunta', { si: true });
  await until(() => it.responses().length === 2, 'refused');
  assert.match(it.responses()[1].response.error, /Todavía no ha contestado/);
  assert.equal(alive(), 2);

  it.content({ outputTranscription: { text: '¿Borro las dos?' } });
  it.content({ turnComplete: true });
  // The transcription arrives after the call, as it can happen.
  ask('3', 'responder_pregunta', { si: true });
  setTimeout(() => it.content({ inputTranscription: { text: 'sí' } }), 100);
  await until(() => it.responses().length === 3, 'confirmed');
  assert.equal(it.responses()[2].response.hecho, 'Borrado: Leche vieja y Leche de avena.');
  assert.equal(alive(), 0);
  assert.equal(it.seen.answered!.length, 1);
  it.content({ outputTranscription: { text: 'Hecho, borradas.' } });
  it.content({ turnComplete: true });
  it.content({ inputTranscription: { text: 'gracias' } });
  it.content({ outputTranscription: { text: 'Nada.' } });
  it.content({ turnComplete: true });
  await until(() => it.world.doc('chat').turns.at(-1)?.text === 'Nada.', 'saved');
  assert.deepEqual(it.world.doc('chat').turns.map((t: any) => t.text), ['bórralas', '¿Borro las dos?', 'sí', 'Borrado: Leche vieja y Leche de avena.', 'gracias', 'Nada.']);
  assert.deepEqual(it.seen.error, []);
  it.end();
});

test('goes on in a new connection after a cut or a warning, with the handle it was given', async () => {
  const it = await start();
  it.server().send({ sessionResumptionUpdate: { newHandle: 'h-1', resumable: true } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  it.server().drop();
  await until(() => it.google.connections.length === 2 && it.session.state === 'listening', 'resumed');
  assert.equal(it.tokens[1].body.bidiGenerateContentSetup.sessionResumption.handle, 'h-1');
  it.server().send({ goAway: { timeLeft: '10s' } });
  await until(() => it.google.connections.length === 3 && it.session.state === 'listening', 'moved');
  it.audio.chunk(new ArrayBuffer(1280));
  await until(() => it.server().received.at(-1).realtimeInput?.audio, 'audio on the new one');
  assert.equal(it.world.doc('chat').live.open.length, 1);
  assert.deepEqual(it.seen.error, []);
  it.end();
});

test('closes by itself after a silence', async () => {
  const it = await start({ silenceMs: 300 });
  await until(() => it.session.state === 'closed', 'closed');
  assert.ok(it.audio.closed);
  it.google.close();
});
