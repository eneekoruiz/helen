/**
 * Real-time voice. The browser talks to the Gemini Live API by itself with a single-use token that has the whole
 * configuration locked inside; the tools she asks for and what gets said come back here.
 */
import { stepOf, traceOf } from './failures.ts';
import { z } from 'zod';
import type { Card, LiveTicket, LiveToolReply, Turn } from '../lib/contract.ts';
import { secretIn } from '../lib/secret.ts';
import { keep, propose, talk, view, yesOrNo, type Talk } from './chat.ts';
import { createContext, type Context } from './context.ts';
import { newId } from './crypto.ts';
import { NO_CHAT, type ChatDoc } from './docs.ts';
import { env, redact } from './env.ts';
import { record } from './history.ts';
import { ApiError, clientIp, json, limit, readJson, requireSameOrigin, route } from './http.ts';
import { DemoStore } from './demo.ts';
import type { Store } from './recordatorios.ts';
import { open, RECENT } from './session.ts';
import { practiceOpen } from './profesor.ts';
import { dayOf } from './time.ts';
import { runTool, systemPrompt, toolDeclarations } from './tools/index.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta/';
const SOCKET = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
/** Best Spanish with a free tier first; the second one in case his key does not have it. */
const MODELS = ['gemini-4-live', 'gemini-3.8-live'];
/** The longest one token lasts. The Live API cuts connections at about 10 minutes anyway. */
const SLOT = 600;
const DEMO_SLOT = 120;

const LIVE_RULES = `AHORA ESTÁIS HABLANDO EN VOZ ALTA, en tiempo real. Habla siempre en español de España, aunque el ruido parezca otro idioma.
- Frases cortas. Si te interrumpe, calla y escucha. Si solo se oye ruido o alguien que no te habla, no contestes.
- Cuando una herramienta conteste falta_su_si, haz su pregunta tal cual y espera. Cuando responda, llama a responder_pregunta antes de decir nada. No repitas la herramienta anterior.
- Los mensajes que empiezan por [Aplicación] los escribe la aplicación, no él: cuéntale en una frase lo que dicen.`;

const ANSWER = {
  name: 'responder_pregunta',
  description: 'Solo justo después de una pregunta tuya de confirmación, cuando él contesta que sí o que no.',
  parameters: { type: 'object', properties: { si: { type: 'boolean' } }, required: ['si'], additionalProperties: false },
};

/** What the shared conversation document also remembers for the live voice. */
export type LiveDoc = ChatDoc & {
  live?: {
    day?: string;
    /** Seconds of today already spent. */
    seconds?: number;
    /** Tokens handed out and not closed yet. Each one counts for its full length until it is. */
    open?: Array<{ id: string; at: string; max: number }>;
    /** The turn id that the next thing she says takes, so that his "sí" counts right after it. */
    asked?: string;
    /** Cards of the tools, to go with the next thing she says. */
    cards?: Card[];
    /** Last time she read something written by others: see `asks` in tool.ts. */
    others?: string;
    undoAt?: string;
  };
};
const update = (ctx: Context, change: (doc: LiveDoc) => LiveDoc) => ctx.docs.update<LiveDoc>('chat', NO_CHAT, change);

const dailySeconds = (): number => {
  const minutes = Number(process.env.HELEN_LIVE_MINUTES?.trim() || 30);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes * 60 : 1800;
};

// ---------------------------------------------------------------- the ticket

