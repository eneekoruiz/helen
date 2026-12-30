/**
 * /api/agent/v1: talking to Helen as an outside agent he has let in, like Muse.
 *
 * It is deliberately narrower than /api/ask. The turn runs on the `agent` channel with read-only tools, apart from his
 * own conversation, and what would change something waits in his inbox until he says yes (`approvals.ts`). The agent can
 * ask, leave tasks and read them back. It can never approve, and its key is worthless everywhere else.
 */
import { z } from 'zod';
import type { Card, Proposal } from '../lib/contract.ts';
import { caller, door, type Caller } from './agentDoor.ts';
import { readApprovals, withdraw } from './approvals.ts';
import { hear } from './askRoute.ts';
import { capError } from './capabilities.ts';
import { newId } from './crypto.ts';
import { noteDown } from './docs.ts';
import { ApiError, json, readJson, toApiError } from './http.ts';
import { AGENT_DAILY_BUDGET, NO_KEYS, type AgentScope, type Key } from './keys.ts';
import { secretInside } from './secrets.ts';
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

type Agent = Caller & { key: Key };

const body = z.object({
  text: z.string().trim().min(1).max(2000).refine((text) => !secretInside(text), 'eso parece una contraseña o una clave: por aquí no se manda ninguna'),
  timeZone: z.string().max(60).optional(),
});

async function audit({ ctx, key }: Agent, action: string, ok: boolean, taskId?: string): Promise<void> {
  // What was asked and whether it went through. Never the text, the answer or anything read along the way.
  await noteDown(ctx.docs, 'agent', NO_AGENT, (doc) => ({ ...doc, audit: [...doc.audit, { at: ctx.now.toISOString(), keyId: key.id, action, ...(taskId ? { taskId } : {}), ok }].slice(-KEEP_AUDIT) })).catch(() => undefined);
}

/** Only agents: he has his own chat. */
const agent = async (req: Request, scope?: AgentScope): Promise<Agent> => (await caller(req, scope, { agentOnly: true })) as Agent;

/** She answers with what she reads of his, so asking her takes the permission to read too: `ask` alone never opened less than that. */
async function talker(req: Request, scope: 'ask' | 'tasks:create'): Promise<Agent> {
  const mine = await agent(req, scope);
  if (!mine.scopes.includes('tools:read')) throw capError(403, 'scope_required', `Para «${scope}» hace falta también tools:read: Helen contesta leyendo los datos de Eneko.`, { scope: 'tools:read' });
  return mine;
}

const budgetOf = (key: Key) => key.dailyBudget ?? AGENT_DAILY_BUDGET;
const usedToday = (key: Key, day: string) => (key.usage?.day === day ? key.usage.count : 0);
const budgetNow = ({ ctx, key }: Agent) => ({ limit: budgetOf(key), remaining: Math.max(0, budgetOf(key) - usedToday(key, dayOf(ctx.now, ctx.timeZone))) });

/** One model turn off today's budget, counted before it runs so a failure still costs what it cost. */
async function spend({ ctx, key }: Agent): Promise<{ limit: number; remaining: number }> {
  const day = dayOf(ctx.now, ctx.timeZone);
  let remaining = -1;
  await ctx.docs.update('devices', NO_KEYS, ({ devices }) => ({
    devices: devices.map((one) => {
      if (one.id !== key.id) return one;
      const used = usedToday(one, day);
      if (used >= budgetOf(one)) return one;
      remaining = budgetOf(one) - used - 1;
      return { ...one, usage: { day, count: used + 1 } };
    }),
  }));
  if (remaining < 0) throw new ApiError(429, 'quota', 'Esta clave ha agotado su presupuesto de hoy.', { retry: false, extra: { budget: { limit: budgetOf(key), remaining: 0 } } });
  return { limit: budgetOf(key), remaining };
}

/** One bounded turn: read-only tools, writes to his inbox, no history and no approving anything. */
async function runTurn({ ctx, key }: Agent, text: string, timeZone?: string, signal?: AbortSignal) {
  const heard = await hear({ request: { text }, store: ctx.store, channel: 'agent', timeZone, signal, agent: ctx.agent });
  return {
    text: heard.text,
    ...(heard.cards?.length ? { cards: heard.cards } : {}),
    ...(heard.ask ? { proposal: heard.ask, needsApproval: true } : {}),
  };
}

/** Once he has answered in his inbox, the task says how it ended. */
export function viewTask(ctx: Agent['ctx'], { id, keyId, text, status, createdAt, updatedAt, result, error }: AgentTask) {
  const approval = result?.proposal && readApprovals(ctx, keyId).find((one) => one.id === result.proposal!.id);
  const now = status === 'needs_approval' && approval && approval.status !== 'pending' ? (approval.status === 'done' ? 'done' : approval.status === 'running' ? 'running' : approval.status === 'failed' ? 'failed' : 'cancelled') : status;
  return { id, text, status: now, createdAt, updatedAt, ...(result ? { result } : {}), ...(approval ? { approval } : {}), ...(error ? { error } : {}) };
}

async function patchTask({ ctx }: Agent, id: string, patch: Partial<AgentTask>): Promise<AgentTask | null> {
  let found: AgentTask | null = null;
  await ctx.docs.update('agent', NO_AGENT, (doc) => ({
    ...doc,
    tasks: doc.tasks.map((task) => (task.id === id ? (found = { ...task, ...patch, updatedAt: new Date().toISOString() }) : task)),
  }));
  return found;
}

