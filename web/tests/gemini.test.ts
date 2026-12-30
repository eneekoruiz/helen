import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ask, MODELS, patience, wakeModels } from '../src/server/gemini.ts';
import { say, World } from './fakes.ts';

const [FIRST, SECOND, THIRD, BIG, , OPEN] = MODELS;
const usual = patience.hurry;
beforeEach(() => void (patience.hurry = 40));
afterEach(() => void (patience.hurry = usual));

const prompt = { system: 'Eres Helen.', contents: [{ role: 'user' as const, parts: [{ text: 'hola' }] }] };
const models = (world: World) => world.asked.map(({ model }) => model);

test('when a model takes too long another one answers, and the slow one is spared for a while', async () => {
  const world = new World();
  world.thinks = { [FIRST]: 10_000 };
  world.replies = [say('Hola.'), say('Otra vez.')];
  const before = Date.now();
  assert.equal((await ask(prompt)).text, 'Hola.');
  assert.ok(Date.now() - before < 8_000, 'he does not wait for the slow one');
  assert.equal((await ask(prompt)).text, 'Otra vez.');
  assert.deepEqual(models(world), [SECOND, SECOND], 'one at a time: the slow one is stopped before it even answers, and spared next time');
});

test('a slow one still counts when the others fail', async () => {
  const world = new World();
  world.thinks = { [FIRST]: 600 };
  world.replies = [...MODELS.slice(1).map(() => ({ status: 503 })), say('Al final yo.')];
  assert.equal((await ask(prompt)).text, 'Al final yo.');
  assert.deepEqual([models(world).slice(0, 2), models(world).at(-1)], [[SECOND, THIRD], FIRST], 'the slow one is retried last');
});

test('with a quick answer nobody else is asked', async () => {
  const world = new World();
  world.replies = [say('Hola.')];
  await ask(prompt);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(models(world), [FIRST]);
});

test('something long goes to the big one first', async () => {
  const world = new World();
  world.replies = [say('Hola.')];
  await ask({ ...prompt, hard: true });
  assert.deepEqual(models(world), [BIG]);
});

const full = (quotaId: string, retryDelay: string) => ({ status: 429, details: [{ violations: [{ quotaId }] }, { retryDelay }] });

test('with too many things in a minute she waits a moment and goes on by herself', async () => {
  const world = new World();
  world.replies = [...MODELS.map(() => full('GenerateRequestsPerMinutePerProjectPerModel', '0.05s')), say('Ya está.')];
  assert.equal((await ask(prompt)).text, 'Ya está.');
  assert.equal(models(world).length, MODELS.length + 1);
});

test('a model with the allowance of the day spent is not asked again, and without any she says how to fix it', async () => {
  const world = new World();
  const spent = full('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '20s');
  world.replies = [spent, say('Hola.'), say('Otra.')];
  await ask(prompt);
  await ask(prompt);
  assert.deepEqual(models(world), [FIRST, SECOND, SECOND]);
  wakeModels();
  world.replies = MODELS.map(() => spent);
  await assert.rejects(ask(prompt), /cupo gratuito de Google por hoy.*facturación/);
});

test('the open model gets no thinking level, which it does not understand', async () => {
  const world = new World();
  world.replies = [...MODELS.slice(0, -1).map(() => ({ status: 503 })), say('Aquí sigo.')];
  assert.equal((await ask(prompt)).text, 'Aquí sigo.');
  assert.equal(models(world).at(-1), OPEN);
  assert.equal(world.asked.at(-1)!.body.generationConfig.thinkingConfig, undefined);
});
