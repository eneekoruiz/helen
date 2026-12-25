/**
 * What she remembers of long ago. Everything they say to each other is kept in his journal of Recordatorios, and one
 * search looks at the same time there and in all the rest of his: what he did, ate, paid, noted or told her.
 */
import type { Turn } from '../lib/contract.ts';
import { dietOn, MOMENTS, WEEK } from '../lib/diet.ts';
import { tellEntry } from '../lib/logs.ts';
import { euros, listed, rhythm, tell } from '../lib/money.ts';
import type { Context } from './context.ts';
import { readFood } from './diet.ts';
import { NO_CHAT, NO_CONTACTS, NO_MEMORY } from './docs.ts';
import { redact } from './env.ts';
import { nextBirthday } from './extras/birthdays.ts';
import { googleEvents } from './google/calendar.ts';
import { listOf, stamps } from './lists.ts';
import { readLogs } from './logs.ts';
import { readMoney } from './money.ts';
import { likeness, tokens } from './tasks.ts';
import { DAY, dayOf, daysBetween, sayDay, sayWhen } from './time.ts';
import { remembered } from './tools/biblioteca.ts';
import { SECRET } from './tools/vida.ts';
import { fold, type Span } from './when.ts';

// ---------------------------------------------------------------- keeping it

/** A code by itself or next to its name, as they come in a message to get in somewhere. */
const CODE = /\bclaves?\b|c[oó]digos?\b.{0,40}?\d{4}|\d{4}.{0,20}c[oó]digo|^\W*\d[\d\s-]{2,8}\d\W*$/i;
const hush = ({ text }: Pick<Turn, 'text'>): boolean => SECRET.test(text) || CODE.test(text);
/** Next to a password there may be one without its name: "¿de qué es?", "de Netflix, patata123". */
const NEAR = 4;

/**
 * Writes down what has just been said, only the words. What looks like a password, a code or a card is left out, and
 * what goes around it too. He already has his answer: if it cannot be kept, nothing else fails.
 */
export async function archive(ctx: Context, turns: Turn[]): Promise<void> {
  const fresh = new Set(turns.map(({ id }) => id));
  const talk = [...ctx.docs.read('chat', NO_CHAT).turns.filter(({ id }) => !fresh.has(id)), ...turns];
  const entries = turns
    .filter((turn) => turn.text.trim() && !talk.slice(Math.max(0, talk.indexOf(turn) - NEAR), talk.indexOf(turn) + 2).some(hush))
    .map(({ id, at, role, channel, text }) => ({ id: `talk-${id}`, kind: 'talk', at, text: redact(text).slice(0, 4000), data: { role, channel, turn: id }, updatedAt: at }));
  if (!entries.length) return;
  try {
    await ctx.store.journal.note(entries);
  } catch (error) {
    console.error('[helen] talk not kept:', error instanceof Error ? error.message : 'unknown');
  }
}

// ---------------------------------------------------------------- finding it

export interface Found {
  /** Null when it is not of any day: a phone number, a dish of his diet. */
  at: string | null;
  text: string;
  /** Its hour matters too. */
  hour?: boolean;
}
export interface Wanted {
  /** Only the ones that matter: "dentista", "regalo ane". Empty when he only asks about some days. */
  words: string[];
  span: Span | null;
}

const YEAR = 365 * DAY;
const bits = (...parts: Array<string | false | undefined>): string => parts.filter(Boolean).join(', ');
/** The Echo is in a room with more people: his accounts are only told there if he has said so. */
const hisMoney = (ctx: Context) => (ctx.channel === 'alexa' && !readMoney(ctx).aloud ? null : readMoney(ctx));

/** What has all the words or, if nothing has, what has some of them. */
async function anyOf<T>(words: string[], look: (q: string) => Promise<T[]>): Promise<T[]> {
  const whole = await look(words.join(' '));
  return whole.length || words.length < 2 ? whole : (await Promise.all(words.slice(0, 4).map(look))).flat();
}

/** His own questions have the same words as what he is looking for, and answer nothing. */
const ASKS = /\?|^\W*(?:(?:a ver|oye|y|pues|helen) )*(?:cuando|donde|quien|cuant[oa]s?|cual|en que|a quien|con quien|te acuerdas)\b/;
const line = (role: Turn['role'], text: string): string => `${role === 'user' ? 'él' : 'tú'}: ${text}`;

