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
/** Marker kept as `ellen:` for compatibility with mirrors already created in Apple; she is Helen now. */
export const markerOf = (taskId: string): string => `ellen:${taskId}`;
export const taskIdIn = (notes: string | undefined): string | null => /(?:^|\s)ellen:([\w.:-]+)/.exec(notes ?? '')?.[1] ?? null;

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

/** Fingerprint of what Apple should show; a different one means an update is owed. */
export const fingerprint = (payload: ApplePayload): string =>
  JSON.stringify([payload.title, payload.notes, payload.due, payload.allDay, payload.priority, payload.repeats]);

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
  completed?: boolean;
  listName?: string;
  priority?: number;
}

export type Reconcile =
  | { kind: 'espejo'; taskId: string; action: 'completado_en_apple' | 'editado_en_apple' | 'en_sitio' }
  | { kind: 'captura'; seen: AppleSeen }
  | { kind: 'huerfano'; seen: AppleSeen };

/**
 * Sorting what Helen found in Apple: mirrors (they carry the marker),
 * captures (his, by Siri or by hand, no marker) and orphans (marker of a
 * task Helen no longer has: Helen deletes them, they ring for nothing).
 */
export function reconcile(seen: AppleSeen[], links: MirrorLink[], tasks: MirrorTask[]): Reconcile[] {
  const byApple = new Map(links.filter((link) => link.appleId).map((link) => [link.appleId!, link]));
  const byTask = new Map(tasks.map((task) => [task.id, task]));
  return seen.map((one) => {
    const taskId = taskIdIn(one.notes) ?? byApple.get(one.appleId)?.taskId ?? null;
    if (!taskId) return { kind: 'captura', seen: one };
    const task = byTask.get(taskId);
    if (!task || task.deleted) return { kind: 'huerfano', seen: one };
    if (one.completed && !task.done) return { kind: 'espejo', taskId, action: 'completado_en_apple' };
    const payload = payloadOf(task);
    const edited = one.title !== payload.title || (one.due ?? null) !== payload.due;
    return { kind: 'espejo', taskId, action: edited ? 'editado_en_apple' : 'en_sitio' };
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
