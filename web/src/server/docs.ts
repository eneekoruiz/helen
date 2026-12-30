/** The hidden documents of Helen in his Recordatorios account, and what each one holds. */
import type { Look } from '../lib/cara.ts';
import { createHash } from 'node:crypto';
import type { AgentPolicy, Automation, Contact, Diet, Errand, Fact, LogBook, LogEntry, Meal, Movement, PcJob, PcReport, Timer, Turn, Watch } from '../lib/contract.ts';
import { tellEntry } from '../lib/logs.ts';
import { euros, tell } from '../lib/money.ts';
import { contents, kept } from './cipher.ts';
import { canonical, newId } from './crypto.ts';
import { redact } from './env.ts';
import type { Deed } from './lessons.ts';
import type { Step } from '../lib/failures.ts';
import { HIDDEN } from './lists.ts';
import type { JournalEntry, Store } from './recordatorios.ts';
import type { Undo } from './tasks.ts';
import type { Ask, DocName, Docs } from './tool.ts';

export interface Pending extends Ask {
  id: string;
  /** Her turn that asks. A spoken "sí" only counts right after it; the button, until `until`. */
  turn: string;
  /** ISO instant after which his yes is worth nothing. */
  until: string;
  sign: string;
}

/** What she did in one turn, to be able to explain it or to write it down as a mistake. */
export interface Trace {
  /** Her turn. */
  turn: string;
  at: string;
  channel: string;
  said: string;
  steps: Step[];
  model?: string;
  /** Milliseconds. */
  ms?: number;
  /** She ended with a question: what he says next answers it. */
  asked?: true;
  device?: string;
}

export interface ChatDoc {
  /** The last ones. What falls off goes into `summary`. */
  turns: Turn[];
  summary?: string;
  /** Last turn the summary knows about. */
  summarized?: string;
  usage: { day: string; tokens: number; history?: Array<{ day: string; tokens: number }> };
  /** What she proposed and he has not answered. */
  pending?: Pending[];
  /** What was left undone in one of her turns until he answers her questions. */
  unknown?: { turn: string; items: Array<{ said: string; asked: string }> };
  /** What she did with his last message, until the next one tells whether it was what he wanted. */
  last?: Deed & { at: string };
  /** The last turns, the newest last. */
  trace?: Trace[];
  /** The last turn that changed something, to take it back. */
  undo?: Array<Undo | DocUndo>;
}
export const NO_CHAT: ChatDoc = { turns: [], usage: { day: '', tokens: 0 } };

export interface MemoryDoc {
  facts: Fact[];
}
export const NO_MEMORY: MemoryDoc = { facts: [] };
/** What fits in her head at once. */
export const MAX_FACTS = 80;

export interface MealsDoc {
  meals: Meal[];
}
export const NO_MEALS: MealsDoc = { meals: [] };
export const NO_DIET: { diets: Diet[] } = { diets: [] };

export type StoredJob = PcJob & {
  createdAt: string;
  /** Computer it is for. */
  device?: string;
  /** He named that computer: it waits for it. */
  fixed?: boolean;
  /** It went out in an answer to that computer. */
  sentAt?: string;
  /** Computers that said they cannot do it. */
  tried?: string[];
  /** He is waiting to hear how it ends. */
  tell?: boolean;
};
export interface PcDoc {
  /** `name` and `always` are what he sets from here; the rest, the last report. */
  devices: Record<string, { report: PcReport; at: string; name?: string; always?: boolean }>;
  jobs: StoredJob[];
  /** Tasks of his agents that were asked from here and have not finished. */
  asked?: string[];
  /** The ones he has removed: what they report is not looked at until he connects them again. */
  left?: string[];
  /** What is known here of their conversations. `closed` and `sent`: when he did it. `since`: when it began to work. `tried`: when it was told to go on by itself. */
  sessions?: Array<{ id: string; at: string; closed?: string; sent?: string; since?: string; tried?: string[] }>;
  /** The pace each one was told last. */
  power?: Record<string, import('../lib/bunker.ts').PerfMode>;
  /** And when, so that one that cannot change it is not told every minute. */
  powerTry?: Record<string, { mode: import('../lib/bunker.ts').PerfMode; at: string }>;
}
export const NO_PC: PcDoc = { devices: {}, jobs: [] };

