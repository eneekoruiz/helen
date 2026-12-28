/**
 * From what he says to what is done and told: the model picks the tools, they do the work and it is told as soon as it
 * is true. A message with many things in it is taken apart, and each one goes on its own.
 */
import type { Attachment, Card, ChatEvent } from '../lib/contract.ts';
import { listed } from '../lib/money.ts';
import type { Context } from './context.ts';
import type { ChatDoc } from './docs.ts';
import { env } from './env.ts';
import { speaks } from './equipo.ts';
import { stepOf } from './failures.ts';
import type { Step } from '../lib/failures.ts';
import { generate, type Answer, type Content, type Part } from './gemini.ts';
import { ApiError, toApiError } from './http.ts';
import { callOf, type Deed } from './lessons.ts';
import { rules, situation } from './prompt.ts';
import type { Thing } from './split.ts';
import { ownerOf, TEAM } from './team.ts';
import { overMonthlyCap } from './permisos.ts';
import { dayOf, sayWhen } from './time.ts';
import type { Ask, ToolContext, ToolOutcome } from './tool.ts';
import { findTool, runTool, toolDeclarations } from './tools/index.ts';
import { fold } from './when.ts';

/** Turns the model reads word by word; the older ones reach it as a summary. */
export const VERBATIM = 12;
const MAX_STEPS = 8;

export interface Reply {
  text: string;
  cards: Card[];
  tokens: number;
  /** What needs his yes. They are asked one at a time. */
  asked: Ask[];
  /** What she could not do without knowing something else, and what she asked him. */
  open?: Array<{ said: string; asked: string }>;
  /** What she did with what he said. */
  deed?: Deed;
  /** Every tool she used, to explain it. */
  steps?: Step[];
  model?: string;
  /** How she failed: it goes to her record of mistakes. */
  slip?: { kind: 'presume' | 'vacio' | 'modelo'; error?: unknown };
}

export function* say(reply: Reply, words: string): Generator<ChatEvent> {
  if (!words) return;
  const delta = reply.text && !/\s$/.test(reply.text) && !/^\s/.test(words) ? ` ${words}` : words;
  reply.text += delta;
  yield { type: 'text', delta };
}

export function* show(reply: Reply, cards: Card[] = []): Generator<ChatEvent> {
  for (const card of cards) {
    reply.cards.push(card);
    yield { type: 'card', card };
  }
}

// ---------------------------------------------------------------- thinking

const DID = '(?:apuntad|anotad|añadid|puest|borrad|quitad|cambiad|movid|marcad|guardad|enviad|mandad|pedid|cread|cancelad|programad|encargad|activad|completad|recuperad)[oa]s?';
/** "Hecho", "Apuntado para el jueves", "te lo he puesto", "queda guardado", "te lo apunto", "te aviso a las cinco". */
const CLAIM = new RegExp(
  `^\\P{L}*(?:(?:vale|ok|perfecto|genial|bien)\\P{L}+)?(?:hecho|listo|ya está|${DID})(?!\\p{L})|(?<!\\p{L})(?:he|dejo|quedan?) ${DID}|(?<!\\p{L})(?:l[oa]s? (?:apunto|anoto|pongo|cambio|muevo|borro|quito|guardo|marco|mando|envío|añado|programo|encargo|recuerdo)|te (?:aviso|avisaré|recordaré|recuerdo))(?!\\p{L})`,
  'iu',
);
/** She says something is done. Without a tool behind it, it is not true. */
export const claimsDone = (text: string): boolean =>
  text.split(/(?<=[.!?…\n])\s*/).some((sentence) => !sentence.includes('?') && !/^\P{L}*(?:no|si|cuando)(?!\p{L})/iu.test(sentence) && CLAIM.test(sentence));
const NOT_DONE =
  '<situacion>Todavía no has usado ninguna herramienta para eso, así que no está hecho. Si lo ha pedido ahora, hazlo con la herramienta. Si hablabas de algo anterior, contesta sin que parezca que lo acabas de hacer.</situacion>';

