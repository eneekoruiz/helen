/**
 * What an outside agent, like Muse, has asked her for and how each thing is: being done, waiting for his yes, done,
 * failed or taken back. Whoever asked looks at its own whenever it wants, and he sees all of them.
 *
 * What ends with the call is written down here, in the same trip as what it changes. What goes on somewhere else (his
 * yes, a task she does later, a review in his computer) is read where it lives: nothing is kept twice.
 */
import { createHash } from 'node:crypto';
import { agree, howIs, reached, type HomeAction, type HomeOrder } from '../lib/casa.ts';
import type { Approval, Order } from '../lib/contract.ts';
import { listed } from '../lib/money.ts';
import { NO_AGENT, viewTask, type AgentTask } from './agentApi.ts';
import { NO_AGENT_JOBS } from './agentJobs.ts';
import { behind, readApprovals, type Asker } from './approvals.ts';
import { glance, leave } from './calm.ts';
import type { Context } from './context.ts';
import { NO_PC, noteDown } from './docs.ts';
import { env } from './env.ts';
import { readReviews, type GalleryReview } from './galleryReviews.ts';
import { NO_HISTORY } from './history.ts';
import { toApiError } from './http.ts';
import { adapterForEntity, homeDone, NO_HOME_DEVICES } from './homeDevices.ts';
import { NO_INICIATIVA } from './iniciativa.ts';
import { listKeys, type AgentScope } from './keys.ts';
import { awayLine, type MeantimeDoc } from './meantime.ts';
import { sessionsView } from './monitor.ts';
import { readReglas } from './reglas.ts';
import { clock, DAY, MINUTE } from './time.ts';

/** What was asked of a device, to go and look at it again. */
type Wanted = Omit<HomeOrder, 'action'> & { action: HomeAction | 'schedule_off' };

export interface StoredOrder {
  id: string;
  by: Asker;
  at: string;
  changedAt: string;
  what: string;
  status: 'done' | 'failed' | 'undone';
  result?: string;
  /** The permission it was done with: taking it back takes the same one. */
  scope: AgentScope;
  device?: Wanted;
  /** His tasks that it touched and how it left them. */
  tasks?: Array<{ id: string; done: boolean; gone: boolean }>;
  /** The line of his history with the way back. */
  undo?: string;
}
export interface OrdersDoc {
  list: StoredOrder[];
  /** What each one that asks what is new has already been told, by the print of each thing. */
  told?: Record<string, { at: string; all: string[]; last: string[] }>;
}
export const NO_ORDERS: OrdersDoc = { list: [] };
const KEEP = 60;
/** How many places one agent may be asking from. */
const PLACES = 20;

/** One that has begun and not ended. */
export interface OpenOrder extends Omit<StoredOrder, 'changedAt' | 'what' | 'status' | 'result'> {
  /** In words. `it`: the name of what it is about, once it is known. */
  what(it?: string): string;
}

const DOES: Record<Wanted['action'], string> = { turn_on: 'Encender', turn_off: 'Apagar', open: 'Abrir', close: 'Cerrar', stop: 'Parar', set_level: 'Regular', set_color: 'Cambiar el color de', set_temperature: 'Poner a temperatura', schedule_off: 'Programar el apagado de' };
/** What comes in through its own route and is an order. The rest is an agent doing its own work or telling what it sees. */
export const ORDERS: Record<string, (args: any, it?: string) => string> = {
  api_v2_reminders_create: ({ title }) => `Apuntar «${title}»`,
  api_v2_reminders_update: (_, it = 'un recordatorio') => `Cambiar ${it}`,
  api_v2_reminders_complete: ({ done }, it = 'un recordatorio') => `${done ? 'Dar por hecho' : 'Reabrir'} ${it}`,
  api_v2_home_action: ({ action, entityId }: Wanted, it = entityId) => `${DOES[action]} ${it}`,
  api_v2_gallery_review_create: ({ month }) => `Repasar la galería${month ? ` de ${month}` : ''}`,
  'local.clipboard': () => 'Dejar un texto en el portapapeles',
};

/**
 * How it has ended, by what is about to be answered. Null when there is nothing to keep: it never began (it was not
 * understood, or not allowed, and has just been told so) or it goes on somewhere else.
 */
export function ended({ what, ...order }: OpenOrder, status: number, body: any, timeZone: string): StoredOrder | null {
  if (status === 202 || body.task || body.review || (status >= 400 && status < 500 && status !== 409)) return null;
  const { reminder, device, autoOffTimer: timer, message, said } = body;
  const result = status >= 400 ? message : (said ?? (device && order.device ? homeDone({ device, timer }, order.device as HomeOrder, timeZone) : undefined));
  return {
    ...order,
    what: what(reminder ? `«${reminder.title}»` : device?.name).slice(0, 200),
    status: status < 400 ? 'done' : 'failed',
    changedAt: new Date().toISOString(),
    ...(result ? { result: String(result).slice(0, 400) } : {}),
  };
}
export const keep = (docs: Context['docs'], order: StoredOrder): Promise<void> => noteDown(docs, 'orders', NO_ORDERS, (doc) => ({ ...doc, list: [...doc.list, order].slice(-KEEP) }));

