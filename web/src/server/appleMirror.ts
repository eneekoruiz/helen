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
 * - Edited in Apple: it is his word, and it changes in Helen. Edited in
 *   both: Helen wins (she is the source of truth); the Apple edit is kept
 *   as a conflict for him to see, never silently dropped.
 * - Deleted in Apple: the task stays in Helen and stops mirroring
 *   (`no_espejar`); deleting a ring is not deleting the thing.
 * - Deleted in Helen: the mirror is queued for deletion in Apple.
 */
import { z } from 'zod';
import {
  classifyCapture,
  fingerprint,
  mirrors,
  payloadOf,
  planMirror,
  reconcile,
  SEEN_MAX,
  taskIdIn,
  type AppleMirrorView,
  type AppleSeen,
  type MirrorLink,
  type MirrorOp,
  type MirrorTask,
} from '../lib/appleMirror.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { ApiError } from './http.ts';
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
  if (ctx.store.degraded) return [];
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
        // The phone may have had to make it again: then it has another id.
        links.set(op.taskId, { ...link, appleId: result.appleId ?? link.appleId, state: 'espejado', hash: op.payload ? fingerprint(op.payload) : link.hash, at: now, error: undefined });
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

/** More than he writes between two looks. */
const CAPTURES_AT_ONCE = 25;

export interface AppleReport {
  /** Everything Helen saw in Apple: mirrors and captures alike. */
  seen: AppleSeen[];
  /** Mirror appleIds that were there last time and are gone now (deleted in Apple). */
  gone?: string[];
}

/**
 * Helen/Muse reports what Apple holds. Completions land in Helen,
 * what he has changed there changes here (if Helen has changed it too, hers
 * stays and he sees the conflict), captures are imported once and classified,
 * and mirrors deleted in Apple stop mirroring.
 */
export async function applyAppleReport(
  ctx: Context,
  report: AppleReport,
): Promise<{ completed: string[]; captured: Array<{ appleId: string; taskId: string; listId: string; why: string }>; conflicts: number; orphans: string[] }> {
  if (!appleOn(ctx)) throw new ToolError('El espejo de Apple está apagado. Puedes encenderlo en Control, en Funciones.');
  // With his tasks out of sight, every reminder of hers looks like one whose task is gone, and it would be taken off his iPhone.
  if (ctx.store.degraded) throw new ApiError(503, 'recordatorios', 'Recordatorios no responde: el espejo de Apple espera. No borres ni cambies nada en el iPhone hasta que vuelva.');
  const now = ctx.now.toISOString();
  const doc = readApple(ctx.docs);
  const tasks = mirrorTasks(ctx);
  const sorted = reconcile(report.seen, doc.links ?? [], tasks);
  const completed: string[] = [];
  const captured: Array<{ appleId: string; taskId: string; listId: string; why: string }> = [];
  const orphans: string[] = [];
  const conflicts: NonNullable<AppleDoc['conflicts']> = [];
  /** taskId -> what there is of it in Apple: found with her marker, or a capture that becomes a mirror. */
  const adopted = new Map<string, string>();
  const known = new Set(doc.captured ?? []);
  const byTask = new Map(tasks.map((task) => [task.id, task]));
  const linkOf = new Map((doc.links ?? []).map((link) => [link.taskId, link]));

  const fresh = sorted.flatMap((one) => (one.kind === 'captura' && !known.has(one.seen.appleId) && !one.seen.completed ? [one.seen] : []));
  // So many at once are not things that he has just written: his list has changed, or iOS has renamed them all.
  const flood = fresh.length > CAPTURES_AT_ONCE;
  if (flood) for (const { appleId } of fresh) known.add(appleId);

  for (const one of sorted) {
    if (one.kind === 'huerfano') orphans.push(one.seen.appleId);
    if (one.kind !== 'espejo') continue;
    const task = byTask.get(one.taskId)!;
    if (one.action === 'completado_en_apple') completed.push(one.taskId);
    else if (one.action === 'hallado') adopted.set(one.taskId, one.seen.appleId);
    else if (one.action === 'editado_en_apple') {
      if (linkOf.get(one.taskId)?.hash === fingerprint(payloadOf(task)) && one.seen.title.trim())
        await ctx.tasks.change(one.taskId, { title: one.seen.title, due: one.seen.due ?? null, allDay: one.seen.allDay ?? task.allDay });
      else conflicts.push({ taskId: one.taskId, what: `Editado en Apple («${one.seen.title}»); manda Helen («${task.title}») y el espejo se reescribe.`, at: now });
    }
  }
  if (!flood) {
    const lists = ctx.tasks.lists().map((list) => ({ id: list.id, name: list.name, kind: list.kind }));
    for (const seen of fresh) {
      const { listId, why } = classifyCapture(seen, lists);
      const [task] = await ctx.tasks.add([
        {
          title: seen.title.slice(0, 300),
          list: listId,
          due: seen.due ?? null,
          allDay: seen.allDay,
          priority: seen.priority === 1 ? 'high' : seen.priority === 9 ? 'low' : 'normal',
          notes: seen.notes?.slice(0, 1000),
        },
      ]);
      known.add(seen.appleId);
      captured.push({ appleId: seen.appleId, taskId: task!.id, listId, why });
      // The capture itself becomes the mirror when the task should ring;
      // otherwise Helen completes it in Apple so it does not come back.
      const made = mirrorTasks(ctx).find((t) => t.id === task!.id);
      if (made && mirrors(made)) adopted.set(task!.id, seen.appleId);
    }
  }
  if (completed.length) await ctx.tasks.setDone(completed, true);

  await edit(ctx, (current) => {
    const links = new Map((current.links ?? []).map((link) => [link.taskId, link]));
    // Without a fingerprint it gets written again, now with her marker.
    for (const [taskId, appleId] of adopted) links.set(taskId, { taskId, appleId, state: 'pendiente', at: now });
    // Ticked off there: if it repeats, the next one is another reminder.
    for (const taskId of completed) links.delete(taskId);
    const gone = new Set(report.gone);
    for (const { taskId, appleId } of [...links.values()]) if (appleId && gone.has(appleId)) links.set(taskId, { taskId, state: 'no_espejar', at: now });
    for (const { taskId } of conflicts) links.set(taskId, { ...links.get(taskId)!, state: 'conflicto', hash: undefined, at: now });
    const settled = new Set([...adopted.keys(), ...completed, ...[...links.values()].flatMap(({ taskId, state }) => (state === 'no_espejar' ? [taskId] : []))]);
    // One that was going to be taken off because its task could not be found, and here is its task.
    const found = new Set(adopted.values());
    const queue = (current.queue ?? []).filter((op) => op.status === 'pendiente' && !settled.has(op.taskId) && !(op.appleId && found.has(op.appleId)));
    const waiting = new Set(queue.map(({ appleId }) => appleId));
    const add = (op: 'borrar' | 'completar', taskId: string, appleId: string) => !waiting.has(appleId) && queue.push({ id: newId(), op, taskId, appleId, at: now, tries: 0, status: 'pendiente' });
    for (const appleId of orphans) add('borrar', `huerfano:${appleId}`, appleId);
    for (const one of captured) if (!adopted.has(one.taskId)) add('completar', one.taskId, one.appleId);
    return {
      ...current,
      links: [...links.values()],
      queue: queue.slice(-200),
      captured: [...known].slice(-SEEN_MAX),
      conflicts: [...(current.conflicts ?? []), ...conflicts, ...(flood ? [{ taskId: '', what: `Han aparecido ${fresh.length} recordatorios de golpe en Apple y no los he metido: serán de una lista tuya que ya tenías.`, at: now }] : [])].slice(-50),
      lastRun: now,
    };
  });
  // Rewriting mirrors edited in Apple, and anything the completions changed.
  await syncAppleMirror(ctx);
  return { completed, captured, conflicts: conflicts.length, orphans };
}