/**
 * Where she looks, by the name the model reads. To add another place: all there is in it, each thing with its date;
 * what has to do with the question is picked afterwards. `wanted` is only for the ones that search by themselves.
 */
export const SOURCES: Record<string, (ctx: Context, wanted: Wanted) => Found[] | Promise<Found[]>> = {
  tareas_y_citas: ({ tasks }) =>
    tasks.all().flatMap((task): Found[] => {
      const raw = tasks.raw(task.id)!;
      if (tasks.kind(task.listId) === 'library') return [];
      const name = bits(task.title, task.notes?.slice(0, 120));
      const event = tasks.kind(task.listId) === 'events';
      if (event && task.due) return [{ at: task.due, text: bits(name, 'cita'), hour: !task.allDay }];
      const last = Math.max(...stamps([0, raw.completed_at, ...(raw.completionHistory ?? []), ...(raw.weightLogs ?? []).map((log: { date?: string }) => log.date)]));
      return [
        ...(last ? [{ at: new Date(last).toISOString(), text: bits(name, 'hecho') }] : []),
        ...(task.done ? [] : [{ at: task.due, text: bits(name, 'pendiente'), hour: Boolean(task.due) && !task.allDay }]),
      ];
    }),
  citas_de_google: async (ctx, { words, span }) => {
    if (ctx.google !== 'connected' || ctx.demo) return [];
    const [from, to] = [span?.from ?? new Date(ctx.now.getTime() - 2 * YEAR), span?.to ?? new Date(ctx.now.getTime() + YEAR)];
    const events = await anyOf(words, (q) => googleEvents(ctx.docs, from, to, ctx.timeZone, q));
    return events.map(({ title, start, location, allDay }) => ({ at: start, text: bits(title, location && `en ${location}`), hour: !allDay }));
  },
  que_ha_hecho: ({ store, tasks }) =>
    [...store.data.tasks.values()]
      .filter((raw) => !raw.deleted_at && raw.title && tasks.kind(listOf(raw)) === 'log')
      .map((raw) => ({ at: raw.dueDate ?? raw.completed_at ?? raw.created_at ?? null, text: bits(raw.title, raw.description, raw.people?.length && `con ${listed(raw.people)}`) })),
  series_peliculas_y_libros: remembered,
  comidas: ({ docs }) => readFood(docs).meals.map(({ at, text, kcal }) => ({ at, text: bits(text, kcal ? `${kcal} kcal` : '') })),
  dieta: ({ docs, now, timeZone }) => {
    const { diets } = readFood(docs);
    const current = dietOn(diets, dayOf(now, timeZone));
    return diets.flatMap((diet) =>
      diet.meals.map(({ text, moment, days }) => ({ at: null, text: `${text}: ${MOMENTS[moment].the} de ${days.length ? listed(days.map((day) => WEEK[day - 1]!)) : 'cada día'} en ${diet === current ? 'su dieta' : `una dieta de antes, «${diet.name}»`}` })),
    );
  },
  cuentas: (ctx) =>
    (hisMoney(ctx)?.movements ?? []).map((m) => {
      const { title, note } = tell(m);
      return { at: m.at, text: bits(title, euros(m.total), note) };
    }),
  lo_que_se_repite_en_sus_cuentas: (ctx) => (hisMoney(ctx)?.fixed ?? []).map((item) => ({ at: null, text: `${bits(tell({ ...item, at: '' }).title, euros(item.total))} ${rhythm(item)}` })),
  cuadernos: ({ docs }) => readLogs(docs).flatMap((book) => book.entries.map((entry) => ({ at: entry.at, text: bits(book.name, tellEntry(book, entry)) }))),
  contactos: ({ docs, now, timeZone }) => {
    const today = dayOf(now, timeZone);
    return docs.read('contacts', NO_CONTACTS).contacts.map(({ name, role, phone, email, birthday, notes }) => ({ at: null, text: bits(name, role, phone, email, birthday && `cumple años ${sayDay(nextBirthday(birthday, today), today)}`, notes) }));
  },
  lo_que_sabes_de_el: ({ docs }) =>
    docs.read('memory', NO_MEMORY).facts.flatMap(({ at, text, by, history }) => [
      { at, text: by ? `${text} (lo dijo ${by})` : text },
      ...(history ?? []).map((old) => ({ at: old.at, text: `antes: ${old.text}${old.by ? ` (lo dijo ${old.by})` : ''}` })),
    ]),
  hablado: async (ctx, { words, span }) => {
    // The ends of a word change ("dentistas", "regalé"): its beginning is what is looked for.
    const stems = words.map((word) => (word.length > 5 ? word.slice(0, -2) : word));
    const kept = await anyOf(stems, (q) => ctx.store.journal.search({ q, limit: 60, ...span }));
    return [
      ...kept.map(({ kind, at, text, data }) => ({ at, text: kind === 'talk' ? line(data.role, text) : text })),
      // The last of it may not be in the journal yet.
      ...ctx.docs.read('chat', NO_CHAT).turns.filter((turn) => turn.text && !hush(turn)).map(({ role, at, text }) => ({ at, text: line(role, text) })),
    ].filter(({ text }) => !(text.startsWith('él: ') && ASKS.test(fold(text.slice(4)))) && (hisMoney(ctx) || !/€|\beuros?\b/.test(text)));
  },
};

