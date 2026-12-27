/**
 * /api/agent/v1: the door for an outside agent Eneko has authorised, like Helen/Muse.
 *
 * It is deliberately narrower than /api/ask. The key carries scopes, an expiry and a daily budget; the turn runs on
 * the `agent` channel with read-only tools, and anything that would change something becomes a proposal Eneko
 * approves in his own interface. The agent can read and create tasks. It can never approve, and its key is signed
 * for this purpose only, so it is worthless everywhere else.
 */
import { z } from 'zod';
import type { Card, Proposal } from '../lib/contract.ts';
import { requireOpen } from './access.ts';
import { hear } from './askRoute.ts';
import { createContext } from './context.ts';
import { newId } from './crypto.ts';
import { StoreDocs } from './docs.ts';
import { ApiError, json, limit, readJson, route, toApiError } from './http.ts';
import { AGENT_DAILY_BUDGET, agentKeyProblem, confirmRenewal, agentServiceToken, listKeys, readAgentKey, NO_KEYS, type AgentScope, type Key } from './keys.ts';
import { agentStore, serviceStore, type RemoteStore } from './recordatorios.ts';
import { env } from './env.ts';
import { dayOf } from './time.ts';
import { agentTools } from './tools/index.ts';

export type AgentTaskStatus = 'queued' | 'running' | 'needs_approval' | 'done' | 'failed' | 'cancelled';

export interface AgentTask {
  id: string;
  keyId: string;
  /** What the agent asked, kept so the task can run after the answer and be read back. */
  text: string;
  status: AgentTaskStatus;
  createdAt: string;
  updatedAt: string;
  idempotencyKey?: string;
  result?: { text: string; cards?: Card[]; proposal?: Proposal };
  error?: string;
}

interface AgentAudit {
  at: string;
  keyId: string;
  action: string;
  taskId?: string;
  ok: boolean;
}

export interface AgentDoc {
  tasks: AgentTask[];
  audit: AgentAudit[];
}
export const NO_AGENT: AgentDoc = { tasks: [], audit: [] };
const KEEP_TASKS = 100;
const KEEP_AUDIT = 100;

interface Caller {
  store: RemoteStore;
  docs: StoreDocs;
  key: Key;
  now: Date;
}

const body = z.object({
  text: z.string().trim().min(1).max(2000),
  timeZone: z.string().max(60).optional(),
});

async function audit(caller: Caller, action: string, ok: boolean, taskId?: string): Promise<void> {
  // What was asked and whether it went through. Never the text, the answer or anything read along the way.
  await caller.docs
    .update('agent', NO_AGENT, (doc) => ({ ...doc, audit: [...doc.audit, { at: caller.now.toISOString(), keyId: caller.key.id, action, ...(taskId ? { taskId } : {}), ok }].slice(-KEEP_AUDIT) }))
    .catch(() => undefined);
}

/** Who is calling, with a key made for this door and still in force. `scope` is checked on every route. */
async function caller(req: Request, scope?: AgentScope): Promise<Caller> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  const id = token ? readAgentKey(token) : null;
  if (!id) throw new ApiError(401, 'signed_out', 'Falta una clave de agente válida.', { retry: false });
  // The key carries its own sealed service token; the channel password in Vercel is only the old fallback.
  const service = token ? agentServiceToken(token) : null;
  if (!service && !env.channels)
    throw new ApiError(503, 'recordatorios', 'Esta clave de agente no lleva token de servicio vivo y no hay cuenta de canales en Vercel. No se puede autorrenovar sin sesión: hace falta la sesión de Eneko una vez en los ajustes de Helen para crear una clave nueva, que nace con su token de servicio y ya se renueva sola.', { retry: false });
  const store = service ? await agentStore(service.sessionToken) : await serviceStore();
  requireOpen(store);
  const docs = new StoreDocs(store);
  const now = new Date();
  const key = listKeys(docs).find((one) => one.id === id);
  const problem = agentKeyProblem(key, now);
  if (problem === 'service_revoked' || problem === 'service_expired')
    throw new ApiError(503, 'recordatorios', problem === 'service_revoked' ? 'El token de servicio de esta clave está revocado. No se puede autorrenovar sin sesión viva: hace falta la sesión de Eneko una vez en los ajustes de Helen para crear una clave nueva.' : 'El token de servicio de esta clave ha caducado del todo. No se puede autorrenovar sin sesión viva: hace falta la sesión de Eneko una vez en los ajustes de Helen para crear una clave nueva, que ya se renovará sola cada mes.', { retry: false });
  if (problem || !key)
    throw new ApiError(401, 'signed_out', problem === 'revoked' ? 'Esa clave de agente está revocada.' : problem === 'expired' ? 'Esa clave de agente ha caducado. Pide otra en los ajustes de Helen.' : 'Esa clave de agente ya no vale.', { retry: false });
  limit(`agent ${key.id}`, 60, 60);
  const mine: Caller = { store, docs, key, now };
  if (scope && !key.scopes?.includes(scope)) {
    await audit(mine, `denied:${scope}`, false);
    throw new ApiError(403, 'internal', `Esta clave no tiene el permiso ${scope}.`, { retry: false, extra: { scope } });
  }
  if (!key.lastUsedAt || now.getTime() - Date.parse(key.lastUsedAt) > 60_000)
    await docs.update('devices', NO_KEYS, ({ devices }) => ({ devices: devices.map((one) => (one.id === key.id ? { ...one, lastUsedAt: now.toISOString() } : one)) })).catch(() => undefined);
  // First call with a renewed key confirms it and revokes the predecessor, whichever door it came through.
  if (key.renewedFrom && !key.confirmedAt) {
    const predecessor = await confirmRenewal(docs, key, now).catch(() => null);
    if (predecessor) await audit(mine, 'agent-key:renew-confirmed', true);
  }
  return mine;
}

