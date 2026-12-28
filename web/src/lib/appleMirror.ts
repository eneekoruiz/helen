/**
 * The Apple mirror, pure rules (recordatorios híbrido): Helen and his PWA
 * are the source of truth, Apple Reminders only rings. This module decides
 * what is mirrored and what operation Helen has to run on the iPhone; it
 * never talks to Apple itself. The web has no access to Apple Reminders:
 * Helen does, through the paired iPhone, and she works from the queue
 * these rules produce.
 */
import type { Repeats } from './contract.ts';

/** The one Apple list every mirror lives in, so captures elsewhere stand out. */
export const APPLE_LIST = 'Helen';
/** Written into the notes of every mirror: how Helen tells a mirror from a capture. */
export const markerOf = (taskId: string): string => `helen:${taskId}`;
export const taskIdIn = (notes: string | undefined): string | null => /(?:^|\s)helen:([\w.:-]+)/.exec(notes ?? '')?.[1] ?? null;

/** List kinds that never mirror: their fields do not fit in Apple (gym sets, library, log, goals, tour). */
export const NEVER_MIRROR = new Set(['gym', 'library', 'log', 'goals', 'guide']);

/** A task of his, reduced to what the mirror decision needs. */
export interface MirrorTask {
  id: string;
  title: string;
  listId: string;
  listName: string;
  kind: string;
  due: string | null;
  allDay?: boolean;
  done: boolean;
  deleted?: boolean;
  priority: 'high' | 'normal' | 'low';
  flagged?: boolean;
  repeats?: Repeats | null;
  notes?: string;
}

/**
 * What rings in Apple: pending, in a list that fits, and either it has a
 * date (events, expiries, anything with an hour) or it is urgent
 * (high priority or flagged). Shopping without a date stays in Helen.
 */
export const mirrors = (task: MirrorTask): boolean =>
  !task.done && !task.deleted && !NEVER_MIRROR.has(task.kind) && (task.due !== null || task.priority === 'high' || Boolean(task.flagged));

/** What Helen writes in Apple for one task. Priority in Apple's numbers: 1 high, 5 medium, 9 low. */
export interface ApplePayload {
  title: string;
  notes: string;
  due: string | null;
  allDay: boolean;
  priority: 1 | 5 | 9;
  listName: string;
  repeats: Repeats | null;
}

export const payloadOf = (task: MirrorTask): ApplePayload => ({
  title: task.title,
  notes: [task.notes?.trim(), `Lista: ${task.listName}`, markerOf(task.id)].filter(Boolean).join('\n'),
  due: task.due,
  allDay: Boolean(task.allDay),
  priority: task.priority === 'high' ? 1 : task.priority === 'low' ? 9 : 5,
  listName: APPLE_LIST,
  repeats: task.repeats ?? null,
});

/** How many there is room for in one round: with more, nobody can say that the ones missing are gone. */
export const SEEN_MAX = 1000;

/** Fingerprint of what Apple should show; a different one means an update is owed. */
export const fingerprint = (payload: ApplePayload): string =>
  JSON.stringify([payload.title, payload.notes, payload.due, payload.allDay, payload.priority, payload.repeats]);

/** What a fingerprint says there was there. */
const shownBy = (hash: string): Pick<ApplePayload, 'title' | 'due' | 'allDay'> => {
  const [title, , due, allDay] = JSON.parse(hash) as [string, string, string | null, boolean];
  return { title, due, allDay };
};

export type LinkState = 'pendiente' | 'espejado' | 'conflicto' | 'error' | 'no_espejar';

/** The correspondence between one of his tasks and its Apple mirror. No duplicates: one link per task. */
export interface MirrorLink {
  taskId: string;
  appleId?: string;
  /** Fingerprint last confirmed in Apple. */
  hash?: string;
  state: LinkState;
  at: string;
  error?: string;
}

export type MirrorOpKind = 'crear' | 'actualizar' | 'completar' | 'borrar';
/** One operation for Helen to run on the iPhone. Idempotent: running it twice changes nothing the second time. */
export interface MirrorOp {
  id: string;
  op: MirrorOpKind;
  taskId: string;
  appleId?: string;
  payload?: ApplePayload;
  at: string;
  tries: number;
  status: 'pendiente' | 'hecha' | 'fallida';
  error?: string;
}

