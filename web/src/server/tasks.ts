/** His tasks: what the app stores, seen the way he sees it, and the changes Helen can make to them. */
import { createHash, randomUUID } from 'node:crypto';
import type { TaskItem } from '../lib/contract.ts';
import { cleanTitle, customCycle, HIDDEN, INBOX, isDone, listKind, listOf, periodOf, repeatsOf, stamps, type ListKind } from './lists.ts';
import type { Raw, Snapshot, Store } from './recordatorios.ts';
import { addDays, addMonths, clock, dayOf, instant, sayWhen, startOfDay, step, wall } from './time.ts';
import { ToolError, type TaskInput, type Tasks } from './tool.ts';
import { fold } from './when.ts';

/** What a task was like before a turn touched it (null: it did not exist) and the version that turn left. */
export interface Undo {
  id: string;
  before: Raw | null;
  version: number;
}

/** Four or five letters that stand for a long id, to tell apart two tasks with similar names. */
export const refOf = (id: string): string => `#${parseInt(createHash('sha1').update(id).digest('hex').slice(0, 7), 16).toString(36)}`;

const EMPTY_WORDS = new Set('a al con de del el en eso esa ese esta este la las le lo los me mi mis o para por que se su tarea tareas recordatorio tengo un una y ya'.split(' '));
export const tokens = (text: string): string[] => {
  const words = fold(text).split(/[^a-z0-9]+/).filter(Boolean);
  const useful = words.filter((word) => !EMPTY_WORDS.has(word));
  return useful.length ? useful : words;
};
/** "lavadora" and "lavadoras", "pagar" and "pagado": the same word for this. "seguro" and "segundo" are not. */
const alike = (a: string, b: string): boolean => {
  let shared = 0;
  while (shared < a.length && a[shared] === b[shared]) shared += 1;
  return a === b || (shared >= 4 && Math.max(a.length, b.length) - shared <= 2);
};

/** 2 the same title, from 1 every word is there, below only some of them. */
export function likeness(title: string, words: string): number {
  if (fold(title).trim() === fold(words).trim()) return 2;
  const [wanted, there] = [tokens(words), tokens(title)];
  const hits = wanted.filter((word) => there.some((other) => alike(word, other))).length;
  return hits === wanted.length ? 1 + (hits / Math.max(there.length, 1)) * 0.5 : (hits / wanted.length) * 0.9;
}

const PRIORITY = { high: 'high', normal: 'none', low: 'low' } as const;

export class StoreTasks implements Tasks {
  private readonly store: Store;
  private readonly now: Date;
  private readonly timeZone: string;
  /** What he says he has done, he had done by then. */
  private readonly saidAt: Date;
  private readonly touched = new Map<string, Raw | null>();
  private view: TaskItem[] | null = null;

  constructor(store: Store, now: Date, timeZone: string, saidAt = now) {
    this.store = store;
    this.now = now;
    this.timeZone = timeZone;
    this.saidAt = saidAt;
  }

  all(): TaskItem[] {
    return (this.view ??= [...this.store.data.tasks.values()].filter((raw) => this.visible(raw)).map((raw) => this.item(raw)));
  }

  raw(id: string): Raw | undefined {
    return this.store.data.tasks.get(id);
  }

  lists() {
    const pending = new Map<string, number>();
    for (const task of this.all()) if (!task.done) pending.set(task.listId, (pending.get(task.listId) ?? 0) + 1);
    const own = [...this.store.data.lists.values()]
      .filter((list) => !list.deleted_at && !list.isFolder && list.name && list.id !== INBOX.id && !list.id.startsWith(HIDDEN) && this.kind(list.id) !== 'guide')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return [INBOX, ...own].map(({ id, name }) => ({ id: id as string, name: name as string, kind: this.kind(id), pending: pending.get(id) ?? 0 }));
  }

  kind(listId: string): ListKind {
    return listKind(listId, this.store.data.lists.get(listId));
  }

