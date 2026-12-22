import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chunker, Resampler } from '../../public/live/mic.js';
import { PlayQueue, toFloats, visemeFrom } from '../../src/lib/live/audio.ts';

const sine = (hz: number, rate: number, seconds = 0.5) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate) * 0.5);
const rms = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);

test('resamples without changing what matters, and filters what 16 kHz cannot hold', () => {
  for (const from of [44100, 48000]) {
    const out = new Resampler(from, 16000).push(sine(440, from));
    assert.ok(Math.abs(out.length - 8000) < 40, `${from}: ${out.length}`);
    assert.ok(Math.abs(rms(out.subarray(100)) - 0.354) < 0.01);
    // It would come back as a false 4 kHz tone.
    assert.ok(rms(new Resampler(from, 16000).push(sine(12000, from)).subarray(100)) < 0.02);
  }
  assert.ok(Math.abs(new Resampler(24000, 48000).push(sine(440, 24000)).length - 24000) < 50);
});

test('block by block gives the same as all at once', () => {
  const input = sine(700, 44100);
  const whole = new Resampler(44100, 16000).push(input);
  const pieces = new Resampler(44100, 16000);
  const joined: number[] = [];
  for (let at = 0; at < input.length; at += 128) joined.push(...pieces.push(input.subarray(at, at + 128)));
  assert.equal(joined.length, whole.length);
  assert.ok(joined.every((x, i) => Math.abs(x - whole[i]!) < 1e-5));
});

test('the microphone comes out in PCM16 blocks of 40 ms', () => {
  const chunks = new Chunker(48000).push(sine(440, 48000, 1));
  assert.equal(chunks.length, 24);
  assert.ok(chunks.every((chunk) => chunk.byteLength === 1280));
  assert.deepEqual([...toFloats(new Uint8Array([0, 0x40, 0, 0xc0]))], [0.5, -0.5]);
});

test('blocks play one after another and stop at once', () => {
  const started: number[] = [];
  let stopped = 0;
  const context = {
    currentTime: 1,
    sampleRate: 48000,
    createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({ connect() {}, start: (at: number) => started.push(at), stop: () => (stopped += 1), onended: null as null | (() => void) }),
  };
  const queue = new PlayQueue(context as never, {} as never);
  for (let i = 0; i < 3; i += 1) queue.push(new Float32Array(2400));
  assert.equal(started[0], 1.08);
  // The first block is a few samples short while the filter fills; the rest are exactly 100 ms apart.
  assert.ok(Math.abs(started[2]! - started[1]! - 0.1) < 1e-9, String(started));
  assert.ok(queue.playing);
  queue.clear();
  assert.equal(stopped, 3);
  assert.equal(queue.playing, false);
  context.currentTime = 5;
  queue.push(new Float32Array(2400));
  assert.equal(started.at(-1), 5.08);
});

test('the mouth follows where the sound is', () => {
  const binHz = 48000 / 1024;
  const at = (hz: number) => Float32Array.from({ length: 512 }, (_, i) => (Math.abs(i * binHz - hz) < 100 ? -20 : -100));
  assert.equal(visemeFrom(at(900), binHz, 0.5), 'a');
  assert.equal(visemeFrom(at(500), binHz, 0.5), 'o');
  assert.equal(visemeFrom(at(2600), binHz, 0.5), 'i');
  assert.equal(visemeFrom(at(200), binHz, 0.5), 'u');
  assert.equal(visemeFrom(at(200), binHz, 0.1), 'm');
  assert.equal(visemeFrom(at(900), binHz, 0.01), 'sil');
});