export const appleSeen = z.object({
  appleId: z.string().min(1).max(200),
  title: z.string().max(1000),
  notes: z.string().max(5000).optional(),
  due: z.iso.datetime({ offset: true }).nullish(),
  allDay: z.boolean().optional(),
  completed: z.boolean().optional(),
  listName: z.string().max(200).optional(),
  priority: z.number().optional(),
});
export const appleResult = z.object({ opId: z.string().min(1).max(80), appleId: z.string().max(200).optional(), error: z.string().max(300).optional() });

/** How many are done in one go: the rest goes in the next one. */
export const APPLE_ROUND = 25;

/**
 * One round with whoever can touch his Apple Reminders, his iPhone or Muse. `seen`: everything there is there. `results`:
 * how what was asked for has gone. Answers what has to be done there now. The first time, what he already had there is
 * left alone: only what he writes from then on comes in.
 */
export async function appleRound(ctx: Context, { seen, results }: { seen?: AppleSeen[]; results?: Parameters<typeof confirmAppleOps>[1] }): Promise<MirrorOp[]> {
  if (!appleOn(ctx)) throw new ToolError('El espejo de Apple está apagado. Se enciende en Ajustes, App del móvil.');
  if (results?.length) await confirmAppleOps(ctx, results);
  if (seen && !ctx.store.degraded) {
    const { captured, links = [] } = readApple(ctx.docs);
    if (!captured) await edit(ctx, (doc) => ({ ...doc, captured: seen.filter(({ notes }) => !taskIdIn(notes)).map(({ appleId }) => appleId) }));
    const there = new Set(seen.map(({ appleId }) => appleId));
    const all = seen.length < SEEN_MAX;
    await applyAppleReport(ctx, { seen, gone: all ? links.flatMap(({ appleId }) => (appleId && !there.has(appleId) ? [appleId] : [])) : [] });
    if (all) await edit(ctx, (doc) => ({ ...doc, captured: doc.captured?.filter((appleId) => there.has(appleId)) }));
  }
  return (await syncAppleMirror(ctx)).slice(0, APPLE_ROUND);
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
