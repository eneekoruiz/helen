/** How she is today: whether each thing she needs answers, and how long it takes. For him, signed in, and without doing anything. */
import { NO_CHAT } from './docs.ts';
import { createContext } from './context.ts';
import { attempt, MODELS } from './gemini.ts';
import { limit } from './http.ts';
import { rules, situation } from './prompt.ts';
import type { Store } from './recordatorios.ts';
import { toolDeclarations } from './tools/index.ts';

interface Tried {
  model: string;
  /** Milliseconds until its first sign of life and until the end. */
  first?: number;
  total: number;
  says?: string;
  would?: Array<{ tool: string; args?: Record<string, unknown> }>;
  error?: string;
}

/** What each model would do with a sentence of his. Nothing is done: the tools are only offered. */
async function tryModel(model: string, hard: boolean, said: string, store: Store): Promise<Tried> {
  const ctx = createContext(store, { said });
  const from = Date.now();
  let first: number | undefined;
  try {
    const words = attempt(model, { system: rules('web'), tools: toolDeclarations(ctx), hard, contents: [{ role: 'user', parts: [{ text: situation(ctx) }, { text: said }] }] });
    let says = '';
    for (;;) {
      const next = await words.next();
      first ??= Date.now() - from;
      if (next.done) return { model, first, total: Date.now() - from, says, would: next.value.calls.map(({ name, args }) => ({ tool: name, args })) };
      says += next.value;
    }
  } catch (error) {
    return { model, ...(first === undefined ? {} : { first }), total: Date.now() - from, error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' };
  }
}

/** `with`: "gemini-helium,gemini-4-hydrogen:hard". */
export async function examine(store: Store, said: string, wanted: string | null) {
  limit(`doctor ${store.accountId}`, 20, 600);
  const from = Date.now();
  await store.load();
  const load = Date.now() - from;
  const models = (wanted ?? MODELS.join(',')).split(',').map((name) => name.trim()).filter((name) => /^[a-z0-9.:-]{1,60}$/.test(name)).slice(0, 6);
  const tried = await Promise.all(models.map((name) => tryModel(name.replace(/:hard$/, ''), name.endsWith(':hard'), said, store)));
  return { recordatorios: load, region: process.env.VERCEL_REGION ?? null, turns: createContext(store).docs.read('chat', NO_CHAT).turns.length, models: tried };
}