/** What each place gives, at most. */
const EACH = 5;

/** Of a long text, the part where the first of the words is. */
function around(whole: string, [word = '']: string[]): string {
  const text = whole.replace(/\s+/g, ' ');
  if (text.length <= 240) return text;
  const from = Math.max(0, fold(text).indexOf(word.slice(0, 4)) - 90);
  return `${from ? '…' : ''}${text.slice(from, from + 220)}…`;
}

/** "hace 40 días, el 12 de noviembre": without the first part nobody knows which May it was. */
function sayAt({ at, hour }: Found, { now, timeZone }: Context): string {
  if (!at) return '';
  const days = daysBetween(dayOf(now, timeZone), dayOf(at, timeZone));
  return `${Math.abs(days) < 2 ? '' : `${days < 0 ? 'hace' : 'dentro de'} ${Math.abs(days)} días, `}${sayWhen(at, !hour, now, timeZone)}: `;
}

/** The ones with all the words go first and, among them, the ones closest to today. */
function pick(items: Found[], { words, span }: Wanted, ctx: Context): string[] {
  const { now } = ctx;
  const far = ({ at }: Found) => (at ? Math.abs(now.getTime() - Date.parse(at)) : Infinity);
  const wanted = words.join(' ');
  return [...new Map(items.map((item) => [`${item.at} ${item.text}`, { ...item, at: Date.parse(item.at ?? '') ? item.at : null }])).values()]
    .filter(({ at }) => !span || (at && new Date(at) >= span.from && new Date(at) < span.to))
    .map((item) => ({ item, score: wanted ? likeness(item.text, wanted) : 1 }))
    // With only some of the words, one of them has to be exactly there: "regalo" is not "regar".
    .filter(({ item, score }) => score >= 1 || (score > 0 && tokens(item.text).some((word) => words.includes(word))))
    .sort((a, b) => Number(b.score >= 1) - Number(a.score >= 1) || far(a.item) - far(b.item) || b.score - a.score)
    .slice(0, EACH)
    .map(({ item }) => sayAt(item, ctx) + around(item.text, words));
}

/** Words of a question, and not of what he is looking for. */
const ASKING = new Set('cuando donde quien quienes cual cuales cuanto cuanta cuantos cuantas como ultima ultimo ultimas ultimos vez veces fui fue hice hizo hecho dije dijo dicho hable hablamos hablado quede quedamos quedado paso acerca sobre hubo habia algo'.split(' '));
export function wordsOf(text: string): string[] {
  const all = tokens(text);
  const useful = all.filter((word) => !ASKING.has(word));
  return useful.length ? useful : all;
}

/** Looks everywhere at once. `blind`: the places that did not answer. */
export async function searchAll(ctx: Context, wanted: Wanted): Promise<{ found: Record<string, string[]>; blind: string[] }> {
  const found: Record<string, string[]> = {};
  const blind: string[] = [];
  await Promise.all(
    Object.entries(SOURCES).map(async ([name, look]) => {
      // Its place is kept from the start, so that they always come out in the same order.
      found[name] = [];
      try {
        found[name] = pick(await look(ctx, wanted), wanted, ctx);
      } catch (error) {
        console.error(`[helen] memory, ${name}:`, error instanceof Error ? redact(error.message) : 'unknown');
        blind.push(name);
      }
    }),
  );
  return { found: Object.fromEntries(Object.entries(found).filter(([, items]) => items.length)), blind };
}
