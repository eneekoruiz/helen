/**
 * A spoken conversation with Helen in real time, over the Gemini Live API.
 *
 * The browser talks to the model with a single-use token from `/api/live`; the tools run in `/api/live/tool` and what
 * was said is kept through `/api/live/turns`. No dependencies: make one per conversation and call `start()` from a tap.
 */
import type { Card, LiveTicket, LiveToolReply, Proposal, Turn } from '../contract';
import type { Viseme } from '../speech';
import { browserAudio, type LiveAudio } from './audio.ts';

export type LiveState = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'closed';

export interface LiveEvents {
  state: LiveState;
  /** What he is saying, growing as it is understood. */
  heard: string;
  /** What she is saying, the same way. */
  said: string;
  card: Card;
  /** Waits for his yes: show the buttons and call `confirm`. */
  ask: Proposal;
  /** That question has its answer, by voice or by button: take its buttons away. The id of the `ask`. */
  answered: string;
  /** One side of an exchange is complete. */
  turn: Turn;
  /** Demo mode: the data to keep and send back. */
  demo: unknown;
  error: { message: string; code?: string };
}

export interface LiveOptions {
  timeZone: string;
  demo?: unknown;
  /** How long without anybody talking closes it. */
  silenceMs?: number;
  /** She says this and leaves: no microphone, and nothing is kept. To hear how she sounds. */
  only?: string;
  /** Replaced in tests. */
  audio?: () => LiveAudio;
  fetch?: typeof fetch;
  socket?: (url: string) => WebSocket;
}

interface Call {
  id?: string;
  name: string;
  args?: unknown;
}

interface ServerMessage {
  setupComplete?: object;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
  toolCall?: { functionCalls?: Call[] };
  toolCallCancellation?: { ids?: string[] };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  goAway?: { timeLeft?: string };
}

const ANSWER = 'responder_pregunta';
/** Three seconds of microphone, kept while a cut connection comes back. */
const HELD = 75;

