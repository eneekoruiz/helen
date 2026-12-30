import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { POST as avisos } from '../src/app/api/avisos/route.ts';
import type { PcReply, PcReport } from '../src/lib/contract.ts';
import { createContext } from '../src/server/context.ts';
import { haTransport } from '../src/server/hogar.ts';
import { runHome } from '../src/server/homeDevices.ts';
import { ownerToken } from '../src/server/identity.ts';
import { ownStore } from '../src/server/ownStore.ts';
import { pcRoute } from '../src/server/pcRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { startTimer } from '../src/server/settings.ts';
import { EMAIL, NOW, token, World } from './fakes.ts';

const MINUTE = 60_000;
const platform = Symbol.for('@vercel/request-context');
const kept = new Map<string, unknown>();
let w: World;

beforeEach(() => {
  kept.clear();
  mock.timers.enable({ apis: ['Date'], now: NOW });
  w = new World();
  process.env.RECORDATORIOS_EMAIL = EMAIL;
  process.env.RECORDATORIOS_PASSWORD = 'una-clave-de-prueba';
  (globalThis as any)[platform] = { get: () => ({ cache: { get: async (key: string) => kept.get(key) ?? null, set: async (key: string, value: unknown) => void kept.set(key, value) } }) };
});
afterEach(() => {
  mock.timers.reset();
  delete (globalThis as any)[platform];
});

const later: Array<() => Promise<void>> = [];
const post = pcRoute((job) => void later.push(job));
const pc = (name: string, extra: Partial<PcReport> = {}): PcReport => ({ device: { id: name.toLowerCase(), name, kind: 'sobremesa' }, version: '1', projects: ['notas'], can: ['notify'], load: { cpu: Math.random() * 100, memory: 50 }, ...extra });
/** A report and what it leaves running. Answers how many times the database was asked. */
async function tells(report: PcReport, bearer = token()): Promise<{ reply: PcReply; asked: number }> {
  const before = w.calls.length;
  const response = await post(new Request('https://helen.example/api/pc', { method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: JSON.stringify(report) }), undefined);
  const reply = await response.json();
  for (const job of later.splice(0)) await job();
  assert.notEqual(response.status, 400, JSON.stringify(reply));
  return { reply, asked: response.ok ? w.calls.length - before : -1 };
}
const ctx = async () => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store);
};
const wait = (minutes: number) => mock.timers.tick(minutes * MINUTE);

test('a computer with nothing new does not wake the database, and still shows as on', async () => {
  assert.ok((await tells(pc('Torre'))).asked > 0, 'the first time she takes note');
  for (let minute = 1; minute < 30; minute += 1) {
    wait(1);
    const { reply, asked } = await tells(pc('Torre', { quotas: [{ agent: 'codex', window: 'semana', usedPercent: minute, resetsAt: null }] }));
    assert.deepEqual([asked, reply], [0, { ok: true, jobs: [], next: 60, peers: [] }], `minute ${minute}`);
  }
  const [torre] = (await ctx()).pc.state();
  assert.deepEqual([torre!.online, torre!.quotas[0]!.usedPercent], [true, 29], 'and what it says is up to date');
  wait(4);
  assert.equal((await ctx()).pc.state()[0]!.online, false, 'silent: off');
});

test('she looks again now and then, for what he does directly in Recordatorios', async () => {
  await tells(pc('Torre'));
  let looked = 0;
  for (let minute = 0; minute < 24 * 60; minute += 1) {
    wait(1);
    if ((await tells(pc('Torre'))).asked) looked += 1;
  }
  assert.ok(looked >= 24 && looked < 60, `${looked} times in a day`);
});

test('what he asks for reaches the computer in the next report', async () => {
  await tells(pc('Torre'));
  wait(1);
  assert.equal((await tells(pc('Torre'))).asked, 0);
  await (await ctx()).pc.enqueue({ kind: 'do', action: 'notify', arg: 'hola' }, { device: 'torre' });
  wait(1);
  const { reply } = await tells(pc('Torre'));
  assert.equal(reply.jobs.length, 1);
  wait(1);
  assert.equal((await tells(pc('Torre'))).reply.jobs.length, 1, 'and again until it says how it went');
  const done = await tells(pc('Torre', { results: [{ job: reply.jobs[0]!.id, ok: true }] }));
  assert.deepEqual(done.reply.jobs, []);
  wait(1);
  assert.equal((await tells(pc('Torre'))).asked, 0);
});

test('what finishes on a computer is told at once', async () => {
  const task = { id: 'a1', agent: 'codex' as const, goal: 'Arregla los tests', project: 'notas', status: 'running' as const, runAt: null };
  await tells(pc('Torre', { tasks: [task] }));
  wait(1);
  assert.equal((await tells(pc('Torre', { tasks: [task] }))).asked, 0);
  wait(1);
  assert.ok((await tells(pc('Torre', { tasks: [{ ...task, status: 'done' }] }))).asked > 0);
});

test('a timer rings on time on the computer', async () => {
  await tells(pc('Torre'));
  const context = await ctx();
  await startTimer(context.docs, 10, 'té', context.now);
  wait(1);
  await tells(pc('Torre'));
  wait(8.5);
  const near = await tells(pc('Torre'));
  assert.deepEqual([near.asked, near.reply.next], [0, 30], 'it is told to come back right then');
  wait(0.5);
  await tells(pc('Torre'));
  const { reply } = await tells(pc('Torre'));
  assert.match(JSON.stringify(reply.jobs), /té/);
});

