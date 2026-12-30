import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStreak, readStreak, tickDuolingo } from '../src/server/duolingo.ts';

test('la racha pública se lee sin contraseña: días y último día cubierto', async () => {
  const answer = { users: [{ username: 'eneko', streak: 12, streakData: { currentStreak: { length: 12, startDate: '2026-12-19', endDate: '2026-12-30' } } }] };
  assert.deepEqual(parseStreak(answer), { username: 'eneko', streak: 12, day: '2026-12-30' });
  assert.equal(parseStreak({ users: [] }), null);
  const seen: string[] = [];
  const streak = await readStreak('eneko', (async (url: string) => {
    seen.push(String(url));
    return { ok: true, json: async () => answer };
  }) as typeof fetch);
  assert.equal(streak?.day, '2026-12-30');
  assert.match(seen[0]!, /username=eneko/);
});

const fakeCtx = (streakDay: string) => {
  const data = new Map<string, unknown>([['duolingo', { username: 'eneko' }]]);
  const done: string[] = [];
  const ctx = {
    now: new Date('2026-12-30T10:00:00Z'),
    timeZone: 'Europe/Madrid',
    demo: false,
    docs: {
      read: (name: string, empty: unknown) => data.get(name) ?? empty,
      update: async (name: string, empty: unknown, change: (doc: never) => unknown) => {
        const next = change((data.get(name) ?? empty) as never);
        data.set(name, next);
        return next;
      },
    },
    tasks: {
      all: () => [{ id: 't1', title: 'Hacer Duolingo', done: false, due: '2026-12-30T08:00:00Z' }],
      setDone: async (ids: string[]) => {
        done.push(...ids);
        return [];
      },
    },
  };
  return { ctx: ctx as never, data, done, streakDay };
};

test('si la racha cubre hoy, marca la tarea diaria una sola vez', async () => {
  const { ctx, data, done } = fakeCtx('2026-12-30');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => ({
    ok: true,
    json: async () => ({ users: [{ username: 'eneko', streak: 3, streakData: { currentStreak: { length: 3, endDate: '2026-12-30' } } }] }),
  })) as unknown as typeof fetch;
  try {
    assert.equal(await tickDuolingo(ctx), true);
    assert.deepEqual(done, ['t1']);
    assert.equal((data.get('duolingo') as { markedDay?: string }).markedDay, '2026-12-30');
    assert.equal(await tickDuolingo(ctx, true), false);
    assert.deepEqual(done, ['t1']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('si la racha es de ayer, no marca nada', async () => {
  const { ctx, done } = fakeCtx('2026-12-29');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => ({
    ok: true,
    json: async () => ({ users: [{ username: 'eneko', streak: 3, streakData: { currentStreak: { length: 3, endDate: '2026-12-29' } } }] }),
  })) as unknown as typeof fetch;
  try {
    assert.equal(await tickDuolingo(ctx), true);
    assert.deepEqual(done, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});