const toBase64 = (buffer: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const loudness = (chunk: ArrayBuffer): number => {
  const samples = new Int16Array(chunk);
  return Math.min(1, (Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, samples.length)) / 32768) * 9);
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Failure extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export class LiveSession {
  /** 0..1, loudness of her voice as it sounds. */
  readonly level = { current: 0 };
  readonly viseme: { current: Viseme } = { current: 'sil' };
  /** 0..1, loudness of the microphone. */
  readonly hearing = { current: 0 };
  state: LiveState = 'closed';

  private readonly options: LiveOptions;
  private readonly listeners: { [K in keyof LiveEvents]?: Set<(value: LiveEvents[K]) => void> } = {};
  private audio: LiveAudio | null = null;
  private socket: WebSocket | null = null;
  private ready = false;
  private alive = false;
  private connecting = false;
  private connectedAt = 0;
  private failures = 0;
  private handle: string | undefined;
  private ticket: string | undefined;
  private demo: unknown;
  private held: ArrayBuffer[] = [];
  private heard = '';
  private said = '';
  /** Server calls go one after another: the demo data travels in them and the order of the turns matters. */
  private work: Promise<unknown> = Promise.resolve();
  private busy = 0;
  private cancelled = new Set<string>();
  /** A question of hers without an answer. His "sí" is only taken from what is heard once she has asked it. */
  private question: { id: string; armed: boolean; answer: string; at: number } | null = null;
  /** The server already saved this exchange. */
  private saved = false;
  private moving: ReturnType<typeof setTimeout> | undefined;
  private clock: ReturnType<typeof setInterval> | undefined;
  private lastSound = 0;
  private thinking = false;
  /** She has finished an answer. */
  private over = false;

  constructor(options: LiveOptions) {
    this.options = options;
    this.demo = options.demo;
  }

  static get supported(): boolean {
    return typeof window !== 'undefined' && typeof AudioWorkletNode === 'function' && !!navigator.mediaDevices?.getUserMedia;
  }

  on<K extends keyof LiveEvents>(name: K, listener: (value: LiveEvents[K]) => void): () => void {
    const set = (this.listeners[name] ??= new Set() as never) as Set<typeof listener>;
    set.add(listener);
    return () => void set.delete(listener);
  }

  private emit<K extends keyof LiveEvents>(name: K, value: LiveEvents[K]): void {
    for (const listener of (this.listeners[name] ?? []) as Set<(value: LiveEvents[K]) => void>) listener(value);
  }

  /** Call it straight from the tap, without awaiting anything first. */
  async start(): Promise<void> {
    if (this.alive) return;
    this.alive = true;
    this.setState('connecting');
    try {
      this.audio = (this.options.audio ?? browserAudio)();
      this.lastSound = Date.now();
      this.clock = setInterval(() => this.tick(), 33);
      const { only } = this.options;
      const mic = only ? null : this.audio.start((chunk) => {
        this.hearing.current += (loudness(chunk) - this.hearing.current) * 0.4;
        this.hear(chunk);
      }).catch(() => {
        throw new Failure('No puedo usar el micrófono. Dale permiso en el navegador y vuelve a tocar.', 'mic');
      });
      await Promise.all([mic, this.connect()]);
      if (only) this.post({ realtimeInput: { text: `[Aplicación] Está probando tu voz. Di solo esto: «${only}»` } });
    } catch (error) {
      this.fail(error);
      this.close();
    }
  }

  /** Writing in the middle of the conversation. */
  send(text: string): void {
    const words = text.trim();
    if (!words || !this.ready) return;
    this.lastSound = Date.now();
    this.audio?.flush();
    this.flush(false);
    this.heard = [this.heard.trim(), words].filter(Boolean).join(' ');
    this.emit('heard', this.heard);
    this.post({ realtimeInput: { text: words } });
    this.thinking = true;
  }

  /** He tapped a button of a question. Works even after the conversation has closed. */
  confirm(id: string, ok: boolean): Promise<void> {
    this.lastSound = Date.now();
    return this.queue(async () => {
      const reply = await this.tool({ name: ANSWER, args: {}, confirm: { id, ok } });
      this.question = null;
      const done = (reply.result as { hecho?: string }).hecho;
      this.emit('answered', id);
      this.show(reply);
      if (done && this.ready) {
        this.saved = true;
        this.post({ realtimeInput: { text: `[Aplicación] Ha tocado el botón. Ya está hecho, con esta respuesta: «${done}». Díselo.` } });
      }
    });
  }

  close(): void {
    if (!this.alive) return;
    this.alive = false;
    this.ready = false;
    clearInterval(this.clock);
    clearTimeout(this.moving);
    this.socket?.close(1000);
    this.socket = null;
    this.audio?.close();
    this.audio = null;
    this.level.current = this.hearing.current = 0;
    this.viseme.current = 'sil';
    this.flush(true);
    this.setState('closed');
  }

  // ---------------------------------------------------------------- connection

  private async api<T>(path: string, body: object): Promise<T> {
    const request = this.options.fetch ?? fetch;
    const text = JSON.stringify({ timeZone: this.options.timeZone, demo: this.demo, ...body });
    let response: Response;
    try {
      // `keepalive` lets the last one leave while the page is closing, but only takes 64 KB.
      response = await request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: text, keepalive: text.length < 60_000 });
    } catch {
      throw new Failure('No hay conexión con Helen.', 'network');
    }
    const reply = (await response.json().catch(() => ({}))) as T & { demo?: unknown; message?: string; code?: string };
    if (!response.ok) throw new Failure(reply.message ?? 'Algo ha fallado. Prueba otra vez.', reply.code);
    if (reply.demo !== undefined) {
      this.demo = reply.demo;
      this.emit('demo', reply.demo);
    }
    return reply;
  }

  private async connect(): Promise<void> {
    this.connecting = true;
    this.ready = false;
    try {
      const ticket = await this.api<LiveTicket>('/api/live', { resume: this.handle, replaces: this.ticket });
      this.ticket = ticket.id;
      // Closed while asking for it: give its minutes back.
      if (!this.alive) return void (await this.api('/api/live/turns', { turns: [], ticket: ticket.id, done: true }));
      const socket = (this.options.socket ?? ((url: string) => new WebSocket(url)))(ticket.url);
      socket.binaryType = 'arraybuffer';
      const old = this.socket;
      this.socket = socket;
      old?.close(1000);
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Failure('Gemini no contesta.', 'network')), 10_000);
        socket.onopen = () => socket.send(JSON.stringify(ticket.setup));
        socket.onmessage = ({ data }) => {
          if (socket !== this.socket) return;
          let message: ServerMessage;
          try {
            message = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer)) as ServerMessage;
          } catch {
            return;
          }
          if (message.setupComplete) {
            clearTimeout(timeout);
            this.ready = true;
            this.connectedAt = Date.now();
            this.lastSound = Date.now();
            for (const chunk of this.held.splice(0)) this.hear(chunk);
            resolve();
          }
          this.receive(message);
        };
        socket.onclose = () => {
          clearTimeout(timeout);
          reject(new Failure('Se ha cortado la voz en directo.', 'network'));
          if (socket === this.socket && this.ready) void this.reconnect();
        };
      });
    } finally {
      this.connecting = false;
    }
  }

  /** The same conversation on a new connection, after a cut or a warning that one is coming. */
  private async reconnect(): Promise<void> {
    if (!this.alive || this.connecting) return;
    clearTimeout(this.moving);
    this.moving = undefined;
    if (Date.now() - this.connectedAt > 5000) this.failures = 0;
    this.connecting = true;
    this.ready = false;
    this.setState('connecting');
    while (this.alive) {
      this.failures += 1;
      if (this.failures > 3) break;
      try {
        if (this.failures > 1) await pause(500 * this.failures);
        // A handle that the model no longer takes would fail for ever: the last try starts afresh.
        if (this.failures === 3) this.handle = undefined;
        await this.connect();
        return;
      } catch (error) {
        const { code } = error as Failure;
        if (code && code !== 'network' && code !== 'busy') {
          this.fail(error);
          return this.close();
        }
      }
    }
    this.connecting = false;
    if (!this.alive) return;
    this.fail(new Failure('Se ha cortado y no consigo volver. Toca para empezar otra vez.', 'network'));
    this.close();
  }

  private post(message: object): void {
    if (this.ready && this.socket?.readyState === 1) this.socket.send(JSON.stringify(message));
  }

  private hear(chunk: ArrayBuffer): void {
    if (!this.alive) return;
    if (this.ready) return this.post({ realtimeInput: { audio: { data: toBase64(chunk), mimeType: 'audio/pcm;rate=16000' } } });
    this.held.push(chunk);
    if (this.held.length > HELD) this.held.shift();
  }

  // ---------------------------------------------------------------- what comes back

  private receive({ serverContent: content, toolCall, toolCallCancellation, sessionResumptionUpdate: resumption, goAway }: ServerMessage): void {
    if (resumption?.resumable && resumption.newHandle) this.handle = resumption.newHandle;
    if (goAway) {
      // Move between answers if there is time; in any case before the old one is cut.
      const left = Number.parseFloat(goAway.timeLeft ?? '') || 0;
      clearTimeout(this.moving);
      this.moving = setTimeout(() => void this.reconnect(), this.quiet() ? 0 : Math.max(0, left * 1000 - 1500));
    }
    for (const id of toolCallCancellation?.ids ?? []) this.cancelled.add(id);
    for (const call of toolCall?.functionCalls ?? []) {
      this.lastSound = Date.now();
      this.busy += 1;
      void this.queue(() => this.run(call)).finally(() => (this.busy -= 1));
    }
    if (!content) return;
    if (content.interrupted) {
      this.audio?.flush();
      this.arm();
      this.flush(false);
    }
    const heard = content.inputTranscription?.text;
    if (heard) {
      this.lastSound = Date.now();
      this.heard += heard;
      if (this.question?.armed) {
        this.question.answer += heard;
        this.question.at = Date.now();
      }
      this.thinking = true;
      this.emit('heard', this.heard.trim());
    }
    for (const { inlineData } of content.modelTurn?.parts ?? []) {
      if (!inlineData?.data || !inlineData.mimeType?.startsWith('audio/pcm')) continue;
      this.thinking = false;
      this.lastSound = Date.now();
      this.audio?.play(fromBase64(inlineData.data));
    }
    const said = content.outputTranscription?.text;
    if (said) {
      this.said += said;
      this.emit('said', this.said.trim());
    }
    if (content.turnComplete) {
      this.over = true;
      this.thinking = false;
      this.arm();
      this.flush(true);
      if (this.moving) void this.reconnect();
    }
  }

  private arm(): void {
    if (this.question && !this.question.armed) this.question = { ...this.question, armed: true, answer: '', at: 0 };
  }

  private quiet(): boolean {
    return !this.busy && !this.said && !this.audio?.playing();
  }

  private async tool(body: object): Promise<LiveToolReply> {
    return this.api<LiveToolReply>('/api/live/tool', body);
  }

  private show({ cards, ask }: LiveToolReply): void {
    for (const card of cards ?? []) this.emit('card', card);
    if (ask) {
      this.question = { id: ask.id, armed: false, answer: '', at: 0 };
      this.emit('ask', ask);
    }
  }

  /** What he answered to the question: waits a moment for the transcription, which can come after the model has heard it. */
  private async answer(): Promise<string> {
    const question = this.question!;
    const until = Date.now() + 2000;
    while (Date.now() < until && (!question.answer || Date.now() - question.at < 300)) await pause(50);
    return question.answer.trim();
  }

  private async run({ id, name, args }: Call): Promise<void> {
    if (id && this.cancelled.has(id)) return;
    let response: unknown;
    try {
      if (name === ANSWER && !this.question?.armed) {
        response = { error: 'Todavía no ha contestado. Haz la pregunta y espera.' };
      } else {
        const said = name === ANSWER ? await this.answer() : this.heard.trim();
        const reply = await this.tool({ name, args, said });
        response = reply.result;
        if (name === ANSWER) {
          // Done: the server has saved both sides. Not clear: leaving it unsaved keeps her question the last thing said.
          this.saved = true;
          if ((reply.result as { hecho?: string }).hecho) {
            this.emit('answered', this.question!.id);
            this.question = null;
          } else this.question = { ...this.question!, armed: false, answer: '', at: 0 };
        }
        this.show(reply);
      }
    } catch (error) {
      this.fail(error);
      response = { error: (error as Error).message };
    }
    if (id && this.cancelled.delete(id)) return;
    const wrapped = response && typeof response === 'object' && !Array.isArray(response) ? response : { resultado: response };
    this.post({ toolResponse: { functionResponses: [{ id, name, response: wrapped }] } });
  }

  // ---------------------------------------------------------------- memory

  private queue(job: () => Promise<void>): Promise<void> {
    const next = this.work.then(job).catch((error) => this.fail(error));
    this.work = next;
    return next;
  }

  /** Closes the current exchange. A cut before she has said anything keeps his words for the answer to come. */
  private flush(complete: boolean): void {
    const mine = this.heard.trim();
    const hers = this.said.trim();
    const closing = !this.alive;
    let turns: Array<{ role: 'user' | 'helen'; text: string }> = [];
    if (hers || (complete && mine)) {
      this.heard = this.said = '';
      const spoken = [
        { role: 'user' as const, text: mine },
        { role: 'helen' as const, text: hers },
      ].filter(({ text }) => text);
      // Shown either way; sent only when the server has not saved it itself.
      const at = new Date().toISOString();
      for (const [i, turn] of spoken.entries()) this.emit('turn', { id: `live-${Date.now()}-${i}`, at, channel: 'web', ...turn });
      if (!this.saved && !this.options.only) turns = spoken;
      // Only her words about it end an exchange that is already saved.
      if (hers) this.saved = false;
    }
    if (!turns.length && !(closing && this.ticket)) return;
    void this.queue(async () => {
      await this.api('/api/live/turns', { turns, ticket: this.ticket, done: closing });
    });
  }

  // ---------------------------------------------------------------- clock

  private tick(): void {
    const { level, viseme } = this.audio?.meter() ?? { level: 0, viseme: 'sil' as const };
    this.level.current = level;
    this.viseme.current = viseme;
    if (!this.ready) return;
    const playing = this.audio?.playing() ?? false;
    if (playing) this.lastSound = Date.now();
    else if (this.over && this.options.only) return this.close();
    else if (!this.busy && Date.now() - this.lastSound > (this.options.silenceMs ?? 45_000)) return this.close();
    // "Thinking" from when he stops talking until she starts.
    const pondering = this.busy > 0 || (this.thinking && Date.now() - this.lastSound > 700);
    this.setState(playing ? 'speaking' : pondering ? 'thinking' : 'listening');
  }

  private setState(state: LiveState): void {
    if (state === this.state) return;
    this.state = state;
    this.emit('state', state);
  }

  private fail(error: unknown): void {
    const { message, code } = error as Failure;
    this.emit('error', { message: message || 'Algo ha fallado.', ...(code ? { code } : {}) });
  }
}