// ---------------------------------------------------------------- what is being done right now

const underWay = (by: string): string => `orders ${by}`;
/** Another server may be asked how it is before this one ends, or this one may never end. */
export async function show({ id, by, at, what }: OpenOrder): Promise<void> {
  const one: Order = { id, by: by.name, at, changedAt: at, what: what().slice(0, 200), ...words('running') };
  await leave(underWay(by.id), [...((await glance<Order[]>(underWay(by.id))) ?? []), one].slice(-10));
}
export const hide = async ({ id, by }: OpenOrder): Promise<void> => leave(underWay(by.id), ((await glance<Order[]>(underWay(by.id))) ?? []).filter((one) => one.id !== id));

// ---------------------------------------------------------------- how each thing is

const SAYS = (): Record<Order['status'], string> => ({
  running: 'Se está haciendo.',
  queued: 'En la cola: todavía no ha empezado.',
  needs_approval: `No está hecho: espera el sí de ${env.name} en Helen.`,
  done: 'Hecho.',
  failed: 'No ha podido ser.',
  denied: `No se ha hecho: ${env.name} ha dicho que no.`,
  expired: `No se ha hecho: se pasó el plazo sin que ${env.name} contestara.`,
  cancelled: 'No se ha hecho: se retiró antes.',
  undone: 'Se hizo y después se ha deshecho.',
});
const words = (status: Order['status'], says = SAYS()[status]): Pick<Order, 'status' | 'says'> => ({ status, says });
const LOST = 'Se cortó a medias: no sé si llegó a hacerse. Compruébalo antes de pedirlo otra vez.';
/** It has not ended yet. */
export const isOpen = ({ status }: Order): boolean => ['running', 'queued', 'needs_approval'].includes(status);

function ofStored(ctx: Context, { id, by, at, changedAt, what, status, result, undo, tasks = [] }: StoredOrder): Order {
  const line = ctx.docs.read('history', NO_HISTORY).entries.find((one) => one.id === undo);
  const waiting = ctx.docs.read<Pick<MeantimeDoc, 'waiting'>>('meantime', {}).waiting ?? [];
  const here = tasks.some((task) => waiting.some((one) => one.id === task.id));
  return {
    id, by: by.name, at, changedAt, what,
    ...(status === 'done' && line?.undone ? words('undone') : words(status, here ? 'Hecho en Helen. Falta que llegue a su app de tareas, que ahora no contesta.' : undefined)),
    ...(result ? { result } : {}),
    ...(status === 'done' && line?.undo && !line.undone ? { undo: true } : {}),
  };
}

const BY_APPROVAL: Record<Approval['status'], Order['status']> = { pending: 'needs_approval', running: 'running', done: 'done', failed: 'failed', denied: 'denied', expired: 'expired' };
function ofApproval(ctx: Context, { id, by, at, changedAt, question, status, until, result, withdrawn }: Approval): Order {
  // With his yes given, it still has to get to one of his computers, which may be off.
  const { jobs, devices } = ctx.docs.read('pc', NO_PC);
  const job = status === 'running' ? jobs.find((one) => one.id === behind(ctx.docs, id)?.job) : undefined;
  const place = job?.device && devices[job.device] ? devices[job.device]!.name ?? devices[job.device]!.report.device.name : 'su ordenador';
  return {
    id, by, at, changedAt: changedAt ?? at, what: question,
    ...(job ? (job.sentAt ? words('running', `En marcha en ${place}.`) : words('queued', `${env.name} ha dicho que sí. Falta que ${place} esté encendido y lo coja.`)) : words(withdrawn ? 'cancelled' : BY_APPROVAL[status])),
    ...(status === 'pending' ? { until } : {}),
    ...(result && !withdrawn ? { result } : {}),
  };
}

function ofTask(ctx: Context, task: AgentTask, by: string): Order {
  const { id, text, status, createdAt, updatedAt, result, error, approval } = viewTask(ctx, task);
  const base = { id, by, at: createdAt, what: text.slice(0, 200) };
  if (approval) return { ...ofApproval(ctx, approval), ...base };
  const lost = status === 'running' && ctx.now.getTime() - Date.parse(updatedAt) > 5 * MINUTE;
  const said = error ?? result?.text;
  return { ...base, changedAt: updatedAt, ...(lost ? words('failed', LOST) : words(status)), ...(said ? { result: said } : {}) };
}

