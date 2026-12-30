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
import { asker, caller, door, supervised, waitFor, written, type Caller } from './agentDoor.ts';
import { alexaCustomEstado } from './alexaEstado.ts';
import { auditJob, claimJob, dueJobs, failJob, finishJob, mineToClose, patchReminder, readJob, reminderView, structureView, syncJobs, NO_AGENT_JOBS } from './agentJobs.ts';
import { noReminder } from './agentJobs.ts';
import { cancelTask, NO_AGENT } from './agentApi.ts';
import { ask, readApprovals, withdraw } from './approvals.ts';
import { SEEN_MAX } from '../lib/appleMirror.ts';
import { HOME_ACTIONS } from '../lib/casa.ts';
import { appleMirrorView, appleResult, appleRound, appleSeen } from './appleMirror.ts';
import { bunkerView, deviceHeartbeats, pullClips, pushClip } from './bunker.ts';
import { CAPABILITIES, capError, type CapabilityScope } from './capabilities.ts';
import { newId } from './crypto.ts';
import { readFood } from './diet.ts';
import { equipoView } from './equipo.ts';
import { code as failureCode } from '../lib/failures.ts';
import { complain, readFailures } from './failures.ts';
import { addRequest, cardsTotal, newRequestId, proposalText, readRequests, requestTitle, requestView, type FinanceRequest } from './financeRequests.ts';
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
import { adapterForEntity, adapterOf, askHome, auditHome, homeAdapters, homeOrder, listHome, policyFor, runHome, scheduleAutoOff, tickHome, waitingToGoOff } from './homeDevices.ts';
import { hereBody, takeIn } from './hereRoute.ts';
import { ApiError, json, readJson } from './http.ts';
import { undoOne } from './history.ts';
import { answerHelenQueue, markHelenQueue, NO_INICIATIVA } from './iniciativa.ts';
import { AGENT_SCOPES, type AgentScope, RENEW_GRACE_DAYS, RENEW_MAX_CHAIN, RENEW_MIN_AGE_DAYS, renewAgentKey } from './keys.ts';
import { INBOX } from './lists.ts';
import { askToAnswer, askToStart, devicesView, sessionsView } from './monitor.ts';
import { awayLine } from './meantime.ts';
import { happened, isOpen, lookAgain, ordersOf, readOrders, storedOrder, tell } from './orders.ts';
import type { Raw } from './recordatorios.ts';
import { perfNow } from './potencia.ts';
import { answerChange, reglasView, setRule, tellChange } from './reglas.ts';
import { presence } from './spots.ts';
import { dietOn } from '../lib/diet.ts';
import { RULE_IDS } from '../lib/reglas.ts';
import { dayOf } from './time.ts';
import { vaultConnection } from './vault.ts';

type WithId = { params: Promise<{ id: string }> };
type Handler<C> = Parameters<typeof door<C>>[0];
/** It changes nothing: his tasks are only waited for if it looks at them. */
const looks = <C = unknown>(handler: Handler<C>) => door(handler, { reads: true });
/** It changes something that has nothing to do with his tasks. */
const quick = <C = unknown>(handler: Handler<C>) => door(handler, { light: true });
const does = <C = unknown>(handler: Handler<C>) => door(handler);

const viewOf = (mine: Caller, raw: Raw) => reminderView(raw, mine.ctx.store.data, mine.ctx.tasks.item(raw));
const needRaw = (mine: Caller, id: string): Raw => {
  const raw = mine.ctx.tasks.raw(id);
  if (!raw || raw.deleted_at) throw noReminder(mine.ctx);
  return raw;
};
const patchRaw = ({ ctx }: Caller, id: string, patch: Partial<Raw>): Promise<Raw> => patchReminder(ctx, id, patch);

/** Who claims a piece of work. Its own label tells two workers of the same agent apart; the key is what cannot be made up. */
const workerOf = (mine: Caller, label?: string): string => (label ? `${mine.actor}/${label}` : mine.actor);
/** A result, signed and dated, under what the reminder already said. */
const withResult = (mine: Caller, raw: Raw, result: string): Partial<Raw> => ({
  description: `${String(raw.description || raw.notes || '').trim()}\n[${mine.key?.name ?? 'Tú'} · ${mine.ctx.now.toISOString().slice(0, 16).replace('T', ' ')}] ${result}`.trim().slice(-4000),
});
/** What only makes sense coming from somebody else: he answers his AIs and says yes in his own interface. */
const agentOnly = async (req: Request, scope: AgentScope): Promise<Caller> => {
  const mine = await caller(req, scope);
  if (mine.owner) throw capError(403, 'validation_failed', 'Esto es para un agente externo. Tú lo haces directamente en Helen, sin pedir permiso.');
  return mine;
};
const avisos = ({ ctx }: Caller) => {
  const { rules, laundry, still, him, hours, changes } = reglasView(ctx);
  return { him: { ...him, stillMinutes: still }, rules, ...(laundry ? { laundry } : {}), hours, changes };
};
/** When it is worth asking again about something that has not ended, in seconds. */
const AGAIN: Record<string, number> = { running: 5, queued: 60, needs_approval: 120 };
/** The seconds that whoever asks can wait for it to change. */
const waitOf = (query: URLSearchParams): number => Math.max(0, Number(query.get('wait')) || 0);
const orderOf = (mine: Caller, id: string) => {
  const order = readOrders(mine.ctx, mine.key?.id).find((one) => one.id === id);
  if (!order) throw capError(404, 'order_not_found', 'Esa petición no existe para esta clave.');
  return order;
};
/** It has not happened: it waits in his inbox. */
const waits = (approval: Awaited<ReturnType<typeof ask>>, why: string, extra: object = {}) => json({ ok: true, status: 'needs_approval', approval, why, ...extra }, { status: 202 });

