/**
 * Keys for things without a screen to sign in, like the Siri shortcut. Shown once; his data only keeps their names.
 *
 * Two kinds live in the same document. A device key is his own: it speaks as him on /api/ask. An agent key is for an
 * outside agent (Helen/Muse): it is signed for another purpose, so it is worthless on /api/ask, and it only ever
 * reaches /api/agent/v1 and /api/agent/v2 with the scopes, expiry and daily budget it was made with. No scope, no access.
 */
import type { CapabilityScope } from './capabilities.ts';
import type { Context } from './context.ts';
import { newId, same, seal, sign, unseal } from './crypto.ts';
import { env } from './env.ts';
import { hasOwnDb } from './ownStore.ts';
import { sayWhen } from './time.ts';
import { ToolError, type Docs } from './tool.ts';

/** v1 scopes (ask/tools/tasks) plus the v2 capability scopes, on the same agent key. */
export type AgentScope = 'ask' | 'tools:read' | 'tasks:create' | 'tasks:read' | CapabilityScope;
export const AGENT_SCOPES: AgentScope[] = [
  'ask',
  'tools:read',
  'tasks:create',
  'tasks:read',
  'capabilities:read',
  'reminders:read',
  'reminders:write',
  'jobs:read',
  'jobs:write',
  'home:read',
  'home:control',
  'failures:read',
  'failures:write',
  'local:read',
  'local:write',
  'finance:request',
  'gallery:review',
  'keys:renew',
  'sessions:monitor',
  'sessions:respond',
  'tools:write',
  'devices:control',
];
/** Model turns an agent key may spend in a day unless he says otherwise when making it. */
export const AGENT_DAILY_BUDGET = 50;
/** Self-renewal (`keys:renew`): a key may replace itself, never widen. These bounds are the abuse brake if a key leaks. */
export const RENEW_MIN_AGE_DAYS = 7;
export const RENEW_MAX_CHAIN = 12;
export const RENEW_GRACE_DAYS = 7;

export interface Key {
  id: string;
  name: string;
  createdAt: string;
  /** Missing on the keys from before agent keys: those are his devices. */
  kind?: 'device' | 'agent';
  scopes?: AgentScope[];
  expiresAt?: string;
  revokedAt?: string;
  lastUsedAt?: string;
  dailyBudget?: number;
  usage?: { day: string; count: number };
  /** Service token that lets this key load his data without his password in Vercel. Only its dates live here:
   * the token itself travels sealed inside the agent key, locked with the server secret. */
  service?: { expiresAt: string; revokedAt?: string };
  /** Set only on a guest key (`finance:request`): the one person it speaks for. It sees and asks only as them. */
  person?: string;
  /** Self-renewal chain: how many renewals produced this key (0/missing: made by Eneko in Ajustes). */
  renewals?: number;
  /** The key this one replaces; until its first authenticated call it is unconfirmed and dies at `confirmBy`. */
  renewedFrom?: string;
  confirmBy?: string;
  confirmedAt?: string;
  /** Set on the replaced key: the successor's id, and when the old one stops working even if never confirmed. */
  replacedBy?: string;
  graceUntil?: string;
  /** Seeded into her own database at decoupling, from a key this server had signed. */
  seeded?: true;
}
export const NO_KEYS: { devices: Key[] } = { devices: [] };
/** `newId` always gives this many letters. */
const ID = 12;
const MAX_KEYS = 40;

export const listKeys = (docs: Docs): Key[] => docs.read('devices', NO_KEYS).devices;

async function addKey(ctx: Context, key: Key): Promise<void> {
  await ctx.docs.update('devices', NO_KEYS, ({ devices }) => {
    if (devices.length >= MAX_KEYS) throw new ToolError(`Ya hay ${MAX_KEYS} claves. Quita alguna que no uses.`);
    return { devices: [...devices, key] };
  });
}

export async function createKey(ctx: Context, name: string): Promise<string> {
  const key: Key = { id: newId(), name, createdAt: ctx.now.toISOString(), kind: 'device' };
  await addKey(ctx, key);
  return `hln_${key.id}${sign('device', key.id)}`;
}

export interface AgentKeyOptions {
  scopes: AgentScope[];
  /** Guest keys only: who this key speaks for. Required with `finance:request`, refused without it. */
  person?: string;
  /** Days until it stops working. 90 unless he says otherwise; never endless. */
  expiresDays?: number;
  dailyBudget?: number;
}

