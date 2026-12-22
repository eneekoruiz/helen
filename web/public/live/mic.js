/**
 * Microphone side of the live voice: resampling to what the model hears, in an AudioWorklet. Plain JavaScript in one
 * file because the worklet loads it as it is; the same `Resampler` is used to play her voice at the device's rate.
 */

/** Windowed-sinc resampler that keeps its place between blocks, so no click or aliasing where they join. */
export class Resampler {
  constructor(from, to) {
    this.step = from / to;
    // Below the lower of the two Nyquist limits, as a fraction of the input one.
    this.cutoff = Math.min(1, to / from) * 0.92;
    this.half = Math.ceil(10 / this.cutoff);
    this.rest = new Float32Array(this.half);
    this.position = this.half;
  }

  push(input) {
    const data = new Float32Array(this.rest.length + input.length);
    data.set(this.rest);
    data.set(input, this.rest.length);
    const { half, cutoff, step } = this;
    const output = [];
    let position = this.position;
    for (; position + half < data.length; position += step) {
      let sum = 0;
      let weight = 0;
      for (let n = Math.ceil(position - half); n <= position + half; n += 1) {
        const x = n - position;
        const angle = Math.PI * cutoff * x;
        const w = (angle === 0 ? 1 : Math.sin(angle) / angle) * (0.5 + 0.5 * Math.cos((Math.PI * x) / half));
        sum += w * data[n];
        weight += w;
      }
      output.push(sum / weight);
    }
    const drop = Math.max(0, Math.floor(position) - half);
    this.rest = data.slice(drop);
    this.position = position - drop;
    return Float32Array.from(output);
  }
}

/** Gathers 16 kHz samples into PCM16 blocks of 40 ms. */
export class Chunker {
  constructor(from, to = 16000, size = 640) {
    this.resampler = new Resampler(from, to);
    this.block = new Int16Array(size);
    this.filled = 0;
  }

  push(input) {
    const ready = [];
    for (const sample of this.resampler.push(input)) {
      this.block[this.filled++] = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
      if (this.filled === this.block.length) {
        ready.push(this.block.buffer.slice(0));
        this.filled = 0;
      }
    }
    return ready;
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor(
    'helen-mic',
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.chunker = new Chunker(sampleRate);
      }
      process(inputs) {
        const channel = inputs[0]?.[0];
        if (channel) for (const chunk of this.chunker.push(channel)) this.port.postMessage(chunk, [chunk]);
        return true;
      }
    },
  );
}
