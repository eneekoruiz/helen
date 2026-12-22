import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { HelenMood } from '../../src/components/helen/Helen3D.tsx';
import { lightsAt } from '../../src/components/helen/light.ts';
import { Performer, type Cue, type Pose } from '../../src/components/helen/performer.ts';
import { faceAt, lens, parseMesh, stand, unpackIndices } from '../../src/components/helen/stage.ts';

const file = readFileSync(new URL('../../public/helen/helen.mesh', import.meta.url));
const mesh = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const REST: Cue = { mood: 'idle', level: 0, viseme: undefined, target: null, calm: false };

/** Plays a scene at sixty frames a second and returns where she ends. */
function play(performer: Performer, seconds: number, cue: Partial<Cue>): Pose {
  let pose = performer.step(1 / 60, { ...REST, ...cue });
  for (let i = 1; i < seconds * 60; i += 1) pose = performer.step(1 / 60, { ...REST, ...cue });
  return pose;
}
const numbers = (pose: Pose) => Object.values(pose).flat() as number[];

test('the published mesh is small, complete and every triangle points to a vertex that exists', () => {
  assert.ok(file.length < 500 * 1024, `${file.length} bytes`);
  const { header, body } = parseMesh(mesh);
  assert.deepEqual(header.parts.map((part) => part.name).sort(), ['body', 'bun', 'collar', 'hair', 'head', 'neck', 'pencil', 'studs']);
  for (const part of header.parts) assert.equal(unpackIndices(body, part.indexOffset, part.indices, part.vertices).length, part.indices);
});

test('a download cut short or a page of error is not taken for a mesh', () => {
  assert.throws(() => parseMesh(mesh.slice(0, 40_000)), /Truncated/);
  assert.throws(() => parseMesh(new TextEncoder().encode('<!doctype html>').buffer as ArrayBuffer), /Not a Helen mesh/);
  assert.throws(() => parseMesh(new ArrayBuffer(3)), /Not a Helen mesh/);
});

test('there is light at any hour and midnight does not jump', () => {
  for (let hour = -5; hour < 30; hour += 0.25) assert.ok(Object.values(lightsAt(hour)).flat().every(Number.isFinite), String(hour));
  assert.deepEqual(lightsAt(24), lightsAt(0));
  assert.deepEqual(lightsAt(Number.NaN), lightsAt(11));
});

test('no mood, voice or finger makes the pose break', () => {
  const performer = new Performer();
  for (const mood of ['idle', 'listening', 'thinking', 'speaking', 'happy', 'concerned', 'sleeping'] as HelenMood[]) {
    assert.ok(numbers(play(performer, 3, { mood, level: Number.NaN, viseme: 'a', target: [40, -40] })).every(Number.isFinite), mood);
  }
  assert.ok(
    numbers(performer.step(900, REST)).every((n) => Number.isFinite(n) && Math.abs(n) < 3),
    'after a long sleep of the tab',
  );
});

test('the mouth follows the voice and shuts when she stops', () => {
  const performer = new Performer(() => 0.4);
  assert.ok(play(performer, 0.5, { mood: 'speaking', viseme: 'a', level: 0.8 }).mouthDown > 0.08);
  assert.ok(play(performer, 0.3, { mood: 'speaking', viseme: 'm', level: 0.8 }).mouthDown < 0.01);
  assert.ok(play(performer, 0.5, { mood: 'speaking', level: 0.8 }).mouthDown > 0.05, 'without visemes the volume is enough');
  assert.ok(play(performer, 0.6, { mood: 'idle' }).mouthDown < 0.005);
});

test('each mood reads at a glance', () => {
  const pose = (mood: HelenMood) => play(new Performer(() => 0.4), 1.5, { mood });
  assert.ok(Math.abs(pose('listening').roll) > 0.08, 'tilts her head');
  assert.ok(pose('thinking').lookY > 0.6, 'looks up');
  assert.ok(pose('sleeping').lidLeft > 0.98, 'eyes shut');
  assert.ok(pose('happy').smile > pose('idle').smile && pose('idle').smile > pose('concerned').smile);
});

test('she looks at the finger, and only the expression changes with reduced motion', () => {
  const performer = new Performer(() => 0.4),
    right = play(performer, 1, { target: [1.5, 1] });
  assert.ok(right.yaw > 0.1 && right.pitch < 0);
  assert.ok(play(performer, 1, { target: [-1.5, -1] }).yaw < -0.1);
  const calm = new Performer(),
    still: Cue = { ...REST, mood: 'thinking', calm: true };
  const first = numbers(calm.step(0.016, still)),
    later = numbers(calm.step(0.016, still)),
    pose = calm.step(0.016, still);
  assert.ok(
    first.every((n, i) => Math.abs(n - later[i]!) < 1e-6),
    'one step is enough and then she keeps still',
  );
  for (const move of ['yaw', 'pitch', 'roll', 'breath', 'lift', 'sway'] as const) assert.equal(Math.abs(pose[move]), 0, move);
  assert.ok(pose.lookY > 0.6);
});

test('the face is found in wide and in tall boxes', () => {
  assert.deepEqual(faceAt(390, 300).x, 195);
  for (const [width, height] of [
    [390, 300],
    [700, 900],
    [390, 844],
  ] as const)
    assert.ok(faceAt(width, height).y > height * 0.2 && faceAt(width, height).y < height * 0.6);
});

test('on a phone the pencil never goes under the corner buttons and the whole head stays in the upper 80%', () => {
  const width = 393,
    height = 375,
    buttons = [34, width - 34]; // 44 px wide, 12 px from the edges
  const { center, axis, half } = parseMesh(mesh).header.pencil;
  const at = (matrix: Float32Array, [x, y, z]: number[]) =>
    [0, 1, 2, 3].map((row) => matrix[row]! * x! + matrix[4 + row]! * y! + matrix[8 + row]! * z! + matrix[12 + row]!);
  const camera = lens(width, height);
  const pixel = (group: Float32Array, point: number[]) => {
    const [x, y, , w] = at(camera, at(group, point)) as [number, number, number, number];
    return [((x / w + 1) / 2) * width, ((1 - y / w) / 2) * height] as const;
  };
  for (const mood of ['idle', 'listening', 'thinking', 'speaking', 'happy', 'concerned', 'sleeping'] as HelenMood[]) {
    for (const finger of [false, true]) {
      const performer = new Performer(() => 0.4);
      for (let i = 0; i < 600; i += 1) {
        const t = i / 60;
        const target = finger ? ([Math.sin(t * 1.7) * 2.5, Math.cos(t * 1.1) * 2] as const) : null;
        const pose = performer.step(1 / 60, { mood, level: 0.5 + 0.5 * Math.sin(t * 8), viseme: 'a', target, calm: false });
        const { head, top } = stand(pose);
        for (const end of [half, -half]) {
          const [x, y] = pixel(
            top,
            center.map((c, k) => c + axis[k]! * end),
          );
          assert.ok(x > 4 && x < width - 4 && y > 4, `${mood}: the pencil is cut at ${x}, ${y}`);
          for (const button of buttons)
            assert.ok(Math.hypot(x - button, y - 34) > 22 + 12, `${mood}: the pencil touches a button at ${x}, ${y}`);
        }
        assert.ok(pixel(head, [0, -0.9 - pose.jaw, 0.45])[1] < height * 0.8, `${mood}: the chin is too low`);
      }
    }
  }
});