export async function createAgentKey(ctx: Context, name: string, options: AgentKeyOptions): Promise<string> {
  const scopes = [...new Set(options.scopes)].filter((scope) => AGENT_SCOPES.includes(scope));
  if (!scopes.length) throw new ToolError('Una clave de agente necesita al menos un permiso.');
  const person = options.person?.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (scopes.includes('finance:request')) {
    // A guest key is one person asking for cards, nothing else: least privilege, bound to them.
    if (!person) throw new ToolError('Una clave de pedidos necesita el nombre de la persona: solo puede pedir como ella.');
    if (scopes.length > 1) throw new ToolError('Una clave de pedidos lleva solo el permiso finance:request, ningún otro.');
  } else if (person) throw new ToolError('El nombre de persona es solo para claves de pedidos (finance:request).');
  const days = Math.min(Math.max(Math.floor(options.expiresDays ?? 90), 1), 365);
  const key: Key = {
    id: newId(),
    name,
    createdAt: ctx.now.toISOString(),
    kind: 'agent',
    scopes,
    expiresAt: new Date(ctx.now.getTime() + days * 86_400_000).toISOString(),
    dailyBudget: Math.min(Math.max(Math.floor(options.dailyBudget ?? AGENT_DAILY_BUDGET), 1), 1000),
    ...(person ? { person } : {}),
  };
  const token = mintAgentKey(ctx, key);
  await addKey(ctx, key);
  return token;
}

/**
 * Seals the service token into a fresh agent key and returns the key as shown once. The session sealed is the
 * one this request is already using: Eneko's own when he makes the key in Ajustes, or the freshest one
 * Recordatorios handed back (`x-refreshed-token`) when the agent renews itself. Never his password. It dies
 * with that session (30 days in Recordatorios) or with the key, whichever comes first.
 */
function mintAgentKey(ctx: Context, key: Key): string {
  const sessionToken = !ctx.store.demo && 'token' in ctx.store ? String((ctx.store as { token: unknown }).token ?? '') : '';
  let sealed = '';
  if (sessionToken) {
    const sessionExp = sessionExpiry(sessionToken) ?? ctx.now.getTime() + 30 * 86_400_000;
    const serviceExp = Math.min(Date.parse(key.expiresAt!), sessionExp);
    key.service = { expiresAt: new Date(serviceExp).toISOString() };
    sealed = seal('agent-service', { id: key.id, token: sessionToken }, Math.max(1, Math.floor((serviceExp - ctx.now.getTime()) / 1000)));
  }
  return `hln_${key.id}${sign('agent', key.id)}${sealed ? `.${sealed}` : ''}`;
}

export interface RenewOptions {
  /** Subset of the current scopes; missing means all of them. Widening is refused by the caller and here. */
  scopes?: AgentScope[];
  /** Lifetime of the new key in days; capped at the current key's lifetime. */
  expiresDays?: number;
  /** Daily budget of the new key; capped at the current key's. */
  dailyBudget?: number;
}

/**
 * The agent renews its own key (`keys:renew`): same name, same or fewer scopes, no longer lifetime, no bigger
 * budget, and a fresh sealed service token from the session this very call loaded with. The old key keeps
 * working for RENEW_GRACE_DAYS or until the new one's first authenticated call, whichever comes first; an
 * unconfirmed new key dies at the end of that window. One write swaps both records, so there is never a
 * moment with two live successors. The caller checks age/chain/guest rules first for typed errors; the checks
 * repeated inside the write are the race guard.
 */
