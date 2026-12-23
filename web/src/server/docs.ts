/** The hidden documents of Helen in his Recordatorios account, and what each one holds. */
import type { AgentPolicy, Automation, Contact, Diet, Errand, Meal, Movement, PcJob, PcReport, Timer, Turn, Watch } from '../lib/contract.ts';
import { euros, tell } from '../lib/money.ts';
import { canonical, newId } from './crypto.ts';
import { HIDDEN } from './lists.ts';
import type { Store } from './recordatorios.ts';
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

export interface ChatDoc {
  /** The last ones. What falls off goes into `summary`. */
  turns: Turn[];
  summary?: string;
  /** Last turn the summary knows about. */
  summarized?: string;
  usage: { day: string; tokens: number };
  /** What she proposed and he has not answered. */
  pending?: Pending[];
  /** What was left undone in one of her turns until he answers her questions. */
  unknown?: { turn: string; items: Array<{ said: string; asked: string }> };
  /** The last turn that changed something, to take it back. */
  undo?: Array<Undo | DocUndo>;
}
export const NO_CHAT: ChatDoc = { turns: [], usage: { day: '', tokens: 0 } };

export interface MemoryDoc {
  facts: Array<{ id: string; text: string; at: string }>;
}
export const NO_MEMORY: MemoryDoc = { facts: [] };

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
}
export const NO_PC: PcDoc = { devices: {}, jobs: [] };

export interface SettingsDoc {
  /** `nextAt` is worked out when it is read. `since`: last time he changed it, so a new one does not run for an hour already gone. */
  automations: Array<Omit<Automation, 'nextAt'> & { since?: string }>;
  /** Built in ones he has deleted. */
  gone?: string[];
  timers: Timer[];
  policy: AgentPolicy;
  /** The recaps he has already looked at, the last ones. */
  recaps?: string[];
}

export const NO_CONTACTS: { contacts: Contact[] } = { contacts: [] };
export const NO_ERRANDS: { errands: Errand[] } = { errands: [] };
export const NO_WATCHES: { watches: Watch[] } = { watches: [] };

export const docId = (name: DocName): string => `${HIDDEN}helen_${name}`;

/** The documents with lists of his: what changes there can be taken back. The rest is her own bookkeeping. */
const HIS: ReadonlySet<DocName> = new Set<DocName>(['meals', 'diet', 'money', 'contacts', 'watches', 'memory', 'places', 'settings']);
type Item = { id: string } & Record<string, unknown>;
const items = (value: unknown): Item[] => (Array.isArray(value) ? value.filter((item): item is Item => typeof item?.id === 'string') : []);
/** What he would call it: a meal, a contact, a timer, a line of his accounts… */
function nameOf(item: Item): string {
  if (typeof item.total === 'number' && item.kind) return `${tell(item as unknown as Movement).title}, ${euros(item.total)}`;
  return String(item.text ?? item.name ?? item.what ?? item.label ?? '');
}

/** One list as it was before a turn: what appeared in it and what it had. */
export interface DocUndo {
  id: string;
  doc: DocName;
  field: string;
  drop: string[];
  put: Item[];
}

export class StoreDocs implements Docs {
  private readonly store: Store;
  private readonly before = new Map<DocName, Record<string, unknown>>();
  constructor(store: Store) {
    this.store = store;
  }

  /** What this request has changed in his lists. */
  undo(): DocUndo[] {
    return [...this.before].flatMap(([doc, before]) => {
      const after = this.read<Record<string, unknown>>(doc, {});
      return Object.keys({ ...before, ...after }).flatMap((field) => {
        const [old, now] = [items(before[field]), items(after[field])];
        const drop = now.filter(({ id }) => !old.some((item) => item.id === id)).map(({ id }) => id);
        const put = old.filter((item) => canonical(item) !== canonical(now.find(({ id }) => id === item.id)));
        return drop.length || put.length ? [{ id: newId(), doc, field, drop, put }] : [];
      });
    });
  }

  /** Puts his lists back as they were and says what has returned and what has gone. */
  async revert(entries: DocUndo[]): Promise<{ back: string[]; gone: string[] }> {
    const back: string[] = [];
    const gone: string[] = [];
    for (const { doc, field, drop, put } of [...entries].reverse()) {
      let out: Item[] = [];
      await this.update<Record<string, unknown>>(doc, {}, (current) => {
        const list = items(current[field]);
        out = list.filter(({ id }) => drop.includes(id));
        const kept = list.filter((item) => !out.includes(item)).map((item) => put.find(({ id }) => id === item.id) ?? item);
        return { ...current, [field]: [...kept, ...put.filter(({ id }) => !list.some((item) => item.id === id))] };
      });
      gone.push(...out.map(nameOf));
      back.push(...put.map(nameOf));
    }
    return { back, gone };
  }

  read<T extends object>(name: DocName, empty: T): T {
    const row = this.store.data.lists.get(docId(name));
    return row && !row.deleted_at && row.helen && typeof row.helen === 'object' ? (row.helen as T) : empty;
  }

  async update<T extends object>(name: DocName, empty: T, change: (doc: T) => T, quiet = false): Promise<T> {
    let result = empty;
    let current = empty;
    await this.store.write((data) => {
      current = this.read(name, empty);
      result = change(structuredClone(current));
      if (JSON.stringify(result) === JSON.stringify(current)) return {};
      return { lists: [{ ...data.lists.get(docId(name)), id: docId(name), deleted_at: null, helen: result }] };
    });
    if (HIS.has(name) && !quiet && !this.before.has(name)) this.before.set(name, current as Record<string, unknown>);
    return result;
  }
}