async function google(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(API + path, {
      ...init,
      headers: { 'x-goog-api-key': env.geminiKey!, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ApiError(502, 'busy', 'No consigo hablar con Gemini. Prueba otra vez o escríbeme.');
  }
}

const found = new Map<string, number>();
/** Only for tests. */
export const forgetModels = (): void => found.clear();

/** The first one his key knows. Anything but a clear "no such model" is left for the token request to tell. */
async function model(): Promise<string> {
  const chain = [...new Set([process.env.GEMINI_LIVE_MODEL?.trim() || MODELS[0]!, ...MODELS])];
  for (const name of chain) {
    if ((found.get(name) ?? 0) > Date.now()) return name;
    const { status } = await google(`models/${encodeURIComponent(name)}`);
    if (status === 404) continue;
    if (status === 200) found.set(name, Date.now() + 3_600_000);
    return name;
  }
  throw new ApiError(503, 'internal', 'Tu clave de Gemini no tiene ningún modelo de voz en directo. Pon GEMINI_LIVE_MODEL en Vercel.', { retry: false });
}

function setup(name: string, ctx: Context, resume?: string) {
  const recent = ctx.docs
    .read('chat', NO_CHAT)
    .turns.slice(-8)
    .filter(({ text }) => text)
    .map(({ role, text }) => `${role === 'user' ? 'Él' : 'Tú'}: ${text.slice(0, 300)}`);
  // A practice in progress (point 65) is the one exception to speaking Spanish: the scene goes in its language.
  const practice = practiceOpen(ctx);
  const scene = practice
    ? `PRÁCTICA EN MARCHA con la profesora: «${practice.title}». Haz de ${practice.role} y habla en ${practice.language} dentro de la escena, aunque la regla de arriba diga español; fuera de la escena, español. Su objetivo: ${practice.goal}. Corrige una cosa cada vez (${practice.focus.join(', ')}), en una línea breve, y sigue la escena. Registra cada turno suyo con profesora turno_practica.`
    : '';
  const instructions = [systemPrompt(ctx), LIVE_RULES, ...(scene ? [scene] : []), ...(recent.length ? [`Lo último que hablasteis:\n${recent.join('\n')}`] : [])];
  return {
    model: `models/${name}`,
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: process.env.GEMINI_LIVE_VOICE?.trim() || 'Aoede' } } },
    },
    systemInstruction: { parts: [{ text: instructions.join('\n\n') }] },
    tools: [
      {
        functionDeclarations: [...toolDeclarations(ctx), ANSWER].map(({ name, description, parameters }) => ({
          name,
          description,
          parametersJsonSchema: parameters,
          behavior: 'BLOCKING',
        })),
      },
    ],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // He thinks out loud: a short pause is not the end of the sentence.
    realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 800 } },
    sessionResumption: resume ? { handle: resume } : {},
    contextWindowCompression: { slidingWindow: {} },
  };
}

/** What is heard goes straight to the model, but a password is not kept. */
const covered = (text: string): string => secretIn(text)?.covered ?? text;

/** Closes what has ended and answers how many seconds of today are spoken for. */
function settle(live: NonNullable<LiveDoc['live']>, day: string, now: Date, closing?: string) {
  let seconds = live.day === day ? (live.seconds ?? 0) : 0;
  const still = (live.open ?? []).filter(({ id, at, max }) => {
    const elapsed = (now.getTime() - Date.parse(at)) / 1000;
    if (id !== closing && elapsed < max) return true;
    seconds += Math.ceil(Math.min(max, Math.max(0, elapsed)));
    return false;
  });
  return { live: { ...live, day, seconds, open: still }, used: seconds + still.reduce((sum, { max }) => sum + max, 0) };
}

const ticketBody = z.object({
  timeZone: z.string().max(60),
  demo: z.unknown().optional(),
  resume: z.string().max(4000).optional(),
  replaces: z.string().max(100).optional(),
});

const answer = (store: Store, body: object, headers: Headers): Response =>
  json(store instanceof DemoStore ? { ...body, demo: store.seal() } : body, { headers });