  /** The list he means, however he calls it. */
  list(name: string) {
    const lists = this.lists();
    const exact = lists.find((list) => list.id === name || fold(list.name) === fold(name));
    if (exact) return exact;
    const [best] = lists.map((list) => ({ list, score: likeness(list.name, name) })).sort((a, b) => b.score - a.score);
    if (best && best.score >= 1) return best.list;
    // "la uni", "el gym"
    const short = lists.find((list) => tokens(name).some((word) => word.length >= 3 && tokens(list.name).some((full) => full.startsWith(word))));
    if (short) return short;
    // "la lista del súper", "mis citas": by what it is for.
    const kind = /\bsuper\b/.test(fold(name)) ? 'shopping' : listKind(fold(name).trim(), { id: '', name });
    return (kind !== 'plain' && lists.find((list) => list.kind === kind)) || null;
  }

  /** The ones that mention every word, or failing that some of them. */
  search(words: string, pool: TaskItem[]): TaskItem[] {
    const scored = pool.map((task) => ({ task, score: likeness(task.title, words) }));
    const whole = scored.filter(({ score }) => score >= 1);
    return (whole.length ? whole : scored.filter(({ score }) => score >= 0.45)).map(({ task }) => task);
  }

  find(words: string[], { done, kind }: { done?: boolean; kind?: ListKind } = {}): TaskItem[] {
    const pool = this.all().filter((task) => !kind || this.kind(task.listId) === kind);
    const found = words.map((text) => this.pick(text, pool, done));
    return [...new Map(found.map((task) => [task.id, task])).values()];
  }

  private pick(text: string, pool: TaskItem[], done?: boolean): TaskItem {
    const ref = /#[a-z0-9]+/.exec(text)?.[0];
    const exact = pool.find((task) => task.id === text || refOf(task.id) === ref);
    if (exact) return exact;
    const describe = (task: TaskItem) => `${refOf(task.id)} «${task.title}» (${task.done ? 'hecha' : task.due ? sayWhen(task.due, task.allDay, this.now, this.timeZone) : 'sin fecha'}, ${task.list})`;
    const rank = (tasks: TaskItem[]) =>
      tasks
        .map((task) => ({ task, score: likeness(task.title, text) }))
        .filter(({ score }) => score >= 0.45)
        .sort((a, b) => b.score - a.score || (a.task.due ?? '9').localeCompare(b.task.due ?? '9'));
    const wanted = rank(pool.filter((task) => task.done === (done ?? false)));
    const others = wanted.length ? [] : rank(pool.filter((task) => task.done !== (done ?? false)));
    if (!wanted.length && others[0] && others[0].score >= 1) {
      if (done !== undefined) throw new ToolError(`«${others[0].task.title}» ${done ? 'no está hecha' : 'ya estaba hecha'}.`);
      return others[0].task;
    }
    const best = wanted[0];
    if (!best) throw new ToolError(`No hay ninguna tarea que se parezca a «${text}». Si no la ha pedido antes, dilo tal cual.`);
    // The same title twice: the one that comes first. Otherwise only a clear winner will do.
    const rivals = wanted.filter(({ task, score }) => score > best.score - 0.15 && fold(task.title) !== fold(best.task.title));
    if (best.score >= 1 && !rivals.length) return best.task;
    throw new ToolError(
      `No está claro cuál es «${text}». Candidatas: ${[best, ...wanted.slice(1, 6)].map(({ task }) => describe(task)).join('; ')}. Si por la conversación se sabe cuál es, repite con su #; si no, pregúntale.`,
    );
  }

  async add(items: TaskInput[]): Promise<TaskItem[]> {
    return (await this.addDetailed(items)).map(({ task }) => task);
  }

  /** Like add, saying which ones were already there, so a retry after a cut can tell «created» from «already had it». */
  async addDetailed(items: TaskInput[]): Promise<Array<{ task: TaskItem; yaEstaba: boolean }>> {
    const created_at = this.now.toISOString();
    const known = new Map(this.all().map((task) => [`${task.listId} ${fold(task.title)} ${task.due}`, task]));
    const ids: string[] = [];
    const existed: boolean[] = [];
    const fresh: Raw[] = [];
    for (const input of items) {
      const base: Raw = { id: randomUUID(), type: 'task', title: '', status: 'pending', priority: 'none', categoryId: INBOX.id, created_at };
      const task = { ...base, ...this.fields(input, base) };
      // The same thing asked twice, sent again after a cut, or twice in one batch: one is enough.
      const key = `${task.categoryId} ${fold(task.title)} ${task.dueDate ?? null}`;
      const twin = known.get(key);
      if (!twin || twin.done) {
        fresh.push(task);
        known.set(key, { ...this.item(task), done: false });
      }
      ids.push(twin && !twin.done ? twin.id : task.id);
      existed.push(Boolean(twin && !twin.done));
    }
    if (fresh.length) await this.write(() => fresh);
    return this.items(ids).map((task, i) => ({ task, yaEstaba: existed[i]! }));
  }