/** One request and nothing more: "apunta leche", not "apunta leche y dime qué tengo". */
export const oneThing = (said: string): boolean => said.length > 0 && said.length <= 70 && !/[,;:.?¿]\s*\S|\n|\b(?:y|e|ademas|tambien|luego|despues|pero|que|como|cuanto|cuando|si)\b/.test(fold(said));

/** It changes nothing. The tools that both look and change things say which with `hacer`. */
const onlyLooks = ({ name, args }: { name: string; args?: Record<string, unknown> }): boolean =>
  Boolean(findTool(name)?.readOnly) || /^(?:ver|buscar|leer|comparar|que_toca|progreso)$/.test(String(args?.hacer));

/** How several things take turns: everyone thinks at once, the tools are used in the order he said, and it is all saved together. */
interface Lane {
  /** Resolves when it is its turn to use its tools. */
  enter(writes: boolean): Promise<void>;
  /** It has used them. Resolves when everything is saved: before that, nothing is done. */
  leave(): Promise<void>;
}

interface Thought {
  said: string;
  files?: readonly Attachment[];
  doc: ChatDoc;
  reply: Reply;
  ctx: Context;
  signal?: AbortSignal;
}

/** What has been spent today. Past three times the budget there is no more until tomorrow. */
export function usedToday({ usage }: ChatDoc, { now, timeZone }: Context): number {
  const used = usage.day === dayOf(now, timeZone) ? usage.tokens : 0;
  if (used > env.dailyTokens * 3)
    throw new ApiError(429, 'quota', 'Hoy ya hemos hablado tanto que he llegado a mi tope de gasto. Mañana vuelvo a empezar; si te corre prisa, sube HELEN_DAILY_TOKENS en Vercel.', { retry: false });
  return used;
}

