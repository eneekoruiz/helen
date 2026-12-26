import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCheckpoint, heartbeat, inQuietNight, latestCheckpoint, nightRules, NO_BUNKER, restoreBrief, type BunkerCheckpoint } from '../src/lib/bunker.ts';

const cp = (id: string, at: string): BunkerCheckpoint => ({
  id, at, device: 'PC casa',
  lines: [{ who: 'eneko', text: 'sigue con esto', at }],
  sessions: [{ agent: 'claude', project: 'helen', goal: 'fusionar', state: 'working', device: 'PC casa' }],
  left: ['desplegar'],
});

test('búnker: conserva los últimos checkpoints y el brief permite retomar', () => {
  let doc = NO_BUNKER;
  for (let i = 0; i < 8; i++) doc = addCheckpoint(doc, cp(`c${i}`, `2026-12-26T1${i}:00:00Z`));
  assert.equal(doc.checkpoints.length, 5);
  assert.equal(latestCheckpoint(doc)?.id, 'c7');
  const brief = restoreBrief(latestCheckpoint(doc)!);
  assert.match(brief, /PC casa/);
  assert.match(brief, /desplegar/);
  assert.match(brief, /eneko: sigue con esto/);
});

test('heartbeat: online, dudoso y caído según el último informe', () => {
  const now = new Date('2026-12-26T15:00:00Z');
  assert.equal(heartbeat('2026-12-26T14:59:00Z', now), 'online');
  assert.equal(heartbeat('2026-12-26T14:50:00Z', now), 'stale');
  assert.equal(heartbeat('2026-12-26T14:00:00Z', now), 'offline');
  assert.equal(heartbeat(null, now), 'offline');
});

test('modo silencioso nocturno: sin sonido ni pantalla y CPU con tope', () => {
  const night = new Date('2026-12-26T23:30:00Z'); // 00:30 en Madrid
  const day = new Date('2026-12-26T11:00:00Z'); // 12:00 en Madrid
  assert.equal(inQuietNight(night), true);
  assert.equal(inQuietNight(day), false);
  const rules = nightRules(night);
  assert.deepEqual([rules.sound, rules.screen, rules.heavyJobs], [false, false, false]);
  assert.equal(rules.cpuCap, 25);
  assert.equal(nightRules(day).cpuCap, 100);
});

import { addClip, clipHasSecret, liveClips, mergeConversation, perfRules } from '../src/lib/bunker.ts';

test('rendimiento según presencia: fuera pleno, en casa equilibrado, de noche silencioso, manual manda', () => {
  const day = new Date('2026-12-26T11:00:00Z');
  const night = new Date('2026-12-26T23:30:00Z');
  assert.equal(perfRules(day, 'fuera').mode, 'pleno');
  assert.equal(perfRules(night, 'fuera').cpuCap, 100);
  assert.equal(perfRules(day, 'casa').mode, 'equilibrado');
  assert.equal(perfRules(day, 'casa').cpuCap, 70);
  assert.equal(perfRules(night, 'casa').mode, 'silencioso');
  assert.equal(perfRules(night, 'desconocida').mode, 'silencioso');
  assert.equal(perfRules(night, 'casa', 'pleno').mode, 'pleno');
});

test('portapapeles compartido: caduca y rechaza secretos', () => {
  const at = '2026-12-26T15:00:00Z';
  const items = addClip([], { id: '1', text: 'hola desde el PC', from: 'PC casa', at });
  assert.equal(liveClips(items, new Date('2026-12-26T15:10:00Z')).length, 1);
  assert.equal(liveClips(items, new Date('2026-12-26T16:00:00Z')).length, 0);
  assert.equal(clipHasSecret('password: hunter2'), true);
  assert.throws(() => addClip([], { id: '2', text: 'token=abc123456789', from: 'PC', at }));
});

test('relevo sin pérdida: fusionar dos dispositivos no se come mensajes', () => {
  const a = [{ id: '1', who: 'eneko' as const, text: 'uno', at: '2026-12-26T15:00:00Z' }, { id: '3', who: 'helen' as const, text: 'tres', at: '2026-12-26T15:02:00Z' }];
  const b = [{ id: '2', who: 'eneko' as const, text: 'dos', at: '2026-12-26T15:01:00Z' }, { id: '3', who: 'helen' as const, text: 'tres', at: '2026-12-26T15:02:00Z' }];
  assert.deepEqual(mergeConversation(a, b).map((l) => l.id), ['1', '2', '3']);
});
