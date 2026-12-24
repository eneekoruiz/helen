/** The language model, over plain HTTP. When one is full or gone the next one answers, and he never notices. */
import { env, redact } from './env.ts';
import { ApiError } from './http.ts';
import { MINUTE } from './time.ts';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
const STREAM = 'alt=sse';
/**
 * The quick ones go first: with a free key the big ones take over twenty seconds, or say they are full, and these
 * understand the way he talks just as well. Measured with /api/doctor on 22 December 2026.
 */
const LITE = 'gemini-3.5-flash-lite';
const SPARE = 'gemini-3.1-flash-lite';
const BIG = 'gemini-helium';
/** Each one has its own allowance: when one runs out, the next is as good as new. The last is an open one, for when nothing else answers. */
export const MODELS = [LITE, SPARE, 'gemini-3-flash-preview', BIG, 'gemini-3.8-flash', 'gemma-4-31b-it'] as const;
const CHEAP: ReadonlySet<string> = new Set([LITE, SPARE, 'gemma-4-31b-it']);
/** The rest answer with an error to `minimal`. */
const QUICK: ReadonlySet<string> = new Set([BIG, LITE]);
/** What Google documents for calls signed by another model. */
const NO_SIGNATURE = 'skip_thought_signature_validator';

export interface FunctionCall {
  id?: string;
  name: string;
  args?: Record<string, unknown>;
}

export interface Part {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: FunctionCall;
  functionResponse?: { id?: string; name: string; response: unknown };
}

export interface Content {
  role: 'user' | 'model';
  parts: Part[];
  /** Model that wrote it: a signature only means something to its author. */
  by?: string;
}

export interface Prompt {
  system: string;
  contents: Content[];
  tools?: Array<{ name: string; description: string; parameters: object }>;
  /** Small jobs, and every job once the day's budget is spent. */
  light?: boolean;
  /** Something long or with files: the big one gets a chance to answer first, and the rest think for a moment. */
  hard?: boolean;
  /** The quick ones think for a moment too. */
  think?: boolean;
  /** Shape of the answer, when it has to be JSON. */
  json?: object;
  signal?: AbortSignal;
}

export interface Answer {
  content: Content;
  calls: FunctionCall[];
  finish: string;
  /** Who answered. */
  model?: string;
  /** Cost of the call in input tokens of a big model. */
  tokens: number;
}

class ModelError extends Error {
  readonly status: number;
  /** How long Google asks to wait before asking it again. */
  readonly wait: number;
  constructor(status: number, message: string, wait = 0) {
    super(message);
    this.status = status;
    this.wait = wait;
  }
}

/** With the allowance of the day spent there is nothing to wait for; with the one of the minute, a few seconds. */
const SPENT = 60 * MINUTE;
function patienceOf(error: any): number {
  const details: any[] = Array.isArray(error?.details) ? error.details : [];
  const today = details.some(({ violations }) => violations?.some(({ quotaId }: any) => /PerDay/i.test(String(quotaId))));
  return today ? SPENT : 1000 * (parseFloat(details.find(({ retryDelay }) => retryDelay)?.retryDelay) || 0);
}

/** The first model, or null without a key. */
export const mainModel = (): string | null => (env.geminiKey ? (env.geminiModel ?? LITE) : null);

const resting = new Map<string, number>();
/** Only for tests. */
export const wakeModels = (): void => resting.clear();

function chain({ light, hard }: Prompt): string[] {
  const models = [...new Set(light ? [LITE, SPARE] : [...(env.geminiModel ? [env.geminiModel] : hard ? [BIG] : []), ...MODELS])];
  const tired = (model: string) => (resting.get(model) ?? 0) > Date.now();
  return [...models.filter((model) => !tired(model)), ...models.filter(tired)];
}

/** Milliseconds he waits for a model before another one is asked too. Tests make it shorter. */
export const patience = { hurry: 1_500, most: 25_000 };

interface Running {
  words: AsyncGenerator<string, Answer>;
  /** Its first sign of life, or what went wrong. It never rejects. */
  first: Promise<{ model: string; next: IteratorResult<string, Answer> } | { model: string; error: unknown }>;
  stop: AbortController;
}

/**
 * Yields the words as they come and returns the whole turn. When a model takes too long the next one is asked as well,
 * and he hears the first that says something. Throws an `ApiError` written for him.
 */
