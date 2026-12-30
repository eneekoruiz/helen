/**
 * Who may come in from outside, and as what: the one door of /api/agent/v1, /api/agent/v2 and /api/mcp.
 *
 * His own session token comes in as him. An agent key comes in as that agent, with the permissions, the expiry and the
 * daily limits he gave it, and under his switches, his levels and «parar todo» like everyone else. A key of one of his
 * devices is for /api/ask: here it is refused, never taken for full access.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { requireOpen } from './access.ts';
import { auditJob } from './agentJobs.ts';
import { outdated } from './calm.ts';
import type { Asker } from './approvals.ts';
import { CAPABILITIES, capError, type CapabilityScope } from './capabilities.ts';
import { createContext, type Context } from './context.ts';
import { newId } from './crypto.ts';
import { docId, hold, letGo, noteDown, StoreDocs } from './docs.ts';
import { env } from './env.ts';
import { record } from './history.ts';
import { ApiError, json, limit, route } from './http.ts';
import { agentKeyProblem, agentServiceToken, confirmRenewal, listKeys, NO_KEYS, readAgentKey, readKey, seedBootstrapKey, type AgentScope, type Key } from './keys.ts';
import { ownerClaims } from './identity.ts';
import { ended, hide, keep, ORDERS, readOrders, show, type OpenOrder } from './orders.ts';
import { isPaused, readPermisos } from './permisos.ts';
import { agentStore, RemoteStore, serviceStore, type Store } from './recordatorios.ts';
import { hasOwnDb, ownStore, withOwnDb } from './ownStore.ts';
import { secretInside } from './secrets.ts';
import { requireOwner } from './session.ts';
import { supervise } from './supervisor.ts';
import { FEATURES, isOff, type FeatureId } from './switches.ts';
import { safeTimeZone } from './time.ts';

export interface Caller {
  ctx: Context;
  owner: boolean;
  /** «eneko», or «agente:» and the id of its key: never a name it says of itself. */
  actor: string;
  scopes: string[];
  key?: Key;
  /** The key carries its own sealed service token. Renewing itself needs it. */
  sealedService?: boolean;
}

/** The switch and the permission level of his that each permission of an agent is under. */
const UNDER: Partial<Record<AgentScope, { feature?: FeatureId; level?: string }>> = {
  'reminders:read': { feature: 'tareas' },
  'reminders:write': { feature: 'tareas' },
  'jobs:write': { feature: 'tareas' },
  'home:read': { feature: 'casa_conectada' },
  'home:control': { feature: 'casa_conectada', level: 'casa' },
  'sessions:respond': { level: 'repos' },
};

const NEW_KEY = 'hace falta la sesión de Eneko una vez en los ajustes de Helen para crear una clave nueva';
const PROBLEMS: Record<NonNullable<ReturnType<typeof agentKeyProblem>>, string> = {
  revoked: 'Esa clave de agente está revocada.',
  expired: 'Esa clave de agente ha caducado. Pide otra en los ajustes de Helen.',
  replaced: 'Esa clave ya tiene sustituta y su ventana de gracia se acabó: usa la clave nueva.',
  unconfirmed: 'Esa clave renovada nunca se confirmó y caducó sola: pide una nueva en los ajustes de Helen.',
  unknown: 'Esa clave de agente ya no vale.',
  service_revoked: `El token de servicio de esta clave está revocado. No se puede autorrenovar sin sesión viva: ${NEW_KEY}.`,
  service_expired: `El token de servicio de esta clave ha caducado del todo. No se puede autorrenovar sin sesión viva: ${NEW_KEY}, que ya se renovará sola cada mes.`,
};

const signedOut = (message: string) => new ApiError(401, 'signed_out', message, { retry: false });

interface Who {
  store: Store;
  key?: Key;
  sealedService: boolean;
}
/** One call from outside, however many routes it goes through: who it is and his data are only looked at once. */
interface Visit {
  who?: Who;
  /** It has nothing to do with his tasks, as far as is known: nobody waits for them. */
  light: boolean;
  /** What is being done because an agent has asked for it. */
  order?: OpenOrder;
}
const visits = new AsyncLocalStorage<Visit>();