export const liveTicket = route(async (req) => {
  requireSameOrigin(req);
  const { timeZone, demo, resume, replaces } = await readJson(req, ticketBody, 4_500_000);
  if (!env.geminiKey) throw new ApiError(503, 'internal', 'La voz en directo necesita GEMINI_API_KEY en el servidor.', { retry: false });
  const { store, headers } = await open(req, demo, timeZone, RECENT);
  limit(`live ${store.demo ? clientIp(req) : store.accountId}`, 20, 600);
  // The demo spends his key and its data can be rolled back, so it also counts by address.
  if (store.demo) limit(`demo live ${clientIp(req)}`, 5, 3600);
  const ctx = createContext(store, { timeZone, live: true });
  const name = await model();

  const id = newId();
  const { now } = ctx;
  let max = 0;
  await update(ctx, (doc) => {
    const { live, used } = settle(doc.live ?? {}, dayOf(now, ctx.timeZone), now, replaces);
    max = Math.min(store.demo ? DEMO_SLOT : SLOT, dailySeconds() - used);
    if (max < 20) return { ...doc, live };
    return { ...doc, live: { ...live, open: [...live.open, { id, at: now.toISOString(), max }] } };
  });
  if (max < 20)
    throw new ApiError(429, 'quota', 'Hoy ya hemos hablado todo el rato que tengo en voz en directo. Puedes escribirme, o sube HELEN_LIVE_MINUTES en Vercel.', { retry: false });

  const expiresAt = new Date(now.getTime() + max * 1000).toISOString();
  const locked = setup(name, ctx, resume);
  const response = await google('auth_tokens', {
    method: 'POST',
    // No field mask: what goes here replaces whatever the browser sends as setup.
    body: JSON.stringify({ uses: 1, expireTime: expiresAt, newSessionExpireTime: new Date(now.getTime() + 60_000).toISOString(), bidiGenerateContentSetup: locked }),
  });
  const token = response.ok ? ((await response.json()) as { name?: string }).name : undefined;
  if (!token) {
    console.error('[helen] live token:', response.status, response.ok ? '' : redact((await response.text()).slice(0, 300)));
    await update(ctx, (doc) => ({ ...doc, live: { ...doc.live, open: doc.live?.open?.filter((item) => item.id !== id) } }));
    throw response.status === 429
      ? new ApiError(429, 'quota', 'Gemini dice que se ha gastado la cuota de voz. Prueba más tarde o escríbeme.')
      : new ApiError(502, 'busy', 'No he podido abrir la voz en directo. Escríbeme mientras tanto.');
  }
  const ticket: LiveTicket = { url: `${SOCKET}?access_token=${encodeURIComponent(token)}`, setup: { setup: locked }, expiresAt, id };
  return answer(store, ticket, headers);
});

// ---------------------------------------------------------------- tools

const toolBody = z.object({
  name: z.string().max(80),
  args: z.unknown(),
  timeZone: z.string().max(60),
  demo: z.unknown().optional(),
  said: z.string().max(4000).optional(),
  confirm: z.object({ id: z.string().max(100), ok: z.boolean() }).optional(),
});

export const liveTool = (later: Talk['later']) =>
  route(async (req) => {
    requireSameOrigin(req);
    const { name, args, timeZone, demo, said = '', confirm } = await readJson(req, toolBody, 4_500_000);
    const { store, headers } = await open(req, demo, timeZone, RECENT);
    limit(`live tool ${store.demo ? clientIp(req) : store.accountId}`, 60, 60);
    const ctx = createContext(store, { timeZone, said: covered(said), live: true });
    const reply = name === ANSWER.name ? await decide(ctx, store, said, confirm) : await use(ctx, name, args);
    if (!ctx.demo) later?.(async () => void (await record(ctx, 'voz', { said: covered(said) })));
    return answer(store, reply, headers);
  });

async function use(ctx: Context, name: string, args: unknown): Promise<LiveToolReply> {
  const { asked: waiting, others } = (ctx.docs.read('chat', NO_CHAT) as LiveDoc).live ?? {};
  ctx.others.read = Boolean(others) && ctx.now.getTime() - Date.parse(others!) < SLOT * 1000;
  const outcome = await runTool(name, args ?? {}, ctx);
  const undo = [...ctx.tasks.undo(), ...ctx.docs.undo()];
  if (outcome.ask && waiting) return { result: { error: 'Ya hay otra pregunta en el aire. Haz solo esa y esto se lo propones después.' } };
  const pending = outcome.ask && propose(outcome.ask, newId(), ctx);
  const cards = outcome.cards ?? [];
  const said = traceOf(newId(), ctx.said, [stepOf(name, args, outcome.result)], { at: ctx.now.toISOString(), channel: 'web' });
  if (pending || cards.length || undo.length || ctx.others.read)
    await update(ctx, (doc) => {
      // Several tools of the same answer are taken back together.
      const together = doc.live?.undoAt && ctx.now.getTime() - Date.parse(doc.live.undoAt) < 20_000;
      const before = together ? (doc.undo ?? []).filter(({ id }) => !undo.some((item) => item.id === id)) : [];
      return {
        ...doc,
        ...(name === 'fallo' ? {} : { trace: [...(doc.trace ?? []), said].slice(-20) }),
        ...(pending ? { pending: [...(doc.pending ?? []).filter((item) => item.until > ctx.now.toISOString()), pending].slice(-10) } : {}),
        ...(undo.length ? { undo: [...before, ...undo].slice(0, 60) } : {}),
        live: {
          ...doc.live,
          ...(pending ? { asked: pending.turn } : {}),
          ...(undo.length ? { undoAt: ctx.now.toISOString() } : {}),
          ...(ctx.others.read ? { others: ctx.now.toISOString() } : {}),
          cards: [...(doc.live?.cards ?? []), ...cards].slice(-6),
        },
      };
    });
  const result = pending ? { falta_su_si: true, pregunta: pending.question, ...(pending.detail ? { detalle: pending.detail } : {}) } : outcome.result;
  return { result, ...(cards.length ? { cards } : {}), ...(pending ? { ask: view(pending) } : {}) };
}