export async function* think({ said, files, doc, reply, ctx, signal, lane }: Thought & { lane?: Lane }): AsyncGenerator<ChatEvent> {
  const light = usedToday(doc, ctx) > env.dailyTokens || overMonthlyCap(ctx);
  const hard = said.length > 300 || Boolean(files?.length);

  const mine: Part[] = [{ text: situation(ctx) }, ...(files ?? []).map(({ mime, data }): Part => ({ inlineData: { mimeType: mime, data } })), { text: said || 'Mira esto.' }];
  const tools = toolDeclarations(ctx);
  // The ones that only come out because of what he says tell which mistakes of hers are near.
  mine[0] = { text: situation(ctx, undefined, tools.map(({ name }) => name).filter((name) => findTool(name)?.when)) };
  const contents: Content[] = [...(ctx.agent ? [] : history(doc)), { role: 'user', parts: mine }];
  let confirmed = false;
  let corrected = false;
  /** She has just told what she did. The model is still asked, in case there was something else in what he said. */
  let told = false;
  /** She did something a moment ago: "ya te lo he apuntado" may be about that. */
  const recent = doc.turns.slice(-6).some((turn) => turn.cards?.length);
  /** A reminder that came up with this: he cannot lose it because the model fails. */
  const reminded = reply.text;
  let waiting = lane;
  const deed: Deed = { said, calls: [] };

  try {
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const words = generate({ system: rules(ctx.channel), contents, tools, light, hard: hard || corrected, signal });
      // The first sentence waits until it is known whether it claims something that no tool has done.
      let held: string | null = confirmed || (corrected && recent) ? null : '';
      let claims = false;
      let answer: Answer;
      let first = true;
      for (;;) {
        const next = await words.next();
        if (next.done) {
          answer = next.value;
          break;
        }
        if (claims || told) continue;
        if (held === null) {
          if (first) yield* say(reply, next.value);
          else {
            reply.text += next.value;
            yield { type: 'text', delta: next.value };
          }
          first = false;
          continue;
        }
        held += next.value;
        if (held.length < 100 && !(held.length > 25 && /[.!?…]\s|\n/.test(held))) continue;
        claims = claimsDone(held);
        if (!claims) {
          yield* say(reply, held);
          held = null;
          first = false;
        }
      }
      reply.tokens += answer.tokens;
      reply.model = answer.model;
      if (held && !claims) claims = claimsDone(held);
      if (held && !claims) yield* say(reply, held);
      contents.push(answer.content);

      if (!answer.calls.length) {
        if (told) break;
        if (claims) reply.slip = { kind: 'presume' };
        if (claims && !corrected) {
          corrected = true;
          contents.push({ role: 'user', parts: [{ text: NOT_DONE }] });
          continue;
        }
        if (claims) {
          deed.lost = true;
          yield* say(reply, 'Eso no lo he llegado a hacer. ¿Me lo dices de otra manera?');
        }
        if (/MALFORMED_FUNCTION_CALL|UNEXPECTED_TOOL_CALL/.test(answer.finish) && reply.text === reminded && step < 2) {
          contents.pop();
          continue;
        }
        break;
      }
      // The first ones say how she understood him; the ones after, how she got there.
      if (!deed.calls.length) deed.calls = answer.calls.map(callOf);
      const results: Part[] = [];
      const sayings: string[] = [];
      const turn = waiting;
      waiting = undefined;
      await turn?.enter(!answer.calls.every(onlyLooks));
      for (const call of answer.calls) {
        const tool = findTool(call.name);
        if (tool?.status) yield { type: 'status', label: tool.status, ...speaks(ctx, [call.name]) };
        const outcome = await runTool(call.name, call.args ?? {}, ctx);
        (reply.steps ??= []).push(stepOf(call.name, call.args, outcome.result));
        if (failed(outcome)) deed.failed = true;
        else if (!onlyLooks(call) && !outcome.ask) confirmed = true;
        yield* show(reply, outcome.cards);
        if (outcome.done) sayings.push([outcome.done, missed(outcome.cards, ctx)].filter(Boolean).join(' '));
        let result = outcome.result;
        if (outcome.ask && reply.asked.length) result = { error: 'Ya hay otra pregunta en este turno. Haz solo esa y esto se lo propones después.' };
        else if (outcome.ask) reply.asked.push(outcome.ask);
        results.push({ functionResponse: { id: call.id, name: call.name, response: result && typeof result === 'object' && !Array.isArray(result) ? result : { resultado: result } } });
      }
      await turn?.leave();
      contents.push({ role: 'user', parts: results });
      // The question is already written: no need to pay for the model to say it again.
      if (reply.asked.length && answer.calls.length === 1 && !confirmed && reply.text === reminded) break;
      told = sayings.length === answer.calls.length && reply.text === reminded;
      // The end of line lets the voice start: nothing else may come.
      if (told) yield* say(reply, `${[...new Set(sayings)].join(' ')}\n`);
      // The Echo and Siri wait for the whole answer, and not for long. And in a short sentence there was nothing else.
      if (told && (lane || ctx.channel === 'alexa' || ctx.channel === 'siri' || oneThing(said))) break;
    }
  } catch (error) {
    if (reminded && reply.text === reminded && !reply.cards.length && !signal?.aborted) {
      reply.slip = { kind: 'modelo', error };
      return yield* say(reply, toApiError(error).message);
    }
    // Words failed after doing things: he has to know what was done.
    if (!(signal?.aborted || (error instanceof ApiError && (reply.cards.length || confirmed || reply.asked.length)))) throw error;
    if (!signal?.aborted) reply.slip = { kind: 'modelo', error };
  }
  if (signal?.aborted) return;
  if (reply.text === reminded && !reply.asked.length) {
    const done = plain(reply.cards, ctx) || (confirmed ? 'Hecho.' : '');
    if (!done) {
      deed.lost = true;
      reply.slip = { kind: 'vacio' };
    }
    yield* say(reply, done || 'Me he quedado en blanco. ¿Me lo dices de otra manera?');
  }
  reply.deed = deed;
}

const gate = <T = void>() => {
  let open!: (value: T) => void;
  return { pass: new Promise<T>((resolve) => (open = resolve)), open };
};

