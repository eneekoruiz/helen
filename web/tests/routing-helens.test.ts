import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideRoute, PROXIMAMENTE } from '../src/lib/routing.ts';

test('paid connectors are Próximamente and route to Muse, never offered locally', () => {
  assert.equal(decideRoute({ status: 'proximamente_pago' }).route, 'claude');
  assert.equal(decideRoute({ status: 'proximamente_pago', claudeAvailable: false }).route, 'proximamente');
  assert.ok(PROXIMAMENTE.length >= 3 && PROXIMAMENTE.every((one) => /pago|Premium|account linking/.test(one.why)));
});

test('free fallback: Muse when comfortable, local when Muse is down or low on quota', () => {
  assert.equal(decideRoute({ status: 'respaldo_gratuito' }).route, 'claude');
  assert.equal(decideRoute({ status: 'respaldo_gratuito', claudeQuotaLow: true }).route, 'local');
  assert.equal(decideRoute({ status: 'respaldo_gratuito', claudeAvailable: false }).route, 'local');
  assert.equal(decideRoute({ status: 'respaldo_gratuito', claudeAvailable: false, localAvailable: false }).route, 'eneko');
});

test('delegated and local capabilities route honestly', () => {
  assert.equal(decideRoute({ status: 'delega_claude' }).route, 'claude');
  assert.equal(decideRoute({ status: 'delega_claude', claudeAvailable: false }).route, 'eneko');
  assert.equal(decideRoute({ status: 'de_verdad' }).route, 'local');
  assert.equal(decideRoute({ status: 'de_verdad', localAvailable: false }).route, 'eneko');
});

test('no quick buttons under each message: why/failure are asked or deduced', () => {
  const conversation = readFileSync(new URL('../src/components/Conversation.tsx', import.meta.url), 'utf8');
  assert.ok(!conversation.includes('¿Por qué me dices esto?'));
  assert.ok(!conversation.includes('Ha sido un fallo'));
});