export interface MirrorPlan {
  ops: Array<Omit<MirrorOp, 'id' | 'at' | 'tries' | 'status'>>;
  /** Links as they should stand after queueing (state pendiente until Helen confirms). */
  links: MirrorLink[];
}

/**
 * The diff between what should ring and what Apple already has. Pure:
 * the same inputs queue the same operations, and a task already queued
 * or already mirrored with the same fingerprint queues nothing.
 */
export function planMirror(tasks: MirrorTask[], links: MirrorLink[], queued: MirrorOp[], now: string): MirrorPlan {
  const byTask = new Map(links.map((link) => [link.taskId, link]));
  const waiting = new Set(queued.filter((op) => op.status === 'pendiente').map((op) => `${op.op}:${op.taskId}`));
  const ops: MirrorPlan['ops'] = [];
  const out = new Map(byTask);
  const queue = (op: MirrorPlan['ops'][number]) => {
    if (!waiting.has(`${op.op}:${op.taskId}`)) ops.push(op);
  };

  for (const task of tasks) {
    const link = byTask.get(task.id);
    if (link?.state === 'no_espejar') continue;
    if (!mirrors(task)) {
      // It rang and no longer should: completed or deleted in Helen, or it lost its date and urgency.
      if (link?.appleId) {
        queue({ op: task.done && !task.deleted ? 'completar' : 'borrar', taskId: task.id, appleId: link.appleId });
        out.set(task.id, { ...link, state: 'pendiente', at: now });
      } else if (link) out.delete(task.id);
      continue;
    }
    const payload = payloadOf(task);
    const hash = fingerprint(payload);
    if (!link?.appleId) {
      queue({ op: 'crear', taskId: task.id, payload });
      out.set(task.id, { taskId: task.id, state: 'pendiente', hash, at: now });
    } else if (link.hash !== hash) {
      queue({ op: 'actualizar', taskId: task.id, appleId: link.appleId, payload });
      out.set(task.id, { ...link, state: 'pendiente', hash, at: now });
    }
  }
  // Links whose task is gone from Helen altogether: the mirror goes too.
  const alive = new Set(tasks.map((task) => task.id));
  for (const link of links) {
    if (alive.has(link.taskId) || link.state === 'no_espejar') continue;
    if (link.appleId) queue({ op: 'borrar', taskId: link.taskId, appleId: link.appleId });
    out.delete(link.taskId);
  }
  return { ops, links: [...out.values()] };
}

/** What Helen saw in Apple and reports back. */
export interface AppleSeen {
  appleId: string;
  title: string;
  notes?: string;
  due?: string | null;
  allDay?: boolean;
  completed?: boolean;
  listName?: string;
  priority?: number;
}

export const HALF_DAY = 12 * 3600_000;

/** Hers, wherever he has put them, and what he writes where Siri does. His other lists may be shared with somebody: they are not touched. */
export function whatCounts({ lists, reminders, done = [] }: { lists: HelenReminderList[]; reminders: HelenReminder[]; done?: HelenReminder[] }): AppleSeen[] {
  const own = new Set(lists.filter(({ isDefault, title }) => isDefault || title === APPLE_LIST).map(({ id }) => id));
  return [...reminders, ...done]
    .filter(({ listId, notes }) => own.has(listId) || taskIdIn(notes))
    .map(({ id, title, notes, due, allDay, completed, list, priority }) => ({
      appleId: id,
      title,
      // Of a whole day only the day counts, wherever the phone is: at noon it is the same one in his town.
      due: due === undefined ? null : new Date(due + (allDay ? HALF_DAY : 0)).toISOString(),
      allDay: Boolean(allDay),
      completed,
      listName: list,
      priority,
      ...(notes ? { notes } : {}),
    }));
}

/** Whether it is as it was left. The phone keeps minutes, and of a whole day only the day. */
function shows(seen: AppleSeen, { title, due, allDay }: Pick<ApplePayload, 'title' | 'due' | 'allDay'>): boolean {
  if (seen.title !== title || Boolean(seen.due) !== Boolean(due)) return false;
  if (!due || !seen.due) return true;
  const after = Date.parse(seen.due) - Date.parse(due);
  if (!allDay) return Math.abs(after) < 60_000 && !seen.allDay;
  return after >= 0 && after < 86_400_000 && seen.allDay !== false;
}

