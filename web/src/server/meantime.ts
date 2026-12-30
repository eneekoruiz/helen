/**
 * His tasks while Recordatorios does not answer: the last ones she saw and, over them, what he has changed since.
 * The day it answers, each change goes there: only what he touched, over what there is by then.
 */
import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { Context } from './context.ts';
import { canonical } from './crypto.ts';
import { ApiError } from './http.ts';
import { HIDDEN, listKind, listOf } from './lists.ts';
import { emptySnapshot, type Change, type Raw, type Snapshot } from './recordatorios.ts';
import { sayWhen } from './time.ts';
import { fold } from './when.ts';

/** They cannot be seen, not even the ones from before. */
export const blind = ({ store }: Pick<Context, 'store'>): boolean => Boolean(store.away && !store.away.seen);

/** Told next to his tasks while they are not the ones of now, so that she never takes for nothing what she cannot see. Null when they are. */
export function awayLine({ store, now, timeZone }: Pick<Context, 'store' | 'now' | 'timeZone'>, changed = false): string | null {
  if (!store.away) return null;
  if (changed) return 'Recordatorios no contesta: lo guardo yo y llegará a la app cuando vuelva.';
  return store.away.seen
    ? `Recordatorios no contesta: tus tareas son las de ${sayWhen(store.away.seen, false, now, timeZone)}, con lo que me has dicho desde entonces.`
    : 'Recordatorios no contesta y no tengo ninguna copia de tus tareas: ahora mismo no sé cuáles tienes.';
}
/** The same for a screen, with what is on its way. */
export function awayNotice(ctx: Pick<Context, 'store' | 'now' | 'timeZone'>): string | null {
  const line = awayLine(ctx);
  const waiting = ctx.store.away?.waiting;
  return line && [line, waiting === 1 ? 'Un cambio tuyo espera para ir a la app.' : waiting ? `${waiting} cambios tuyos esperan para ir a la app.` : ''].filter(Boolean).join(' ');
}

const KINDS = ['tasks', 'lists'] as const;
type Rows = Required<Change>;

export interface Waiting {
  id: string;
  kind: (typeof KINDS)[number];
  /** As it was before he changed it. Null: it is new. */
  was: Raw | null;
  is: Raw;
}
export interface MeantimeDoc {
  /** The last copy of his tasks: of when, what tells it apart from another one and where he was. */
  seen?: { at: string; print: string; lock: number; timeZone?: string };
  waiting?: Waiting[];
}
/** The document goes with every request: more than this is not a few things said while his app was down. */
export const MOST = 500;

const his = (rows: Map<string, Raw>): Raw[] => [...rows.values()].filter((row) => !row.deleted_at && !row.id.startsWith(HIDDEN));

/** Another one as soon as anything of his changes. */
export const printOf = ({ tasks, lists, sections, cycles, preferences }: Snapshot): string =>
  createHash('sha1').update(canonical([...[tasks, lists, sections, cycles].map((rows) => his(rows).map(({ id, version, updated_at }) => [id, version ?? updated_at ?? 0])), preferences])).digest('base64url');

export const pack = ({ tasks, lists, sections, cycles, preferences }: Snapshot): string =>
  deflateRawSync(JSON.stringify({ tasks: his(tasks), lists: his(lists), sections: his(sections), cycles: his(cycles), preferences })).toString('base64');

export function unpack(text: string): Snapshot {
  const { preferences, ...rows } = JSON.parse(inflateRawSync(Buffer.from(text, 'base64')).toString()) as Record<string, any>;
  return { ...emptySnapshot(), ...Object.fromEntries(Object.entries(rows).map(([kind, list]) => [kind, new Map((list as Raw[]).map((row) => [row.id, row]))])), preferences };
}

/** What he sees meanwhile. */
export function over(data: Snapshot, waiting: Waiting[] = []): Snapshot {
  const [tasks, lists] = KINDS.map((kind) => new Map([...data[kind], ...waiting.filter((one) => one.kind === kind).map(({ id, is }) => [id, is] as const)]));
  return { ...data, tasks: tasks!, lists: lists! };
}