/** Quiet hours for notices that are not loud. `max`: most of them in a day; 0 or missing is no limit. */
export interface Quiet {
  /** "HH:MM" on his wall clock. The same `from` and `to` means no quiet hours. */
  from: string;
  to: string;
  max?: number;
}

export interface SettingsDoc {
  /** `nextAt` is worked out when it is read. `since`: last time he changed it, so a new one does not run for an hour already gone. */
  automations: Array<Omit<Automation, 'nextAt'> & { since?: string }>;
  /** Built in ones he has deleted. */
  gone?: string[];
  timers: Timer[];
  policy: AgentPolicy;
  /** Which face she has. Without it, the usual one. */
  look?: Look;
  quiet?: Quiet;
  /** How hard his computers may work, when he has set it by hand. */
  perf?: import('../lib/bunker.ts').PerfMode;
  /** The recaps he has already looked at, the last ones. */
  recaps?: string[];
  /** ID de la carpeta privada de Drive para el relevo entre ordenadores. Sin él, el relevo está apagado. */
  relevoFolderId?: string;
}

export const NO_CONTACTS: { contacts: Contact[] } = { contacts: [] };
export const NO_ERRANDS: { errands: Errand[] } = { errands: [] };
export const NO_WATCHES: { watches: Watch[] } = { watches: [] };

export const docId = (name: DocName): string => `${HIDDEN}helen_${name}`;

/** The documents with lists of his: what changes there can be taken back. The rest is her own bookkeeping. */
const HIS: ReadonlySet<DocName> = new Set<DocName>(['meals', 'diet', 'cuerpo', 'money', 'logs', 'contacts', 'watches', 'memory', 'places', 'settings', 'inbox', 'grades', 'trips', 'lives', 'house', 'profesor', 'iniciativa', 'hogar', 'altavoz', 'permisos', 'ideas', 'ideasb', 'ideasc']);
type Item = { id: string } & Record<string, unknown>;
const items = (value: unknown): Item[] => (Array.isArray(value) ? value.filter((item): item is Item => typeof item?.id === 'string') : []);
/** What he would call it: a meal, a contact, a timer, a line of his accounts… */
function nameOf(item: Item): string {
  if (typeof item.total === 'number' && item.kind) return `${tell(item as unknown as Movement).title}, ${euros(item.total)}`;
  return String(item.text ?? item.name ?? item.what ?? item.label ?? '');
}

/** The lists of a document by their name. What there is in a notebook goes apart, so noting one thing does not keep a copy of the thousands before it. */
function listsOf(doc: Record<string, unknown>): Map<string, Item[]> {
  const all = new Map<string, Item[]>();
  for (const [field, value] of Object.entries(doc)) {
    for (const { id, entries } of items(value)) if (entries) all.set(`${field} ${id}`, items(entries));
    all.set(field, items(value).map((item) => (item.entries ? { ...item, entries: [] } : item)));
  }
  return all;
}

/** One list as it was before a turn: what appeared in it and what it had. */
export interface DocUndo {
  id: string;
  /** In his journal, `put` is what there was and what took its place. */
  doc: DocName | 'journal';
  /** "movements", or "books" and the id of a notebook for what there is in it. */
  field: string;
  drop: string[];
  put: Item[];
  /** How each of them was left, to know later whether something has changed it since. */
  mark?: Record<string, string>;
}
/** Enough to tell two versions of the same thing apart. What there is in a notebook has its own. */
const markOf = (item?: Item): string => (item ? createHash('sha1').update(canonical(item.entries ? { ...item, entries: [] } : item)).digest('base64url').slice(0, 10) : '');

interface Note {
  name: DocName;
  empty: object;
  change(doc: any): any;
}
/** What is for the record and waits to go out with the next thing that is written, by the copy of his data it belongs to. */
const notes = new WeakMap<Store, Note[]>();
/** From here on, what is for the record does not make a trip of its own: `letGo` takes what is left. */
export const hold = (store: Store): void => void (notes.has(store) || notes.set(store, []));
export async function letGo(store: Store): Promise<void> {
  await new StoreDocs(store).flush().catch((error: unknown) => console.error('[helen] apuntes:', redact(error instanceof Error ? error.message : 'unknown')));
  notes.delete(store);
}
/** Who has done what, how many times: nobody waits for it and losing it breaks nothing. `change` may run more than once. */
export async function noteDown<T extends object>(docs: Docs, name: DocName, empty: T, change: (doc: T) => T): Promise<void> {
  const waiting = docs instanceof StoreDocs && notes.get(docs.store);
  if (waiting) waiting.push({ name, empty, change });
  else await docs.update(name, empty, change, true);
}