export type Reconcile =
  /** `hallado`: it has her marker and nobody had told her that it was there. */
  | { kind: 'espejo'; taskId: string; seen: AppleSeen; action: 'completado_en_apple' | 'editado_en_apple' | 'hallado' | 'en_sitio' }
  | { kind: 'captura'; seen: AppleSeen }
  | { kind: 'huerfano'; seen: AppleSeen };

/**
 * Sorting what Helen found in Apple: mirrors (they carry the marker),
 * captures (his, by Siri or by hand, no marker) and orphans (marker of a
 * task Helen no longer has: Helen deletes them, they ring for nothing).
 * What is already ticked off there only counts while it is the mirror: the
 * last one of something that repeats would tick off the next one too.
 */
export function reconcile(seen: AppleSeen[], links: MirrorLink[], tasks: MirrorTask[]): Reconcile[] {
  const byApple = new Map(links.filter((link) => link.appleId).map((link) => [link.appleId!, link]));
  const byId = new Map(links.map((link) => [link.taskId, link]));
  const byTask = new Map(tasks.map((task) => [task.id, task]));
  const there = new Set(seen.map(({ appleId }) => appleId));
  return seen.map((one): Reconcile => {
    const link = byApple.get(one.appleId);
    const taskId = link?.taskId ?? taskIdIn(one.notes);
    if (!taskId) return { kind: 'captura', seen: one };
    const mirror = (action: Extract<Reconcile, { kind: 'espejo' }>['action']): Reconcile => ({ kind: 'espejo', taskId, seen: one, action });
    const task = byTask.get(taskId);
    if (!task || task.deleted) return one.completed ? mirror('en_sitio') : { kind: 'huerfano', seen: one };
    if (link) {
      if (one.completed) return mirror(task.done ? 'en_sitio' : 'completado_en_apple');
      // What has not got there yet is not something that he has changed.
      return mirror(link.state === 'espejado' && link.hash && !shows(one, shownBy(link.hash)) ? 'editado_en_apple' : 'en_sitio');
    }
    if (one.completed || !mirrors(task)) return mirror('en_sitio');
    const real = byId.get(taskId)?.appleId;
    if (!real || !there.has(real)) return mirror('hallado');
    // A copy: if he has made it to write something else in it, that is his.
    return shows(one, payloadOf(task)) ? { kind: 'huerfano', seen: one } : { kind: 'captura', seen: { ...one, notes: one.notes?.replace(/(?:^|\s)helen:[\w.:-]+/g, '').trim() } };
  });
}

/**
 * Where a capture lands in Helen, by what it says. The Apple list it was
 * captured in wins when it names one of his lists; otherwise keywords;
 * otherwise the inbox, where he will see it. Never a gym/library/log list:
 * those need fields a capture does not carry.
 */
export function classifyCapture(
  seen: AppleSeen,
  lists: Array<{ id: string; name: string; kind: string }>,
): { listId: string; why: string } {
  const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const usable = lists.filter((list) => !NEVER_MIRROR.has(list.kind));
  const named = usable.find((list) => seen.listName && fold(list.name) === fold(seen.listName) && fold(seen.listName) !== fold(APPLE_LIST));
  if (named) return { listId: named.id, why: `capturado en la lista «${named.name}» de Apple` };
  const text = fold(`${seen.title} ${seen.notes ?? ''}`);
  const rules: Array<[RegExp, string, string]> = [
    [/\b(comprar|compra|supermercado|mercadona|leche|pan|huevos)\b/, 'shopping', 'suena a compra'],
    [/\b(cita|medico|dentista|cumpleanos|concierto|reunion|examen)\b/, 'events', 'suena a cita o evento'],
    [/\b(caduca|renovar|suscripcion|tarjeta|seguro)\b/, 'expiry', 'suena a caducidad'],
  ];
  for (const [pattern, kind, why] of rules) {
    const list = usable.find((one) => one.kind === kind);
    if (pattern.test(text) && list) return { listId: list.id, why };
  }
  return { listId: 'inbox', why: 'sin pista clara: bandeja de entrada' };
}

export interface AppleMirrorView {
  /** He turned it on in Control and the feature switch is on. Off: nothing queues, nothing rings. */
  on: boolean;
  mirrored: number;
  pending: number;
  conflicts: Array<{ taskId: string; what: string; at: string }>;
  lastRun?: string;
  lastError?: string;
  queue: MirrorOp[];
}
