import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCheckpoint, addClip, clipHasSecret, handover, heartbeat, latestCheckpoint, liveClips, NO_BUNKER, perfRules, restoreBrief, type BunkerCheckpoint, type BunkerSession } from '../src/lib/bunker.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { buildState } from '../src/server/state.ts';
import { NOW, token, World } from './fakes.ts';

const session: BunkerSession = { id: 's1', agent: 'claude', device: 'Torre', project: 'helen', goal: 'Arregla la portada', last: 'He visto dos caminos.', state: 'waiting', why: 'question', ask: '¿A o B?', left: { done: 1, total: 3, next: 'Probarlo' }, updatedAt: '2026-12-26T10:00:00Z' };
const kept = (hour: number, extra: Partial<BunkerCheckpoint> = {}): BunkerCheckpoint => ({ id: `h${hour}`, at: `2026-12-26T${hour}:00:00Z`, sessions: [session], ...extra });

test('the last ones are kept, one an hour, and the shared clipboard stays where it was', () => {
  const clips = addClip([], { id: 'c', text: 'hola', from: 'Torre', at: '2026-12-26T10:00:00Z' });
  let doc = { ...NO_BUNKER, clips };
  for (let hour = 10; hour < 18; hour += 1) doc = { ...doc, ...addCheckpoint(doc, kept(hour)) };
  assert.deepEqual([doc.checkpoints.length, latestCheckpoint(doc)!.id, addCheckpoint(doc, kept(18)).clips], [5, 'h17', clips]);
  assert.equal(addCheckpoint(doc, kept(17, { at: '2026-12-26T17:30:00Z' })).checkpoints.length, 5);
});

test('whoever goes on with it knows what was asked, what it said last and what he answers', () => {
  const told = handover(session, 'La A');
  assert.match(told, /empezó Claude en Torre, en helen/);
  assert.match(told, /«Arregla la portada».*«He visto dos caminos.».*«¿A o B\?».*Lleva 1 de 3\. Sigue: Probarlo.*La respuesta es: «La A»/);
  assert.match(told, /Si no está subido, dilo y para/);
  assert.ok(handover({ ...session, goal: 'a'.repeat(3000), last: 'b'.repeat(3000), ask: 'c'.repeat(3000) }, 'd'.repeat(3000)).length < 2000, 'it fits in what a computer accepts');
  assert.match(restoreBrief(kept(10)), /Claude, Torre, helen: te pregunta\./);
});

test('a computer is there, may be there or is not', () => {
  const now = new Date('2026-12-26T15:00:00Z');
  assert.deepEqual(['2026-12-26T14:59:00Z', '2026-12-26T14:50:00Z', '2026-12-26T14:00:00Z', null].map((at) => heartbeat(at, now)), ['online', 'stale', 'offline', 'offline']);
});

test('flat out when he is away, unnoticed at home, quiet while he sleeps, and by hand as he says', () => {
  assert.deepEqual([perfRules('fuera', false).mode, perfRules('fuera', true).mode, perfRules('casa', false).mode, perfRules('casa', true).mode, perfRules('desconocida', true).mode], ['pleno', 'pleno', 'equilibrado', 'silencioso', 'silencioso']);
  assert.deepEqual(perfRules('casa', true, 'pleno'), { mode: 'pleno', why: 'lo has puesto tú' });
});

test('the shared clipboard forgets, and takes no secrets', () => {
  const at = '2026-12-26T15:00:00Z';
  const items = addClip([], { id: '1', text: 'hola desde el PC', from: 'PC casa', at });
  assert.equal(liveClips(items, new Date('2026-12-26T15:10:00Z')).length, 1);
  assert.equal(liveClips(items, new Date('2026-12-26T16:00:00Z')).length, 0);
  assert.equal(clipHasSecret('password: hunter2'), true);
  assert.equal(clipHasSecret('token=abc123456789'), true);
});

test('what he leaves on one device is there on another for half an hour, and never a password', async () => {
  new World();
  const at = async (minutes: number) => {
    const store = new RemoteStore(token());
    await store.load();
    return createContext(store, { now: new Date(NOW.getTime() + minutes * 60_000), timeZone: 'Europe/Madrid' });
  };
  const seen = async (minutes: number) => ((await buildState(await at(minutes))).clips ?? []).map(({ text }) => text);
  await act(actionSchema.parse({ action: 'clip', text: 'https://ejemplo.es/entrada' }), await at(0));
  await assert.rejects(act(actionSchema.parse({ action: 'clip', text: 'clave: hunter2' }), await at(1)), /no viaja por el portapapeles/);
  await act(actionSchema.parse({ action: 'clip', text: 'Calle Mayor 3' }), await at(20));
  assert.deepEqual(await seen(29), ['https://ejemplo.es/entrada', 'Calle Mayor 3']);
  assert.deepEqual(await seen(31), ['Calle Mayor 3']);
  const [left] = (await buildState(await at(31))).clips!;
  await act(actionSchema.parse({ action: 'dropClip', id: left!.id }), await at(32));
  assert.deepEqual(await seen(33), []);
});
