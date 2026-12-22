import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { ask, patience } from '../src/server/gemini.ts';
import { say, World } from './fakes.ts';

const [FIRST, SECOND, BIG] = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-helium'];
const usual = patience.hurry;
beforeEach(() => void (patience.hurry = 40));
afterEach(() => void (patience.hurry = usual));

const prompt = { system: 'Eres Helen.', contents: [{ role: 'user' as const, parts: [{ text: 'hola' }] }] };
const models = (world: World) => world.asked.map(({ model }) => model);

test('when a model takes too long another one answers, and the slow one is spared for a while', async () => {
  const world = new World();
  world.thinks = { [FIRST]: 400 };
  world.replies = [say('Hola.'), say('Otra vez.')];
  const before = Date.now();
  assert.equal((await ask(prompt)).text, 'Hola.');
  assert.ok(Date.now() - before < 300, 'he does not wait for the slow one');
  assert.equal((await ask(prompt)).text, 'Otra vez.');
  assert.deepEqual(models(world).slice(0, 2), [SECOND, SECOND]);
});

test('a slow one still counts when the others fail', async () => {
  const world = new World();
  world.thinks = { [FIRST]: 200 };
  world.replies = [{ status: 503 }, { status: 503 }, { status: 503 }, say('Al final yo.')];
  assert.equal((await ask(prompt)).text, 'Al final yo.');
  assert.deepEqual([models(world).slice(0, 2), models(world).at(-1)], [[SECOND, BIG], FIRST]);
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