  async change(id: string, patch: Partial<TaskInput>): Promise<TaskItem> {
    await this.write(() => {
      const raw = this.need(id);
      return [{ ...raw, ...this.fields(patch, raw) }];
    });
    return this.items([id])[0]!;
  }

  async setDone(ids: string[], done: boolean): Promise<TaskItem[]> {
    await this.write((data) =>
      this.family(ids.map((id) => this.need(id)), (child) => !child.deleted_at)
        .filter((raw) => ids.includes(raw.id) || this.item(raw).done !== done)
        // A tick that comes twice, because the connection dropped before he knew, counts once.
        .filter((raw) => !done || !stamps(raw.completionHistory).includes(this.saidAt.getTime()))
        .map((raw) => (done ? this.complete(raw, data) : this.reopen(raw, data))),
    );
    return this.items(ids);
  }

  async remove(ids: string[]): Promise<TaskItem[]> {
    const before = this.items(ids);
    const deleted_at = this.now.toISOString();
    await this.write(() => this.family(ids.map((id) => this.need(id)), (child) => !child.deleted_at).map((raw) => ({ ...raw, deleted_at })));
    return before;
  }

  async restore(ids: string[]): Promise<TaskItem[]> {
    await this.write((data) => {
      const roots = ids.map((id) => {
        const raw = data.tasks.get(id);
        if (!raw) throw new ToolError('Esa tarea ya no está ni en la papelera.');
        return raw;
      });
      const when = new Set(roots.map((raw) => raw.deleted_at));
      return this.family(roots, (child) => when.has(child.deleted_at)).map(({ deleted_at: _, ...raw }) => raw as Raw);
    });
    return this.items(ids);
  }

  /** Id of the shopping list. An account without one gets the same the app would make. */
  async shoppingList(): Promise<string> {
    return this.lists().find(({ kind }) => kind === 'shopping')?.id ?? this.make({ id: 'compras', name: 'Compras', color: '#ff9500', icon: 'shopping-cart' });
  }

  /** One of the lists the app makes by itself, when his account does not have it. */
  async make(list: Raw): Promise<string> {
    await this.store.write(({ lists }) => (lists.get(list.id) && !lists.get(list.id)!.deleted_at ? {} : { lists: [{ ...list, deleted_at: null }] }));
    return list.id;
  }

  /** Something the app changes by itself, with one of its own tools: the ones that are `mine` can be taken back like the rest. */
  async through<T>(job: () => Promise<T>, mine: (raw: Raw, before: Raw | undefined, result: T) => boolean): Promise<T> {
    const before = new Map(this.store.data.tasks);
    const result = await job();
    this.view = null;
    for (const [id, raw] of this.store.data.tasks) if (raw.version !== before.get(id)?.version && !this.touched.has(id) && mine(raw, before.get(id), result)) this.touched.set(id, before.get(id) ?? null);
    return result;
  }

  /** What this turn has changed, to be able to go back. */
  undo(): Undo[] {
    return [...this.touched].map(([id, before]) => ({ id, before, version: Number(this.raw(id)?.version ?? 0) }));
  }

  /** Puts back what a turn changed, except what has been touched since then somewhere else. */
  async revert(entries: Undo[]): Promise<{ items: TaskItem[]; skipped: number }> {
    const deleted_at = this.now.toISOString();
    const items: string[] = [];
    let skipped = 0;
    await this.write((data) => {
      items.length = skipped = 0;
      return entries.flatMap(({ id, before, version }) => {
        const current = data.tasks.get(id);
        if (!current || Number(current.version ?? 0) !== version) {
          skipped += 1;
          return [];
        }
        items.push(id);
        return [before ?? { ...current, deleted_at }];
      });
    });
    return { items: this.items(items), skipped };
  }

  /** The last he added goes first: some lists of his have been growing for years. */
  newest(tasks: TaskItem[]): TaskItem[] {
    const born = ({ id }: TaskItem) => String(this.raw(id)?.created_at ?? '');
    return [...tasks].sort((a, b) => born(b).localeCompare(born(a)));
  }