export async function renewAgentKey(ctx: Context, old: Key, options: RenewOptions): Promise<{ token: string; key: Key }> {
  const scopes = [...new Set(options.scopes ?? old.scopes ?? [])].filter((scope) => AGENT_SCOPES.includes(scope));
  if (!scopes.length || scopes.some((scope) => !(old.scopes ?? []).includes(scope)))
    throw new ToolError('Renovar no amplía permisos: la clave nueva lleva los mismos scopes o menos.');
  const lifetimeDays = Math.max(1, Math.round((Date.parse(old.expiresAt ?? '') - Date.parse(old.createdAt)) / 86_400_000) || 90);
  const days = Math.min(Math.max(Math.floor(options.expiresDays ?? lifetimeDays), 1), lifetimeDays);
  const graceUntil = new Date(Math.min(ctx.now.getTime() + RENEW_GRACE_DAYS * 86_400_000, Date.parse(old.expiresAt ?? ''))).toISOString();
  const key: Key = {
    id: newId(),
    name: old.name,
    createdAt: ctx.now.toISOString(),
    kind: 'agent',
    scopes,
    expiresAt: new Date(ctx.now.getTime() + days * 86_400_000).toISOString(),
    dailyBudget: Math.min(Math.max(Math.floor(options.dailyBudget ?? old.dailyBudget ?? AGENT_DAILY_BUDGET), 1), old.dailyBudget ?? AGENT_DAILY_BUDGET),
    renewals: (old.renewals ?? 0) + 1,
    renewedFrom: old.id,
    confirmBy: graceUntil,
  };
  const token = mintAgentKey(ctx, key);
  // With her own database the key needs no Recordatorios session to live or renew.
  if (!hasOwnDb() && (!key.service || Date.parse(key.service.expiresAt) <= ctx.now.getTime()))
    throw new ToolError('Sin sesión viva no hay token de servicio que sellar: hace falta la sesión de Eneko una vez en Ajustes.');
  await ctx.docs.update('devices', NO_KEYS, ({ devices }) => {
    const current = devices.find((one) => one.id === old.id);
    if (!current || current.revokedAt || current.replacedBy) throw new ToolError('Esa clave ya no se puede renovar: está revocada o ya tiene sustituta.');
    if (devices.length >= MAX_KEYS) throw new ToolError(`Ya hay ${MAX_KEYS} claves. Quita alguna que no uses.`);
    return {
      devices: [...devices.map((one) => (one.id === old.id ? { ...one, replacedBy: key.id, graceUntil } : one)), key],
    };
  });
  return { token, key };
}

/**
 * First authenticated call with a renewed key: it confirms itself and revokes its predecessor (key and
 * service token) in the same write. Returns the predecessor id when this call was the confirmation.
 */
export async function confirmRenewal(docs: Docs, key: Key, now: Date): Promise<string | null> {
  if (!key.renewedFrom || key.confirmedAt) return null;
  let confirmed: string | null = null;
  await docs.update('devices', NO_KEYS, ({ devices }) => {
    const mine = devices.find((one) => one.id === key.id);
    if (!mine || mine.confirmedAt) return { devices };
    confirmed = key.renewedFrom!;
    return {
      devices: devices.map((one) =>
        one.id === key.id
          ? { ...one, confirmedAt: now.toISOString() }
          : one.id === key.renewedFrom && one.replacedBy === key.id && !one.revokedAt
            ? { ...one, revokedAt: now.toISOString(), ...(one.service ? { service: { ...one.service, revokedAt: one.service.revokedAt ?? now.toISOString() } } : {}) }
            : one,
      ),
    };
  });
  return confirmed;
}

/** When it really stops working: without his account on the server, with the session it carries. */
export const keyEnds = ({ expiresAt, service }: Key): string | undefined => (env.unattended || !expiresAt || !service ? expiresAt : [expiresAt, service.expiresAt].sort()[0]);

const WARN = 7 * 86_400_000;
/** Part of the heartbeat: he hears once, a week before, that an agent is going to be left out. */
export async function tickKeys(ctx: Context): Promise<void> {
  for (const key of listKeys(ctx.docs)) {
    const { id, name, kind, scopes = [], revokedAt, replacedBy } = key;
    const ends = keyEnds(key);
    if (kind !== 'agent' || revokedAt || replacedBy || !ends) continue;
    const left = Date.parse(ends) - ctx.now.getTime();
    if (left <= 0 || left > WARN) continue;
    await ctx.notify({
      id: `key-${id}-${ends.slice(0, 10)}`,
      title: `La clave de ${name} va a caducar`,
      text: `Deja de valer ${sayWhen(ends, false, ctx.now, ctx.timeZone)}. ${scopes.includes('keys:renew') ? 'Puede renovarla sola; si no lo hace, crea' : 'Crea'} otra en Ajustes y pónsela en su casilla segura, nunca en un chat.`,
    });
  }
}