const budgetOf = (key: Key) => key.dailyBudget ?? AGENT_DAILY_BUDGET;
const usedToday = (key: Key, day: string) => (key.usage?.day === day ? key.usage.count : 0);

/** One model turn off today's budget, counted before it runs so a failure still costs what it cost. */
async function spend({ docs, key, now, store }: Caller): Promise<{ limit: number; remaining: number }> {
  const day = dayOf(now, createContext(store, { now }).timeZone);
  let remaining = -1;
  await docs.update('devices', NO_KEYS, ({ devices }) => ({
    devices: devices.map((one) => {
      if (one.id !== key.id) return one;
      const used = usedToday(one, day);
      if (used >= budgetOf(one)) return one;
      remaining = budgetOf(one) - used - 1;
      return { ...one, lastUsedAt: now.toISOString(), usage: { day, count: used + 1 } };
    }),
  }));
  if (remaining < 0) throw new ApiError(429, 'quota', 'Esta clave ha agotado su presupuesto de hoy.', { retry: false, extra: { budget: { limit: budgetOf(key), remaining: 0 } } });
  return { limit: budgetOf(key), remaining };
}

const budgetNow = ({ key, now, store }: Caller) => {
  const day = dayOf(now, createContext(store, { now }).timeZone);
  return { limit: budgetOf(key), remaining: Math.max(0, budgetOf(key) - usedToday(key, day)) };
};

const toolsFor = ({ store, key, now }: Caller) =>
  key.scopes?.includes('tools:read') ? agentTools(createContext(store, { now, channel: 'agent', agent: { keyId: key.id, name: key.name } })) : [];

/** One bounded turn: read-only tools, writes as proposals, no history and no approving anything. */
async function runTurn(mine: Caller, text: string, timeZone?: string, signal?: AbortSignal) {
  const heard = await hear({
    request: { text },
    store: mine.store,
    channel: 'agent',
    timeZone,
    now: mine.now,
    signal,
    agent: { keyId: mine.key.id, name: mine.key.name },
  });
  return {
    text: heard.text,
    ...(heard.cards?.length ? { cards: heard.cards } : {}),
    ...(heard.ask ? { proposal: heard.ask, needsApproval: true } : {}),
  };
}

const viewTask = ({ id, text, status, createdAt, updatedAt, result, error }: AgentTask) => ({
  id,
  text,
  status,
  createdAt,
  updatedAt,
  ...(result ? { result } : {}),
  ...(error ? { error } : {}),
});

async function patchTask(mine: Caller, id: string, patch: Partial<AgentTask>): Promise<AgentTask | null> {
  let found: AgentTask | null = null;
  await mine.docs.update('agent', NO_AGENT, (doc) => ({
    ...doc,
    tasks: doc.tasks.map((task) => {
      if (task.id !== id) return task;
      found = { ...task, ...patch, updatedAt: new Date().toISOString() };
      return found;
    }),
  }));
  return found;
}

/**
 * The honest worker: there is no queue daemon, so the task runs in the same invocation, after the 202 has gone out
 * (`after` in the route). If the platform kills it mid-turn the task stays `running` and says so; it never sits in
 * `queued` pretending somebody else will pick it up.
 */
