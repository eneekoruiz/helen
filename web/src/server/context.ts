/** Everything a tool can reach, built once per request from one copy of his data. */
import type { Attachment, Channel } from '../lib/contract.ts';
import { StoreCalendar } from './calendar.ts';
import { StoreDocs } from './docs.ts';
import { googleState } from './google/auth.ts';
import { notify } from './notices.ts';
import { StorePc } from './pc.ts';
import type { Store } from './recordatorios.ts';
import { StoreTasks } from './tasks.ts';
import { safeTimeZone } from './time.ts';
import type { ToolContext } from './tool.ts';

/** What the server's own tools and routes get. Other modules only count on `ToolContext`. */
export interface Context extends ToolContext {
  readonly store: Store;
  readonly tasks: StoreTasks;
  readonly docs: StoreDocs;
  readonly pc: StorePc;
}

export function createContext(store: Store, options: { timeZone?: string; channel?: Channel; said?: string; files?: Attachment[]; live?: boolean; now?: Date; saidAt?: Date; agent?: ToolContext['agent'] } = {}): Context {
  const now = options.now ?? new Date();
  const timeZone = safeTimeZone(options.timeZone ?? store.data.preferences.timeZone);
  const tasks = new StoreTasks(store, now, timeZone, options.saidAt);
  const docs = new StoreDocs(store);
  const ctx: Context = {
    now,
    ...(options.saidAt ? { saidAt: options.saidAt } : {}),
    timeZone,
    channel: options.channel ?? 'web',
    said: options.said ?? '',
    ...(options.files?.length ? { files: options.files } : {}),
    ...(options.live ? { live: true } : {}),
    ...(options.agent ? { agent: options.agent } : {}),
    demo: store.demo,
    google: googleState(docs),
    // Whatever an agent says has been written by somebody who is not him.
    others: { read: Boolean(options.agent) },
    crew: new Set(),
    store,
    tasks,
    calendar: new StoreCalendar(tasks, store.demo ? undefined : { docs, timeZone }),
    docs,
    pc: new StorePc(docs, now, store),
    notify: (notice) => notify(ctx, notice),
  };
  return ctx;
}

/** The tools of this server are only ever given a `Context`; the interface they share with others says less. */
export const own = (ctx: ToolContext): Context => ctx as Context;