/** One card for everything that has been noted, and not one for each thing. */
function together(cards: Card[]): Card[] {
  const out: Card[] = [];
  for (const card of cards) {
    const i = out.findIndex((other) => (card.kind === 'tasks' && other.kind === 'tasks' && other.action === card.action && card.action !== 'found') || (card.kind === 'money' && other.kind === 'money' && other.title === card.title && Boolean(card.movements && other.movements)));
    const other = out[i];
    if (card.kind === 'tasks' && other?.kind === 'tasks') {
      const items = [...other.items, ...card.items.filter(({ id }) => !other.items.some((item) => item.id === id))];
      out[i] = { ...other, title: other.title === card.title && other.title && !/^\d/.test(other.title) ? other.title : `${items.length} cosas`, items };
    } else if (card.kind === 'money' && other?.kind === 'money') out[i] = { ...other, movements: [...other.movements!, ...card.movements!], gone: [...(other.gone ?? []), ...(card.gone ?? [])] };
    else out.push(card);
  }
  return out;
}

/** Who is on it: the ones whose tools come out because of what he says, and not the ones that are always there. */
function crewOf(things: Thing[], ctx: Context): string {
  const offered = (said: string) => toolDeclarations({ ...ctx, said }).map(({ name }) => name);
  const always = offered('…');
  const names = new Set(things.flatMap(({ said }) => offered(said)).filter((name) => !always.includes(name)).map(ownerOf));
  const crew = TEAM.filter(({ id }) => names.has(id)).map(({ name }) => name);
  return crew.length ? `${crew.length === 1 ? 'va' : 'van'} ${listed(crew)}` : 'voy con ellas';
}

