/**
 * The Apple mirror on the server: state, queue for Helen/Muse and captures.
 *
 * Helen (la local) never talks to Apple. She keeps the correspondence and
 * queues operations; Helen/Muse, who has the paired iPhone, runs them
 * with the device reminders tools and reports back what she saw. Until
 * Helen/Muse has her scoped agent key, the queue waits here and Control
 * says so. Nothing is faked: a mirror counts as done
 * only when Helen/Muse confirms the Apple id.
 *
 * Conflicts, decided once:
 * - Completed in Apple completes in Helen, and the other way round.
 * - Edited in both: Helen wins (she is the source of truth); the Apple
 *   edit is kept as a conflict for him to see, never silently dropped.
 * - Deleted in Apple: the task stays in Helen and stops mirroring
 *   (`no_espejar`); deleting a ring is not deleting the thing.
 * - Deleted in Helen: the mirror is queued for deletion in Apple.
 */
import {
  classifyCapture,
  fingerprint,
  mirrors,
  payloadOf,
  planMirror,
  reconcile,
  type AppleMirrorView,
  type AppleSeen,
  type MirrorLink,
  type MirrorOp,
  type MirrorTask,
} from '../lib/appleMirror.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { listKind, listOf } from './lists.ts';
import type { Raw } from './recordatorios.ts';
import { isOff, setFeature } from './switches.ts';
import { ToolError, type Docs } from './tool.ts';

export interface AppleDoc {
  /** Opt-in: he turns it on in Control. The feature switch can still stop it. */
  enabled?: boolean;
  links?: MirrorLink[];
  queue?: MirrorOp[];
  /** Apple ids already imported as captures, so Siri dictation never lands twice. */
  captured?: string[];
  conflicts?: Array<{ taskId: string; what: string; at: string }>;
  lastRun?: string;
  lastError?: string;
}
export const NO_APPLE: AppleDoc = {};
export const readApple = (docs: Docs): AppleDoc => docs.read('apple', NO_APPLE);
const edit = (ctx: Pick<Context, 'docs'>, change: (doc: AppleDoc) => AppleDoc) => ctx.docs.update('apple', NO_APPLE, change);

export const appleOn = (ctx: Pick<Context, 'docs' | 'demo'>): boolean => !ctx.demo && !isOff(ctx, 'apple_espejo');

export async function setAppleMirror(ctx: Pick<Context, 'docs'>, on: boolean): Promise<void> {
  await setFeature(ctx, 'apple_espejo', on);
}

/** His tasks as the mirror sees them, straight from Recordatorios rows. */
export function mirrorTasks(ctx: Context): MirrorTask[] {
  const { data } = ctx.store;
  const view = new Map(ctx.tasks.all().map((task) => [task.id, task]));
  return [...data.tasks.values()]
    .filter((raw: Raw) => raw.type !== 'log' && !String(raw.id).startsWith('user_preferences_'))
    .map((raw) => {
      const listId = listOf(raw);
      const item = view.get(raw.id);
      return {
        id: raw.id,
        title: String(raw.title ?? ''),
        listId,
        listName: item?.list ?? String(data.lists.get(listId)?.name ?? listId),
        kind: listKind(listId, data.lists.get(listId)),
        due: item?.due ?? (typeof raw.dueDate === 'string' ? raw.dueDate : null),
        allDay: item?.allDay,
        done: item?.done ?? (raw.status === 'completed' || Boolean(raw.completed_at)),
        deleted: Boolean(raw.deleted_at),
        priority: item?.priority ?? (raw.priority === 'high' ? 'high' : raw.priority === 'low' ? 'low' : 'normal'),
        flagged: Boolean(raw.flagged),
        repeats: item?.repeats ?? null,
        notes: typeof raw.notes === 'string' ? raw.notes : typeof raw.description === 'string' ? raw.description : undefined,
      } satisfies MirrorTask;
    });
}

/**
 * Recompute what should ring and queue the difference for Helen.
 * Off (or demo): queues nothing and says so. Returns the pending queue.
 */