export class StoreDocs implements Docs {
  readonly store: Store;
  private readonly before = new Map<DocName, Record<string, unknown>>();
  /** What this request has changed in his journal, by its id: what there was and what there is. */
  private readonly entries = new Map<string, [JournalEntry, JournalEntry]>();
  constructor(store: Store) {
    this.store = store;
  }

  /** Something of his with a date, in the journal that the app shows too. `old`: what there was. False when it could not be kept. */
  async keep(entries: JournalEntry[], old: JournalEntry[]): Promise<boolean> {
    if (!(await this.store.journal.note(entries))) return false;
    for (const entry of entries) this.entries.set(entry.id, [this.entries.get(entry.id)?.[0] ?? old.find(({ id }) => id === entry.id) ?? { ...entry, deleted: true }, entry]);
    return true;
  }

  /** How many documents and entries of his this request has changed. */
  get touched(): number {
    return this.before.size + this.entries.size;
  }

  /** What this request has changed in his lists and in his journal. */
  undo(): DocUndo[] {
    const entries = [...this.entries.values()].map(([was, is]): DocUndo => ({ id: newId(), doc: 'journal', field: is.kind, drop: [], put: [{ ...was }, { ...is }] }));
    const lists = [...this.before].flatMap(([doc, before]) => {
      const [was, is] = [listsOf(before), listsOf(this.read<Record<string, unknown>>(doc, {}))];
      return [...new Set([...was.keys(), ...is.keys()])].flatMap((field) => {
        const [old, now] = [was, is].map((lists) => new Map((lists.get(field) ?? []).map((item) => [item.id, item]))) as [Map<string, Item>, Map<string, Item>];
        const drop = [...now.keys()].filter((id) => !old.has(id));
        const put = [...old.values()].filter((item) => canonical(item) !== canonical(now.get(item.id)));
        return drop.length || put.length ? [{ id: newId(), doc, field, drop, put, mark: Object.fromEntries([...drop, ...put.map((item) => item.id)].map((id) => [id, markOf(now.get(id))])) }] : [];
      });
    });
    return [...entries, ...lists];
  }

  /** What this request has changed, by its name: what is new, what is no longer there and what is different. */
  changes(entries: DocUndo[] = this.undo()): { made: string[]; gone: string[]; changed: string[] } {
    const all = { made: [] as string[], gone: [] as string[], changed: [] as string[] };
    for (const { doc, field, drop, put } of entries) {
      if (doc === 'journal') {
        const [was, is] = put as unknown as [JournalEntry, JournalEntry];
        all[was.deleted ? 'made' : is.deleted ? 'gone' : 'changed'].push((is.deleted ? was : is).text);
        continue;
      }
      const [name, id] = field.split(' ') as [string, string?];
      const list = items(this.read<Record<string, unknown>>(doc, {})[name]);
      const book = id ? list.find((item) => item.id === id) : undefined;
      const now = new Map((id ? items(book?.entries) : list).map((item) => [item.id, item]));
      const called = (item: Item) => (id && book ? [String(book.name), tellEntry(book as unknown as LogBook, item as unknown as LogEntry)].filter(Boolean).join(': ') : nameOf(item));
      for (const one of drop) if (now.has(one)) all.made.push(called(now.get(one)!));
      for (const item of put) all[now.has(item.id) ? 'changed' : 'gone'].push(called(now.get(item.id) ?? item));
    }
    return all;
  }