  /** Each time he finished something between two instants. */
  finishings(from: Date, to: Date): Array<{ task: TaskItem; at: number }> {
    return [...this.store.data.tasks.values()].flatMap((raw) => {
      const inside = this.visible(raw) ? stamps(raw.completionHistory).filter((at) => at >= from.getTime() && at < to.getTime()) : [];
      const task = inside.length ? this.item(raw) : null;
      return inside.map((at) => ({ task: task!, at }));
    });
  }

  /** What he finished between two instants. */
  finished(from: Date, to: Date): TaskItem[] {
    return [...new Set(this.finishings(from, to).map(({ task }) => task))];
  }

  // ---------------------------------------------------------------- inside

  private visible(raw: Raw): boolean {
    if (raw.deleted_at || raw.isRest || raw.type === 'log' || raw.isPaused || raw.status === 'paused' || raw.status === 'archived') return false;
    const kind = this.kind(listOf(raw));
    return Boolean(cleanTitle(raw.title)) && kind !== 'guide' && kind !== 'log';
  }

  item(raw: Raw): TaskItem {
    const { data } = this.store;
    const list = data.lists.get(listOf(raw));
    const known = list && !list.deleted_at ? { id: list.id, name: list.name as string } : INBOX;
    const repeats = repeatsOf(raw, data);
    const due = raw.dueDate && Number.isFinite(Date.parse(raw.dueDate)) ? new Date(raw.dueDate) : null;
    const at = due && wall(due, this.timeZone);
    const allDay = Boolean(at && at.hh === 0 && at.mm === 0);
    const done = isDone(raw, repeats, customCycle(raw, data), this.now, this.timeZone);
    const overdue = Boolean(!done && due && (allDay ? at!.day < dayOf(this.now, this.timeZone) : due < this.now));
    const notes = String(raw.description || raw.notes || '').slice(0, 500);
    return {
      id: raw.id,
      title: cleanTitle(raw.title),
      list: known.name,
      listId: known.id,
      due: due?.toISOString() ?? null,
      ...(allDay ? { allDay } : {}),
      done,
      priority: raw.priority === 'high' ? 'high' : raw.priority === 'low' ? 'low' : 'normal',
      ...(repeats ? { repeats } : {}),
      ...(raw.recurrencePattern ? { recurrencePattern: raw.recurrencePattern } : {}),
      ...(notes ? { notes } : {}),
      ...(overdue ? { overdue } : {}),
    };
  }

  private items(ids: string[]): TaskItem[] {
    return ids.flatMap((id) => {
      const raw = this.raw(id);
      return raw ? [this.item(raw)] : [];
    });
  }

  private need(id: string): Raw {
    const raw = this.raw(id);
    if (!raw || raw.deleted_at) throw new ToolError('Esa tarea ya no existe.');
    return raw;
  }

  /** Those tasks and what hangs from them. */
  private family(roots: Raw[], also: (child: Raw) => boolean): Raw[] {
    const all = new Map(roots.map((raw) => [raw.id, raw]));
    for (let size = 0; size !== all.size; ) {
      size = all.size;
      for (const raw of this.store.data.tasks.values()) if (raw.parentId && all.has(raw.parentId) && also(raw)) all.set(raw.id, raw);
    }
    return [...all.values()];
  }