test('one computer sees what another has changed', async () => {
  await tells(pc('Torre'));
  await tells(pc('Portatil'));
  wait(1);
  await tells(pc('Portatil', { share: 'ABC-123' }));
  wait(1);
  assert.deepEqual((await tells(pc('Torre'))).reply.peers, [{ name: 'Portatil', share: 'ABC-123' }]);
});

test('the clock of the platform only wakes the database when something is due', async () => {
  const go = async () => {
    const before = w.calls.length;
    assert.equal((await avisos(new Request('https://helen.example/api/avisos', { method: 'POST' }), undefined)).status, 200);
    return w.calls.length - before;
  };
  assert.ok((await go()) > 0);
  wait(15);
  assert.equal(await go(), 0);
  w.add('Llamar al banco', { dueDate: new Date(Date.now() + 5 * MINUTE).toISOString() });
  wait(15);
  assert.equal(await go(), 0, 'she has not seen it yet');
  wait(15);
  assert.ok((await go()) > 0);
  assert.match(JSON.stringify(w.doc('nudges').told), /due-t1/, 'and it is still in time');
});

/** What Muse, Telegram or his own session see in her own database. */
const hers = async () => {
  const store = ownStore();
  await store.load();
  return createContext(store);
};

test('with her own database, what heats goes off although Recordatorios is down and no computer is on', async () => {
  w.ownDb();
  w.down = true;
  delete process.env.RECORDATORIOS_PASSWORD;
  Object.assign(process.env, { HELEN_HOME_ASSISTANT_URL: 'http://casa.local:8123', HELEN_HOME_ASSISTANT_TOKEN: 'token-de-prueba' });
  const real = haTransport.fetch;
  let state = 'off';
  haTransport.fetch = async (url) => {
    const path = new URL(url).pathname;
    if (path.includes('/turn_')) state = path.endsWith('on') ? 'on' : 'off';
    const entity = { entity_id: 'switch.estufa', state, attributes: { friendly_name: 'Estufa' } };
    return Response.json(path.startsWith('/api/services') ? [entity] : entity);
  };
  const clock = async () => {
    const before = w.calls.length;
    assert.equal((await avisos(new Request('https://helen.example/api/avisos', { method: 'POST' }), undefined)).status, 200);
    return w.calls.length - before;
  };
  try {
    assert.ok((await clock()) > 0);
    wait(15);
    assert.equal(await clock(), 0, 'with nothing due her database is left alone too');
    await runHome(await hers(), 'Muse', { entityId: 'switch.estufa', action: 'turn_on', minutes: 20 });
    wait(15);
    await clock();
    assert.equal(state, 'on', 'it is not its time yet');
    wait(15);
    await clock();
    assert.equal(state, 'off');
  } finally {
    haTransport.fetch = real;
  }
});

test('a computer that came in without Recordatorios: she is left alone when there is nothing new, it shows as on and gets what is asked for', async () => {
  w.ownDb();
  w.down = true;
  const mine = ownerToken(EMAIL);
  await tells(pc('Torre'), mine);
  for (let minute = 1; minute < 10; minute += 1) {
    wait(1);
    assert.equal((await tells(pc('Torre'), mine)).asked, 0, `minute ${minute}`);
  }
  assert.equal((await hers()).pc.state()[0]!.online, true);
  await (await hers()).pc.enqueue({ kind: 'do', action: 'notify', arg: 'hola' }, { device: 'torre' });
  wait(1);
  assert.deepEqual((await tells(pc('Torre'), mine)).reply.jobs.map(({ kind }) => kind), ['do']);
  wait(4);
  assert.equal((await hers()).pc.state()[0]!.online, false, 'silent: off');
});

test('one that came in with Recordatorios works on the same documents as everybody else', async () => {
  w.ownDb();
  await tells(pc('Torre'));
  await (await hers()).pc.enqueue({ kind: 'do', action: 'notify', arg: 'hola' }, { device: 'torre' });
  wait(1);
  assert.deepEqual((await tells(pc('Torre'))).reply.jobs.map(({ kind }) => kind), ['do']);
  assert.equal(w.doc('pc'), undefined, 'nothing of hers is written in his app');
});

test('in a conversation the database is not read again for each message, unless something has changed', async () => {
  const open = async (bearer = token()) => {
    const before = w.calls.length;
    const store = new RemoteStore(bearer);
    await store.load(45_000);
    return { store, asked: w.calls.length - before };
  };
  const first = await open();
  assert.equal(first.asked, 1);
  assert.equal((await open()).asked, 0);
  await createContext(first.store).tasks.add([{ title: 'Pan' }]);
  const second = await open();
  assert.deepEqual([second.asked, createContext(second.store).tasks.all().length], [0, 1], 'what she has just written is there');

  kept.clear();
  assert.equal((await open()).asked, 1, 'another server has written: who knows what');
  wait(1);
  assert.equal((await open()).asked, 1, 'and it does not last');
  const invented = `${token().split('.').slice(0, 2).join('.')}.otra-firma`;
  await assert.rejects(open(invented), /sesión ha caducado/);
});

test('an invented session gets nothing out of the cache', async () => {
  await tells(pc('Torre'));
  wait(1);
  const invented = `${token().split('.').slice(0, 2).join('.')}.otra-firma`;
  assert.equal((await tells(pc('Torre'), invented)).asked, -1);
});