/** His yes or no to a question, by button or by voice, through the same door as in the chat. */
async function decide(ctx: Context, store: Store, said: string, confirm?: { id: string; ok: boolean }): Promise<LiveToolReply> {
  if (!confirm) {
    const doc = ctx.docs.read('chat', NO_CHAT);
    const last = doc.turns.at(-1);
    if (!doc.pending?.some((item) => item.turn === last?.id && item.until > ctx.now.toISOString()))
      return { result: { error: 'No hay ninguna pregunta esperando un sí o un no. Si quiere algo, usa la herramienta que toque.' } };
    if (yesOrNo(said) === null) return { result: { error: 'No se ha oído un sí ni un no claro. No se ha hecho nada: pregúntaselo otra vez o que toque el botón.' } };
  }
  const reply: LiveToolReply = { result: {} };
  const request = confirm ? { confirm } : { text: said };
  for await (const event of talk({ request, store, channel: 'web', timeZone: ctx.timeZone, now: ctx.now })) {
    if (event.type === 'card') (reply.cards ??= []).push(event.card);
    if (event.type === 'ask') reply.ask = event.ask;
    if (event.type === 'done') reply.result = { hecho: event.turn.text };
  }
  // Answered: the next thing she says is not the question any more.
  await update(ctx, (doc) => ({ ...doc, live: { ...doc.live, asked: undefined } }));
  return reply;
}

// ---------------------------------------------------------------- what was said

const turnsBody = z.object({
  turns: z.array(z.object({ role: z.enum(['user', 'helen']), text: z.string().max(8000) })).max(10),
  timeZone: z.string().max(60),
  demo: z.unknown().optional(),
  ticket: z.string().max(100).optional(),
  done: z.boolean().optional(),
});

export const liveTurns = (later: Talk['later']) =>
  route(async (req) => {
    requireSameOrigin(req);
    const { turns, timeZone, demo, ticket, done } = await readJson(req, turnsBody, 4_500_000);
    const { store, headers } = await open(req, demo, timeZone, RECENT);
    limit(`live turns ${store.demo ? clientIp(req) : store.accountId}`, 60, 60);
    const ctx = createContext(store, { timeZone });
    const { now } = ctx;
    let said: Turn[] = [];
    await update(ctx, (doc) => {
      let live = { ...doc.live };
      const added: Turn[] = [];
      for (const [index, { role, text }] of turns.entries()) {
        const words = covered(text.trim().slice(0, 4000));
        const mine = role === 'helen';
        const cards = mine && live.cards?.length ? live.cards : undefined;
        const id = (mine && live.asked) || newId();
        if (!words && !cards && !(mine && live.asked)) continue;
        added.push({ id, at: new Date(now.getTime() + index).toISOString(), channel: 'web', role, text: words, ...(cards ? { cards } : {}) });
        if (mine) live = { ...live, asked: undefined, cards: undefined };
      }
      if (done && ticket) live = { ...live, asked: undefined, cards: undefined, ...settle(live, dayOf(now, ctx.timeZone), now, ticket).live };
      said = added;
      return { ...doc, turns: [...doc.turns, ...added].slice(-60), live };
    });
    if (!ctx.demo && said.length) later?.(() => keep(ctx, said));
    return answer(store, { ok: true }, headers);
  });