type Handler<C> = (req: Request, context: C) => Promise<Response> | Response;
/** What has turned out to need his tasks, whatever it looked like: from the second time on they come from the beginning. */
const needsTasks = new Set<unknown>();
/** What comes now is going to look at his tasks, or not: they are here before it begins. */
async function about(light: boolean): Promise<void> {
  const visit = visits.getStore();
  if (!visit?.who) return void (visit && (visit.light = light));
  if (!light) await visit.who.store.whole?.();
}
/**
 * Answers without his tasks if `light`, and with them if it turns out that they were needed. Only for what changes
 * nothing, because then it is asked twice.
 */
export async function lightly(job: () => Promise<Response> | Response, light: boolean, name: unknown): Promise<Response> {
  await about(light && !needsTasks.has(name));
  const answer = await job();
  const store = visits.getStore()?.who?.store;
  if (!light || !store?.missed) return answer;
  needsTasks.add(name);
  await store.whole!();
  store.missed = false;
  return job();
}

/** Whoever waits for longer than this may be looking from somewhere else, or have lost the line: what is being done shows. */
const SLOW = 1000;
/** From here on it is an order: how it ends is written down, and whoever asked can follow it. */
export function begin({ ctx, key }: Caller, order: Pick<OpenOrder, 'what' | 'scope' | 'device'>): void {
  const visit = visits.getStore();
  if (visit && key) visit.order ??= { ...order, id: newId(), by: asker({ key }), at: ctx.now.toISOString() };
}
/** Runs what may turn out to be an order. If it does, the answer says by which name it can be followed. */
export async function followed(job: () => Promise<Response> | Response): Promise<Response> {
  const visit = visits.getStore()!;
  const outside = visit.order;
  visit.order = undefined;
  let shown: Promise<void> | undefined;
  const slow = setTimeout(() => visit.order && (shown = show(visit.order).catch(() => undefined)), SLOW);
  const answer = await job();
  clearTimeout(slow);
  const order = visit.order as OpenOrder | undefined;
  visit.order = outside;
  // What waits for his yes, or for its turn, can be followed too, whatever it is.
  if (!visit.who?.key || !(order || answer.status === 202)) return answer;
  if (order && shown) await shown.then(() => hide(order)).catch(() => undefined);
  const body = (await answer.json()) as any;
  const { store, key } = visit.who;
  const line = order && ended(order, answer.status, body, safeTimeZone(store.data.preferences.timeZone));
  if (line) await keep(new StoreDocs(store), line);
  const id = line?.id ?? (body.approval ?? body.task ?? body.review)?.id;
  const one = id && readOrders(contextOf(store, key), key.id).find((it) => it.id === id);
  return json({ ...body, ...(one ? { order: { id, status: one.status } } : {}) }, { status: answer.status, headers: answer.headers });
}

/** As long as one call may wait for something to happen. */
const PATIENCE = 25;
/** Waiting holds a server, and those hours are counted: enough to follow what has just been asked for, not to sit there all day. */
const WAITS_A_DAY = 100;
const patient = ({ key }: Caller): boolean => {
  try {
    limit(`wait ${key?.id ?? 'owner'}`, WAITS_A_DAY, 86_400);
    return true;
  } catch {
    return false;
  }
};
/** Looks, and looks again each time something of his is written, until it is `enough` or the seconds it may wait are over. */
export async function waitFor<T>(mine: Caller, seconds: number, look: (ctx: Context) => Promise<T> | T, enough: (found: T) => boolean): Promise<T> {
  const { store } = mine.ctx;
  let found = await look(mine.ctx);
  const end = Date.now() + (seconds > 0 && !enough(found) && patient(mine) ? Math.min(seconds, PATIENCE) * 1000 : 0);
  for (let pause = 500; !enough(found) && Date.now() + pause <= end; pause = Math.min(pause + 1000, 5000)) {
    await new Promise((done) => setTimeout(done, pause));
    if (!(await outdated(store.email, store.mark ?? null))) continue;
    await store.load(0, { hers: true });
    found = await look((mine.ctx = contextOf(store, mine.key)));
  }
  return found;
}

