import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveFact } from '../src/server/byHand.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { SOURCES } from '../src/server/memory.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { forgetSuggestion, NO_SUGGESTIONS, pendingCount, readSuggestions, setSuggestionStatus, suggest } from '../src/server/suggestions.ts';
import { runTool } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

async function open(options: { now?: Date; said?: string } = {}): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said: 'apunta esta sugerencia', ...options });
}

test('his ideas and hers are written down, the same one twice counts once, and the pending ones are told', async () => {
  const world = new World();
  const first = await runTool('sugerencia', { hacer: 'apuntar', texto: 'Que avise antes de los exámenes', de_quien: 'eneko' }, await open());
  assert.match(first.done!, /Apuntada como S-1/);
  const again = await runTool(
    'sugerencia',
    { hacer: 'apuntar', texto: 'que avise antes de los examenes.', de_quien: 'ellen' },
    await open({ now: new Date(NOW.getTime() + 60_000), said: 'se me ocurre una idea' }),
  );
  assert.match(again.done!, /ya estaba apuntada como S-1: van 2 veces/);
  await runTool('sugerencia', { hacer: 'apuntar', texto: 'Resumir la semana los domingos', de_quien: 'ellen' }, await open({ said: 'tengo una idea de mejora' }));

  const doc = readSuggestions((await open()).docs);
  assert.deepEqual(
    doc.list.map(({ n, from, status, count }) => [n, from, status, count]),
    [
      [1, 'eneko', 'pendiente', 2],
      [2, 'ellen', 'pendiente', 1],
    ],
  );
  assert.equal(doc.list[0]!.last, new Date(NOW.getTime() + 60_000).toISOString(), 'the last time it was said');
  assert.equal(pendingCount(doc), 2);
  assert.equal(world.doc('suggestions').next, 3);

  const seen = await runTool('sugerencia', { hacer: 'ver' }, await open({ said: '¿qué sugerencias tienes?' }));
  assert.deepEqual((seen.result as any).pendientes.map(({ texto }: any) => texto), ['Que avise antes de los exámenes', 'Resumir la semana los domingos']);
});

test('done, discarded and forgotten; the same idea after done is a new one, and a hundred is the most', async () => {
  void new World();
  const ctx = await open();
  const one = await suggest(ctx, { text: 'Que ponga música al llegar', from: 'eneko' });
  const later = await open({ now: new Date(NOW.getTime() + 3_600_000) });
  await setSuggestionStatus(later, one.id, 'hecha');
  let doc = readSuggestions(ctx.docs);
  assert.deepEqual([doc.list[0]!.status, doc.list[0]!.since, pendingCount(doc)], ['hecha', later.now.toISOString(), 0]);

  const fresh = await suggest(ctx, { text: 'Que ponga música al llegar', from: 'ellen' });
  assert.notEqual(fresh.id, one.id, 'only pending ones join together');
  await setSuggestionStatus(ctx, fresh.id, 'descartada');
  doc = await forgetSuggestion(ctx.docs, one.id);
  assert.deepEqual(doc.list.map(({ status }) => status), ['descartada']);
  assert.deepEqual((await forgetSuggestion(ctx.docs)).list, []);

  // Full: the oldest closed one makes room, the pending ones stay.
  const held = Array.from({ length: 100 }, (_, i) => ({
    id: `s${i}`,
    n: i + 1,
    text: `Idea ${i}`,
    from: 'eneko' as const,
    status: i === 0 ? ('hecha' as const) : ('pendiente' as const),
    at: NOW.toISOString(),
    last: NOW.toISOString(),
    since: NOW.toISOString(),
    count: 1,
  }));
  await ctx.docs.update('suggestions', NO_SUGGESTIONS, () => ({ list: held, next: 101 }));
  await suggest(ctx, { text: 'La que hace ciento una', from: 'ellen' });
  doc = readSuggestions(ctx.docs);
  assert.equal(doc.list.length, 100);
  assert.ok(!doc.list.some(({ id }) => id === 's0'), 'the oldest done one went');
  assert.ok(doc.list.some(({ text }) => text === 'La que hace ciento una'));
});

test('a fact keeps who said it: by voice, by hand, and where she reads it back', async () => {
  const world = new World();
  await runTool('memoria', { guardar: ['Hay que repasar los apuntes el mismo día de clase'], de_quien: 'el profesor de Redes' }, await open({ said: 'recuerda esto que dijo mi profesor' }));
  const [fact] = world.doc('memory').facts;
  assert.deepEqual([fact.by, fact.at], ['el profesor de Redes', NOW.toISOString()]);
  assert.match(situation(await open()), /Hay que repasar los apuntes el mismo día de clase \(2026-12-22, lo dijo el profesor de Redes\)/);
  const found = await SOURCES.lo_que_sabes_de_el(await open(), { words: [], span: null });
  assert.match(found[0]!.text, /\(lo dijo el profesor de Redes\)$/);

  const ctx = await open();
  await saveFact(ctx, { text: 'Le gusta el café solo' });
  await saveFact(ctx, { text: 'Hay que dormir ocho horas', by: 'su madre' });
  assert.deepEqual(
    world.doc('memory').facts.slice(1).map(({ by }: any) => by),
    ['Eneko', 'su madre'],
    'by hand without a name, he said it',
  );
});