const taskOf = ({ ctx, key }: Agent, id: string): AgentTask => {
  const task = ctx.docs.read('agent', NO_AGENT).tasks.find((one) => one.id === id && one.keyId === key.id);
  if (!task) throw new ApiError(404, 'internal', 'Esa tarea no existe para esta clave.', { retry: false });
  return task;
};

/**
 * The honest worker: there is no queue daemon, so the task runs in the same invocation, after the 202 has gone out
 * (`after` in the route). If the platform kills it mid-turn the task stays `running` and says so; it never sits in
 * `queued` pretending somebody else will pick it up.
 */
async function processTask(mine: Agent, task: AgentTask, timeZone?: string): Promise<void> {
  if (mine.ctx.docs.read('agent', NO_AGENT).tasks.find((one) => one.id === task.id)?.status !== 'queued') return;
  await patchTask(mine, task.id, { status: 'running' });
  try {
    await mine.ctx.store.load();
    const result = await runTurn(mine, task.text, timeZone);
    await patchTask(mine, task.id, { status: result.proposal ? 'needs_approval' : 'done', result });
    await audit(mine, 'tasks:done', true, task.id);
  } catch (error) {
    await patchTask(mine, task.id, { status: 'failed', error: toApiError(error).message }).catch(() => undefined);
    await audit(mine, 'tasks:failed', false, task.id);
  }
}

/** Out of the queue, or out of his inbox. What has already begun ends by itself. */
export async function cancelTask(mine: Caller, id: string): Promise<AgentTask> {
  const agent = mine as Agent;
  const task = taskOf(agent, id);
  if (task.status === 'cancelled') return task;
  if (task.status === 'needs_approval' && task.result?.proposal) await withdraw(mine.ctx, task.result.proposal.id, agent.key.id);
  else if (task.status !== 'queued') throw new ApiError(409, 'internal', `Una tarea en estado ${task.status} ya no se puede cancelar.`, { retry: false });
  const cancelled = await patchTask(agent, id, { status: 'cancelled' });
  await audit(agent, 'tasks:cancel', true, id);
  return cancelled ?? task;
}

export type Later = (job: () => Promise<void>) => void;
type WithId = { params: Promise<{ id: string }> };

export const agentRoutes = (later: Later) => ({
  capabilities: door(async (req: Request) => {
    const mine = await agent(req);
    return json({
      ok: true,
      version: 'v1',
      agent: { name: mine.key.name, scopes: mine.scopes, expiresAt: mine.key.expiresAt },
      /** The ones that answer without asking him. */
      tools: mine.scopes.includes('tools:read') ? agentTools(mine.ctx).filter(({ looks }) => looks === true || looks.length).map(({ name }) => name) : [],
      limits: { textMaxChars: 2000, requestsPerMinute: 120, budget: budgetNow(mine) },
    });
  }),

  tools: door(async (req: Request) => json({ ok: true, tools: agentTools((await agent(req, 'tools:read')).ctx) })),

  ask: door(async (req: Request) => {
    const mine = await talker(req, 'ask');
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

  createTask: door(async (req: Request) => {
    const mine = await talker(req, 'tasks:create');
    const { ctx, key } = mine;
    const { text, timeZone } = await readJson(req, body, 16_000);
    const idempotencyKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    const before = idempotencyKey && ctx.docs.read('agent', NO_AGENT).tasks.find((task) => task.keyId === key.id && task.idempotencyKey === idempotencyKey);
    if (before) return json({ ok: true, task: viewTask(ctx, before), budget: budgetNow(mine) }, { status: 202 });
    const budget = await spend(mine);
    const at = ctx.now.toISOString();
    const task: AgentTask = { id: newId(), keyId: key.id, text, status: 'queued', createdAt: at, updatedAt: at, ...(idempotencyKey ? { idempotencyKey } : {}) };
    await audit(mine, 'tasks:create', true, task.id);
    await ctx.docs.update('agent', NO_AGENT, (doc) => ({ ...doc, tasks: [...doc.tasks, task].slice(-KEEP_TASKS) }));
    later(() => processTask(mine, task, timeZone));
    return json({ ok: true, task: viewTask(ctx, task), budget }, { status: 202 });
  }),

  listTasks: door(async (req: Request) => {
    const mine = await agent(req, 'tasks:read');
    const tasks = mine.ctx.docs.read('agent', NO_AGENT).tasks.filter((task) => task.keyId === mine.key.id);
    return json({ ok: true, tasks: tasks.slice(-20).reverse().map((task) => viewTask(mine.ctx, task)) });
  }, { reads: true }),

  getTask: door(async (req: Request, context: WithId) => {
    const mine = await agent(req, 'tasks:read');
    return json({ ok: true, task: viewTask(mine.ctx, taskOf(mine, (await context.params).id)) });
  }, { reads: true }),

  cancelTask: door(async (req: Request, context: WithId) => {
    const mine = await agent(req, 'tasks:create');
    return json({ ok: true, task: viewTask(mine.ctx, await cancelTask(mine, (await context.params).id)) });
  }),
});