async function processTask(mine: Caller, task: AgentTask, timeZone?: string): Promise<void> {
  const current = mine.docs.read('agent', NO_AGENT).tasks.find((one) => one.id === task.id);
  if (!current || current.status !== 'queued') return;
  await patchTask(mine, task.id, { status: 'running' });
  try {
    await mine.store.load();
    const result = await runTurn({ ...mine, now: new Date() }, task.text, timeZone);
    const status: AgentTaskStatus = result.proposal ? 'needs_approval' : 'done';
    await patchTask(mine, task.id, { status, result });
    await audit(mine, 'tasks:done', true, task.id);
  } catch (error) {
    await patchTask(mine, task.id, { status: 'failed', error: toApiError(error).message }).catch(() => undefined);
    await audit(mine, 'tasks:failed', false, task.id);
  }
}

type Later = (job: () => Promise<void>) => void;

export const agentRoutes = (later: Later) => ({
  capabilities: route(async (req: Request) => {
    const mine = await caller(req);
    return json({
      ok: true,
      version: 'v1',
      agent: { name: mine.key.name, scopes: mine.key.scopes ?? [], expiresAt: mine.key.expiresAt },
      tools: toolsFor(mine).map(({ name }) => name),
      limits: { textMaxChars: 2000, requestsPerMinute: 60, budget: budgetNow(mine) },
    });
  }),

  tools: route(async (req: Request) => {
    const mine = await caller(req, 'tools:read');
    return json({ ok: true, tools: toolsFor(mine) });
  }),

  ask: route(async (req: Request) => {
    const mine = await caller(req, 'ask');
    const { text, timeZone } = await readJson(req, body, 16_000);
    const budget = await spend(mine);
    try {
      const answer = await runTurn(mine, text, timeZone, req.signal);
      await audit(mine, 'ask', true);
      return json({ ok: true, ...answer, budget });
    } catch (error) {
      await audit(mine, 'ask', false);
      throw error;
    }
  }),

  createTask: route(async (req: Request) => {
    const mine = await caller(req, 'tasks:create');
    const { text, timeZone } = await readJson(req, body, 16_000);
    const idempotencyKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    if (idempotencyKey) {
      const before = mine.docs.read('agent', NO_AGENT).tasks.find((task) => task.keyId === mine.key.id && task.idempotencyKey === idempotencyKey);
      if (before) return json({ ok: true, task: viewTask(before), budget: budgetNow(mine) }, { status: 202 });
    }
    const budget = await spend(mine);
    const at = mine.now.toISOString();
    const task: AgentTask = { id: newId(), keyId: mine.key.id, text, status: 'queued', createdAt: at, updatedAt: at, ...(idempotencyKey ? { idempotencyKey } : {}) };
    await mine.docs.update('agent', NO_AGENT, (doc) => ({ ...doc, tasks: [...doc.tasks, task].slice(-KEEP_TASKS) }));
    await audit(mine, 'tasks:create', true, task.id);
    later(() => processTask(mine, task, timeZone));
    return json({ ok: true, task: viewTask(task), budget }, { status: 202 });
  }),

  listTasks: route(async (req: Request) => {
    const mine = await caller(req, 'tasks:read');
    const tasks = mine.docs
      .read('agent', NO_AGENT)
      .tasks.filter((task) => task.keyId === mine.key.id)
      .slice(-20)
      .reverse()
      .map(viewTask);
    return json({ ok: true, tasks });
  }),

  getTask: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'tasks:read');
    const { id } = await context.params;
    const task = mine.docs.read('agent', NO_AGENT).tasks.find((one) => one.id === id && one.keyId === mine.key.id);
    if (!task) throw new ApiError(404, 'internal', 'Esa tarea no existe para esta clave.', { retry: false });
    return json({ ok: true, task: viewTask(task) });
  }),

  cancelTask: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'tasks:create');
    const { id } = await context.params;
    const task = mine.docs.read('agent', NO_AGENT).tasks.find((one) => one.id === id && one.keyId === mine.key.id);
    if (!task) throw new ApiError(404, 'internal', 'Esa tarea no existe para esta clave.', { retry: false });
    if (task.status === 'cancelled') return json({ ok: true, task: viewTask(task) });
    if (task.status !== 'queued' && task.status !== 'needs_approval')
      throw new ApiError(409, 'internal', `Una tarea en estado ${task.status} ya no se puede cancelar.`, { retry: false });
    const cancelled = await patchTask(mine, id, { status: 'cancelled' });
    await audit(mine, 'tasks:cancel', true, id);
    return json({ ok: true, task: viewTask(cancelled ?? task) });
  }),
});
