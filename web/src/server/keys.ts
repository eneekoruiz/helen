/**
 * Keys for things without a screen to sign in, like the Siri shortcut. Shown once; his data only keeps their names.
 *
 * Two kinds live in the same document. A device key is his own: it speaks as him on /api/ask. An agent key is for an
 * outside agent (Helen/Muse): it is signed for another purpose, so it is worthless on /api/ask, and it only ever
 * reaches /api/agent/v1 and /api/agent/v2 with the scopes, expiry and daily budget it was made with. No scope, no access.
 */
import type { CapabilityScope } from './capabilities.ts';
import type { Context } from './context.ts';
import { newId, same, sign } from './crypto.ts';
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
  'finance:request',
  'gallery:review',
];
/** Model turns an agent key may spend in a day unless he says otherwise when making it. */
export const AGENT_DAILY_BUDGET = 50;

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
  /** Set only on a guest key (`finance:request`): the one person it speaks for. It sees and asks only as them. */
  person?: string;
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
  await addKey(ctx, key);
  return `hln_${key.id}${sign('agent', key.id)}`;
}

export const removeKey = async (docs: Docs, id: string): Promise<void> => void (await docs.update('devices', NO_KEYS, ({ devices }) => ({ devices: devices.filter((key) => key.id !== id) })));

/** Revoking keeps the record, so the audit trail still says whose key it was. Removing it in Settings also works. */
export async function revokeAgentKey(docs: Docs, id: string, now: Date): Promise<void> {
  await docs.update('devices', NO_KEYS, ({ devices }) => ({
    devices: devices.map((key) => (key.id === id && key.kind === 'agent' && !key.revokedAt ? { ...key, revokedAt: now.toISOString() } : key)),
  }));
}

/** The id inside a key we made for this purpose, whether or not it is still allowed. */
function readSigned(token: string, purpose: 'device' | 'agent'): string | null {
  const [, id, signature] = new RegExp(`^hln_([\\w-]{${ID}})([\\w-]{43})$`).exec(token) ?? [];
  return id && same(signature, sign(purpose, id)) ? id : null;
}
export const readKey = (token: string): string | null => readSigned(token, 'device');
export const readAgentKey = (token: string): string | null => readSigned(token, 'agent');

/** Why an agent key does not work right now, or null when it does. */
export function agentKeyProblem(key: Key | undefined, now: Date): 'unknown' | 'revoked' | 'expired' | null {
  if (!key || key.kind !== 'agent') return 'unknown';
  if (key.revokedAt) return 'revoked';
  if (!key.expiresAt || Date.parse(key.expiresAt) <= now.getTime()) return 'expired';
  return null;
}