export async function syncAppleMirror(ctx: Context): Promise<MirrorOp[]> {
  if (!appleOn(ctx)) return (readApple(ctx.docs).queue ?? []).filter((op) => op.status === 'pendiente');
  const now = ctx.now.toISOString();
  let pending: MirrorOp[] = [];
  await edit(ctx, (doc) => {
    const queue = (doc.queue ?? []).filter((op) => op.status === 'pendiente');
    const plan = planMirror(mirrorTasks(ctx), doc.links ?? [], queue, now);
    const fresh = plan.ops.map((op) => ({ ...op, id: newId(), at: now, tries: 0, status: 'pendiente' as const }));
    pending = [...queue, ...fresh];
    return { ...doc, links: plan.links, queue: pending.slice(-200), lastRun: now };
  });
  return pending;
}

/** Helen confirms operations she ran on the iPhone. A create only counts with its Apple id. */
export async function confirmAppleOps(
  ctx: Context,
  results: Array<{ opId: string; appleId?: string; error?: string }>,
): Promise<{ done: number; failed: number }> {
  const now = ctx.now.toISOString();
  let done = 0;
  let failed = 0;
  await edit(ctx, (doc) => {
    const links = new Map((doc.links ?? []).map((link) => [link.taskId, link]));
    const queue = (doc.queue ?? []).map((op) => {
      const result = results.find((one) => one.opId === op.id);
      if (!result || op.status !== 'pendiente') return op;
      if (result.error || (op.op === 'crear' && !result.appleId)) {
        failed += 1;
        const link = links.get(op.taskId);
        if (link) links.set(op.taskId, { ...link, state: 'error', error: result.error ?? 'Helen no devolvió el ID de Apple.', at: now });
        return { ...op, status: 'fallida' as const, tries: op.tries + 1, error: result.error ?? 'sin ID de Apple' };
      }
      done += 1;
      const link = links.get(op.taskId);
      if (op.op === 'crear' && result.appleId)
        links.set(op.taskId, { taskId: op.taskId, appleId: result.appleId, hash: op.payload ? fingerprint(op.payload) : undefined, state: 'espejado', at: now });
      else if (op.op === 'actualizar' && link)
        links.set(op.taskId, { ...link, state: 'espejado', hash: op.payload ? fingerprint(op.payload) : link.hash, at: now, error: undefined });
      else if ((op.op === 'completar' || op.op === 'borrar') && link?.appleId === op.appleId) links.delete(op.taskId);
      return { ...op, status: 'hecha' as const, appleId: result.appleId ?? op.appleId };
    });
    return {
      ...doc,
      links: [...links.values()],
      queue: queue.filter((op) => op.status === 'pendiente').slice(-200),
      lastRun: now,
      lastError: failed ? `${failed} operación(es) de Apple fallaron.` : undefined,
    };
  });
  return { done, failed };
}

export interface AppleReport {
  /** Everything Helen saw in Apple: mirrors and captures alike. */
  seen: AppleSeen[];
  /** Mirror appleIds that were there last time and are gone now (deleted in Apple). */
  gone?: string[];
}

/**
 * Helen/Muse reports what Apple holds. Completions land in Helen,
 * captures are imported once and classified, Apple edits lose to Helen
 * but stay visible
 * as conflicts, and mirrors deleted in Apple stop mirroring.
 */
