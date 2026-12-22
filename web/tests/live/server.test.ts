import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionInfo } from '../../src/server/session.ts';
import { say } from '../fakes.ts';
import { liveWorld } from './world.ts';

const zone = { timeZone: 'Europe/Madrid' };

test('the ticket has a single-use token with everything locked, and never the key', async () => {
  const { tokens, request } = liveWorld();
  const { status, body } = await request('/api/live', zone);
  assert.equal(status, 200);
  const url = new URL(body.url);
  assert.equal(`${url.protocol}//${url.host}`, 'wss://generativelanguage.googleapis.com');
  assert.equal(url.pathname, '/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained');
  assert.equal(url.searchParams.get('access_token'), 'auth_tokens/t1');
  assert.doesNotMatch(JSON.stringify(body), /clave-de-prueba/);
  const [{ body: asked, key }] = tokens;
  assert.equal(key, 'clave-de-prueba');
  assert.equal(asked.uses, 1);
  assert.equal(asked.expireTime, body.expiresAt);
  assert.ok(Date.parse(asked.expireTime) - Date.now() <= 600_000);
  assert.ok(Date.parse(asked.newSessionExpireTime) - Date.now() <= 60_000);
  const locked = asked.bidiGenerateContentSetup;
  assert.deepEqual(body.setup, { setup: locked });
  assert.equal(locked.model, 'models/gemini-4-live');
  assert.deepEqual(locked.generationConfig.responseModalities, ['AUDIO']);
  assert.match(locked.systemInstruction.parts[0].text, /Eres Helen[\s\S]*español de España/);
  const names = locked.tools[0].functionDeclarations.map(({ name }: any) => name);
  assert.ok(names.includes('apuntar') && names.includes('responder_pregunta') && !names.includes('borrar_tareas_ok'));
  assert.equal(sessionInfo(new Request('https://helen.test/')).features.live, true);
});

test('falls back to the other model when the key does not have the first', async () => {
  const { tokens, request } = liveWorld({ missing: ['gemini-4-live'] });
  await request('/api/live', { ...zone, resume: 'handle-1' });
  assert.equal(tokens[0].body.bidiGenerateContentSetup.model, 'models/gemini-3.8-live');
  assert.deepEqual(tokens[0].body.bidiGenerateContentSetup.sessionResumption, { handle: 'handle-1' });
});

test('nobody without a session in production, nor from another site, and no token without a key', async () => {
  const { tokens, request } = liveWorld();
  process.env.VERCEL_ENV = 'production';
  assert.equal((await request('/api/live', zone, { cookie: '' })).status, 401);
  assert.equal((await request('/api/live/tool', { ...zone, name: 'ver_tareas', args: {} }, { cookie: '' })).status, 401);
  assert.equal((await request('/api/live/turns', { ...zone, turns: [] }, { cookie: '' })).status, 401);
  for (const path of ['/api/live', '/api/live/tool', '/api/live/turns'])
    assert.equal((await request(path, { ...zone, name: 'x', turns: [] }, { origin: 'https://mala.test' })).status, 403);
  delete process.env.GEMINI_API_KEY;
  assert.equal((await request('/api/live', zone)).status, 503);
  assert.equal(tokens.length, 0);
});

test('a daily cap of minutes, giving back what a closed conversation did not use', async () => {
  const { world, tokens, request } = liveWorld();
  process.env.HELEN_LIVE_MINUTES = '12';
  const first = (await request('/api/live', zone)).body;
  assert.equal((await request('/api/live', zone)).status, 200, 'the two minutes left');
  const full = await request('/api/live', zone);
  assert.equal(full.status, 429);
  assert.match(full.body.message, /HELEN_LIVE_MINUTES/);
  assert.equal(tokens.length, 2);
  await request('/api/live/turns', { ...zone, turns: [], ticket: first.id, done: true });
  assert.ok(world.doc('chat').live.seconds <= 2);
  assert.equal((await request('/api/live', zone)).status, 200);
});

test('a token that Google refuses costs no minutes', async () => {
  const { world, request } = liveWorld({ refuse: 429 });
  const { status, body } = await request('/api/live', zone);
  assert.equal(status, 429);
  assert.equal(body.code, 'quota');
  assert.deepEqual(world.doc('chat').live.open, []);
});

test('what needs his yes only happens with a clear yes right after the question', async () => {
  const { world, request } = liveWorld();
  world.add('Leche vieja');
  world.add('Leche de avena');
  const tool = async (name: string, args: object, extra: object = {}) => (await request('/api/live/tool', { ...zone, name, args, ...extra })).body;
  const turns = (...list: Array<[string, string]>) => request('/api/live/turns', { ...zone, turns: list.map(([role, text]) => ({ role, text })) });
  const alive = () => [...world.tasks.values()].filter((task) => !task.deleted_at).length;
  const yes = () => tool('responder_pregunta', { si: true }, { said: 'sí' });

  const ask = await tool('borrar_tareas', { cuales: ['leche vieja', 'leche de avena'] });
  assert.ok(ask.result.falta_su_si);
  assert.ok(ask.ask.id);
  assert.match((await yes()).result.error, /ninguna pregunta/, 'she has not asked it yet');
  await turns(['user', 'borra las leches'], ['helen', '¿Borro las dos?']);
  assert.match((await tool('responder_pregunta', { si: true }, { said: 'bueno, mejor mañana lo vemos' })).result.error, /No se ha oído/);
  assert.equal(alive(), 2);
  await turns(['user', 'qué hora es'], ['helen', 'Las dos y veinte.']);
  assert.match((await yes()).result.error, /ninguna pregunta/, 'it was not the last thing she said');
  assert.equal(alive(), 2);

  // The button still works, once.
  world.replies = [say('Borradas.')];
  const done = await tool('responder_pregunta', {}, { confirm: { id: ask.ask.id, ok: true } });
  assert.equal(done.result.hecho, 'Borradas.');
  assert.equal(alive(), 0);
  assert.match((await tool('responder_pregunta', {}, { confirm: { id: ask.ask.id, ok: true } })).result.hecho, /ya no estaba pendiente/);
});

test('tools run like in the chat: cards go with what she says, and it can be undone', async () => {
  const { world, request } = liveWorld();
  const reply = (await request('/api/live/tool', { ...zone, name: 'apuntar', args: { cosas: [{ titulo: 'Llamar al dentista' }] } })).body;
  assert.equal(reply.cards[0].action, 'created');
  assert.equal((await request('/api/live/tool', { ...zone, name: 'borrar_tareas_ok', args: { ids: ['t1'] } })).body.result.error, 'No existe la herramienta borrar_tareas_ok.');
  await request('/api/live/turns', { ...zone, turns: [{ role: 'user', text: 'apunta lo del dentista' }, { role: 'helen', text: 'Hecho.' }] });
  const doc = world.doc('chat');
  assert.deepEqual(doc.turns.map((turn: any) => [turn.role, turn.channel, turn.text]), [['user', 'web', 'apunta lo del dentista'], ['helen', 'web', 'Hecho.']]);
  assert.equal(doc.turns[1].cards.length, 1);
  assert.equal(doc.undo.length, 1);
});
