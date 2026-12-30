/**
 * Who may come in from outside, and as what: the one door of /api/agent/v1, /api/agent/v2 and /api/mcp.
 *
 * His own session token comes in as him. An agent key comes in as that agent, with the permissions, the expiry and the
 * daily limits he gave it, and under his switches, his levels and «parar todo» like everyone else. A key of one of his
 * devices is for /api/ask: here it is refused, never taken for full access.
 */
import { requireOpen } from './access.ts';
import { auditJob } from './agentJobs.ts';
import { CAPABILITIES, capError, type CapabilityScope } from './capabilities.ts';
import { createContext, type Context } from './context.ts';
import { docId, StoreDocs } from './docs.ts';
import { env } from './env.ts';
import { record } from './history.ts';
import { ApiError, limit } from './http.ts';
import { agentKeyProblem, agentServiceToken, confirmRenewal, listKeys, NO_KEYS, readAgentKey, readKey, seedBootstrapKey, type AgentScope, type Key } from './keys.ts';
import { ownerClaims } from './identity.ts';
import { isPaused, readPermisos } from './permisos.ts';
import { agentStore, RemoteStore, serviceStore, type Store } from './recordatorios.ts';
import { hasOwnDb, ownStore, withOwnDb } from './ownStore.ts';
import { secretInside } from './secrets.ts';
import { requireOwner } from './session.ts';
import { supervise } from './supervisor.ts';
import { FEATURES, isOff, type FeatureId } from './switches.ts';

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

async function keyed(token: string): Promise<{ store: Store; key: Key; sealedService: boolean }> {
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
  const store = hasOwnDb()
    ? withOwnDb(service ? new RemoteStore(service.sessionToken) : null, 'helen')
    : service ? await agentStore(service.sessionToken) : await serviceStore();
  // With her own database agentStore/serviceStore return unloaded on purpose
  // (the door must open degraded): load before reading the keys, or
  // SplitStore.data throws «load() has to come first» and the door 500s.
  await store.load();
  const docs = new StoreDocs(store);
  const now = new Date();
  // A list of keys, even an empty one, already says which ones there are: one that is missing was taken away.
  const born = store.data.lists.has(docId('devices'));
  const key = listKeys(docs).find((one) => one.id === id) ?? (born ? undefined : ((await seedBootstrapKey(docs, id, now)) ?? undefined));
  // Its own session lasts a month. With her own database, or his account on
  // the server, the key goes on until its date: no Recordatorios session needed.
  const problem = agentKeyProblem(key, now, env.channels || hasOwnDb());
  if (problem === 'service_revoked' || problem === 'service_expired') throw new ApiError(503, 'recordatorios', PROBLEMS[problem], { retry: false });
  if (problem || !key) throw signedOut(PROBLEMS[problem ?? 'unknown']);
  if (!key.lastUsedAt || now.getTime() - Date.parse(key.lastUsedAt) > 60_000)
    await docs.update('devices', NO_KEYS, ({ devices }) => ({ devices: devices.map((one) => (one.id === id ? { ...one, lastUsedAt: now.toISOString() } : one)) })).catch(() => undefined);
  // The first call with a renewed key confirms it and revokes the one before in the same write, whichever door it came through.
  if (key.renewedFrom && !key.confirmedAt) {
    const before = await confirmRenewal(docs, key, now).catch(() => null);
    if (before) await auditJob(docs, `agente:${id}`, 'agent-key:renew-confirmed', true, now, before);
  }
  return { store, key, sealedService: Boolean(service) };
}

/** `scope`: what it needs for this. `agentOnly`: his own session has other ways of doing it. */
export async function caller(req: Request, scope?: AgentScope, { agentOnly = false } = {}): Promise<Caller> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token || (agentOnly && !token.startsWith('hln_'))) throw signedOut('Falta una clave de agente válida.');
  let store: Store;
  let key: Key | undefined;
  let sealedService = false;
  if (token.startsWith('hln_')) ({ store, key, sealedService } = await keyed(token));
  else if (ownerClaims(token)) {
    // Helen's own owner session: no Recordatorios anywhere in this path.
    store = ownStore();
  } else {
    requireOwner(token);
    // Its address is only what it says of itself: Recordatorios has to accept it before anything is opened.
    store = withOwnDb(new RemoteStore(token), 'nadie');
  }
  await store.load();
  requireOpen(store);
  const owner = !key;
  limit(`agent ${key?.id ?? 'owner'}`, 120, 60);
  const actor = key ? `agente:${key.id}` : 'eneko';
  const ctx = createContext(store, key ? { channel: 'agent', agent: { keyId: key.id, name: key.name, scopes: key.scopes ?? [] } } : {});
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
  if (verdict.decision === 'permitir') return;
  if (verdict.decision === 'preguntar') throw capError(409, 'approval_required', verdict.why, { supervisor: verdict.code });
  throw capError(verdict.code === 'limite_diario' ? 429 : 403, verdict.code === 'secreto_en_argumentos' ? 'secret_refused' : verdict.code === 'limite_diario' ? 'limit_exceeded' : 'scope_required', verdict.why, { supervisor: verdict.code });
}

/** What an agent changes by itself he sees in his history, with its name, and can take back. */
export const written = async ({ ctx, owner, key }: Caller): Promise<void> => void (owner || (await record(ctx, 'agente', { head: key!.name })));

/** Who asks, for the inbox of what waits for his yes. */
export const asker = ({ key }: Caller): { id: string; name: string } => ({ id: key!.id, name: key!.person ?? key!.name });
