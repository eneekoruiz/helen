import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Outbox, type Fate } from '../../src/lib/client/outbox.ts';
import type { Waiting } from '../../src/lib/client/shelf.ts';

const item = (id: string, minute: number, who = 'eneko'): Waiting => ({ id, at: `2026-12-22T10:${String(minute).padStart(2, '0')}:00.000Z`, who, say: { text: id } });
/** A phone whose shelf is a map, and a server that answers what `fates` says. */
function phone(fates: Fate[] = [], saved: Waiting[] = []) {
  const shelf = new Map(saved.map((one) => [one.id, one]));
  const sent: string[] = [];
  let seen: string[] = [];
  const outbox = new Outbox(
    { kept: async () => [...shelf.values()], keep: async (one) => void shelf.set(one.id, one), drop: async (id) => void shelf.delete(id), empty: async () => shelf.clear(), alone: (job) => job() },
    async ({ id }) => (sent.push(id), fates.shift() ?? 'sent'),
    (waiting) => (seen = waiting.map(({ id }) => id)),
  );
  return { outbox, shelf, sent, seen: () => seen };
}

test('what waits leaves in order, and what did not get there stays', async () => {
  const { outbox, shelf, sent, seen } = phone(['sent', 'later']);
  for (const [i, id] of ['uno', 'dos', 'tres'].entries()) await outbox.add(item(id, i));
  await outbox.flush();
  assert.deepEqual([sent, seen(), [...shelf.keys()]], [['uno', 'dos'], ['dos', 'tres'], ['dos', 'tres']]);
  await outbox.flush();
  assert.deepEqual([sent, seen(), shelf.size], [['uno', 'dos', 'dos', 'tres'], [], 0]);
});

test('one that nobody will take does not stop the ones behind it', async () => {
  const { outbox, sent } = phone(['refused']);
  await outbox.add(item('raro', 1));
  await outbox.add(item('bien', 2));
  await outbox.flush();
  assert.deepEqual([sent, outbox.size], [['raro', 'bien'], 0]);
});

test('two at the same time send each thing once, and he can take one back', async () => {
  const { outbox, sent, shelf } = phone();
  await outbox.add(item('uno', 1));
  await outbox.add(item('dos', 2));
  await outbox.remove('dos');
  await Promise.all([outbox.flush(), outbox.flush()]);
  assert.deepEqual([sent, shelf.size], [['uno'], 0]);
});

test('what somebody else has sent meanwhile is not sent again', async () => {
  const { outbox, sent, shelf, seen } = phone();
  await outbox.add(item('uno', 1));
  await outbox.add(item('dos', 2));
  // The service worker, with the page closed.
  shelf.delete('uno');
  await outbox.flush();
  assert.deepEqual([sent, seen()], [['dos'], []]);
});

test('what was left from another day comes back, but not what is of another account', async () => {
  const { outbox, seen } = phone([], [item('ayer', 5), item('ajeno', 1, 'otra')]);
  await outbox.add(item('ahora', 9));
  await outbox.load('eneko');
  await outbox.load('eneko');
  assert.deepEqual(seen(), ['ayer', 'ahora']);
});

test('one that leaves while the phone is being read does not come back', async () => {
  let read = (): void => undefined;
  const old = [item('uno', 1)];
  const sent: string[] = [];
  const outbox = new Outbox({ kept: async () => (await new Promise<void>((done) => (read = done)), old), keep: async () => undefined, drop: async () => undefined, empty: async () => undefined, alone: (job) => job() }, async ({ id }) => (sent.push(id), 'sent'), () => undefined);
  await outbox.add(old[0]!);
  const loading = outbox.load('eneko');
  await outbox.remove('uno');
  read();
  await loading;
  assert.deepEqual([outbox.size, sent], [0, []]);
});

test('without a place to keep it, it waits while the page is open', async () => {
  const broken = async () => { throw new Error('private browsing'); };
  const sent: string[] = [];
  const warn = console.warn;
  console.warn = () => undefined;
  const outbox = new Outbox({ kept: broken, keep: broken, drop: broken, empty: broken, alone: (job) => job() }, async ({ id }) => (sent.push(id), 'sent'), () => undefined);
  await outbox.load('eneko');
  await outbox.add(item('uno', 1));
  await outbox.flush();
  console.warn = warn;
  assert.deepEqual([sent, outbox.size], [['uno'], 0]);
});