const BY_REVIEW: Record<GalleryReview['status'], Order['status']> = { pendiente: 'queued', en_curso: 'running', hecho: 'done', error: 'failed' };
const ofReview = ({ id, month, status, createdAt, updatedAt, error, report }: GalleryReview, by: string): Order => {
  const result = error ?? report?.summary;
  return { id, by, at: createdAt, changedAt: updatedAt, what: `Repasar la galería de ${month}`, ...words(BY_REVIEW[status]), ...(result ? { result } : {}) };
};

/** Everything that has been asked for, what has changed last first. `by`: only what that agent has asked for. */
export function readOrders(ctx: Context, by?: string): Order[] {
  const names = new Map(listKeys(ctx.docs).map(({ id, name }) => [id, name]));
  const named = (id: string) => names.get(id) ?? 'Un asistente';
  const mine = (id: string) => !by || id === by;
  const tasks = ctx.docs.read('agent', NO_AGENT).tasks.filter(({ keyId }) => mine(keyId));
  // What a task of hers leaves for his yes is that same task.
  const inside = new Set(tasks.flatMap(({ result }) => result?.proposal?.id ?? []));
  return [
    ...ctx.docs.read('orders', NO_ORDERS).list.filter((one) => mine(one.by.id)).map((one) => ofStored(ctx, one)),
    ...readApprovals(ctx, by).filter(({ id }) => !inside.has(id)).map((one) => ofApproval(ctx, one)),
    ...tasks.map((one) => ofTask(ctx, one, named(one.keyId))),
    ...readReviews(ctx.docs).flatMap((one) => {
      const [, id] = /^agente:([^/]+)/.exec(one.createdBy) ?? [];
      return id && mine(id) ? [ofReview(one, named(id))] : [];
    }),
  ].sort((a, b) => b.changedAt.localeCompare(a.changedAt));
}
export const storedOrder = (ctx: Context, id: string): StoredOrder | undefined => ctx.docs.read('orders', NO_ORDERS).list.find((one) => one.id === id);
/** With what another server is doing for it at this very moment, or left half way. */
export async function ordersOf(ctx: Context, by?: string): Promise<Order[]> {
  if (!by) return readOrders(ctx);
  const going = ((await glance<Order[]>(underWay(by))) ?? []).map((one) => (Date.now() - Date.parse(one.at) > 5 * MINUTE ? { ...one, ...words('failed', LOST) } : one));
  const known = readOrders(ctx, by);
  return [...going.filter(({ id }) => !known.some((one) => one.id === id)), ...known];
}

// ---------------------------------------------------------------- going to look

/** How something is at this moment. `holds`: it is as it was asked for; null when it cannot be known. */
export interface Seen {
  at: string;
  holds: boolean | null;
  says: string;
}
/** Goes to look, in the device or in his tasks: what was true when it was done may not be any more. */
export const lookAgain = (ctx: Context, id: string): Promise<Seen> => look(ctx, id).catch((error: unknown) => ({ at: new Date().toISOString(), holds: null, says: toApiError(error).message }));
async function look(ctx: Context, id: string): Promise<Seen> {
  const stored = storedOrder(ctx, id);
  const { tool, args } = behind(ctx.docs, id)?.run ?? {};
  const device = stored?.device ?? (tool === 'casa_ok' ? (args as Wanted) : undefined);
  const tasks = stored?.tasks ?? (tool === 'borrar_tareas_ok' ? (args as { ids: string[] }).ids.map((task) => ({ id: task, done: false, gone: true })) : []);
  const at = new Date().toISOString();
  if (device) {
    const now = await adapterForEntity(device.entityId, device.adapter).state(ctx, device.entityId);
    const timer = ctx.docs.read('homedevices', NO_HOME_DEVICES).timers.findLast(({ entityId }) => entityId === device.entityId);
    const hour = timer && clock(new Date(timer.offAt), ctx.timeZone);
    const off = reached(now, { action: 'turn_off' }) === 'verified';
    // It has had its time: being off is what was asked for.
    const over = off && timer?.status === 'done' && device.action !== 'turn_off';
    const is = device.action === 'schedule_off' ? (timer?.status === 'pending' || off ? 'verified' : 'mismatch') : over ? 'verified' : reached(now, device as HomeOrder);
    const then = timer?.status === 'pending' ? ` ${agree(now.name, 'Se apaga solo')} a las ${hour}.` : over ? ` Le tocaba apagarse a las ${hour}.` : '';
    return { at, holds: is === 'unknown' ? null : is === 'verified', says: `${now.name}: ${howIs(now)}.${then}` };
  }
  if (!tasks.length) return { at, holds: null, says: 'No hay otro sitio donde mirarlo: lo que se sabe es lo que pone en la petición.' };
  await ctx.tasks.whole();
  const away = awayLine(ctx);
  if (away) return { at, holds: null, says: away };
  const now = tasks.map((was) => {
    const raw = ctx.tasks.raw(was.id);
    const gone = !raw || Boolean(raw.deleted_at);
    const done = raw?.status === 'completed';
    return { holds: gone === was.gone && (gone || done === was.done), says: `${raw ? `«${raw.title}»` : 'Una de ellas'}: ${gone ? 'ya no está' : done ? 'hecha' : 'pendiente'}` };
  });
  return { at, holds: now.every(({ holds }) => holds), says: `En sus tareas, ${listed(now.slice(0, 10).map(({ says }) => says))}.` };
}