/** When a Recordatorios session token stops working, from its own claims. Null when it does not say. */
function sessionExpiry(token: string): number | null {
  try {
    const exp = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'))?.exp;
    return typeof exp === 'number' && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** The sealed service token inside an agent key: his session, opened only by this server and only for that key. */
export function agentServiceToken(token: string): { id: string; sessionToken: string } | null {
  const id = readAgentKey(token);
  const sealed = token.split('.')[1];
  if (!id || !sealed) return null;
  const opened = unseal<{ id: string; token: string }>('agent-service', sealed);
  return opened && opened.id === id && typeof opened.token === 'string' && opened.token ? { id, sessionToken: opened.token } : null;
}

export const removeKey = async (docs: Docs, id: string, now = new Date()): Promise<void> =>
  void (await docs.update('devices', NO_KEYS, ({ devices }) => {
    // An agent key is revoked, not erased: the record (and its service token dates) stays for the audit trail,
    // and every later call is refused. Its whole renewal chain goes with it, both ways: removing the old key
    // must not leave a live successor behind. A device key is simply forgotten, as before.
    const chain = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const key of devices)
        if (!chain.has(key.id) && ((key.renewedFrom && chain.has(key.renewedFrom)) || (key.replacedBy && chain.has(key.replacedBy)))) {
          chain.add(key.id);
          grew = true;
        }
    }
    return {
      devices: devices.flatMap((key) =>
        !chain.has(key.id)
          ? [key]
          : key.kind === 'agent'
            ? [{ ...key, revokedAt: key.revokedAt ?? now.toISOString(), ...(key.service ? { service: { ...key.service, revokedAt: key.service.revokedAt ?? now.toISOString() } } : {}) }]
            : [],
      ),
    };
  }));

/** Revoking keeps the record, so the audit trail still says whose key it was. Removing it in Settings also works. */
export async function revokeAgentKey(docs: Docs, id: string, now: Date): Promise<void> {
  await docs.update('devices', NO_KEYS, ({ devices }) => ({
    devices: devices.map((key) => (key.id === id && key.kind === 'agent' && !key.revokedAt ? { ...key, revokedAt: now.toISOString() } : key)),
  }));
}

/** The id inside a key we made for this purpose, whether or not it is still allowed. */
function readSigned(token: string, purpose: 'device' | 'agent'): string | null {
  const [, id, signature] = new RegExp(`^hln_([\\w-]{${ID}})([\\w-]{43})(?:\\.[\\w-]+)?$`).exec(token) ?? [];
  return id && same(signature, sign(purpose, id)) ? id : null;
}
export const readKey = (token: string): string | null => readSigned(token, 'device');
export const readAgentKey = (token: string): string | null => readSigned(token, 'agent');

/** Why an agent key does not work right now, or null when it does. */
export function agentKeyProblem(
  key: Key | undefined,
  now: Date,
  /** The server can come in with his own account, so the session the key carries is not needed. */
  covered = false,
): 'unknown' | 'revoked' | 'expired' | 'service_revoked' | 'service_expired' | 'replaced' | 'unconfirmed' | null {
  if (!key || key.kind !== 'agent') return 'unknown';
  if (key.revokedAt) return 'revoked';
  if (!key.expiresAt || Date.parse(key.expiresAt) <= now.getTime()) return 'expired';
  if (key.service?.revokedAt) return 'service_revoked';
  if (!covered && key.service && Date.parse(key.service.expiresAt) <= now.getTime()) return 'service_expired';
  // Replaced and its grace ran out without the successor confirming (or confirming revoked it above).
  if (key.replacedBy && key.graceUntil && Date.parse(key.graceUntil) <= now.getTime()) return 'replaced';
  // A renewed key nobody ever used dies on its own at the end of the grace window.
  if (key.renewedFrom && !key.confirmedAt && key.confirmBy && Date.parse(key.confirmBy) <= now.getTime()) return 'unconfirmed';
  return null;
}

/**
 * Bootstrap at decoupling: her own database is empty because the key records
 * lived in Recordatorios and Neon is down, so migration cannot copy them.
 * Being signed by this server only says that the key was hers one day: it may
 * be revoked, or the one of a guest. So the server has to name which one comes
 * in (HELEN_FIRST_KEY, its id), and it is seeded once, before there is any list
 * of keys. When Recordatorios answers again, the real record (scopes,
 * revocation) takes its place. Guest scope `finance:request` is never seeded.
 */
export async function seedBootstrapKey(docs: Docs, id: string, now: Date): Promise<Key | null> {
  if (!hasOwnDb() || env.firstKey !== id) return null;
  let seeded: Key | null = null;
  await docs.update('devices', NO_KEYS, ({ devices }) => {
    if (devices.length) return { devices };
    seeded = {
      id,
      name: 'Muse (clave sembrada al desacoplar)',
      createdAt: now.toISOString(),
      kind: 'agent',
      scopes: AGENT_SCOPES.filter((scope) => scope !== 'finance:request'),
      expiresAt: new Date(now.getTime() + 90 * 86_400_000).toISOString(),
      dailyBudget: AGENT_DAILY_BUDGET,
      seeded: true,
    };
    return { devices: [seeded] };
  }).catch(() => undefined);
  return seeded;
}
