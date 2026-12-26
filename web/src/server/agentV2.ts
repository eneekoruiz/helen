/**
 * /api/agent/v2: capabilities, reminders, the #lo_hace_helen job queue and
 * home devices, for an outside agent Eneko authorised (Helen/Muse).
 *
 * Auth: his own session token (owner, can also approve), or the scoped
 * agent key from PR #126 (signed for the agent door, with expiry,
 * revocation and a daily model-turn budget for v1). A legacy device key
 * without scopes is refused with a typed `scope_required` instead of
 * silently becoming full access.
 *
 * Writes pass the security supervisor with the caller's scopes. The GUI is
 * untouched: it stays the control panel where Eneko approves.
 */
import { z } from 'zod';
import { requireOpen } from './access.ts';
import { auditJob, claimJob, dueJobs, failJob, finishJob, readJob, reminderView, structureView, syncJobs, tagsOf, NO_AGENT_JOBS } from './agentJobs.ts';
import { CAPABILITIES, capError, type CapabilityScope } from './capabilities.ts';
import { code as failureCode } from '../lib/failures.ts';
import { createContext, type Context } from './context.ts';
import { complain, readFailures } from './failures.ts';
import { addRequest, approvedText, newRequestId, patchRequest, proposalText, readRequests, requestTitle, requestView, type FinanceRequest } from './financeRequests.ts';
import {
  claimReview,
  completeReview,
  createReview,
  failReview,
  galleryMonthSchema,
  galleryRelativePathSchema,
  galleryReportSchema,
  newReviewId,
  readReview,
  readReviews,
  reconcileReview,
  reportSummaryText,
  reviewInstructions,
  reviewView,
  GALLERY_CRIBADO_FOLDER,
  NO_GALLERY_REVIEWS,
  GALLERY_ENTRADA_FOLDER,
  type GalleryReview,
} from './galleryReviews.ts';
import { newId } from './crypto.ts';
import { StoreDocs } from './docs.ts';
import { adapterOf, auditHome, homeAdapters, policyFor, verified, NO_HOME_DEVICES, type AdapterId, type HomeAction, type HomeApproval } from './homeDevices.ts';
import { ApiError, json, limit, readJson, route } from './http.ts';
import { agentKeyProblem, listKeys, NO_KEYS, readAgentKey, readKey, type Key } from './keys.ts';
import { INBOX } from './lists.ts';
import { RemoteStore, serviceStore, type Raw } from './recordatorios.ts';
import { requireOwner } from './session.ts';
import { supervise } from './supervisor.ts';

interface Caller {
  ctx: Context;
  owner: boolean;
  actor: string;
  scopes: string[];
  key?: Key;
}

async function caller(req: Request, scope: CapabilityScope): Promise<Caller> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new ApiError(401, 'signed_out', 'Falta la clave de agente o la sesión.', { retry: false });
  let store: RemoteStore;
  let owner = false;
  let key: Key | undefined;
  if (token.startsWith('hln_')) {
    // The agent key from PR #126 is signed for this door; a device key is
    // signed for /api/ask and carries no scopes, so v2 refuses it typed.
    const agentId = readAgentKey(token);
    const deviceId = agentId ? null : readKey(token);
    if (!agentId && !deviceId) throw new ApiError(401, 'signed_out', 'Esa clave ya no vale. Crea otra en los ajustes de Helen.', { retry: false });
    const service = await serviceStore();
    if (!service) throw new ApiError(401, 'signed_out', 'Esa clave ya no vale. Crea otra en los ajustes de Helen.', { retry: false });
    store = service;
    const docs = new StoreDocs(store);
    key = listKeys(docs).find((one) => one.id === (agentId ?? deviceId));
    if (deviceId) {
      if (!key) throw new ApiError(401, 'signed_out', 'Esa clave ya no vale. Crea otra en los ajustes de Helen.', { retry: false });
      throw capError(
        403,
        'scope_required',
        'Esta clave antigua no lleva permisos (scopes): la API v2 no la trata como acceso total. Crea una clave de agente con scopes en los ajustes de Helen.',
        { scope },
      );
    }
    const problem = agentKeyProblem(key, new Date());
    if (problem || !key)
      throw new ApiError(
        401,
        'signed_out',
        problem === 'revoked' ? 'Esa clave de agente está revocada.' : problem === 'expired' ? 'Esa clave de agente ha caducado. Pide otra en los ajustes de Helen.' : 'Esa clave de agente ya no vale.',
        { retry: false },
      );
    if (!key.lastUsedAt || Date.now() - Date.parse(key.lastUsedAt) > 60_000)
      await docs.update('devices', NO_KEYS, ({ devices }) => ({ devices: devices.map((one) => (one.id === key!.id ? { ...one, lastUsedAt: new Date().toISOString() } : one)) })).catch(() => undefined);
  } else {
    requireOwner(token);
    store = new RemoteStore(token);
    await store.load();
    owner = true;
  }
  requireOpen(store);
  await store.load();
  const scopes = owner ? CAPABILITIES.map((one) => one.scope) : (key?.scopes ?? []);
  if (!scopes.includes(scope))
    throw capError(
      403,
      'scope_required',
      key && !key.scopes?.length
        ? 'Esta clave no lleva permisos (scopes): la API v2 no la trata como acceso total. Crea una clave de agente con scopes en los ajustes de Helen.'
        : `Esta clave no tiene el permiso ${scope}.`,
      { scope },
    );
  limit(`agent-v2 ${owner ? 'owner' : key!.id}`, 120, 60);
  return { ctx: createContext(store), owner, actor: owner ? 'eneko' : `agente:${key!.id}`, scopes, key };
}