// ---------------------------------------------------------------- what is new

/** Something that whoever asks has to know. */
export interface News {
  /** peticion: what it asked for has ended. ia: one of his AIs has stopped. encargo and recordatorio: it has something to do. cambio: a notice is given in another way. */
  kind: 'peticion' | 'ia' | 'encargo' | 'recordatorio' | 'cambio';
  id: string;
  at: string;
  [more: string]: unknown;
}

/** Everything that is worth telling right now, whether it has been told or not. Only from her documents: nobody waits for his tasks. */
export function happened(ctx: Context, by: string, scopes: readonly string[]): News[] {
  const recent = (at: string): boolean => ctx.now.getTime() - Date.parse(at) < DAY;
  const may = (scope: AgentScope, news: () => News[]): News[] => (scopes.includes(scope) ? news() : []);
  // How it ended was already in the answer. That he has taken it back since then was not.
  const answered = new Set(ctx.docs.read('orders', NO_ORDERS).list.filter(({ status }) => status !== 'done').map(({ id }) => id));
  const itself = new Set(ctx.docs.read('orders', NO_ORDERS).list.map(({ id }) => id));
  return [
    ...may('capabilities:read', () =>
      readOrders(ctx, by).flatMap((one) => (recent(one.changedAt) && !isOpen(one) && !answered.has(one.id) && (!itself.has(one.id) || one.status === 'undone') ? [{ kind: 'peticion' as const, ...one }] : [])).map(({ by: _, ...one }) => one)),
    ...may('sessions:monitor', () =>
      sessionsView(ctx).flatMap(({ id, device, ai, project, title, state, says, question, options, can, turn, lastActivity }) =>
        state === 'pensando' || state === 'sin_senal' || !recent(lastActivity) ? [] : [{ kind: 'ia' as const, id, at: lastActivity, state, says, ai, project, title, device: device.name, ...(question ? { question } : {}), ...(options ? { options } : {}), can, turn }])),
    ...may('jobs:read', () => [
      ...ctx.docs.read('iniciativa', NO_INICIATIVA).helenQueue.flatMap(({ id, at, what, status, takenAt }) => (status === 'pendiente' && !takenAt ? [{ kind: 'encargo' as const, id, at, what }] : [])),
      ...(ctx.docs.read('agentjobs', NO_AGENT_JOBS).jobs ?? []).flatMap(({ id, createdAt, title, status }) => (status === 'due' ? [{ kind: 'recordatorio' as const, id, at: createdAt, what: title }] : [])),
    ]),
    ...may('local:read', () => (readReglas(ctx.docs).changes ?? []).flatMap(({ id, at, from, what, why, status }) => (from === 'helen' && status === 'pendiente' ? [{ kind: 'cambio' as const, id, at, what, ...(why ? { why } : {}) }] : []))),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

/** What tells one piece of news from the next one about the same thing. */
const printOf = ({ kind, id, status, state, turn }: News): string => createHash('sha1').update([kind, id, status, state, turn].join(' ')).digest('base64url').slice(0, 8);

/**
 * What this one has not been told yet, and from here on it has. `place`: the agent and from where it asks. `again`: the
 * last answer got lost, so it goes once more.
 */
export async function tell(ctx: Context, place: string, all: News[], again = false): Promise<News[]> {
  const before = ctx.docs.read('orders', NO_ORDERS).told?.[place];
  const known = new Set((before?.all ?? []).filter((print) => !again || !before!.last.includes(print)));
  const fresh = all.filter((one) => !known.has(printOf(one)));
  if (fresh.length)
    await noteDown(ctx.docs, 'orders', NO_ORDERS, (doc) => {
      const others = Object.entries(doc.told ?? {}).filter(([name]) => name !== place).sort(([, a], [, b]) => a.at.localeCompare(b.at)).slice(1 - PLACES);
      return { ...doc, told: { ...Object.fromEntries(others), [place]: { at: ctx.now.toISOString(), all: all.map(printOf), last: fresh.map(printOf) } } };
    });
  return fresh;
}