export async function applyAppleReport(
  ctx: Context,
  report: AppleReport,
): Promise<{ completed: string[]; captured: Array<{ appleId: string; taskId: string; listId: string; why: string }>; conflicts: number; orphans: string[] }> {
  if (!appleOn(ctx)) throw new ToolError('El espejo de Apple está apagado. Puedes encenderlo en Control, en Funciones.');
  const now = ctx.now.toISOString();
  const doc = readApple(ctx.docs);
  const tasks = mirrorTasks(ctx);
  const sorted = reconcile(report.seen, doc.links ?? [], tasks);
  const completed: string[] = [];
  const captured: Array<{ appleId: string; taskId: string; listId: string; why: string }> = [];
  const orphans: string[] = [];
  const newConflicts: AppleDoc['conflicts'] = [];
  const adopted = new Map<string, string>(); // taskId -> appleId, for captures that become mirrors
  const capturedIds = new Set(doc.captured ?? []);

  for (const one of sorted) {
    if (one.kind === 'huerfano') orphans.push(one.seen.appleId);
    else if (one.kind === 'espejo' && one.action === 'completado_en_apple') completed.push(one.taskId);
    else if (one.kind === 'espejo' && one.action === 'editado_en_apple') {
      const task = tasks.find((t) => t.id === one.taskId);
      newConflicts.push({
        taskId: one.taskId,
        what: `Editado en Apple («${report.seen.find((s) => s.appleId && (doc.links ?? []).some((l) => l.taskId === one.taskId && l.appleId === s.appleId))?.title ?? ''}»); manda Helen («${task?.title ?? ''}») y el espejo se reescribe.`,
        at: now,
      });
    } else if (one.kind === 'captura' && !capturedIds.has(one.seen.appleId) && !one.seen.completed) {
      const lists = ctx.tasks.lists().map((list) => ({ id: list.id, name: list.name, kind: list.kind }));
      const { listId, why } = classifyCapture(one.seen, lists);
      const [task] = await ctx.tasks.add([
        {
          title: one.seen.title.slice(0, 300),
          list: listId,
          due: one.seen.due ?? null,
          priority: one.seen.priority === 1 ? 'high' : one.seen.priority === 9 ? 'low' : 'normal',
          notes: one.seen.notes?.slice(0, 1000),
        },
      ]);
      capturedIds.add(one.seen.appleId);
      captured.push({ appleId: one.seen.appleId, taskId: task!.id, listId, why });
      // The capture itself becomes the mirror when the task should ring;
      // otherwise Helen completes it in Apple so it does not come back.
      const fresh = mirrorTasks(ctx).find((t) => t.id === task!.id);
      if (fresh && mirrors(fresh)) adopted.set(task!.id, one.seen.appleId);
    }
  }
  if (completed.length) await ctx.tasks.setDone(completed, true);

  await edit(ctx, (current) => {
    const links = new Map((current.links ?? []).map((link) => [link.taskId, link]));
    for (const [taskId, appleId] of adopted) {
      const task = mirrorTasks(ctx).find((t) => t.id === taskId);
      links.set(taskId, { taskId, appleId, hash: task ? fingerprint(payloadOf(task)) : undefined, state: 'pendiente', at: now });
    }
    for (const appleId of report.gone ?? []) {
      const link = [...links.values()].find((one) => one.appleId === appleId);
      if (link) links.set(link.taskId, { taskId: link.taskId, state: 'no_espejar', at: now });
    }
    for (const conflict of newConflicts) {
      const link = links.get(conflict.taskId);
      if (link) links.set(conflict.taskId, { ...link, state: 'conflicto', hash: undefined, at: now });
    }
    const queue = [...(current.queue ?? []).filter((op) => op.status === 'pendiente')];
    for (const appleId of orphans)
      queue.push({ id: newId(), op: 'borrar', taskId: `huerfano:${appleId}`, appleId, at: now, tries: 0, status: 'pendiente' });
    for (const one of captured)
      if (!adopted.has(one.taskId))
        queue.push({ id: newId(), op: 'completar', taskId: one.taskId, appleId: one.appleId, at: now, tries: 0, status: 'pendiente' });
    return {
      ...current,
      links: [...links.values()],
      queue: queue.slice(-200),
      captured: [...capturedIds].slice(-500),
      conflicts: [...(current.conflicts ?? []), ...newConflicts].slice(-50),
      lastRun: now,
    };
  });
  // Rewriting mirrors edited in Apple, and anything the completions changed.
  await syncAppleMirror(ctx);
  return { completed, captured, conflicts: newConflicts.length, orphans };
}

export function appleMirrorView(ctx: Context): AppleMirrorView {
  const doc = readApple(ctx.docs);
  const queue = (doc.queue ?? []).filter((op) => op.status === 'pendiente');
  return {
    on: appleOn(ctx),
    mirrored: (doc.links ?? []).filter((link) => link.state === 'espejado').length,
    pending: queue.length,
    conflicts: (doc.conflicts ?? []).slice(-10).reverse(),
    lastRun: doc.lastRun,
    lastError: doc.lastError,
    queue: queue.slice(0, 50),
  };
}