  /** What to write for each thing he can change. */
  private fields(patch: Partial<TaskInput>, raw: Raw): Partial<Raw> {
    const out: Partial<Raw> = {};
    if (patch.title !== undefined) {
      out.title = patch.title.trim().slice(0, 300);
      if (!out.title) throw new ToolError('Una tarea necesita un título.');
    }
    if (patch.list !== undefined) {
      out.categoryId = (patch.list && this.list(patch.list)?.id) || INBOX.id;
      if (out.categoryId !== listOf(raw)) out.sectionId = undefined;
    }
    if (patch.priority !== undefined) out.priority = PRIORITY[patch.priority];
    if (patch.notes !== undefined) out.description = patch.notes.slice(0, 2000);
    if (patch.repeats !== undefined) {
      out.cycle_id = patch.repeats ? `cycle_${patch.repeats}` : undefined;
      // It may repeat only because of the section it is in.
      if (!patch.repeats && repeatsOf({ ...raw, ...out }, this.store.data)) out.sectionId = undefined;
    }
    if (patch.recurrencePattern !== undefined) out.recurrencePattern = patch.recurrencePattern ?? undefined;
    if (patch.due !== undefined) {
      const due = patch.due ? new Date(patch.due) : null;
      out.dueDate = due ? (patch.allDay ? startOfDay(dayOf(due, this.timeZone), this.timeZone) : due).toISOString() : undefined;
      const others = (Array.isArray(raw.alerts) ? raw.alerts : []).filter((alert: Raw) => alert?.type !== 'at_time');
      // The app rings at this time; without it a task with an hour would pass in silence.
      const ring = due && !patch.allDay ? [{ id: `alert_${randomUUID()}`, type: 'at_time', time: clock(due, this.timeZone).padStart(5, '0') }] : [];
      out.alerts = [...others, ...ring];
      out.completedAlerts = [];
    }
    return out;
  }

  private complete(raw: Raw, data: Snapshot): Raw {
    const at = this.saidAt.getTime();
    const every = repeatsOf(raw, data);
    const cycle = customCycle(raw, data);
    const base: Raw = { ...raw, completionHistory: [...stamps(raw.completionHistory), at], completedAlerts: [], ...(raw.targetCount ? { currentCount: raw.targetCount } : {}) };
    const rolls = raw.autoRollover || (raw.expirationType === 'subscription' && raw.dueDate);
    if (!every && !cycle && !rolls) return { ...base, status: 'completed', completedBy: raw.completedBy ?? 'user' };
    const current = every && periodOf(dayOf(at, this.timeZone), every);
    return {
      ...base,
      status: 'pending',
      consecutiveSkipCount: 0,
      ...(every ? { cycle_id: raw.cycle_id ?? `cycle_${every}`, skipHistory: stamps(raw.skipHistory).filter((stamp) => periodOf(dayOf(stamp, this.timeZone), every) !== current) } : {}),
      ...(raw.dueDate ? { dueDate: this.shift(raw.dueDate, (day, n) => (every ? step(day, every, n) : cycle ? addDays(day, cycle * n) : addMonths(day, (raw.subscriptionPeriod === 'yearly' ? 12 : 1) * n))) } : {}),
    };
  }

  /** The first date after today of something that repeats. */
  private shift(due: string, next: (day: string, times: number) => string): string {
    const { day, hh, mm } = wall(new Date(due), this.timeZone);
    const today = dayOf(this.saidAt, this.timeZone);
    let times = 1;
    while (next(day, times) <= today && times < 1000) times += 1;
    return instant(next(day, times), hh, mm, this.timeZone).toISOString();
  }

  private reopen(raw: Raw, data: Snapshot): Raw {
    const every = repeatsOf(raw, data);
    const cycle = customCycle(raw, data);
    const history = stamps(raw.completionHistory);
    const current = every && periodOf(dayOf(this.now, this.timeZone), every);
    const last = every ? history.findLastIndex((at) => periodOf(dayOf(at, this.timeZone), every) === current) : history.length - 1;
    if (last >= 0) history.splice(last, 1);
    const back = raw.dueDate && last >= 0 && (every || cycle) ? wall(new Date(raw.dueDate), this.timeZone) : null;
    return {
      ...raw,
      status: 'pending',
      completed: false,
      completed_at: null,
      completionHistory: history,
      completedAlerts: [],
      currentCount: 0,
      ...(back ? { dueDate: instant(every ? step(back.day, every, -1) : addDays(back.day, -cycle!), back.hh, back.mm, this.timeZone).toISOString() } : {}),
    };
  }

  /** Whole tasks, with the fields that only some lists of the app have. It can be taken back like the rest. */
  async write(build: (data: Snapshot) => Raw[]): Promise<void> {
    const before = new Map<string, Raw | null>();
    try {
      await this.store.write((data, lost) => {
        const tasks = build(data);
        for (const { id } of tasks) if (!before.has(id) || lost.has(id)) before.set(id, data.tasks.get(id) ?? null);
        return { tasks };
      });
    } finally {
      this.view = null;
    }
    for (const [id, raw] of before) if (!this.touched.has(id)) this.touched.set(id, raw);
  }
}
