import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { ChatEvent } from '../src/lib/contract.ts';
import type { Failure } from '../src/lib/failures.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { talk } from '../src/server/chat.ts';
import { detectFailure, shouldRecord } from '../src/server/failureDetection.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { all, call, NOW, say, token, World, type Reply } from './fakes.ts';

async function talks(world: World, minutes: number, said: string, ...replies: Reply[]): Promise<string> {
  const store = new RemoteStore(token());
  await store.load();
  const jobs: Array<() => Promise<void>> = [];
  world.replies = replies;
  const events = await all<ChatEvent>(
    talk({ request: { text: said }, store, channel: 'web', timeZone: 'Europe/Madrid', now: new Date(NOW.getTime() + minutes * 60_000), later: (job) => void jobs.push(job) }),
  );
  for (const job of jobs) await job();
  return events.map((event) => (event.type === 'text' ? event.delta : '')).join('');
}
const list = (world: World): Failure[] => world.doc('failures')?.list ?? [];
const jot = (titulo: string) => [call('apuntar', { cosas: [{ titulo }] })];

test('detector: explicit order, implicit correction, normal, ambiguous, joke and his own error', () => {
  const ctx = { hasPreviousAnswer: true, minutesSincePrevious: 1 };
  assert.equal(detectFailure('apúntalo, que no lo has hecho bien', ctx).kind, 'explicit');
  assert.ok(shouldRecord(detectFailure('apúntalo, que no lo has hecho bien', ctx)));
  assert.equal(detectFailure('no, no lo estás haciendo bien', ctx).kind, 'implicit');
  assert.equal(detectFailure('no, eso es una cita', ctx).kind, 'implicit');
  assert.equal(detectFailure('vale, y mañana qué tengo', ctx).kind, 'none');
  assert.equal(detectFailure('no', { ...ctx, previousAskedQuestion: true }).kind, 'ambiguous');
  assert.equal(shouldRecord(detectFailure('no', { ...ctx, previousAskedQuestion: true })), false);
  assert.equal(detectFailure('no, era broma jaja', ctx).kind, 'none');
  assert.equal(detectFailure('perdón, me he equivocado yo, era el jueves', ctx).kind, 'none');
  assert.equal(detectFailure('no sé, igual', ctx).kind, 'ambiguous');
});

test('detector: what he says every day is not a failure of hers, and what puts her right is', () => {
  const ctx = { hasPreviousAnswer: true, minutesSincePrevious: 1, redid: true };
  const everyDay = [
    'No, hoy no voy al gimnasio', 'no, gracias', 'no la compres todavía', 'no, mejor el jueves', 'no puedo a esa hora', 'no, déjalo', 'no hace falta', 'no, a las cinco no puedo',
    'apunta que ha fallado la caldera', 'apunta: revisar el fallo de la caldera', 'así no me lío', '¿te he dicho que mañana tengo examen?', 'como te dije ayer, tengo examen',
    'no, los deberes ya los he hecho', 'no el lunes no, que tengo médico', 'no me lo creo', 'no te preocupes', 'no era tan difícil',
  ];
  assert.deepEqual(everyDay.filter((said) => shouldRecord(detectFailure(said, ctx))), []);
  // She did nothing again after them: they were not about what she had done.
  const still = { ...ctx, redid: false };
  assert.deepEqual(['no, con eso me vale', 'no la conozco', 'no, para nada', 'no, de momento nada', 'no es para tanto'].filter((said) => shouldRecord(detectFailure(said, still))), []);
  const wrong = [
    'no, eso es una cita', 'no, he dicho el jueves', 'no, el viernes', 'no, a las cinco', 'no, para Jon', 'no era eso', 'así no', 'eso no, lo otro', 'te has equivocado', 'no me has entendido',
    'pero si te he dicho mañana', 'no, me refiero a la de casa', 'eso está mal', 'no, en la lista de casa', 'no, eso era para el lunes', 'apunta que has fallado', 'apúntalo como fallo', 'apunta el fallo',
  ];
  assert.deepEqual(wrong.filter((said) => !shouldRecord(detectFailure(said, ctx))), []);
});

test('implicit correction records her failure without any button, and deduplicates', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame quedar con jon el viernes', jot('Quedar con Jon'), say('Hecho.'));
  await talks(world, 1, 'no, no lo estás haciendo bien, eso es una cita', [call('crear_evento', { titulo: 'Jon', cuando: 'el viernes' })], say('Tienes razón, perdona.'));
  assert.equal(list(world).length, 1);
  assert.equal(list(world)[0]!.kind, 'corregido');
  // Saying it again about the same thing counts once more, it does not duplicate the record.
  await talks(world, 2, 'apúntalo, que no lo has hecho bien');
  assert.equal(list(world).length, 1);
  assert.ok(list(world)[0]!.count >= 2);
});

test('explicit order conversationally records it, no model needed', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame regar', jot('Regar'), say('Hecho.'));
  assert.match(await talks(world, 1, 'apúntalo, que no lo has hecho bien', say('Entendí otra cosa.')), /Apuntado como F-1/);
  assert.equal(list(world)[0]!.kind, 'dicho');
});

test('normal conversation, a joke and his own error record nothing', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame regar', jot('Regar'), say('Hecho.'));
  await talks(world, 1, 'vale, gracias', say('De nada.'));
  await talks(world, 2, 'no, era broma jaja', say('Vale.'));
  await talks(world, 3, 'perdón, me he equivocado yo, era el jueves', say('Sin problema.'));
  assert.equal(list(world).length, 0);
});

test('no per-message failure button in the conversation; manual entry lives in Control', () => {
  const conversation = readFileSync(new URL('../src/components/Conversation.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(conversation, /Ha fallado/);
  const panel = readFileSync(new URL('../src/components/control/Failures.tsx', import.meta.url), 'utf8');
  assert.match(panel, /Apuntar un fallo a mano/);
});

test('failures API lists and registers, deduplicated', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame regar', jot('Regar'), say('Hecho.'));
  const auth = { authorization: `Bearer ${token()}`, 'content-type': 'application/json' };
  const post = () =>
    agentV2Routes.createFailure(new Request('https://helen.example/api/agent/v2/failures', { method: 'POST', headers: auth, body: JSON.stringify({ note: 'quería una cita' }) }), undefined);
  const first = (await (await post()).json()) as any;
  const second = (await (await post()).json()) as any;
  assert.equal(first.failure.code, 'F-1');
  assert.equal(second.failure.code, 'F-1');
  assert.equal(second.failure.count, 2);
  const listed = (await (await agentV2Routes.listFailures(new Request('https://helen.example/api/agent/v2/failures?open=1', { headers: auth }), undefined)).json()) as any;
  assert.equal(listed.failures.length, 1);
});