const cleanTags = (tags: string[] | undefined): string[] | undefined =>
  tags === undefined
    ? undefined
    : [...new Set(tags.map((tag) => tag.replace(/^#/, '').trim().toLowerCase().replace(/\s+/g, '_')).filter(Boolean))].slice(0, 12).map((tag) => `#${tag.slice(0, 40)}`);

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

/** His app does not answer: what he reads is not of now, or what he writes has not got there yet. */
const outOfSight = ({ ctx }: Caller, changed = false): { aviso?: string } => {
  const aviso = awayLine(ctx, changed);
  return aviso ? { aviso } : {};
};

export const agentV2Routes = {
  /** What Muse cannot do itself: Eneko's local life, read with its own scope. */
  localState: looks(async (req: Request) => {
    const mine = await caller(req, 'local:read');
    const food = readFood(mine.ctx.docs);
    const active = dietOn(food.diets, dayOf(mine.ctx.now, mine.ctx.timeZone));
    return json({
      ok: true,
      equipo: equipoView(mine.ctx),
      dieta: active ? { nombre: active.name, autor: active.author, desde: active.from } : null,
      comidas: food.meals.length,
      // How his conversations are is not for a key that may not look at them.
      ...(mine.scopes.includes('sessions:monitor') ? { bunker: bunkerView(mine.ctx.docs) } : {}),
      rendimiento: perfNow(mine.ctx),
      portapapeles: pullClips(mine.ctx.docs, mine.ctx.now).length,
      espejoApple: appleMirrorView(mine.ctx),
      heartbeat: deviceHeartbeats(mine.ctx.pc.state(), mine.ctx.now),
      colaHelen: mine.ctx.docs.read('iniciativa', NO_INICIATIVA).helenQueue.filter((one) => one.status === 'pendiente'),
      ...avisos(mine),
      conversaciones: { esperan: sessionsView(mine.ctx).filter(({ state }) => state === 'esperando').length },
      pendienteDeSuSi: readApprovals(mine.ctx, mine.key?.id).filter(({ status }) => status === 'pending').length,
    });
  }),

  /** A round with Apple's Reminders for whoever can touch them, like Muse with his iPhone: tells what there is and gets what to do. */
  localApple: does(async (req: Request) => {
    const mine = await caller(req, 'local:write');
    const body = await readJson(req, z.object({ seen: z.array(appleSeen).max(SEEN_MAX).optional(), results: z.array(appleResult).max(100).optional() }).strict(), 1_000_000);
    await supervised(mine, 'local.apple', 'local:write', { vistos: body.seen?.length ?? 0, resultados: body.results?.length ?? 0 });
    return json({ ok: true, ops: await appleRound(mine.ctx, body) });
  }),

  localClipboardPull: looks(async (req: Request) => {
    const mine = await caller(req, 'local:read');
    return json({ ok: true, clips: pullClips(mine.ctx.docs, mine.ctx.now) });
  }),

  localClipboard: quick(async (req: Request) => {
    const mine = await caller(req, 'local:write');
    const body = await readJson(req, z.object({ text: z.string().trim().min(1).max(4000), from: z.string().max(60).default('claude') }));
    await supervised(mine, 'local.clipboard', 'local:write', body);
    const clips = await pushClip(mine.ctx.docs, { id: newId(), text: body.text, from: body.from, at: mine.ctx.now.toISOString() });
    return json({ ok: true, clips: clips.length });
  }),

  /** Muse begins with what this Helen delegated, or closes it: the queue is real transport now, not a note. */
  localQueueAnswer: does(async (req: Request) => {
    const mine = await caller(req, 'jobs:write');
    const { take, ...body } = await readJson(req, z.object({ id: z.string().min(1).max(120), take: z.literal(true).optional(), result: z.string().max(1000).optional(), question: z.string().max(500).optional() }));
    await supervised(mine, 'local.queue.answer', 'jobs:write', body);
    if (take) {
      await markHelenQueue(mine.ctx.docs, 'takenAt', mine.ctx.now, body.id);
      const item = mine.ctx.docs.read('iniciativa', NO_INICIATIVA).helenQueue.find(({ id, status }) => id === body.id && status === 'pendiente');
      if (!item) throw capError(404, 'job_not_found', 'Ese encargo ya no está en la lista de Muse.');
      return json({ ok: true, item });
    }
    const item = await answerHelenQueue(mine.ctx, body.id, body);
    return json({ ok: true, item });
  }),

  /**
   * Self-renewal: the agent replaces its own key before the sealed service token dies, without Eneko.
   * Same or fewer scopes, no longer lifetime, no bigger budget; the predecessor is revoked when the new
   * key is first used, or dies at the end of the grace window. Guest keys never renew.
   */
  renewKey: does(async (req: Request) => {
    const mine = await caller(req, 'keys:renew');
    if (mine.owner || !mine.key)
      throw capError(403, 'renewal_not_allowed', 'Renovar es con la propia clave de agente; Eneko crea claves nuevas en Ajustes, no por aquí.');
    const old = mine.key;
    if (old.person || (old.scopes ?? []).includes('finance:request'))
      throw capError(403, 'renewal_not_allowed', 'Una clave de pedidos no se autorrenueva: caduca en su fecha y Eneko hace otra en Ajustes si sigue haciendo falta.');
    if (!mine.sealedService)
      throw new ApiError(503, 'recordatorios', 'Esta clave no lleva token de servicio sellado vivo, así que no se puede autorrenovar: hace falta la sesión de Eneko una vez en los ajustes de Helen para crear una clave nueva.', { retry: false });
    if (old.replacedBy)
      throw capError(409, 'job_conflict', 'Esta clave ya tiene sustituta: usa la nueva; la anterior se revoca al confirmarla o al acabar su ventana de gracia.', { graceUntil: old.graceUntil });
    const renewals = old.renewals ?? 0;
    if (renewals >= RENEW_MAX_CHAIN)
      throw capError(403, 'renewal_not_allowed', `Esta cadena ya se ha renovado ${RENEW_MAX_CHAIN} veces: toca una clave nueva creada por Eneko en Ajustes.`, { renewals });
    const ageMs = mine.ctx.now.getTime() - Date.parse(old.createdAt);
    if (ageMs < RENEW_MIN_AGE_DAYS * 86_400_000)
      throw capError(429, 'limit_exceeded', `Demasiado pronto para renovar: una clave se renueva como mucho cada ${RENEW_MIN_AGE_DAYS} días.`, {
        retryAfter: new Date(Date.parse(old.createdAt) + RENEW_MIN_AGE_DAYS * 86_400_000).toISOString(),
      });
    const input = await readJson(
      req,
      z
        .object({
          scopes: z.array(z.enum(AGENT_SCOPES)).min(1).max(AGENT_SCOPES.length).optional(),
          expiresDays: z.number().int().min(1).max(365).optional(),
          dailyBudget: z.number().int().min(1).max(1000).optional(),
        })
        .strict(),
      4096,
    );
    const widened = (input.scopes ?? []).filter((scope) => !(old.scopes ?? []).includes(scope));
    if (widened.length)
      throw capError(403, 'scope_required', `Renovar no amplía permisos: ${widened.join(', ')} no está en la clave actual.`, { scope: widened[0] });
    await supervised(mine, 'api_v2_agent_key_renew', 'keys:renew', { scopes: (input.scopes ?? old.scopes ?? []).length, renewals: renewals + 1 });
    const { token, key } = await renewAgentKey(mine.ctx, old, input);
    await auditJob(mine.ctx.docs, mine.actor, 'agent-key:renewed', true, mine.ctx.now, key.id);
    return json(
      {
        ok: true,
        token,
        key: {
          id: key.id,
          scopes: key.scopes,
          expiresAt: key.expiresAt,
          dailyBudget: key.dailyBudget,
          serviceExpiresAt: key.service?.expiresAt,
          renewals: key.renewals,
          confirmBy: key.confirmBy,
        },
        previous: { id: old.id, graceUntil: key.confirmBy, graceDays: RENEW_GRACE_DAYS },
        why: 'Guarda la clave nueva en el almacén seguro y úsala: su primera llamada confirma la renovación y revoca la anterior. Si nunca se usa, caduca sola al acabar la ventana de gracia.',
      },
      { status: 201 },
    );
  }),

  capabilities: looks(async (req: Request) => {
    const mine = await caller(req, 'capabilities:read');
    const ha = homeAdapters.home_assistant.available(mine.ctx);
    const meross = homeAdapters.meross.available(mine.ctx);
    const homeReady = ha.ready || meross.ready;
    return json({
      ok: true,
      version: 'v2',
      actor: mine.actor,
      scopes: [...new Set(mine.scopes)],
      capabilities: CAPABILITIES.map((one) =>
        one.id.startsWith('home.') && one.id !== 'home.alexa.control' && !homeReady
          ? { ...one, available: false, unavailableReason: [ha.reason, meross.reason].filter(Boolean).join(' ') }
          : one,
      ),
      adapters: {
        home_assistant: ha,
        meross,
        alexa: homeAdapters.alexa.available(mine.ctx),
      },
      conexiones: { alexa_custom: alexaCustomEstado(), contras: vaultConnection(mine.ctx.docs, mine.ctx.now) },
    });
  }),

  health: looks(async (req: Request) => {
    const mine = await caller(req, 'capabilities:read');
    const due = dueJobs(mine.ctx.store.data, mine.ctx.now, (raw) => mine.ctx.tasks.item(raw).done);
    const jobs = mine.ctx.docs.read('agentjobs', NO_AGENT_JOBS).jobs ?? [];
    const timers = waitingToGoOff(mine.ctx.docs);
    return json({
      ok: true,
      version: 'v2',
      at: mine.ctx.now.toISOString(),
      recordatorios: { reachable: !mine.ctx.store.degraded, ...mine.ctx.store.away, serverTime: mine.ctx.store.data.serverTime || null, tasks: mine.ctx.tasks.all().length },
      jobs: { dueNow: due.length, claimed: jobs.filter((job) => job.status === 'claimed').length, failed: jobs.filter((job) => job.status === 'failed').length },
      home: {
        home_assistant: homeAdapters.home_assistant.available(mine.ctx),
        meross: homeAdapters.meross.available(mine.ctx),
        alexa: homeAdapters.alexa.available(mine.ctx),
        pendingAutoOffTimers: timers.length,
        nextAutoOffAt: timers.map((timer) => timer.offAt).sort()[0] ?? null,
      },
      conexiones: { alexa_custom: alexaCustomEstado(), contras: vaultConnection(mine.ctx.docs, mine.ctx.now) },
    });
  }),

  listReminders: looks(async (req: Request) => {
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
    return json({ ok: true, reminders, structure: structureView(mine.ctx.store.data), ...outOfSight(mine) });
  }),

  createReminder: does(async (req: Request) => {
    const mine = await caller(req, 'reminders:write');
    const input = await readJson(req, reminderBody, 16_000);
    checkStructure(mine, input);
    const idempotencyKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    if (idempotencyKey) {
      const before = [...mine.ctx.store.data.tasks.values()].find((raw) => !raw.deleted_at && raw.agentIdempotencyKey === idempotencyKey);
      if (before) return json({ ok: true, reminder: viewOf(mine, before), idempotent: true });
    }
    await supervised(mine, 'api_v2_reminders_create', 'reminders:write', input);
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
    await written(mine);
    return json({ ok: true, reminder: viewOf(mine, raw), ...outOfSight(mine, true) }, { status: 201 });
  }),

  updateReminder: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'reminders:write');
    const { id } = await context.params;
    const before = needRaw(mine, id);
    const input = await readJson(req, reminderPatch, 16_000);
    checkStructure(mine, input);
    if (!mine.owner && input.notes !== undefined && !input.notes.trim() && String(before.description || before.notes || '').trim())
      throw capError(400, 'validation_failed', 'Dejar vacías unas notas que ya tienen texto es borrarlas, y eso no lo hace un agente. Mándalas con lo que quieras que ponga.');
    await supervised(mine, 'api_v2_reminders_update', 'reminders:write', input);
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
    await written(mine);
    return json({ ok: true, reminder: viewOf(mine, raw), ...outOfSight(mine, true) });
  }),

  completeReminder: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'reminders:write');
    const { id } = await context.params;
    needRaw(mine, id);
    const { done = true, result } = await readJson(req, z.object({ done: z.boolean().optional(), result: z.string().max(2000).optional() }), 16_000);
    await supervised(mine, 'api_v2_reminders_complete', 'reminders:write', { id, done, result });
    if (result) await patchRaw(mine, id, withResult(mine, needRaw(mine, id), result));
    const [item] = await mine.ctx.tasks.setDone([id], done);
    await auditJob(mine.ctx.docs, mine.actor, 'reminders:complete', true, mine.ctx.now);
    await written(mine);
    return json({ ok: true, reminder: viewOf(mine, needRaw(mine, id)), done: item?.done ?? done, ...outOfSight(mine, true) });
  }),

  deleteReminder: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'reminders:write');
    const { id } = await context.params;
    const raw = needRaw(mine, id);
    if (!mine.owner) {
      await supervised(mine, 'api_v2_reminders_delete', 'reminders:write', { id });
      const { title, list } = viewOf(mine, raw);
      const approval = await ask(mine.ctx, asker(mine), { question: `¿Borro «${title}»?`, detail: `Está en ${list}. Después se puede recuperar.`, confirm: 'Sí, bórralo', cancel: 'No, déjalo', run: { tool: 'borrar_tareas_ok', args: { ids: [id] } }, minutes: 7 * 24 * 60 });
      return waits(approval, 'Borrar un recordatorio lo aprueba Eneko; el agente solo lo propone.');
    }
    await mine.ctx.tasks.remove([id]);
    await auditJob(mine.ctx.docs, mine.actor, 'reminders:delete', true, mine.ctx.now);
    return json({ ok: true, deleted: id });
  }),

  listJobs: does(async (req: Request) => {
    const mine = await caller(req, 'jobs:read');
    const jobs = await syncJobs(mine.ctx);
    // The other list of Muse: what he has told Helen to leave her.
    const queue = mine.ctx.docs.read('iniciativa', NO_INICIATIVA).helenQueue.filter((one) => one.status === 'pendiente');
    if (!mine.owner && queue.some(({ seenAt }) => !seenAt)) await markHelenQueue(mine.ctx.docs, 'seenAt', mine.ctx.now);
    return json({ ok: true, jobs: jobs.map((job) => jobView(mine, job)), queue });
  }),

  claimJob: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'jobs:write');
    const { id } = await context.params;
    const { worker, leaseMinutes = 60 } = await readJson(
      req,
      z.object({ worker: z.string().trim().min(1).max(80).optional(), leaseMinutes: z.number().min(1).max(240).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_jobs_claim', 'jobs:write', { id });
    const job = await claimJob(mine.ctx.docs, id, workerOf(mine, worker), leaseMinutes, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'jobs:claim', true, mine.ctx.now, id);
    return json({ ok: true, job: jobView(mine, job) });
  }),

  completeJob: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'jobs:write');
    const { id } = await context.params;
    const { result, worker: label } = await readJson(req, z.object({ result: z.string().trim().min(1).max(2000), worker: z.string().trim().min(1).max(80).optional() }), 16_000);
    const worker = workerOf(mine, label);
    const completionKey = req.headers.get('idempotency-key')?.slice(0, 128) || undefined;
    const job = readJob(mine.ctx.docs, id);
    if (job?.status === 'done') {
      if (completionKey && job.completionKey === completionKey) return json({ ok: true, job: jobView(mine, job), idempotent: true });
      throw capError(409, 'job_conflict', 'Ese trabajo ya está hecho.', { status: job.status });
    }
    const { taskId, occurrence } = mineToClose(mine.ctx.docs, id, worker, mine.ctx.now);
    await supervised(mine, 'api_v2_jobs_complete', 'jobs:write', { id, result });
    await patchRaw(mine, taskId, withResult(mine, needRaw(mine, taskId), result));
    await mine.ctx.tasks.setDone([taskId], true);
    const after = needRaw(mine, taskId);
    const item = mine.ctx.tasks.item(after);
    const rolled = Boolean(after.dueDate && occurrence !== 'sin-fecha' && new Date(after.dueDate).toISOString() > occurrence);
    if (!item.done && !rolled) {
      await failJob(mine.ctx.docs, id, worker, 'El resultado se escribió pero el recordatorio no quedó completado ni rodó a la siguiente fecha.', true, mine.ctx.now);
      await auditJob(mine.ctx.docs, mine.actor, 'jobs:complete', false, mine.ctx.now, id);
      throw capError(502, 'job_conflict', 'No se pudo verificar el cierre en el recordatorio; el trabajo vuelve a la cola, no consta como hecho.');
    }
    const finished = await finishJob(mine.ctx.docs, id, result, completionKey, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'jobs:complete', true, mine.ctx.now, id);
    await written(mine);
    return json({ ok: true, job: jobView(mine, finished), verified: { reminderDone: item.done, rolledToNext: rolled, nextDue: after.dueDate ?? null } });
  }),

  failJob: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'jobs:write');
    const { id } = await context.params;
    const { error, retryable = true, worker } = await readJson(
      req,
      z.object({ error: z.string().trim().min(1).max(500), retryable: z.boolean().optional(), worker: z.string().trim().min(1).max(80).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_jobs_fail', 'jobs:write', { id, error });
    const job = await failJob(mine.ctx.docs, id, workerOf(mine, worker), error, retryable, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'jobs:fail', true, mine.ctx.now, id);
    return json({ ok: true, job: jobView(mine, job) });
  }),

  listFinanceRequests: looks(async (req: Request) => {
    const mine = await caller(req, 'finance:request');
    const all = readRequests(mine.ctx.docs);
    // A guest key sees only its own person; the owner sees everyone.
    const visible = mine.owner ? all : all.filter((one) => one.person === mine.key?.person);
    return json({ ok: true, requests: visible.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).map(requestView) });
  }),

  createFinanceRequest: does(async (req: Request) => {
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
    await supervised(mine, 'api_v2_finance_request_create', 'finance:request', input);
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
    const answer = (ok: boolean) => ({ tool: 'pedido_ok', args: { id: request.id, ok } });
    await ask(mine.ctx, asker(mine), { question: requestTitle(request), detail: `${input.kind === 'tarjetas' ? `Son ${cardsTotal(request.cards)} €. ` : ''}${request.note ? `Te escribe: «${request.note}». ` : ''}Con tu sí, Muse te lo recuerda al salir de casa y lo apunta en tus cuentas.`, confirm: 'Sí', cancel: 'No', run: answer(true), minutes: 14 * 24 * 60 }, answer(false));
    return json(
      { ok: true, request: requestView(request), status: 'needs_approval', why: 'Queda como propuesta: Eneko lo aprueba y entonces se apunta y se le recuerda antes de salir de casa.' },
      { status: 201 },
    );
  }),

  listGalleryReviews: looks(async (req: Request) => {
    const mine = await caller(req, 'gallery:review');
    const status = new URL(req.url).searchParams.get('status');
    const reviews = readReviews(mine.ctx.docs)
      .filter((one) => !status || one.status === status)
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(reviewView);
    return json({ ok: true, reviews });
  }),

  createGalleryReview: does(async (req: Request) => {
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
    await supervised(mine, 'api_v2_gallery_review_create', 'gallery:review', input);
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

  getGalleryReview: looks(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const review = readReview(mine.ctx.docs, id);
    if (!review) throw capError(404, 'review_not_found', 'Ese encargo de Smart Gallery no existe.');
    return json({ ok: true, review: reviewView(review) });
  }),

  claimGalleryReview: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { worker, leaseMinutes = 240 } = await readJson(
      req,
      z.object({ worker: z.string().trim().min(1).max(80).optional(), leaseMinutes: z.number().min(1).max(480).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_gallery_review_claim', 'gallery:review', { id });
    const review = await claimReview(mine.ctx.docs, id, workerOf(mine, worker), leaseMinutes, mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:claim', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review), instructions: reviewInstructions(review) });
  }),

  reportGalleryReview: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { worker, report } = await readJson(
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
    const { review, idempotent } = await completeReview(mine.ctx.docs, id, workerOf(mine, worker), report, reportKey, mine.ctx.now);
    if (!idempotent && review.reminderId) {
      const raw = mine.ctx.tasks.raw(review.reminderId);
      if (raw && !raw.deleted_at)
        await patchRaw(mine, review.reminderId, { description: reportSummaryText(review) }).catch(() => undefined);
    }
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:report', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review), ...(idempotent ? { idempotent: true } : {}) });
  }),

  failGalleryReview: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { error, worker } = await readJson(
      req,
      z.object({ error: z.string().trim().min(1).max(500), worker: z.string().trim().min(1).max(80).optional() }),
      4096,
    );
    await supervised(mine, 'api_v2_gallery_review_fail', 'gallery:review', { id, error });
    const review = await failReview(mine.ctx.docs, id, workerOf(mine, worker), error, mine.ctx.now);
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

  reconcileGalleryReview: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'gallery:review');
    const { id } = await context.params;
    const { worker } = await readJson(req, z.object({ worker: z.string().trim().min(1).max(80).optional() }), 4096);
    await supervised(mine, 'api_v2_gallery_review_reconcile', 'gallery:review', { id });
    const { review, idempotent } = await reconcileReview(mine.ctx.docs, id, workerOf(mine, worker), mine.ctx.now);
    await auditJob(mine.ctx.docs, mine.actor, 'gallery:review:reconcile', true, mine.ctx.now, id);
    return json({ ok: true, review: reviewView(review), ...(idempotent ? { idempotent: true } : {}) });
  }),

  listFailures: looks(async (req: Request) => {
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

  createFailure: does(async (req: Request) => {
    const mine = await caller(req, 'failures:write');
    const { note, turn } = await readJson(req, z.object({ note: z.string().max(300).optional(), turn: z.string().max(120).optional() }), 4096);
    await supervised(mine, 'api_v2_failures_create', 'failures:write', { note });
    const failure = await complain(mine.ctx, { turn, note });
    await auditJob(mine.ctx.docs, mine.actor, 'failures:create', true, mine.ctx.now);
    return json({ ok: true, failure: { id: failure.id, code: failureCode(failure), kind: failure.kind, what: failure.what, status: failure.status, count: failure.count } }, { status: 201 });
  }),

  listDevices: looks(async (req: Request) => {
    const mine = await caller(req, 'home:read');
    const wanted = new URL(req.url).searchParams.get('adapter');
    if (wanted) {
      const adapter = adapterOf(wanted);
      const available = adapter.available(mine.ctx);
      if (!available.ready) return json({ ok: true, adapter: adapter.id, available, devices: [] });
      return json({ ok: true, adapter: adapter.id, available, devices: await adapter.list(mine.ctx, { live: true }) });
    }
    // Sin adaptador dicho: todo lo conectado, para que «ver la casa» no esconda Meross tras Home Assistant.
    const { devices, failures } = await listHome(mine.ctx, { live: true });
    const available = { home_assistant: homeAdapters.home_assistant.available(mine.ctx), meross: homeAdapters.meross.available(mine.ctx) };
    return json({ ok: true, available, devices, ...(failures.length ? { failures } : {}) });
  }),

  deviceState: looks(async (req: Request) => {
    const mine = await caller(req, 'home:read');
    const url = new URL(req.url);
    const entityId = url.searchParams.get('entityId') ?? '';
    const adapter = adapterForEntity(entityId, (url.searchParams.get('adapter') as never) ?? undefined);
    if (!entityId) throw capError(400, 'validation_failed', 'Falta entityId.');
    if (!adapter.available(mine.ctx).ready) throw capError(501, 'adapter_unavailable', adapter.available(mine.ctx).reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
    return json({ ok: true, device: await adapter.state(mine.ctx, entityId) });
  }),

  homeAction: quick(async (req: Request) => {
    const mine = await caller(req, 'home:control');
    const { approvalId, ...order } = await readJson(
      req,
      homeOrder.extend({
        action: z.enum([...HOME_ACTIONS, 'schedule_off']),
        /** Asking again with it only says how it is: once he says yes, it is done here and with what he saw. */
        approvalId: z.string().max(80).optional(),
      }),
      4096,
    );
    if (approvalId) {
      const approval = readApprovals(mine.ctx, mine.key?.id).find(({ id }) => id === approvalId);
      if (!approval) throw capError(404, 'approval_not_found', 'Esa petición no existe para esta clave.');
      return json({ ok: approval.status === 'done', status: approval.status === 'pending' ? 'needs_approval' : approval.status, approval }, { status: approval.status === 'pending' || approval.status === 'running' ? 202 : 200 });
    }
    const adapter = adapterForEntity(order.entityId, order.adapter);
    const ready = adapter.available(mine.ctx);
    if (!ready.ready) throw capError(501, 'adapter_unavailable', ready.reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
    if (order.action === 'schedule_off') {
      await supervised(mine, 'api_v2_home_action', 'home:control', order);
      const { device, timer } = await scheduleAutoOff(mine.ctx, mine.actor, { adapter: adapter.id, entityId: order.entityId, minutes: order.minutes });
      return json({ ok: true, status: 'scheduled', device, autoOffTimer: timer });
    }
    const action = order.action;
    const device = await adapter.about(mine.ctx, order.entityId);
    const policy = policyFor(device.kind, action, order);
    await supervised(mine, 'api_v2_home_action', 'home:control', order);
    if (policy.risk === 'approval' && !mine.owner) {
      await auditHome(mine.ctx.docs, mine.actor, 'home:approval:requested', true, mine.ctx.now, order.entityId, policy.why);
      const approval = await ask(mine.ctx, asker(mine), { ...askHome(device, { ...order, action }, policy.minutes), confirm: 'Sí', cancel: 'No', run: { tool: 'casa_ok', args: { ...order, ...(policy.minutes ? { minutes: policy.minutes } : {}) } }, minutes: 30 });
      return waits(approval, policy.why, { device });
    }
    const { device: after, timer } = await runHome(mine.ctx, mine.actor, { ...order, adapter: adapter.id, action }, device);
    return json({ ok: true, status: 'verified', device: after, ...(timer ? { autoOffTimer: timer } : {}) });
  }),

  /** The heartbeat does it by itself every minute or so. This is for not waiting. */
  runTimers: does(async (req: Request) => {
    const mine = await caller(req, 'home:control');
    await tickHome(mine.ctx);
    return json({ ok: true, pending: waitingToGoOff(mine.ctx.docs) });
  }),

  /** The notices that depend on where he is: who gives each one, how they are now and what one of the two has changed. */
  listRules: looks(async (req: Request) => json({ ok: true, ...avisos(await caller(req, 'local:read')) })),

  /** Muse does something in another way: a notice of these is changed here too, and anything else is left for him to see. */
  changeRule: does(async (req: Request) => {
    const mine = await caller(req, 'local:write');
    const input = await readJson(
      req,
      z.object({ id: z.enum(RULE_IDS).optional(), on: z.boolean().optional(), by: z.enum(['helen', 'muse']).optional(), params: z.record(z.string().max(20), z.number()).optional(), what: z.string().trim().min(3).max(500).optional(), why: z.string().trim().max(300).optional() }).strict().refine(({ id, what }) => Boolean(id) !== Boolean(what)),
      4096,
    );
    await supervised(mine, 'api_v2_rules_change', 'local:write', input);
    const from = mine.owner ? 'helen' : 'muse';
    const change = input.id ? await setRule(mine.ctx, input.id, input, from) : await tellChange(mine.ctx, from, input.what!, input.why);
    return json({ ok: true, change, ...avisos(mine) }, { status: 201 });
  }),

  /** Muse says that it does it too, or that it is not for it. */
  answerRule: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'local:write');
    const input = await readJson(req, z.object({ status: z.enum(['aplicado', 'no_aplica']), note: z.string().trim().max(300).optional() }).strict(), 2048);
    await supervised(mine, 'api_v2_rules_answer', 'local:write', input);
    return json({ ok: true, change: await answerChange(mine.ctx, (await context.params).id, mine.owner ? 'helen' : 'muse', input.status, input.note) });
  }),

  /** What Muse sees of him with its own app: that he gets home, that he moves. It is taken in as if his phone had told it. */
  signal: does(async (req: Request) => {
    const mine = await caller(req, 'local:write');
    const told = await readJson(req, hereBody, 4096);
    if (told.que === 'coche' || told.que === 'salud') throw capError(400, 'validation_failed', 'Por aquí solo llega dónde está y si se mueve.');
    await supervised(mine, 'api_v2_signal', 'local:write', { que: told.que, sitio: told.sitio });
    const { di } = await takeIn(mine.ctx, { ...told, avisa: undefined });
    return json({ ok: true, ...(di ? { said: di } : {}), ...avisos(mine) });
  }),

  /** His AI conversations on every device of his: how each one is and exactly what it asks. The ones that wait for him go first. */
  listSessions: looks(async (req: Request) => {
    const { ctx, scopes } = await caller(req, 'sessions:monitor');
    const sessions = sessionsView(ctx);
    return json({
      ok: true,
      at: ctx.now.toISOString(),
      him: presence(ctx),
      devices: devicesView(ctx),
      sessions,
      waiting: sessions.filter(({ state }) => state === 'esperando').length,
      canPropose: scopes.includes('sessions:respond'),
    });
  }),

  /** Nothing is sent from here: it leaves him the question with the exact words, and his yes sends them. */
  respondSession: does(async (req: Request, context: WithId) => {
    const mine = await agentOnly(req, 'sessions:respond');
    const { id } = await context.params;
    const input = await readJson(req, z.object({ do: z.enum(['contestar', 'seguir', 'permitir', 'denegar', 'mover']), text: z.string().trim().min(1).max(1800).optional(), turn: z.string().min(1).max(200), device: z.string().trim().min(1).max(80).optional(), agent: z.enum(['claude', 'codex']).optional() }).strict(), 8192);
    await supervised(mine, 'api_v2_sessions_respond', 'sessions:respond', input);
    return waits(await askToAnswer(mine.ctx, asker(mine), id, input), 'A sus IA solo se les contesta con el sí de Eneko.');
  }),

  startSession: does(async (req: Request) => {
    const mine = await agentOnly(req, 'sessions:respond');
    const input = await readJson(
      req,
      z.object({ ai: z.enum(['claude', 'codex', 'opencode']).default('claude'), text: z.string().trim().min(3).max(1900), project: z.string().trim().min(1).max(260).optional(), device: z.string().trim().min(1).max(80).optional(), at: z.iso.datetime({ offset: true }).optional() }).strict(),
      8192,
    );
    await supervised(mine, 'api_v2_sessions_start', 'sessions:respond', input);
    return waits(await askToStart(mine.ctx, asker(mine), input), 'Una conversación nueva en uno de sus ordenadores solo empieza con el sí de Eneko.');
  }),

  /** Everything this agent has asked for and how each thing is, what has changed last first. */
  listOrders: looks(async (req: Request) => {
    const { ctx, key } = await caller(req, 'capabilities:read');
    const orders = await ordersOf(ctx, key?.id);
    return json({ ok: true, open: orders.filter(isOpen).length, orders: orders.slice(0, 50) });
  }),

  /** One of them. It can wait for it to end, and go to look at how that is right now. */
  getOrder: looks(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'capabilities:read');
    const { id } = await context.params;
    const query = new URL(req.url).searchParams;
    const order = await waitFor(mine, waitOf(query), async (ctx) => (await ordersOf(ctx, mine.key?.id)).find((one) => one.id === id), (found) => !found || !isOpen(found));
    if (!order) throw capError(404, 'order_not_found', 'Esa petición no existe para esta clave.');
    const approval = readApprovals(mine.ctx, mine.key?.id).find((one) => one.id === id);
    return json({ ok: true, order, ...(approval ? { approval } : {}), ...(query.get('check') === '1' ? { now: await lookAgain(mine.ctx, id) } : {}), ...(isOpen(order) ? { askAgainIn: AGAIN[order.status] } : {}) });
  }),

  /** It no longer wants it. What waits goes away; what is done is taken back, with the same permission it was done with. */
  cancelOrder: does(async (req: Request, context: WithId) => {
    const mine = await agentOnly(req, 'capabilities:read');
    const { id } = await context.params;
    const order = orderOf(mine, id);
    const stored = storedOrder(mine.ctx, id);
    if (order.undo && stored?.undo) {
      const again = await caller(req, stored.scope);
      await supervised(again, 'api_v2_orders_undo', stored.scope as CapabilityScope, { id });
      const { skipped } = await undoOne(again.ctx, stored.undo);
      return json({ ok: true, order: orderOf(again, id), ...(skipped ? { why: 'Una parte ha cambiado después y se queda como está.' } : {}) });
    }
    if (!isOpen(order) || order.status === 'running') throw capError(409, 'order_closed', stored?.device ? 'Eso ya está hecho y no se deshace solo: pide lo contrario.' : `${order.says} Ya no se puede retirar.`, { order });
    if (mine.ctx.docs.read('agent', NO_AGENT).tasks.some((task) => task.id === id)) await cancelTask(mine, id);
    else if (order.status === 'needs_approval') await withdraw(mine.ctx, id, mine.key!.id);
    else throw capError(409, 'order_closed', `${order.says} Desde aquí no se puede retirar.`, { order });
    return json({ ok: true, order: orderOf(mine, id) });
  }),

  /** What has changed since this agent last asked, each thing once: whoever looks every few minutes keeps nothing on its side. */
  events: looks(async (req: Request) => {
    const mine = await agentOnly(req, 'capabilities:read');
    const query = new URL(req.url).searchParams;
    const place = [mine.key!.id, query.get('for')?.trim().slice(0, 40)].filter(Boolean).join(' ');
    const again = query.get('repeat') === '1';
    const news = await waitFor(mine, again ? 0 : waitOf(query), (ctx) => tell(ctx, place, happened(ctx, mine.key!.id, mine.scopes), again), (found) => found.length > 0);
    return json({ ok: true, at: mine.ctx.now.toISOString(), news, open: readOrders(mine.ctx, mine.key!.id).filter(isOpen).length });
  }),

  /** What this agent has asked of him and how each thing has ended. He sees all of them in his own interface. */
  listApprovals: looks(async (req: Request) => {
    const mine = await caller(req, 'capabilities:read');
    return json({ ok: true, approvals: readApprovals(mine.ctx, mine.key?.id).slice(0, 50) });
  }),

  getApproval: looks(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'capabilities:read');
    const { id } = await context.params;
    const approval = readApprovals(mine.ctx, mine.key?.id).find((one) => one.id === id);
    if (!approval) throw capError(404, 'approval_not_found', 'Esa petición no existe para esta clave.');
    return json({ ok: true, approval });
  }),

  withdrawApproval: does(async (req: Request, context: WithId) => {
    const mine = await caller(req, 'capabilities:read');
    return json({ ok: true, approval: await withdraw(mine.ctx, (await context.params).id, mine.key?.id ?? '') });
  }),
};
