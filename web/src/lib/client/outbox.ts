/** What he says and ticks without connection goes out later: in the order he did it and one thing at a time. */
import type { Waiting } from './shelf';

/** later: it has not got there, or nobody could attend it. refused: it got there and trying again would not change a thing. */
export type Fate = 'sent' | 'later' | 'refused';

interface Shelf {
  kept(): Promise<Waiting[]>;
  keep(item: Waiting): Promise<void>;
  drop(id: string): Promise<void>;
  empty(): Promise<void>;
  /** Nobody else sends what waits meanwhile. */
  alone(job: () => Promise<void>): Promise<void>;
}

/** Without a place to keep it (private browsing, a full phone) it still waits while the page is open. */
const quietly = (job: Promise<void>): Promise<void> => job.catch((error: unknown) => console.warn('[helen] not kept in this phone:', error));

export class Outbox {
  private list: Waiting[] = [];
  /** The ones that are written in the phone: if they are no longer there, somebody else has sent them. */
  private readonly written = new Set<string>();
  /** Already dealt with in this page, for who was still reading them from the phone at that moment. */
  private readonly gone = new Set<string>();
  private busy = false;
  private readonly shelf: Shelf;
  private readonly send: (item: Waiting) => Promise<Fate>;
  private readonly onChange: (waiting: Waiting[]) => void;

  constructor(shelf: Shelf, send: (item: Waiting) => Promise<Fate>, onChange: (waiting: Waiting[]) => void) {
    this.shelf = shelf;
    this.send = send;
    this.onChange = onChange;
  }

  get size(): number {
    return this.list.length;
  }

  /** What was left from another day. What he has said since the page opened stays behind it. */
  async load(who: string): Promise<void> {
    const old = await this.shelf.kept().catch((): Waiting[] => []);
    const known = new Set(this.list.map(({ id }) => id));
    for (const { id } of old) this.written.add(id);
    this.list = [...old.filter((item) => item.who === who && !known.has(item.id) && !this.gone.has(item.id)), ...this.list].sort((a, b) => a.at.localeCompare(b.at));
    this.changed();
  }

  async add(item: Waiting): Promise<void> {
    this.list = [...this.list, item];
    this.changed();
    await quietly(this.shelf.keep(item).then(() => void this.written.add(item.id)));
  }

  async remove(id: string): Promise<void> {
    this.gone.add(id);
    this.list = this.list.filter((item) => item.id !== id);
    this.changed();
    await quietly(this.shelf.drop(id));
  }

  async clear(): Promise<void> {
    this.list = [];
    this.changed();
    await quietly(this.shelf.empty());
  }

  /** Sends what waits, until something has to wait longer. */
  async flush(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.shelf.alone(async () => {
        const there = await this.shelf.kept().catch(() => null);
        if (there) {
          const still = new Set(there.map(({ id }) => id));
          this.list = this.list.filter(({ id }) => still.has(id) || !this.written.has(id));
          this.changed();
        }
        for (let item = this.list[0]; item; item = this.list[0]) {
          if ((await this.send(item)) === 'later') return;
          await this.remove(item.id);
        }
      });
    } finally {
      this.busy = false;
    }
  }

  private changed(): void {
    this.onChange(this.list);
  }
}