export async function* generate(prompt: Prompt, again = false): AsyncGenerator<string, Answer> {
  if (!env.geminiKey) throw new ApiError(503, 'no_model', 'Me falta la clave de Gemini. Añade GEMINI_API_KEY en las variables de Vercel y vuelve a desplegar.', { retry: false });
  const failures: ModelError[] = [];
  const waiting = chain(prompt);
  const running = new Map<string, Running>();
  const start = () => {
    const model = waiting.shift()!;
    const stop = new AbortController();
    const words = attempt(model, { ...prompt, signal: prompt.signal ? AbortSignal.any([prompt.signal, stop.signal]) : stop.signal });
    running.set(model, { words, stop, first: words.next().then((next) => ({ model, next }), (error: unknown) => ({ model, error })) });
  };
  const failed = (model: string, error: unknown) => {
    const failure = error instanceof ModelError ? error : new ModelError(0, error instanceof Error ? error.message : 'unknown');
    failures.push(failure);
    console.warn(`[helen] ${model}: ${failure.status} ${redact(failure.message).slice(0, 200)}`);
    resting.set(model, Date.now() + Math.max(failure.wait, (failure.status === 404 ? 60 : failure.status === 429 ? 1 : 0.5) * MINUTE));
  };
  try {
    while (running.size || waiting.length) {
      if (!running.size) start();
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<null>((resolve) => (timer = waiting.length ? setTimeout(resolve, patience.hurry, null) : undefined));
      const news = await Promise.race([late, ...[...running.values()].map(({ first }) => first)]);
      clearTimeout(timer);
      if (!news) {
        start();
        continue;
      }
      const { words } = running.get(news.model)!;
      running.delete(news.model);
      if ('error' in news) {
        if (prompt.signal?.aborted) throw news.error;
        failed(news.model, news.error);
        continue;
      }
      // The slow ones are left for later, in case this one breaks before saying a word.
      for (const [model, { stop }] of running) {
        stop.abort();
        console.warn(`[helen] ${model}: slow`);
        resting.set(model, Date.now() + (model === LITE ? 1 : 10) * MINUTE);
        waiting.unshift(model);
      }
      running.clear();
      let started = false;
      try {
        for (let { next } = news; ; next = await words.next()) {
          if (next.done) return { ...next.value, model: news.model };
          if (!next.value) continue;
          started = true;
          yield next.value;
        }
      } catch (error) {
        if (prompt.signal?.aborted) throw error;
        failed(news.model, error);
        // Half an answer is already on his screen: starting another one would say it twice.
        if (started) break;
      }
    }
  } finally {
    for (const { stop } of running.values()) stop.abort();
  }
  if (failures.some(({ status, message }) => status === 403 || /api.key/i.test(message)))
    throw new ApiError(503, 'no_model', 'La clave de Gemini no vale: puede haber caducado o estar restringida. Crea otra en aistudio.google.com y cámbiala en Vercel.', { retry: false });
  // Too many things in a minute: a few seconds later there is room again, and he does not have to ask twice.
  const soon = Math.min(...failures.filter(({ status, wait }) => status === 429 && wait > 0).map(({ wait }) => wait));
  if (!again && soon <= patience.most) {
    await new Promise((resolve) => setTimeout(resolve, soon));
    prompt.signal?.throwIfAborted();
    resting.clear();
    return yield* generate(prompt, true);
  }
  if (failures.some(({ wait }) => wait >= SPENT))
    throw new ApiError(429, 'quota', 'He gastado el cupo gratuito de Google por hoy. Para que no vuelva a pasar, activa la facturación de tu clave en aistudio.google.com: son unos 3 € por cada mil mensajes.');
  if (failures.some(({ status }) => status === 429)) throw new ApiError(429, 'quota', 'He llegado al límite de Google por ahora. Suele volver en un minuto.');
  throw new ApiError(503, 'busy', 'Ahora mismo no consigo pensar: el modelo de Google no responde. Prueba en un momento.');
}

