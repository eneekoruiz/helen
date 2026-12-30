import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStreak, readStreak, tickDuolingo, type DuolingoDoc } from '../src/server/duolingo.ts';

test('la racha pública se lee sin contraseña: días y último día cubierto', async () => {
  const answer = { users: [{ username: 'aprendiz', streak: 12, streakData: { currentStreak: { length: 12, startDate: '2026-12-19', endDate: '2026-12-30' } } }] };
  assert.deepEqual(parseStreak(answer), { username: 'aprendiz', streak: 12, day: '2026-12-30' });
  assert.equal(parseStreak({ users: [] }), null);
  const seen: string[] = [];
  const streak = await readStreak('aprendiz', (async (url: string) => {
    seen.push(String(url));
    return { ok: true, json: async () => answer };
  }) as typeof fetch);
  assert.equal(streak?.day, '2026-12-30');
  assert.match(seen[0]!, /username=aprendiz/);
});

/** Her documents and his tasks, in memory. */
const fakeCtx = (tasks = [{ id: 't1', title: 'Hacer Duolingo', done: false, due: '2026-12-30T08:00:00Z' }]) => {
  const data = new Map<string, unknown>([['duolingo', { username: 'aprendiz' }]]);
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
      all: () => tasks,
      setDone: async (ids: string[]) => {
        done.push(...ids);
        return [];
      },
    },
  };
  return { ctx: ctx as never, doc: () => data.get('duolingo') as DuolingoDoc, done };
};

/** Duolingo answering that the streak covers until `endDate`. Says how many times it was asked. */
async function whileDuolingoSays(endDate: string, run: () => Promise<void>): Promise<number> {
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => {
    asked++;
    return { ok: true, json: async () => ({ users: [{ username: 'aprendiz', streak: 3, streakData: { currentStreak: { length: 3, endDate } } }] }) };
  }) as unknown as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
  }
  return asked;
}

test('si la racha cubre hoy, marca la tarea diaria una sola vez', async () => {
  const { ctx, doc, done } = fakeCtx();
  await whileDuolingoSays('2026-12-30', async () => {
    assert.equal(await tickDuolingo(ctx), true);
    assert.deepEqual([done, doc().markedDay, doc().problem], [['t1'], '2026-12-30', undefined]);
    assert.equal(await tickDuolingo(ctx, true), false);
  });
  assert.deepEqual(done, ['t1']);
});

test('si la racha es de ayer, no marca nada, y hasta dentro de una hora no vuelve a preguntar', async () => {
  const { ctx, done } = fakeCtx();
  const asked = await whileDuolingoSays('2026-12-29', async () => {
    assert.equal(await tickDuolingo(ctx), true);
    assert.equal(await tickDuolingo(ctx), false);
  });
  assert.deepEqual([asked, done], [1, []]);
});

test('dos latidos a la vez preguntan una vez', async () => {
  const { ctx, done } = fakeCtx();
  const asked = await whileDuolingoSays('2026-12-30', async () => {
    assert.deepEqual((await Promise.all([tickDuolingo(ctx), tickDuolingo(ctx)])).sort(), [false, true]);
  });
  assert.deepEqual([asked, done], [1, ['t1']]);
});

test('si ya la marcó él, no hay nada que decir; si no hay tarea, lo dice y lo vuelve a intentar', async () => {
  const his = fakeCtx([{ id: 't1', title: 'Hacer Duolingo', done: true, due: '2026-12-30T08:00:00Z' }]);
  const none = fakeCtx([]);
  await whileDuolingoSays('2026-12-30', async () => {
    await tickDuolingo(his.ctx);
    await tickDuolingo(none.ctx);
  });
  assert.deepEqual([his.done, his.doc().markedDay, his.doc().problem], [[], '2026-12-30', undefined]);
  assert.equal(none.doc().markedDay, undefined);
  assert.match(none.doc().problem!, /no encuentro su tarea/);
});
