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

/**
 * What each model can do and what it costs, relative to the cheapest (point 32). Capability is what the task needs:
 * 1 small jobs, 2 talking and tools, 3 thinking it over, 4 long or with files. Measured by the doctor runs noted
 * above; the numbers only have to order the chain, cheapest capable first.
 */
export const MODEL_INFO: Record<string, { capability: number; cost: number }> = {
  [LITE]: { capability: 2, cost: 1 },
  [SPARE]: { capability: 2, cost: 1 },
  'gemini-3-flash-preview': { capability: 3, cost: 2 },
  [BIG]: { capability: 4, cost: 4 },
  'gemini-3.8-flash': { capability: 3, cost: 3 },
  'gemma-4-31b-it': { capability: 1, cost: 1 },
};
/** What a task needs: small, ordinary, thought over, or hard. */
export const needsOf = ({ light, hard, think }: Prompt): number => (light ? 1 : hard ? 4 : think ? 3 : 2);
/** The chain for a task: cheapest model that can do it first, the rest behind as spares, resting ones last. */
export function chain(prompt: Prompt): string[] {
  const needs = needsOf(prompt);
  const pool = prompt.light ? [LITE, SPARE, 'gemma-4-31b-it'] : [...MODELS];
  const info = (model: string) => MODEL_INFO[model] ?? { capability: 2, cost: 2 };
  const capable = pool.filter((model) => info(model).capability >= needs).sort((a, b) => info(a).cost - info(b).cost || pool.indexOf(a) - pool.indexOf(b));
  const rest = pool.filter((model) => !capable.includes(model));
  const models = [...new Set([...(env.geminiModel && !prompt.light ? [env.geminiModel] : []), ...capable, ...rest])];
  const tired = (model: string) => (resting.get(model) ?? 0) > Date.now();
  return [...models.filter((model) => !tired(model)), ...models.filter(tired)];
}

/** Milliseconds a model gets to show a first sign of life before it is stopped and the next one is asked. Tests shorten it. */
export const patience = { hurry: 6_000, most: 25_000 };

/**
 * The spare provider (point 55): any OpenAI-compatible chat endpoint he configures with HELEN_FALLBACK_URL,
 * HELEN_FALLBACK_KEY and HELEN_FALLBACK_MODEL. Without those three there is no spare and Gemini's error is the
 * answer. Text only: it answers, it does not call tools, so it is the last resort when Gemini is spent.
 */
export interface FallbackProvider {
  name: string;
  ask(prompt: Prompt): Promise<{ text: string; tokens: number }>;
}
export const fallbackProvider = (): FallbackProvider | null => {
  const spare = env.fallback;
  if (!spare) return null;
  return {
    name: spare.model,
    async ask({ system, contents, json, signal }) {
      const messages = [
        { role: 'system', content: system },
        ...contents.map(({ role, parts }) => ({ role: role === 'model' ? 'assistant' : 'user', content: parts.map(({ text }) => text ?? '').join('\n') })),
      ];
      const response = await fetch(`${spare.url}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${spare.key}` },
        body: JSON.stringify({ model: spare.model, messages, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
        signal,
      });
      if (!response.ok) throw new ModelError(response.status, `reserva: ${response.statusText}`);
      const body: any = await response.json();
      const text = String(body?.choices?.[0]?.message?.content ?? '').trim();
      if (!text) throw new ModelError(502, 'reserva: respuesta vacía');
      return { text, tokens: Number(body?.usage?.total_tokens ?? 0) };
    },
  };
};
async function* fromFallback(prompt: Prompt): AsyncGenerator<string, Answer> {
  const spare = fallbackProvider()!;
  const { text, tokens } = await spare.ask(prompt);
  yield text;
  return { content: { role: 'model', parts: [{ text }], by: spare.name }, calls: [], finish: 'STOP', model: spare.name, tokens };
}

/**
 * Yields the words as they come and returns the whole turn. One model at a time (point 32): the cheapest capable
 * one first, and only when it fails or shows no sign of life in time is it stopped and the next one asked, so a
 * slow model never means paying several at once. A slow one is retried last, in case the others all fail.
 * When every Gemini is spent, the spare provider answers if he configured one (point 55).
 */
export async function* generate(prompt: Prompt, again = false): AsyncGenerator<string, Answer> {
  if (!env.geminiKey) {
    if (fallbackProvider()) return yield* fromFallback(prompt);
    throw new ApiError(503, 'no_model', 'Me falta la clave de Gemini. Añade GEMINI_API_KEY en las variables de Vercel y vuelve a desplegar.', { retry: false });
  }
  const failures: ModelError[] = [];
  const waiting = chain(prompt);
  const slow: string[] = [];
  const failed = (model: string, error: unknown) => {
    const failure = error instanceof ModelError ? error : new ModelError(0, error instanceof Error ? error.message : 'unknown');
    failures.push(failure);
    console.warn(`[helen] ${model}: ${failure.status} ${redact(failure.message).slice(0, 200)}`);
    resting.set(model, Date.now() + Math.max(failure.wait, (failure.status === 404 ? 60 : failure.status === 429 ? 1 : 0.5) * MINUTE));
  };
  while (waiting.length || slow.length) {
    const model = (waiting.length ? waiting.shift() : slow.shift())!;
    const stop = new AbortController();
    const words = attempt(model, { ...prompt, signal: prompt.signal ? AbortSignal.any([prompt.signal, stop.signal]) : stop.signal });
    let started = false;
    try {
      let timer: NodeJS.Timeout | undefined;
      const first = await Promise.race([
        words.next(),
        new Promise<null>((resolve) => (timer = waiting.length || slow.length ? setTimeout(resolve, patience.hurry, null) : undefined)),
      ]);
      clearTimeout(timer);
      if (!first) {
        // No sign of life in time: stop it before asking another, and keep it for last.
        stop.abort();
        console.warn(`[helen] ${model}: slow`);
        resting.set(model, Date.now() + (model === LITE ? 1 : 10) * MINUTE);
        slow.push(model);
        continue;
      }
      for (let next = first; ; next = await words.next()) {
        if (next.done) return { ...next.value, model };
        if (!next.value) continue;
        started = true;
        yield next.value;
      }
    } catch (error) {
      if (prompt.signal?.aborted) throw error;
      failed(model, error);
      // Half an answer is already on his screen: starting another one would say it twice.
      if (started) break;
    } finally {
      stop.abort();
    }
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
  // Gemini is spent or down: the spare provider, if he configured one, answers instead of an error.
  if (fallbackProvider()) {
    try {
      return yield* fromFallback(prompt);
    } catch (error) {
      console.warn(`[helen] reserva: ${redact(error instanceof Error ? error.message : 'unknown').slice(0, 200)}`);
    }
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