/**
 * Every route for an outside agent goes through here, and so does the MCP that calls them from within. What has to be
 * written down of the call goes out once, at the end. `reads`: it changes nothing. `light`: it does not look at his tasks.
 */
export const door = <C = unknown>(handler: Handler<C>, { reads = false, light = false }: { reads?: boolean; light?: boolean } = {}): Handler<C> => {
  const safe = route(handler);
  const run = async (req: Request, context: C) => {
    if (reads) return lightly(() => safe(req, context), true, handler);
    await about(light);
    return safe(req, context);
  };
  return async (req, context) => {
    if (visits.getStore()) return run(req, context);
    const visit: Visit = { light: false };
    return visits.run(visit, async () => {
      const answer = await followed(() => run(req, context));
      if (visit.who) await letGo(visit.who.store);
      return answer;
    });
  };
};

async function keyed(token: string, light: boolean): Promise<Who & { key: Key }> {
  const id = readAgentKey(token);
  if (!id) {
    if (!readKey(token)) throw signedOut('Esa clave ya no vale. Crea otra en los ajustes de Helen.');
    throw capError(403, 'scope_required', 'Esa es una clave de uno de tus aparatos, sin permisos de agente. Crea una clave de agente en los ajustes de Helen.');
  }
  // The key carries its own sealed service token; the channel password in Vercel is only the old fallback.
  // With her own database neither is needed for identity or keys: the sealed
  // Recordatorios session, when present, is only the tasks integration.
  const service = agentServiceToken(token);
  if (!hasOwnDb() && !service && !env.channels) throw new ApiError(503, 'recordatorios', `Esta clave de agente no lleva token de servicio vivo y no hay cuenta de canales en Vercel. No se puede autorrenovar sin sesión: ${NEW_KEY}, que nace con su token de servicio y ya se renueva sola.`, { retry: false });
  let store: Store;
  // With her own database it opens even when Recordatorios does not answer.
  if (hasOwnDb()) await (store = withOwnDb(service ? new RemoteStore(service.sessionToken) : null, 'helen')).load(0, { hers: light });
  else store = service ? await agentStore(service.sessionToken) : await serviceStore();
  const docs = new StoreDocs(store);
  const now = new Date();
  // A list of keys, even an empty one, already says which ones there are: one that is missing was taken away.
  const born = store.data.lists.has(docId('devices'));
  const key = listKeys(docs).find((one) => one.id === id) ?? (born ? undefined : ((await seedBootstrapKey(docs, id, now)) ?? undefined));
  // Its own session lasts a month. With her own database, or his account on
  // the server, the key goes on until its date: no Recordatorios session needed.
  const problem = agentKeyProblem(key, now, env.unattended);
  if (problem === 'service_revoked' || problem === 'service_expired') throw new ApiError(503, 'recordatorios', PROBLEMS[problem], { retry: false });
  if (problem || !key) throw signedOut(PROBLEMS[problem ?? 'unknown']);
  if (visits.getStore()) hold(store);
  if (!key.lastUsedAt || now.getTime() - Date.parse(key.lastUsedAt) > 60_000)
    await noteDown(docs, 'devices', NO_KEYS, ({ devices }) => ({ devices: devices.map((one) => (one.id === id ? { ...one, lastUsedAt: now.toISOString() } : one)) })).catch(() => undefined);
  // The first call with a renewed key confirms it and revokes the one before in the same write, whichever door it came through.
  if (key.renewedFrom && !key.confirmedAt) {
    const before = await confirmRenewal(docs, key, now).catch(() => null);
    if (before) await auditJob(docs, `agente:${id}`, 'agent-key:renew-confirmed', true, now, before);
  }
  return { store, key, sealedService: Boolean(service) };
}

async function identify(token: string, light: boolean): Promise<Who> {
  if (token.startsWith('hln_')) return keyed(token, light);
  let store: Store;
  // Helen's own owner session: no Recordatorios anywhere in this path.
  if (ownerClaims(token)) store = ownStore();
  else {
    requireOwner(token);
    // Its address is only what it says of itself: Recordatorios has to accept it before anything is opened.
    store = withOwnDb(new RemoteStore(token), 'nadie');
  }
  await store.load();
  return { store, sealedService: false };
}

