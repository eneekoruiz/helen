/** Microphone in, her voice out. Everything that needs the browser's audio is here. */
import { Resampler } from '../../../public/live/mic.js';
import type { Viseme } from '../speech';

export interface LiveAudio {
  /** Asks for the microphone and gives it in PCM16 16 kHz blocks. */
  start(onChunk: (pcm: ArrayBuffer) => void): Promise<void>;
  /** PCM16 little-endian 24 kHz, as it comes from the model. */
  play(pcm: Uint8Array): void;
  /** Shuts her up at once. */
  flush(): void;
  playing(): boolean;
  /** What is sounding right now. */
  meter(): { level: number; viseme: Viseme };
  close(): void;
}

export function toFloats(pcm: Uint8Array): Float32Array {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = new Float32Array(pcm.byteLength >> 1);
  for (let i = 0; i < out.length; i += 1) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

type QueueContext = Pick<AudioContext, 'currentTime' | 'sampleRate' | 'createBuffer' | 'createBufferSource'>;

/** Plays blocks one right after the other, with a little head start so that an uneven network is not heard. */
export class PlayQueue {
  private readonly sources = new Set<AudioBufferSourceNode>();
  private next = 0;
  private resampler: Resampler;
  private readonly context: QueueContext;
  private readonly output: AudioNode;

  constructor(context: QueueContext, output: AudioNode) {
    this.context = context;
    this.output = output;
    this.resampler = new Resampler(24000, context.sampleRate);
  }

  push(samples: Float32Array): void {
    const data = this.resampler.push(samples);
    if (!data.length) return;
    const buffer = this.context.createBuffer(1, data.length, this.context.sampleRate);
    buffer.getChannelData(0).set(data);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output);
    source.onended = () => this.sources.delete(source);
    // Ran dry (or first block): leave room for the next ones to arrive.
    if (this.next < this.context.currentTime) this.next = this.context.currentTime + 0.08;
    source.start(this.next);
    this.next += data.length / this.context.sampleRate;
    this.sources.add(source);
  }

  clear(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
    }
    this.sources.clear();
    this.next = 0;
    this.resampler = new Resampler(24000, this.context.sampleRate);
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }
}

/** A rough mouth from where the energy of the voice is: low for "u" and "m", high for "e" and "i". */
export function visemeFrom(decibels: Float32Array, binHz: number, level: number): Viseme {
  if (level < 0.04) return 'sil';
  const band = (from: number, to: number) => {
    let sum = 0;
    const first = Math.round(from / binHz);
    const last = Math.max(first + 1, Math.round(to / binHz));
    for (let i = first; i < last && i < decibels.length; i += 1) sum += 10 ** (decibels[i]! / 10);
    return sum;
  };
  const shapes: Array<[Viseme, number]> = [
    ['o', band(400, 650)],
    ['a', band(650, 1200)],
    ['e', band(1200, 2100) * 3],
    ['i', band(2100, 3500) * 5],
  ];
  const [viseme, energy] = shapes.reduce((best, item) => (item[1] > best[1] ? item : best));
  if (band(80, 400) > energy * 6) return level < 0.2 ? 'm' : 'u';
  return viseme;
}

/**
 * Has to be called inside the tap that starts the conversation: iPhone only gives sound to a context born there.
 * One context for both directions, so the echo canceller of the system hears what it has to remove.
 */
export function browserAudio(): LiveAudio {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'play-and-record';
  const context = new AudioContext();
  void context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.4;
  analyser.connect(context.destination);
  const queue = new PlayQueue(context, analyser);
  const wave = new Float32Array(analyser.fftSize);
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  let stream: MediaStream | null = null;
  let closed = false;

  return {
    async start(onChunk) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (closed) return stream.getTracks().forEach((track) => track.stop());
      await context.audioWorklet.addModule('/live/mic.js');
      const node = new AudioWorkletNode(context, 'helen-mic', { numberOfOutputs: 1 });
      node.port.onmessage = ({ data }) => !closed && onChunk(data as ArrayBuffer);
      context.createMediaStreamSource(stream).connect(node);
      // Its output is silence; connected so that every browser keeps it running.
      node.connect(context.destination);
      await context.resume();
    },
    play: (pcm) => !closed && queue.push(toFloats(pcm)),
    flush: () => queue.clear(),
    playing: () => queue.playing,
    meter() {
      if (!queue.playing) return { level: 0, viseme: 'sil' };
      analyser.getFloatTimeDomainData(wave);
      let sum = 0;
      for (const sample of wave) sum += sample * sample;
      const level = Math.min(1, Math.sqrt(sum / wave.length) * 4);
      analyser.getFloatFrequencyData(spectrum);
      return { level, viseme: visemeFrom(spectrum, context.sampleRate / analyser.fftSize, level) };
    },
    close() {
      if (closed) return;
      closed = true;
      queue.clear();
      stream?.getTracks().forEach((track) => track.stop());
      void context.close();
      if (session) session.type = 'auto';
    },
  };
}