/** An empty word is its first sign of life. */
export async function* attempt(model: string, { system, contents, tools, light, hard, think, json, signal }: Prompt): AsyncGenerator<string, Answer> {
  const silence = new AbortController();
  const wait = (ms: number) => setTimeout(() => silence.abort(new ModelError(504, 'no answer in time')), ms);
  let timer = wait(20_000);
  try {
    const response = await fetch(`${ENDPOINT}${encodeURIComponent(model)}:streamGenerateContent?${STREAM}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.geminiKey! },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: contents.map(({ role, parts, by }) => ({ role, parts: by && by !== model ? parts.map(unsigned) : parts })),
        ...(tools?.length ? { tools: [{ functionDeclarations: tools.map(({ name, description, parameters }) => ({ name, description, parametersJsonSchema: parameters })) }] } : {}),
        generationConfig: { ...(model.startsWith('gemma') ? {} : { thinkingConfig: { thinkingLevel: QUICK.has(model) && !think && (light || !hard) ? 'minimal' : 'low' } }), maxOutputTokens: 8192, ...(json ? { responseMimeType: 'application/json', responseJsonSchema: json } : {}) },
      }),
      signal: signal ? AbortSignal.any([signal, silence.signal]) : silence.signal,
    });
    if (!response.ok) {
      const body: any = await response.json().catch(() => null);
      throw new ModelError(response.status, String(body?.error?.message ?? response.statusText), patienceOf(body?.error));
    }

    const parts: Part[] = [];
    const calls: FunctionCall[] = [];
    let finish = '';
    let usage: any = {};
    let alive = false;
    for await (const chunk of chunks(response.body)) {
      clearTimeout(timer);
      timer = wait(20_000);
      if (chunk.error) throw new ModelError(Number(chunk.error.code) || 500, String(chunk.error.message));
      if (!alive) yield '';
      alive = true;
      usage = chunk.usageMetadata ?? usage;
      const candidate = chunk.candidates?.[0];
      finish = candidate?.finishReason ?? (chunk.promptFeedback?.blockReason ? 'PROHIBITED_CONTENT' : finish);
      for (const part of (candidate?.content?.parts ?? []) as Part[]) {
        const last = parts.at(-1);
        const plain = (one: Part | undefined) => one !== undefined && typeof one.text === 'string' && !one.thought && !one.thoughtSignature;
        // Parts with a signature have to go back exactly as they came; loose text can be joined.
        if (plain(part) && plain(last)) last!.text += part.text!;
        else parts.push(part);
        if (part.functionCall) calls.push(part.functionCall);
        if (part.text && !part.thought) yield part.text;
      }
    }
    if (!finish && !parts.length) throw new ModelError(502, 'empty answer');
    const cached = Number(usage.cachedContentTokenCount ?? 0);
    const written = Number(usage.candidatesTokenCount ?? 0) + Number(usage.thoughtsTokenCount ?? 0);
    const cost = Number(usage.promptTokenCount ?? 0) - cached * 0.95 + written * 5;
    return { content: { role: 'model', parts, by: model }, calls, finish, tokens: Math.round(CHEAP.has(model) ? cost / 4 : cost) };
  } catch (error) {
    // Waiting too long surfaces as an abort: say which one it was.
    throw silence.signal.aborted && !signal?.aborted ? silence.signal.reason : error;
  } finally {
    clearTimeout(timer);
  }
}

const unsigned = ({ thoughtSignature: _, ...part }: Part): Part => (part.functionCall ? { ...part, thoughtSignature: NO_SIGNATURE } : part);

async function* chunks(body: ReadableStream<Uint8Array> | null): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of (body ?? []) as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const line of lines) if (line.startsWith('data:')) yield JSON.parse(line.slice(5));
  }
  if (buffer.startsWith('data:')) yield JSON.parse(buffer.slice(5));
}

/** The whole answer at once, for small jobs nobody is watching. */
export async function ask(prompt: Prompt): Promise<{ text: string; tokens: number }> {
  const words = generate(prompt);
  let text = '';
  for (;;) {
    const next = await words.next();
    if (next.done) return { text: text.trim(), tokens: next.value.tokens };
    text += next.value;
  }
}

/** What he said in a recording, or '' when nobody speaks. `names` are words the dictation usually gets wrong. */
export async function transcribe(audio: { data: string; mime: string }, names: string[], signal?: AbortSignal): Promise<{ text: string; tokens: number }> {
  // Safari records MP4; Google calls the same thing M4A.
  const mimeType = audio.mime.split(';')[0]!.replace(/^audio\/(?:mp4|x-m4a)$/, 'audio/m4a');
  const heard = await ask({
    light: true,
    signal,
    system: `Transcribes lo que dice una persona a su asistente, Helen, casi siempre en español. Devuelve solo sus palabras, con puntuación, sin resumir ni contestar. Si nadie habla, devuelve <nada>. Nombres que suele decir: ${['Helen', ...names].slice(0, 60).join(', ')}.`,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: audio.data } }, { text: 'Transcribe el audio.' }] }],
  });
  return { ...heard, text: /<nada>/i.test(heard.text) ? '' : heard.text.replace(/^["«]|["»]$/g, '') };
}