const contextOf = (store: Store, key?: Key): Context => createContext(store, key ? { channel: 'agent', agent: { keyId: key.id, name: key.name, scopes: key.scopes ?? [] } } : {});

/** `scope`: what it needs for this. `agentOnly`: his own session has other ways of doing it. */
export async function caller(req: Request, scope?: AgentScope, { agentOnly = false } = {}): Promise<Caller> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token || (agentOnly && !token.startsWith('hln_'))) throw signedOut('Falta una clave de agente válida.');
  const visit = visits.getStore();
  const { store, key, sealedService } = visit?.who ?? (await identify(token, Boolean(visit?.light)));
  if (visit) visit.who = { store, key, sealedService };
  requireOpen(store);
  const owner = !key;
  limit(`agent ${key?.id ?? 'owner'}`, 120, 60);
  const actor = key ? `agente:${key.id}` : 'eneko';
  const ctx = contextOf(store, key);
  const mine: Caller = { ctx, owner, actor, scopes: key ? (key.scopes ?? []) : CAPABILITIES.map((one) => one.scope), key, sealedService };
  if (!scope || owner) return mine;
  if (!mine.scopes.includes(scope)) {
    await auditJob(ctx.docs, actor, `denied:${scope}`, false, ctx.now);
    throw capError(403, 'scope_required', `Esta clave no tiene el permiso ${scope}.`, { scope });
  }
  const feature = UNDER[scope]?.feature;
  if (feature && isOff(ctx, feature)) throw capError(403, 'feature_off', FEATURES.find(({ id }) => id === feature)!.whenOff);
  return mine;
}

/** Everything that writes goes past the supervisor with what this agent may do, his level for it and whether he has stopped everything. */
export async function supervised(mine: Caller, tool: string, scope: CapabilityScope, args: object): Promise<void> {
  const { ctx, owner, key, scopes } = mine;
  const level = UNDER[scope]?.level;
  const verdict = await supervise(ctx, {
    tool,
    kind: 'escribir',
    actor: owner ? 'eneko' : 'agente_externo',
    actorId: key?.id,
    args,
    scopes,
    requiredScope: scope,
    approvedByEneko: owner,
    secretInArgs: Boolean(secretInside(args)),
    // «Consultando» is asking him: what asks already does. Only «nunca» closes the door.
    ...(level && !owner && readPermisos(ctx.docs).levels?.[level] === 'nunca' ? { level: 'nunca' as const } : {}),
    paused: !owner && Boolean(isPaused(ctx)),
  });
  if (verdict.decision === 'permitir') {
    const says = ORDERS[tool];
    if (says) begin(mine, { what: (it) => says(args, it), scope, ...(tool === 'api_v2_home_action' ? { device: args as OpenOrder['device'] } : {}) });
    return;
  }
  if (verdict.decision === 'preguntar') throw capError(409, 'approval_required', verdict.why, { supervisor: verdict.code });
  throw capError(verdict.code === 'limite_diario' ? 429 : 403, verdict.code === 'secreto_en_argumentos' ? 'secret_refused' : verdict.code === 'limite_diario' ? 'limit_exceeded' : 'scope_required', verdict.why, { supervisor: verdict.code });
}

/** What an agent changes by itself he sees in his history, with its name, and can take back. */
export async function written({ ctx, owner, key }: Caller): Promise<void> {
  if (owner) return;
  const undo = await record(ctx, 'agente', { head: key!.name });
  const order = visits.getStore()?.order;
  if (!order) return;
  if (undo) order.undo = undo;
  const tasks = ctx.tasks.undo().slice(0, 20).map(({ id }) => ctx.tasks.raw(id)).flatMap((raw) => (raw ? [{ id: raw.id, done: raw.status === 'completed', gone: Boolean(raw.deleted_at) }] : []));
  if (tasks.length) order.tasks = tasks;
}

/** Who asks, for the inbox of what waits for his yes. */
export const asker = ({ key }: Pick<Caller, 'key'>): Asker => ({ id: key!.id, name: key!.person ?? key!.name });