/** Every write goes through the supervisor with the caller's scopes; only `permitir` proceeds. */
async function supervised(mine: Caller, tool: string, scope: CapabilityScope, args: Record<string, unknown>, approvedByEneko = false): Promise<void> {
  const verdict = await supervise(mine.ctx, {
    tool,
    kind: 'escribir',
    actor: mine.owner ? 'eneko' : 'agente_externo',
    actorId: mine.key?.id,
    args,
    scopes: mine.scopes,
    requiredScope: scope,
    approvedByEneko: approvedByEneko || mine.owner,
  });
  if (verdict.decision === 'permitir') return;
  if (verdict.decision === 'preguntar') throw capError(409, 'approval_required', verdict.why, { supervisor: verdict.code });
  throw capError(403, 'scope_required', verdict.why, { supervisor: verdict.code });
}

const viewOf = (mine: Caller, raw: Raw) => reminderView(raw, mine.ctx.store.data, mine.ctx.tasks.item(raw));
const needRaw = (mine: Caller, id: string): Raw => {
  const raw = mine.ctx.tasks.raw(id);
  if (!raw || raw.deleted_at) throw capError(404, 'reminder_not_found', 'Ese recordatorio no existe.');
  return raw;
};

const cleanTags = (tags: string[] | undefined): string[] | undefined =>
  tags === undefined
    ? undefined
    : [...new Set(tags.map((tag) => tag.replace(/^#/, '').trim().toLowerCase().replace(/\s+/g, '_')).filter(Boolean))].slice(0, 12).map((tag) => `#${tag.slice(0, 40)}`);

async function patchRaw(mine: Caller, id: string, patch: Partial<Raw>): Promise<Raw> {
  await mine.ctx.tasks.write((data) => {
    const raw = data.tasks.get(id);
    if (!raw || raw.deleted_at) throw capError(404, 'reminder_not_found', 'Ese recordatorio no existe.');
    return [{ ...raw, ...patch }];
  });
  return needRaw(mine, id);
}

const reminderBody = z.object({
  title: z.string().trim().min(1).max(300),
  listId: z.string().max(120).optional(),
  sectionId: z.string().max(120).nullable().optional(),
  cycleId: z.string().max(120).nullable().optional(),
  tags: z.array(z.string().max(60)).max(12).optional(),
  due: z.string().max(60).nullable().optional(),
  allDay: z.boolean().optional(),
  repeats: z.enum(['day', 'week', 'month', 'year']).nullable().optional(),
  priority: z.enum(['high', 'normal', 'low']).optional(),
  notes: z.string().max(2000).optional(),
});
const reminderPatch = reminderBody.partial();

function checkStructure(mine: Caller, input: { listId?: string; sectionId?: string | null; cycleId?: string | null }): void {
  const { data } = mine.ctx.store;
  if (input.listId && input.listId !== INBOX.id && !data.lists.get(input.listId)) throw capError(400, 'validation_failed', `No existe la lista ${input.listId}.`);
  if (input.sectionId && !data.sections.get(input.sectionId)) throw capError(400, 'validation_failed', `No existe la sección ${input.sectionId}.`);
  if (input.cycleId && !data.cycles.get(input.cycleId) && !/^cycle_(day|week|month|year)$/.test(input.cycleId))
    throw capError(400, 'validation_failed', `No existe el ciclo ${input.cycleId}.`);
}

const jobView = (mine: Caller, job: ReturnType<typeof readJob>) => {
  if (!job) return job;
  const raw = mine.ctx.tasks.raw(job.taskId);
  return { ...job, reminder: raw && !raw.deleted_at ? viewOf(mine, raw) : null };
};

export const agentV2Routes = {
  capabilities: route(async (req: Request) => {
    const mine = await caller(req, 'capabilities:read');
    const ha = homeAdapters.home_assistant.available(mine.ctx);
    return json({
      ok: true,
      version: 'v2',
      actor: mine.actor,
      scopes: [...new Set(mine.scopes)],
      capabilities: CAPABILITIES.map((one) =>
        one.id.startsWith('home.') && one.id !== 'home.alexa.control' && !ha.ready ? { ...one, available: false, unavailableReason: ha.reason } : one,
      ),
      adapters: {
        home_assistant: ha,
        alexa: homeAdapters.alexa.available(mine.ctx),
      },
    });
  }),

  health: route(async (req: Request) => {
    const mine = await caller(req, 'capabilities:read');
    const due = dueJobs(mine.ctx.store.data, mine.ctx.now, mine.ctx.timeZone, (raw) => mine.ctx.tasks.item(raw).done);
    const jobs = mine.ctx.docs.read('agentjobs', NO_AGENT_JOBS).jobs ?? [];
    const timers = (mine.ctx.docs.read('homedevices', NO_HOME_DEVICES).timers ?? []).filter((timer) => timer.status === 'pending');
    return json({
      ok: true,
      version: 'v2',
      at: mine.ctx.now.toISOString(),
      recordatorios: { reachable: true, serverTime: mine.ctx.store.data.serverTime || null, tasks: mine.ctx.tasks.all().length },
      jobs: { dueNow: due.length, claimed: jobs.filter((job) => job.status === 'claimed').length, failed: jobs.filter((job) => job.status === 'failed').length },
      home: {
        home_assistant: homeAdapters.home_assistant.available(mine.ctx),
        alexa: homeAdapters.alexa.available(mine.ctx),
        pendingAutoOffTimers: timers.length,
        nextAutoOffAt: timers.map((timer) => timer.offAt).sort()[0] ?? null,
      },
    });
  }),

  listReminders: route(async (req: Request) => {
    const mine = await caller(req, 'reminders:read');
    const url = new URL(req.url);
    const tag = url.searchParams.get('tag')?.replace(/^#/, '').toLowerCase();
    const listId = url.searchParams.get('listId');
    const includeDone = url.searchParams.get('includeDone') === '1';
    const dueBefore = url.searchParams.get('dueBefore');
    const reminders = mine.ctx.tasks
      .all()
      .filter((item) => includeDone || !item.done)
      .filter((item) => !listId || item.listId === listId)
      .filter((item) => !dueBefore || (item.due && item.due <= dueBefore))
      .map((item) => viewOf(mine, needRaw(mine, item.id)))
      .filter((view) => !tag || view.tags.includes(tag));
    return json({ ok: true, reminders, structure: structureView(mine.ctx.store.data) });
  }),

  createReminder: route(async (req: Request) => {
    const mine = await caller(req, 'reminders:write');
    const input = await readJson(req, reminderBody, 16_000);
    checkStructure(mine, input);
    const idempotencyKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    if (idempotencyKey) {
      const before = [...mine.ctx.store.data.tasks.values()].find((raw) => !raw.deleted_at && raw.agentIdempotencyKey === idempotencyKey);
      if (before) return json({ ok: true, reminder: viewOf(mine, before), idempotent: true });
    }
    await supervised(mine, 'api_v2_reminders_create', 'reminders:write', { title: input.title, tags: input.tags });
    const [created] = await mine.ctx.tasks.add([
      {
        title: input.title,
        list: input.listId,
        due: input.due ?? undefined,
        allDay: input.allDay,
        repeats: input.repeats ?? undefined,
        priority: input.priority,
        notes: input.notes,
      },
    ]);
    const raw = await patchRaw(mine, created!.id, {
      ...(input.tags !== undefined ? { tags: cleanTags(input.tags) } : {}),
      ...(input.sectionId !== undefined ? { sectionId: input.sectionId ?? undefined } : {}),
      ...(input.cycleId !== undefined ? { cycle_id: input.cycleId ?? undefined } : {}),
      ...(idempotencyKey ? { agentIdempotencyKey: idempotencyKey } : {}),
    });
    await auditJob(mine.ctx.docs, mine.actor, 'reminders:create', true, mine.ctx.now);
    return json({ ok: true, reminder: viewOf(mine, raw) }, { status: 201 });
  }),

  updateReminder: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'reminders:write');
    const { id } = await context.params;
    needRaw(mine, id);
    const input = await readJson(req, reminderPatch, 16_000);
    checkStructure(mine, input);
    await supervised(mine, 'api_v2_reminders_update', 'reminders:write', { id, fields: Object.keys(input) });
    if (input.title !== undefined || input.notes !== undefined || input.due !== undefined || input.listId !== undefined || input.priority !== undefined || input.repeats !== undefined)
      await mine.ctx.tasks.change(id, {
        title: input.title,
        notes: input.notes,
        due: input.due,
        allDay: input.allDay,
        list: input.listId,
        priority: input.priority,
        repeats: input.repeats,
      });
    const raw = await patchRaw(mine, id, {
      ...(input.tags !== undefined ? { tags: cleanTags(input.tags) } : {}),
      ...(input.sectionId !== undefined ? { sectionId: input.sectionId ?? undefined } : {}),
      ...(input.cycleId !== undefined ? { cycle_id: input.cycleId ?? undefined } : {}),
    });
    await auditJob(mine.ctx.docs, mine.actor, 'reminders:update', true, mine.ctx.now);
    return json({ ok: true, reminder: viewOf(mine, raw) });
  }),

  completeReminder: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'reminders:write');
    const { id } = await context.params;
    needRaw(mine, id);
    const { done = true, result } = await readJson(req, z.object({ done: z.boolean().optional(), result: z.string().max(2000).optional() }), 16_000);
    await supervised(mine, 'api_v2_reminders_complete', 'reminders:write', { id, done });
    if (result) {
      const raw = needRaw(mine, id);
      const note = `[Helen IA · ${mine.ctx.now.toISOString().slice(0, 16).replace('T', ' ')}] ${result}`;
      await patchRaw(mine, id, { description: `${String(raw.description || raw.notes || '').trim()}\n${note}`.trim().slice(-4000) });
    }
    const [item] = await mine.ctx.tasks.setDone([id], done);
    await auditJob(mine.ctx.docs, mine.actor, 'reminders:complete', true, mine.ctx.now);
    return json({ ok: true, reminder: viewOf(mine, needRaw(mine, id)), done: item?.done ?? done });
  }),

  deleteReminder: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'reminders:write');
    const { id } = await context.params;
    const raw = needRaw(mine, id);
    if (!mine.owner) {
      // Deleting is approval-level: an outside agent proposes, Eneko decides. Nothing is deleted here.
      await auditJob(mine.ctx.docs, mine.actor, 'reminders:delete:proposed', true, mine.ctx.now);
      return json(
        {
          ok: true,
          status: 'needs_approval',
          proposal: { action: 'reminders.delete', reminder: viewOf(mine, raw), why: 'Borrar un recordatorio lo aprueba Eneko; el agente solo lo propone.' },
        },
        { status: 202 },
      );
    }
    await mine.ctx.tasks.remove([id]);
    await auditJob(mine.ctx.docs, mine.actor, 'reminders:delete', true, mine.ctx.now);
    return json({ ok: true, deleted: id });
  }),

  listJobs: route(async (req: Request) => {
    const mine = await caller(req, 'jobs:read');
    const due = dueJobs(mine.ctx.store.data, mine.ctx.now, mine.ctx.timeZone, (raw) => mine.ctx.tasks.item(raw).done);
    const jobs = await syncJobs(mine.ctx.docs, due, mine.ctx.now);
    return json({ ok: true, jobs: jobs.map((job) => jobView(mine, job)) });
  }),

  claimJob: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'jobs:write');
    const { id } = await context.params;
    const { worker = mine.actor, leaseMinutes = 60 } = await readJson(
      req,
      z.object({ worker: z.string().trim().min(1).max(80).optional(), leaseMinutes: z.number().min(1).max(240).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_jobs_claim', 'jobs:write', { id });
    const job = await claimJob(mine.ctx.docs, id, worker, leaseMinutes, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'jobs:claim', true, mine.ctx.now, id);
    return json({ ok: true, job: jobView(mine, job) });
  }),

  completeJob: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'jobs:write');
    const { id } = await context.params;
    const { result, worker = mine.actor } = await readJson(req, z.object({ result: z.string().trim().min(1).max(2000), worker: z.string().max(80).optional() }), 16_000);
    const completionKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    const job = readJob(mine.ctx.docs, id);
    if (!job) throw capError(404, 'job_not_found', 'Ese trabajo no existe en la cola #lo_hace_helen.');
    if (job.status === 'done') {
      if (completionKey && job.completionKey === completionKey) return json({ ok: true, job: jobView(mine, job), idempotent: true });
      throw capError(409, 'job_conflict', 'Ese trabajo ya está hecho.', { status: job.status });
    }
    if (job.status === 'claimed' && job.claimedBy !== worker && job.leaseUntil && Date.parse(job.leaseUntil) > mine.ctx.now.getTime())
      throw capError(409, 'job_conflict', 'Ese trabajo lo tiene reclamado otro agente.', { claimedBy: job.claimedBy });
    await supervised(mine, 'api_v2_jobs_complete', 'jobs:write', { id });
    const raw = needRaw(mine, job.taskId);
    const note = `[Helen IA · ${mine.ctx.now.toISOString().slice(0, 16).replace('T', ' ')}] ${result}`;
    await patchRaw(mine, job.taskId, { description: `${String(raw.description || raw.notes || '').trim()}\n${note}`.trim().slice(-4000) });
    await mine.ctx.tasks.setDone([job.taskId], true);
    const after = needRaw(mine, job.taskId);
    const item = mine.ctx.tasks.item(after);
    const rolled = Boolean(after.dueDate && job.occurrence !== 'sin-fecha' && new Date(after.dueDate).toISOString() > job.occurrence);
    if (!item.done && !rolled) {
      await failJob(mine.ctx.docs, id, worker, 'El resultado se escribió pero el recordatorio no quedó completado ni rodó a la siguiente fecha.', true, mine.ctx.now);
      await auditJob(mine.ctx.docs, mine.actor, 'jobs:complete', false, mine.ctx.now, id);
      throw capError(502, 'job_conflict', 'No se pudo verificar el cierre en el recordatorio; el trabajo vuelve a la cola, no consta como hecho.');
    }
    const finished = await finishJob(mine.ctx.docs, id, result, completionKey, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'jobs:complete', true, mine.ctx.now, id);
    return json({ ok: true, job: jobView(mine, finished), verified: { reminderDone: item.done, rolledToNext: rolled, nextDue: after.dueDate ?? null } });
  }),

  failJob: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'jobs:write');
    const { id } = await context.params;
    const { error, retryable = true, worker = mine.actor } = await readJson(
      req,
      z.object({ error: z.string().trim().min(1).max(500), retryable: z.boolean().optional(), worker: z.string().max(80).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_jobs_fail', 'jobs:write', { id });
    const job = await failJob(mine.ctx.docs, id, worker, error, retryable, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'jobs:fail', true, mine.ctx.now, id);
    return json({ ok: true, job: jobView(mine, job) });
  }),

  listFinanceRequests: route(async (req: Request) => {
    const mine = await caller(req, 'finance:request');
    const all = readRequests(mine.ctx.docs);
    // A guest key sees only its own person; the owner sees everyone.
    const visible = mine.owner ? all : all.filter((one) => one.person === mine.key?.person);
    return json({ ok: true, requests: visible.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).map(requestView) });
  }),

  createFinanceRequest: route(async (req: Request) => {
    const mine = await caller(req, 'finance:request');
    const person = mine.key?.person;
    if (mine.owner || !person)
      throw capError(403, 'scope_required', 'Pedir es con la clave individual de cada persona; Eneko aprueba o deniega, no pide por nadie.');
    const input = await readJson(
      req,
      z
        .object({
          kind: z.enum(['tarjetas', 'pago']),
          cards: z.array(z.object({ value: z.number().positive().max(1000), count: z.number().int().min(1).max(100) })).min(1).max(10).optional(),
          amount: z.number().positive().max(100_000).optional(),
          note: z.string().trim().max(500).optional(),
        })
        .refine((one) => (one.kind === 'tarjetas' ? Boolean(one.cards?.length) : one.amount !== undefined), {
          message: 'Un pedido de tarjetas dice cuántas y de cuánto; un aviso de pago dice cuánto.',
        }),
      4096,
    );
    const idempotencyKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    if (idempotencyKey) {
      const before = readRequests(mine.ctx.docs).find((one) => one.person === person && one.idempotencyKey === idempotencyKey);
      if (before) return json({ ok: true, request: requestView(before), idempotent: true });
    }
    // One person asking is not a flood: a handful of open requests at most.
    const open = readRequests(mine.ctx.docs).filter((one) => one.person === person && one.status === 'pending').length;
    if (open >= 5) throw capError(429, 'limit_exceeded', 'Ya tienes 5 pedidos esperando el sí de Eneko; espera a que los mire.');
    await supervised(mine, 'api_v2_finance_request_create', 'finance:request', { kind: input.kind });
    const request: FinanceRequest = {
      id: newRequestId(),
      person,
      kind: input.kind,
      ...(input.cards ? { cards: input.cards } : {}),
      ...(input.amount !== undefined ? { amount: input.amount } : {}),
      ...(input.note ? { note: input.note } : {}),
      status: 'pending',
      createdAt: mine.ctx.now.toISOString(),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };
    const [created] = await mine.ctx.tasks.add([{ title: requestTitle(request), notes: proposalText(request), priority: 'high' }]);
    await patchRaw(mine, created!.id, { tags: ['#salir-de-casa', '#pedido-tarjetas'] });
    await addRequest(mine.ctx.docs, { ...request, reminderId: created!.id });
    await auditJob(mine.ctx.docs, mine.actor, 'finance:request:create', true, mine.ctx.now, request.id);
    return json(
      { ok: true, request: requestView(request), status: 'needs_approval', why: 'Queda como propuesta: Eneko lo aprueba y entonces se apunta y se le recuerda antes de salir de casa.' },
      { status: 201 },
    );
  }),

  decideFinanceRequest: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'finance:request');
    if (!mine.owner) throw capError(403, 'approval_required', 'Aprobar un pedido es cosa de Eneko: nadie se aprueba el suyo.');
    const { id } = await context.params;
    const { ok } = await readJson(req, z.object({ ok: z.boolean() }), 1024);
    const request = readRequests(mine.ctx.docs).find((one) => one.id === id);
    if (!request) throw capError(404, 'request_not_found', 'Ese pedido no existe.');
    if (request.status !== 'pending') throw capError(409, 'job_conflict', `Ese pedido ya está ${request.status === 'approved' ? 'aprobado' : 'denegado'}.`, { status: request.status });
    const decided = await patchRequest(mine.ctx.docs, id, { status: ok ? 'approved' : 'denied', decidedAt: mine.ctx.now.toISOString() });
    if (request.reminderId) {
      const raw = mine.ctx.tasks.raw(request.reminderId);
      if (raw && !raw.deleted_at) {
        if (ok) {
          // Same reminder, now also a #lo_hace_helen job with self-contained instructions.
          await patchRaw(mine, request.reminderId, {
            tags: ['#salir-de-casa', '#pedido-tarjetas', '#lo_hace_helen'],
            description: approvedText(decided),
          });
        } else {
          await patchRaw(mine, request.reminderId, { description: `${proposalText(request)}\nDenegado por Eneko.` });
          await mine.ctx.tasks.setDone([request.reminderId], true);
        }
      }
    }
    await auditJob(mine.ctx.docs, mine.actor, ok ? 'finance:request:approved' : 'finance:request:denied', true, mine.ctx.now, id);
    return json({ ok: true, request: requestView(decided), ...(ok ? { queued: '#lo_hace_helen' } : {}) });
  }),

  listGalleryReviews: route(async (req: Request) => {
    const mine = await caller(req, 'gallery:review');
    const status = new URL(req.url).searchParams.get('status');
    const reviews = readReviews(mine.ctx.docs)
      .filter((one) => !status || one.status === status)
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(reviewView);
    return json({ ok: true, reviews });
  }),

  createGalleryReview: route(async (req: Request) => {
    const mine = await caller(req, 'gallery:review');
    const input = await readJson(
      req,
      z
        .object({
          month: galleryMonthSchema.optional(),
          note: z.string().trim().max(500).optional(),
          // Vía principal Drive (el PC puede estar apagado); `pc` cuando esté despierto.
          via: z.enum(['drive', 'pc']).default('drive'),
          entradaFolder: galleryRelativePathSchema.optional(),
          cribadoFolder: galleryRelativePathSchema.optional(),
          // Subir imágenes nuevas a Drive desde fuera: desactivado por defecto.
          driveUpload: z.boolean().default(false),
          confidenceThreshold: z.number().min(0.8).max(0.99).default(0.9),
        })
        .strict(),
      4096,
    );
    const month = input.month ?? mine.ctx.now.toISOString().slice(0, 7);
    // Idempotente por mes salvo clave explícita distinta (repasada intencionada).
    const idempotencyKey = req.headers.get('idempotency-key')?.slice(0, 128) || `gallery:${month}`;
    const before = readReviews(mine.ctx.docs).find((one) => one.idempotencyKey === idempotencyKey);
    if (before) return json({ ok: true, review: reviewView(before), idempotent: true });
    const open = readReviews(mine.ctx.docs).filter((one) => one.status === 'pendiente' || one.status === 'en_curso').length;
    if (open >= 3) throw capError(429, 'limit_exceeded', 'Ya hay 3 encargos de Smart Gallery abiertos; espera a que se cierren.');
    await supervised(mine, 'api_v2_gallery_review_create', 'gallery:review', { month, via: input.via, driveUpload: input.driveUpload });
    const review: GalleryReview = {
      id: newReviewId(),
      month,
      status: 'pendiente',
      createdAt: mine.ctx.now.toISOString(),
      updatedAt: mine.ctx.now.toISOString(),
      createdBy: mine.actor,
      ...(input.note ? { note: input.note } : {}),
      via: input.via,
      entradaFolder: input.entradaFolder ?? GALLERY_ENTRADA_FOLDER,
      cribadoFolder: input.cribadoFolder ?? GALLERY_CRIBADO_FOLDER,
      reconciliacion: 'no_aplica',
      driveUpload: input.driveUpload,
      confidenceThreshold: input.confidenceThreshold,
      idempotencyKey,
      attempts: 0,
    };
    const { review: stored, created } = await createReview(mine.ctx.docs, review);
    if (!created) return json({ ok: true, review: reviewView(stored), idempotent: true });
    // Visible en su app de recordatorios, como los pedidos: no es cola
    // #lo_hace_helen (eso es para la Helen externa); el cribado se reclama aquí.
    try {
      const [reminder] = await mine.ctx.tasks.add([
        { title: `Revisión Smart Gallery ${month}`, notes: reviewInstructions(stored), priority: 'normal' },
      ]);
      await patchRaw(mine, reminder!.id, { tags: ['#smart-gallery'] });
      await mine.ctx.docs.update('galleryreviews', NO_GALLERY_REVIEWS, (current) => ({
        reviews: (current.reviews ?? []).map((one) => (one.id === stored.id ? { ...one, reminderId: reminder!.id } : one)),
      }));
    } catch {
      // El encargo manda; si el recordatorio falla, el encargo sigue en la API.
    }
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:create', true, mine.ctx.now, stored.id);
    return json({ ok: true, review: reviewView(stored), instructions: reviewInstructions(stored) }, { status: 201 });
  }),

  getGalleryReview: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const review = readReview(mine.ctx.docs, id);
    if (!review) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
    return json({ ok: true, review: reviewView(review) });
  }),

  claimGalleryReview: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { worker = mine.actor, leaseMinutes = 240 } = await readJson(
      req,
      z.object({ worker: z.string().trim().min(1).max(80).optional(), leaseMinutes: z.number().min(1).max(480).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_gallery_review_claim', 'gallery:review', { id });
    const review = await claimReview(mine.ctx.docs, id, worker, leaseMinutes, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:claim', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review), instructions: reviewInstructions(review) });
  }),

  reportGalleryReview: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { worker = mine.actor, report } = await readJson(
      req,
      z.object({ worker: z.string().trim().min(1).max(80).optional(), report: galleryReportSchema }).strict(),
      1_000_000,
    );
    const reportKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    await supervised(mine, 'api_v2_gallery_review_report', 'gallery:review', {
      id,
      newPhotos: report.newPhotos.count,
      corrections: report.corrections.length,
      doubtful: report.doubtful.length,
      proposals: report.proposals.length,
    });
    const { review, idempotent } = await completeReview(mine.ctx.docs, id, worker, report, reportKey, mine.ctx.now);
    if (!idempotent && review.reminderId) {
      const raw = mine.ctx.tasks.raw(review.reminderId);
      if (raw && !raw.deleted_at)
        await patchRaw(mine, review.reminderId, { description: reportSummaryText(review) }).catch(() => undefined);
    }
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:report', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review), ...(idempotent ? { idempotent: true } : {}) });
  }),

  failGalleryReview: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { error, worker = mine.actor } = await readJson(
      req,
      z.object({ error: z.string().trim().min(1).max(500), worker: z.string().max(80).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_gallery_review_fail', 'gallery:review', { id });
    const review = await failReview(mine.ctx.docs, id, worker, error, mine.ctx.now);
    if (review.reminderId) {
      const raw = mine.ctx.tasks.raw(review.reminderId);
      if (raw && !raw.deleted_at)
        await patchRaw(mine, review.reminderId, {
          description: `${reviewInstructions(review)}\nError en la pasada: ${review.error}. Se puede reclamar de nuevo para reintentar; nada se ha borrado.`,
        }).catch(() => undefined);
    }
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:fail', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review) });
  }),

  reconcileGalleryReview: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { worker = mine.actor } = await readJson(req, z.object({ worker: z.string().trim().min(1).max(80).optional() }), 4096);
    await supervised(mine, 'api_v2_gallery_review_reconcile', 'gallery:review', { id });
    const { review, idempotent } = await reconcileReview(mine.ctx.docs, id, worker, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:reconcile', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review), ...(idempotent ? { idempotent: true } : {}) });
  }),

  listFailures: route(async (req: Request) => {
    const mine = await caller(req, 'failures:read');
    const onlyOpen = new URL(req.url).searchParams.get('open') === '1';
    const failures = readFailures(mine.ctx.docs)
      .list.filter((failure) => !onlyOpen || failure.status !== 'arreglado')
      .toSorted((a, b) => b.last.localeCompare(a.last))
      .map((failure) => ({
        id: failure.id,
        code: failureCode(failure),
        kind: failure.kind,
        what: failure.what,
        status: failure.status,
        count: failure.count,
        at: failure.at,
        last: failure.last,
        ...(failure.wanted ? { wanted: failure.wanted } : {}),
        ...(failure.why ? { why: failure.why } : {}),
      }));
    return json({ ok: true, failures });
  }),

  createFailure: route(async (req: Request) => {
    const mine = await caller(req, 'failures:write');
    const { note, turn } = await readJson(req, z.object({ note: z.string().max(300).optional(), turn: z.string().max(120).optional() }), 4096);
    await supervised(mine, 'api_v2_failures_create', 'failures:write', { hasNote: Boolean(note) });
    const failure = await complain(mine.ctx, { turn, note });
    await auditJob(mine.ctx.docs, mine.actor, 'failures:create', true, mine.ctx.now);
    return json({ ok: true, failure: { id: failure.id, code: failureCode(failure), kind: failure.kind, what: failure.what, status: failure.status, count: failure.count } }, { status: 201 });
  }),

  listDevices: route(async (req: Request) => {
    const mine = await caller(req, 'home:read');
    const adapter = adapterOf(new URL(req.url).searchParams.get('adapter') ?? 'home_assistant');
    const available = adapter.available(mine.ctx);
    if (!available.ready) return json({ ok: true, adapter: adapter.id, available, devices: [] });
    return json({ ok: true, adapter: adapter.id, available, devices: await adapter.list(mine.ctx) });
  }),

  deviceState: route(async (req: Request) => {
    const mine = await caller(req, 'home:read');
    const url = new URL(req.url);
    const adapter = adapterOf(url.searchParams.get('adapter') ?? 'home_assistant');
    const entityId = url.searchParams.get('entityId') ?? '';
    if (!entityId) throw capError(400, 'validation_failed', 'Falta entityId.');
    if (!adapter.available(mine.ctx).ready) throw capError(501, 'adapter_unavailable', adapter.available(mine.ctx).reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
    return json({ ok: true, device: await adapter.state(mine.ctx, entityId) });
  }),

  homeAction: route(async (req: Request) => {
    const mine = await caller(req, 'home:control');
    const input = await readJson(
      req,
      z.object({
        adapter: z.enum(['home_assistant', 'alexa']).default('home_assistant'),
        entityId: z.string().trim().min(3).max(120),
        action: z.enum(['turn_on', 'turn_off', 'set_temperature']),
        minutes: z.number().min(1).max(600).optional(),
        temperature: z.number().min(0).max(40).optional(),
        approvalId: z.string().max(80).optional(),
      }),
      4096,
    );
    const adapter = adapterOf(input.adapter);
    if (!adapter.available(mine.ctx).ready) throw capError(501, 'adapter_unavailable', adapter.available(mine.ctx).reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
    const before = await adapter.state(mine.ctx, input.entityId);
    const policy = policyFor(before.kind, input.action, input);
    let approval: HomeApproval | undefined;
    if (policy.risk === 'approval' && !mine.owner) {
      const doc = mine.ctx.docs.read('homedevices', NO_HOME_DEVICES);
      approval = input.approvalId ? (doc.approvals ?? []).find((one) => one.id === input.approvalId) : undefined;
      const usable =
        approval &&
        approval.status === 'approved' &&
        approval.adapter === input.adapter &&
        approval.entityId === input.entityId &&
        approval.action === input.action &&
        Date.parse(approval.expiresAt) > mine.ctx.now.getTime();
      if (!usable) {
        const pending: HomeApproval = {
          id: newId(),
          adapter: input.adapter as AdapterId,
          entityId: input.entityId,
          action: input.action as HomeAction,
          ...(policy.temperature !== undefined ? { temperature: policy.temperature } : {}),
          minutes: policy.minutes,
          requestedBy: mine.actor,
          requestedAt: mine.ctx.now.toISOString(),
          expiresAt: new Date(mine.ctx.now.getTime() + 30 * 60_000).toISOString(),
          status: 'pending',
        };
        await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({ ...current, approvals: [...(current.approvals ?? []), pending].slice(-100) }));
        await auditHome(mine.ctx.docs, mine.actor, 'home:approval:requested', true, mine.ctx.now, input.entityId, policy.why);
        return json({ ok: true, status: 'needs_approval', approval: pending, device: before, why: policy.why }, { status: 202 });
      }
    }
    await supervised(mine, 'api_v2_home_action', 'home:control', { entityId: input.entityId, action: input.action, kind: before.kind }, Boolean(approval));
    if (approval)
      await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({
        ...current,
        approvals: (current.approvals ?? []).map((one) => (one.id === approval!.id ? { ...one, status: 'used' as const } : one)),
      }));
    const after = await adapter.apply(mine.ctx, input.entityId, input.action, policy.temperature);
    const check = verified(after, input.action);
    if (check !== 'verified') {
      await auditHome(mine.ctx.docs, mine.actor, `home:${input.action}`, false, mine.ctx.now, input.entityId, `estado ${after.state}`);
      return json(
        { ok: false, status: check, errorCode: 'device_state_unknown', message: `No se pudo verificar el estado de ${after.name}: consta «${after.state}». No consta como hecho.`, device: after },
        { status: 502 },
      );
    }
    let timer = null;
    if ((before.kind === 'heater' || before.kind === 'climate') && input.action !== 'turn_off' && policy.minutes > 0) {
      timer = {
        id: newId(),
        adapter: input.adapter as AdapterId,
        entityId: input.entityId,
        offAt: new Date(mine.ctx.now.getTime() + policy.minutes * 60_000).toISOString(),
        createdAt: mine.ctx.now.toISOString(),
        status: 'pending' as const,
      };
      await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({
        ...current,
        timers: [...(current.timers ?? []).filter((one) => !(one.entityId === input.entityId && one.status === 'pending')), timer!].slice(-100),
      }));
    }
    if (input.action === 'turn_off')
      await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({
        ...current,
        timers: (current.timers ?? []).map((one) => (one.entityId === input.entityId && one.status === 'pending' ? { ...one, status: 'done' as const } : one)),
      }));
    await auditHome(mine.ctx.docs, mine.actor, `home:${input.action}`, true, mine.ctx.now, input.entityId, timer ? `apagado automático ${timer.offAt}` : undefined);
    return json({ ok: true, status: 'verified', device: after, ...(timer ? { autoOffTimer: timer } : {}) });
  }),

  decideApproval: route(async (req: Request, context: { params: Promise<{ id: string }> }) => {
    const mine = await caller(req, 'home:control');
    if (!mine.owner) throw capError(403, 'approval_required', 'Aprobar es cosa de Eneko: un agente externo no se aprueba a sí mismo.');
    const { id } = await context.params;
    const { ok } = await readJson(req, z.object({ ok: z.boolean() }), 1024);
    let found: HomeApproval | null = null;
    await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({
      ...current,
      approvals: (current.approvals ?? []).map((one) => {
        if (one.id !== id) return one;
        found = { ...one, status: one.status === 'pending' ? (ok ? 'approved' : 'denied') : one.status, decidedAt: mine.ctx.now.toISOString() };
        return found;
      }),
    }));
    if (!found) throw capError(404, 'validation_failed', 'Esa aprobación no existe.');
    await auditHome(mine.ctx.docs, mine.actor, ok ? 'home:approval:approved' : 'home:approval:denied', true, mine.ctx.now, (found as HomeApproval).entityId);
    return json({ ok: true, approval: found });
  }),

  runTimers: route(async (req: Request) => {
    const mine = await caller(req, 'home:control');
    await supervised(mine, 'api_v2_home_timers_run', 'home:control', {});
    const doc = mine.ctx.docs.read('homedevices', NO_HOME_DEVICES);
    const due = (doc.timers ?? []).filter((timer) => timer.status === 'pending' && Date.parse(timer.offAt) <= mine.ctx.now.getTime());
    const results = [];
    for (const timer of due) {
      try {
        const adapter = adapterOf(timer.adapter);
        const after = await adapter.apply(mine.ctx, timer.entityId, 'turn_off');
        const check = verified(after, 'turn_off');
        const status = check === 'verified' ? 'done' : 'unknown';
        await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({
          ...current,
          timers: (current.timers ?? []).map((one) => (one.id === timer.id ? { ...one, status: status as typeof one.status } : one)),
        }));
        await auditHome(mine.ctx.docs, mine.actor, 'home:timer:off', check === 'verified', mine.ctx.now, timer.entityId, `estado ${after.state}`);
        results.push({ timerId: timer.id, entityId: timer.entityId, status, device: after });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'sin respuesta';
        await mine.ctx.docs.update('homedevices', NO_HOME_DEVICES, (current) => ({
          ...current,
          timers: (current.timers ?? []).map((one) => (one.id === timer.id ? { ...one, status: 'failed' as const, error: message.slice(0, 300) } : one)),
        }));
        await auditHome(mine.ctx.docs, mine.actor, 'home:timer:off', false, mine.ctx.now, timer.entityId, message);
        results.push({ timerId: timer.id, entityId: timer.entityId, status: 'failed', error: message });
      }
    }
    return json({ ok: true, ran: results.length, results });
  }),
};

export { tagsOf };