  /**
   * Puts his lists back as they were and says what has returned and what has gone. A notebook comes back before what
   * there was in it. What has been changed after that is newer, so it stays: `skipped` counts it.
   */
  async revert(entries: DocUndo[]): Promise<{ back: string[]; gone: string[]; skipped: number }> {
    const back: string[] = [];
    const gone: string[] = [];
    let skipped = 0;
    // With the columns it has now: a column may go before what was noted in it.
    const books = items(this.read<Record<string, unknown>>('logs', {}).books);
    for (const { doc, field, drop: dropped, put: before, mark } of [...entries].reverse()) {
      if (doc === 'journal') {
        const [was, is] = before as unknown as [JournalEntry, JournalEntry];
        // Just after that change: what he has changed since then, here or in the app, is newer and stays.
        if (await this.keep([{ ...was, updatedAt: new Date(Date.parse(is.updatedAt) + 1).toISOString() }], [is])) (was.deleted ? gone : back).push(was.text);
        continue;
      }
      const [name, id] = field.split(' ') as [string, string?];
      let out: Item[] = [];
      let put = before;
      let book: Item | undefined;
      const swap = (list: Item[]): Item[] => {
        const now = new Map(list.map((item) => [item.id, item]));
        const same = (id: string): boolean => !mark || mark[id] === markOf(now.get(id));
        out = list.filter((item) => dropped.includes(item.id) && same(item.id));
        put = before.filter((item) => same(item.id));
        const old = new Map(put.map((item) => [item.id, item]));
        const kept = list.filter((item) => !out.includes(item)).map((item) => {
          const before = old.get(item.id);
          old.delete(item.id);
          return before ? { ...before, ...(item.entries ? { entries: item.entries } : {}) } : item;
        });
        return [...kept, ...old.values()];
      };
      await this.update<Record<string, unknown>>(doc, {}, (current) => {
        const list = items(current[name]);
        book = list.find((item) => item.id === id);
        return { ...current, [name]: id ? list.map((item) => (item === book ? { ...item, entries: swap(items(item.entries)) } : item)) : swap(list) };
      });
      const said = (list: Item[]): string[] => {
        if (!book) return id ? [] : list.map(nameOf);
        const from = (books.find((item) => item.id === id) ?? book) as unknown as LogBook;
        return list.length > 3 ? [`${list.length} apuntes de ${from.name}`] : list.map((entry) => [from.name, tellEntry(from, entry as unknown as LogEntry)].filter(Boolean).join(': '));
      };
      gone.push(...said(out));
      back.push(...said(put));
      skipped += dropped.length + before.length - out.length - put.length;
    }
    return { back, gone, skipped };
  }

  read<T extends object>(name: DocName, empty: T): T {
    const waiting = (notes.get(this.store) ?? []).filter((note) => note.name === name);
    return waiting.reduce((doc, { change }) => change(structuredClone(doc)), (contents(this.store.data, docId(name)) as T | undefined) ?? empty);
  }

  async update<T extends object>(name: DocName, empty: T, change: (doc: T) => T, quiet = false): Promise<T> {
    let result = empty;
    let current = empty;
    await this.flush({ name, empty, change: (doc: T) => (result = change(structuredClone((current = doc)))) });
    if (HIS.has(name) && !quiet && !this.before.has(name)) this.before.set(name, current as Record<string, unknown>);
    return result;
  }

  /** Everything that waits goes out in one trip, with the change that makes it go. */
  async flush(last?: Note): Promise<void> {
    const waiting = notes.get(this.store) ?? [];
    // One that changes nothing takes nothing with it.
    if (last && waiting.length) {
      const before = this.read(last.name, last.empty);
      if (JSON.stringify(last.change(before)) === JSON.stringify(before)) return;
    }
    const going = waiting.splice(0);
    const all = last ? [...going, last] : going;
    if (!all.length) return;
    try {
      await this.store.write((data, lost) => ({
        // Built again only for the one that somebody else wrote first: the others are already there.
        lists: [...new Set(all.map(({ name }) => name))].filter((name) => !lost.size || lost.has(docId(name))).flatMap((name) => {
          const mine = all.filter((one) => one.name === name);
          const before = contents(data, docId(name)) ?? mine[0]!.empty;
          const after = mine.reduce((doc, { change }) => change(structuredClone(doc)), before);
          return JSON.stringify(after) === JSON.stringify(before) ? [] : [{ ...data.lists.get(docId(name)), id: docId(name), deleted_at: null, helen: kept(data, docId(name), after) }];
        }),
      }));
    } catch (error) {
      waiting.unshift(...going);
      throw error;
    }
  }
}
