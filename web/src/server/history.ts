/** Everything she has changed of his, by what he said, with a button or by herself, and the way back of each thing. */
import type { HistoryLine } from '../lib/contract.ts';
import { listed } from '../lib/money.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { noteDown, type DocUndo } from './docs.ts';
import { NO_INBOX } from './inbox.ts';
import { likeness, type Undo } from './tasks.ts';
import { ToolError, type ToolContext } from './tool.ts';

type Entry = Omit<HistoryLine, 'can'> & { undo?: Array<Undo | DocUndo> };
export interface HistoryDoc {
  entries: Entry[];
}
export const NO_HISTORY: HistoryDoc = { entries: [] };

const KEEP = 80;
/** One entry with more than this is only told: bringing a whole file of accounts has its own way back. */
const HEAVY = 30_000;
/** All of it together. The oldest ones lose their way back first. */
const TOTAL = 150_000;

const isDoc = (entry: Undo | DocUndo): entry is DocUndo => 'doc' in entry;
const some = (names: string[]): string => listed([...names.slice(0, 3).map((name) => name.trim().slice(0, 60)), ...(names.length > 3 ? [`${names.length - 3} más`] : [])]);

/** His mail is told by what was decided: "Netflix: se queda como está." */
function decided(ctx: Context, undo: DocUndo[]): string {
  const { matters, rules } = ctx.docs.read('inbox', NO_INBOX);
  const lines = undo.filter(({ doc }) => doc === 'inbox').flatMap(({ field, drop, put }) =>
    field === 'matters'
      ? put.flatMap(({ id }) => matters.filter((matter) => matter.id === id).map(({ who, outcome }) => `${who}: ${outcome ? outcome.charAt(0).toLowerCase() + outcome.slice(1) : 'por decidir otra vez'}`))
      : [...rules.filter(({ id }) => drop.includes(id) || put.some((old) => old.id === id)).map(({ who }) => `Regla para el correo de ${who}`), ...put.filter(({ id }) => !rules.some((rule) => rule.id === id)).map(({ who }) => `Ya no decido sola lo de ${String(who)}`)],
  );
  return lines.length ? `${some(lines)}.` : '';
}

/** "Apuntado: leche y huevos. Borrado: pan." */
function tell(ctx: Context, undo: Array<Undo | DocUndo>): string {
  const mail = undo.some((entry) => isDoc(entry) && entry.doc === 'inbox') ? decided(ctx, undo.filter(isDoc)) : '';
  const { made, gone, changed } = ctx.docs.changes(undo.filter((entry): entry is DocUndo => isDoc(entry) && entry.doc !== 'inbox'));
  const done: string[] = [];
  for (const entry of undo) {
    if (isDoc(entry)) continue;
    const now = ctx.tasks.raw(entry.id);
    const title = String(now?.title ?? entry.before?.title ?? '');
    if (!title) continue;
    if (!entry.before || entry.before.deleted_at) made.push(title);
    else if (now?.deleted_at) gone.push(title);
    else if (now?.status === 'completed' && entry.before.status !== 'completed') done.push(title);
    else changed.push(title);
  }
  const line = (what: string, names: string[]) => (names.filter(Boolean).length ? `${what}: ${some(names.filter(Boolean))}.` : '');
  return [mail, line('Apuntado', made), line('Hecho', done), line('Cambiado', changed), line('Borrado', gone)].filter(Boolean).join(' ').slice(0, 300);
}

/**
 * Writes down what this request has changed. `what`: what to say when there is nothing to take back, like a message
 * that has gone out. Answers with its id only when it can be undone.
 */
export async function record(ctx: Context, by: HistoryLine['by'], { said, what = '', only, head, who = [...ctx.crew] }: { said?: string; what?: string; only?: ReadonlySet<string>; head?: string; who?: HistoryLine['who'] } = {}): Promise<string | null> {
  const all: Array<Undo | DocUndo> = [...ctx.tasks.undo(), ...ctx.docs.undo().filter(({ doc }) => !only || only.has(doc))].slice(0, 60);
  const told = (all.length && tell(ctx, all)) || what;
  if (!told) return null;
  const text = [head, told].filter(Boolean).join('. ');
  const undo = all.length && JSON.stringify(all).length <= HEAVY ? all : undefined;
  const entry: Entry = { id: newId(), at: ctx.now.toISOString(), by, what: text.slice(0, 300), ...(said?.trim() ? { said: said.trim().slice(0, 120) } : {}), ...(who.length ? { who } : {}), ...(undo ? { undo } : {}) };
  await noteDown(ctx.docs, 'history', NO_HISTORY, (doc) => {
    let left = TOTAL;
    const entries = [...doc.entries, entry].slice(-KEEP).reverse().map(({ undo: way, ...rest }): Entry => {
      left -= way ? JSON.stringify(way).length : 0;
      return way && left >= 0 ? { ...rest, undo: way } : rest;
    });
    return { entries: entries.reverse() };
  });
  return undo ? entry.id : null;
}

/** The last things, the newest first. */
export const readHistory = (ctx: Pick<ToolContext, 'docs'>): HistoryLine[] =>
  ctx.docs.read('history', NO_HISTORY).entries.toReversed().slice(0, 50).map(({ undo, ...entry }) => ({ ...entry, ...(undo && !entry.undone ? { can: true as const } : {}) }));

/** Takes one of them back, whenever it was. What has been changed since then stays as it is. */
export async function undoOne(ctx: Context, id: string): Promise<{ entry: HistoryLine; skipped: number }> {
  const entry = ctx.docs.read('history', NO_HISTORY).entries.find((one) => one.id === id);
  if (!entry?.undo || entry.undone) throw new ToolError(entry?.undone ? 'Eso ya está deshecho.' : 'Eso ya no se puede deshacer.');
  const { items, skipped } = await ctx.tasks.revert(entry.undo.filter((one): one is Undo => !isDoc(one)));
  const lists = await ctx.docs.revert(entry.undo.filter(isDoc));
  if (!items.length && !lists.back.length && !lists.gone.length) throw new ToolError('Eso ha cambiado después: ya no se puede deshacer sin pisar lo nuevo.');
  await undone(ctx, (one) => one.id === id);
  const { undo: _, ...line } = entry;
  return { entry: line, skipped: skipped + lists.skipped };
}

const key = (one: Undo | DocUndo): string => (isDoc(one) ? `${one.doc} ${one.field} ${[...one.drop, ...one.put.map(({ id }) => id)].sort().join()}` : `${one.id} ${one.version}`);
/** The last thing he asked for has just been taken back: its line does not offer it again. */
export const undoneTurn = (ctx: Context, way: Array<Undo | DocUndo>): Promise<unknown> => {
  const keys = way.map(key).sort().join('|');
  return undone(ctx, ({ undo }) => undo?.map(key).sort().join('|') === keys);
};

const undone = (ctx: Context, is: (entry: Entry) => boolean): Promise<unknown> =>
  ctx.docs.update('history', NO_HISTORY, (doc) => ({ entries: doc.entries.map((entry) => { if (!is(entry)) return entry; const { undo: _, ...rest } = entry; return { ...rest, undone: true as const }; }) }));

/** The one he means by its words, the newest first. */
export const findDone = (ctx: Context, words: string): HistoryLine | undefined =>
  readHistory(ctx).filter(({ can }) => can).map((line) => ({ line, score: likeness(`${line.what} ${line.said ?? ''}`, words) })).filter(({ score }) => score >= 0.6).sort((a, b) => b.score - a.score || b.line.at.localeCompare(a.line.at))[0]?.line;