/** Each thing with its own tools and its own answer. What she needs to know goes at the end, when the rest is already done. */
export async function* several({ things, files, doc, reply, ctx, signal }: Omit<Thought, 'said'> & { things: Thing[] }): AsyncGenerator<ChatEvent> {
  yield { type: 'status', label: `Son ${things.length} cosas: ${crewOf(things, ctx)}` };
  const gates = things.map(() => ({ ready: gate<boolean>(), mine: gate(), left: gate() }));
  const saved = gate();
  const over = new Set<number>();
  const runs = things.map(async ({ said, file }, i): Promise<{ part: Reply; error?: unknown }> => {
    const { ready, mine, left } = gates[i]!;
    const part: Reply = { text: '', cards: [], tokens: 0, asked: [] };
    const lane: Lane = {
      async enter(writes) {
        ready.open(writes);
        await (writes ? mine.pass : saved.pass);
      },
      async leave() {
        left.open();
        await saved.pass;
      },
    };
    try {
      const own = { ...ctx, said, files: file ? ctx.files : undefined, others: { ...ctx.others } };
      // The conversation is already in the words of each thing: it needs nothing else from before.
      for await (const _ of think({ said, files: file ? files : undefined, doc: { ...doc, turns: [] }, reply: part, ctx: own, signal, lane }));
      ctx.others.now ||= own.others.now;
      return { part };
    } catch (error) {
      return { part, error };
    } finally {
      ready.open(false);
      left.open();
      over.add(i);
    }
  });

  const writes = await Promise.all(gates.map(({ ready }) => ready.pass));
  const inOrder = async () => {
    for (const [i, { mine, left }] of gates.entries()) {
      if (!writes[i]) continue;
      mine.open();
      await left.pass;
    }
  };
  // If it cannot be saved this throws, and nobody has said that anything was done.
  await (ctx.store.batch?.(inOrder) ?? inOrder());
  saved.open();
  await new Promise((resolve) => setTimeout(resolve));

  const cards: Card[] = [];
  const questions: NonNullable<Reply['open']> = [];
  const lost: Array<{ said: string; error: unknown }> = [];
  const dash = things.length > 2 && ctx.channel !== 'alexa' && ctx.channel !== 'siri' ? '- ' : '';
  // What is done is told already; what still needs words comes after.
  for (const i of [...things.keys()].sort((a, b) => Number(over.has(b)) - Number(over.has(a)))) {
    const { part, error } = await runs[i]!;
    const { said } = things[i]!;
    reply.tokens += part.tokens;
    if (part.steps) (reply.steps ??= []).push(...part.steps);
    reply.model = part.model ?? reply.model;
    reply.slip = part.slip ?? reply.slip;
    cards.push(...part.cards);
    reply.asked.push(...part.asked);
    const text = part.text.trim();
    if (error) lost.push({ said, error });
    else if (/\?["»”)]*$/.test(text)) questions.push({ said, asked: text });
    else if (text) yield* say(reply, `${text.includes('\n') ? '' : dash}${text}\n`);
  }
  if (signal?.aborted) return;
  if (lost.length === things.length) throw lost[0]!.error;
  yield* show(reply, together(cards));
  if (lost.length) yield* say(reply, `${reply.text ? '\n' : ''}Con esto no he podido: «${lost.map(({ said }) => said).join('», «')}». Dímelo otra vez en un momento.\n`);
  if (questions.length) yield* say(reply, `${reply.text ? '\n' : ''}${questions.map(({ asked }) => (questions.length > 1 ? dash : '') + asked).join('\n')}`);
  reply.open = questions;
}

/** What was still to come when he said it and has gone by while it waited for the connection. */
function missed(cards: Card[] = [], { saidAt, now, timeZone }: Context): string {
  if (!saidAt) return '';
  const all = cards.flatMap((card) => (card.kind === 'tasks' && /^(?:created|updated)$/.test(card.action) ? card.items.map(({ title, due, allDay }) => ({ title, at: due, allDay })) : card.kind === 'events' && card.action === 'created' ? card.items.map(({ title, start, allDay }) => ({ title, at: start, allDay })) : []));
  const gone = all.filter(({ at, allDay }) => at && (allDay ? dayOf(at, timeZone) < dayOf(now, timeZone) : Date.parse(at) < now.getTime()));
  return !gone.length ? '' : gone.length === all.length ? 'Eso ya ha pasado.' : `De eso ya ha pasado: ${listed(gone.map(({ title }) => title))}.`;
}

export const failed = ({ result }: ToolOutcome): boolean => Boolean(result && typeof result === 'object' && 'error' in result);

/** The conversation as the model reads it: only words, joined when the same one spoke twice. */
export function history({ turns }: Pick<ChatDoc, 'turns'>): Content[] {
  const out: Content[] = [];
  for (const { role, text, files } of turns.slice(-VERBATIM)) {
    const all = `${files?.length ? `[Adjuntó ${files.join(', ')}] ` : ''}${text}`.trim();
    // Of a long one, how it began and how it ended: that is where her questions are.
    const words = all.length > 700 ? `${all.slice(0, 350)} […] ${all.slice(-350)}` : all;
    if (!words) continue;
    const who = role === 'user' ? 'user' : 'model';
    if (out.at(-1)?.role === who) out.at(-1)!.parts[0]!.text += `\n${words}`;
    else if (out.length || who === 'user') out.push({ role: who, parts: [{ text: words }] });
  }
  return out;
}

/** What was done, without the model: for when it is not there to say it. */
export function plain(cards: Card[], { now, timeZone }: Pick<ToolContext, 'now' | 'timeZone'>): string {
  const DID = { created: 'Apuntado', completed: 'Hecho', updated: 'Cambiado', deleted: 'Borrado', found: '' };
  return cards
    .flatMap((card) => {
      if (card.kind === 'tasks') {
        const dated = card.action !== 'completed' && card.action !== 'deleted' && card.items.some(({ due }) => due);
        const names = card.items.slice(0, 5).map(({ title, due, allDay }) => (due && dated ? `${title}, ${sayWhen(due, allDay, now, timeZone)}` : title));
        const more = card.items.length > 5 ? [`${card.items.length - 5} más`] : [];
        return [`${DID[card.action] || card.title}: ${dated ? [...names, ...more].join('; ') : listed([...names, ...more])}.`];
      }
      if (card.kind === 'events') return [`${card.title}: ${card.items.slice(0, 5).map(({ title, start, allDay }) => `${title}, ${sayWhen(start, allDay, now, timeZone)}`).join('; ')}.`];
      return [];
    })
    .join(' ');
}