/** What he changes now, with what was already waiting. */
export function wait(waiting: Waiting[] = [], change: Rows, data: Snapshot): Waiting[] {
  const all = new Map(waiting.map((one) => [`${one.kind} ${one.id}`, one]));
  for (const kind of KINDS)
    for (const is of change[kind]) {
      const before = all.get(`${kind} ${is.id}`);
      all.set(`${kind} ${is.id}`, { id: is.id, kind, was: before ? before.was : (data[kind].get(is.id) ?? null), is });
    }
  if (all.size > MOST) throw new ApiError(503, 'recordatorios', 'Recordatorios no responde y ya hay demasiados cambios esperándolo. Este no se ha guardado: repítelo cuando vuelva.', { retry: false });
  return [...all.values()];
}

/** Hers, not his. */
const OURS: ReadonlySet<string> = new Set(['id', 'version', 'updated_at', 'user_id']);
const isPlain = (value: unknown): value is unknown[] => Array.isArray(value) && value.every((item) => typeof item !== 'object');

/** Something he changed here, over what it says there by now. Each time he did a thing counts, here or there. */
function both(was: unknown, is: unknown, now: unknown): unknown {
  if (!isPlain(is) || !isPlain(now)) return is;
  const before = isPlain(was) ? was : [];
  return [...now.filter((one) => is.includes(one) || !before.includes(one)), ...is.filter((one) => !before.includes(one) && !now.includes(one))];
}

/** What is still to be told, without what has just been: meanwhile he may have changed something else, or the same again. */
export function pending(waiting: Waiting[] = [], told: Waiting[]): Waiting[] {
  const gone = new Set(told.map((one) => canonical(one)));
  return waiting.filter((one) => !gone.has(canonical(one)));
}

/** What Recordatorios has to be told, going by what it has now. Told twice, the second time there is nothing. */
export function deliver(waiting: Waiting[], data: Snapshot): Rows {
  const out: Rows = { tasks: [], lists: [] };
  const alive = (row: Raw) => !row.deleted_at && !row.id.startsWith(HIDDEN);
  /** A list that was made only because his could not be seen: what is in it goes to his. */
  const his = new Map<string, string>();
  for (const { id, kind, was, is } of waiting) {
    const what = listKind(id, is);
    const same = kind === 'lists' && !was && !data.lists.has(id) && what !== 'plain' && [...data.lists.values()].find((list) => alive(list) && listKind(list.id, list) === what);
    if (same) his.set(id, same.id);
  }
  const open = (row: Raw) => alive(row) && row.status !== 'completed';
  const told = (row: Raw) => `${listOf(row)} ${fold(String(row.title))} ${row.dueDate ?? ''}`;
  /** What he noted again without seeing that he already had it. */
  const there = new Set([...data.tasks.values()].filter(open).map(told));
  for (const { id, kind, was, is } of waiting) {
    const now = data[kind].get(id);
    if (!now) {
      if (was || his.has(id)) continue; // What was there and is not any more, he has erased.
      const row = kind === 'tasks' && his.has(listOf(is)) ? { ...is, categoryId: his.get(listOf(is)) } : is;
      if (kind === 'lists' || !open(row) || !there.has(told(row))) out[kind].push(row);
      continue;
    }
    // One of the lists the app makes by itself: it was already there, and as he wants it.
    if (kind === 'lists' && !was) continue;
    if (was && now.deleted_at && !was.deleted_at) continue;
    const next: Raw = { ...now };
    for (const field of new Set([...Object.keys(was ?? {}), ...Object.keys(is)]))
      if (!OURS.has(field) && canonical(was?.[field] ?? null) !== canonical(is[field] ?? null)) next[field] = both(was?.[field], is[field], now[field]);
    if (canonical(next) !== canonical(now)) out[kind].push(next);
  }
  return out;
}
