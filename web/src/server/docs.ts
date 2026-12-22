/** The hidden documents of Helen in his Recordatorios account, and what each one holds. */
import type { AgentPolicy, Automation, Contact, Errand, Expense, Meal, PcJob, PcReport, Timer, Turn, Watch } from '../lib/contract.ts';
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
  /** The last turn that changed something, to take it back. */
  undo?: Undo[];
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

export type StoredJob = PcJob & { createdAt: string; device?: string; assignedAt?: string };
export interface PcDoc {
  devices: Record<string, { report: PcReport; at: string; name?: string; always?: boolean }>;
  jobs: StoredJob[];
}
export const NO_PC: PcDoc = { devices: {}, jobs: [] };

export interface SettingsDoc {
  /** `nextAt` is worked out when it is read. */
  automations: Array<Omit<Automation, 'nextAt'>>;
  timers: Timer[];
  policy: AgentPolicy;
}

export const NO_CONTACTS: { contacts: Contact[] } = { contacts: [] };
export const NO_ERRANDS: { errands: Errand[] } = { errands: [] };
export const NO_WATCHES: { watches: Watch[] } = { watches: [] };
export const NO_EXPENSES: { expenses: Expense[] } = { expenses: [] };

export const docId = (name: DocName): string => `${HIDDEN}helen_${name}`;

export class StoreDocs implements Docs {
  private readonly store: Store;
  constructor(store: Store) {
    this.store = store;
  }

  read<T extends object>(name: DocName, empty: T): T {
    const row = this.store.data.lists.get(docId(name));
    return row && !row.deleted_at && row.helen && typeof row.helen === 'object' ? (row.helen as T) : empty;
  }

  async update<T extends object>(name: DocName, empty: T, change: (doc: T) => T): Promise<T> {
    let result = empty;
    await this.store.write((data) => {
      const current = this.read(name, empty);
      result = change(structuredClone(current));
      if (JSON.stringify(result) === JSON.stringify(current)) return {};
      return { lists: [{ ...data.lists.get(docId(name)), id: docId(name), deleted_at: null, helen: result }] };
    });
    return result;
  }
}
