/**
 * The #lo_hace_helen queue: reminders Eneko tagged for the AI become jobs an
 * outside agent can claim, run and close, with the result written back into
 * the reminder itself. One job per occurrence (task + due instant), so a
 * daily reminder is a new job every day and claiming twice is the same job.
 *
 * This replaces the split brain of "automation in Helen/Muse on one side,
 * mirror reminder created through a browser on the other": the reminder in
 * his app is the single record, and this queue is how it gets executed.
 */
import { createHash } from 'node:crypto';
import { capError } from './capabilities.ts';
import type { Context } from './context.ts';
import { cleanTitle, customCycle, listOf, repeatsOf } from './lists.ts';
import type { Raw, Snapshot } from './recordatorios.ts';
import type { Docs } from './tool.ts';

export const AGENT_TAG = 'lo_hace_helen';

export type JobStatus = 'due' | 'claimed' | 'done' | 'failed' | 'cancelled';

export interface AgentJob {
  id: string;
  taskId: string;
  /** The due instant this occurrence belongs to (ISO), or 'sin-fecha'. */
  occurrence: string;
  title: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  claimedBy?: string;
  claimedAt?: string;
  leaseUntil?: string;
  attempts: number;
  result?: string;
  error?: string;
  completedAt?: string;
  /** Idempotency key of the completion that closed it, so a retry reads back the same job. */
  completionKey?: string;
}

export interface AgentJobsDoc {
  jobs: AgentJob[];
  audit: Array<{ at: string; actor: string; action: string; jobId?: string; ok: boolean }>;
}
export const NO_AGENT_JOBS: AgentJobsDoc = { jobs: [], audit: [] };
const KEEP_JOBS = 200;
const KEEP_AUDIT = 200;

export const tagsOf = (raw: Raw): string[] =>
  (Array.isArray(raw.tags) ? raw.tags : []).map((tag: unknown) => String(tag).replace(/^#/, '').trim().toLowerCase()).filter(Boolean);

export const isAgentTask = (raw: Raw): boolean => !raw.deleted_at && tagsOf(raw).includes(AGENT_TAG);

/** Stable id for one occurrence: claiming the same daily reminder twice is one job, tomorrow is another. */
export const jobIdOf = (taskId: string, occurrence: string): string =>
  `job_${createHash('sha256').update(`${taskId}\n${occurrence}`).digest('hex').slice(0, 20)}`;

const occurrenceOf = (raw: Raw): string => (raw.dueDate && Number.isFinite(Date.parse(raw.dueDate)) ? new Date(raw.dueDate).toISOString() : 'sin-fecha');

/**
 * Jobs that are due now: tagged, not deleted, not already done for this
 * period, and due at or before `now` (no date means due whenever claimed).
 * Pure over a snapshot so it can be tested without his account.
 */
export function dueJobs(data: Snapshot, now: Date, timeZone: string, done: (raw: Raw) => boolean): Array<{ task: Raw; occurrence: string }> {
  const out: Array<{ task: Raw; occurrence: string }> = [];
  for (const raw of data.tasks.values()) {
    if (!isAgentTask(raw) || !cleanTitle(raw.title)) continue;
    if (done(raw)) continue;
    const due = raw.dueDate && Number.isFinite(Date.parse(raw.dueDate)) ? new Date(raw.dueDate) : null;
    if (due && due.getTime() > now.getTime()) continue;
    void timeZone;
    out.push({ task: raw, occurrence: occurrenceOf(raw) });
  }
  return out.sort((a, b) => a.occurrence.localeCompare(b.occurrence));
}

/** Materialises due jobs into the doc (idempotent) and returns every job not yet closed. */
export async function syncJobs(
  docs: Docs,
  due: Array<{ task: Raw; occurrence: string }>,
  now: Date,
): Promise<AgentJob[]> {
  const at = now.toISOString();
  const doc = await docs.update('agentjobs', NO_AGENT_JOBS, (current) => {
    const jobs = [...(current.jobs ?? [])];
    for (const { task, occurrence } of due) {
      const id = jobIdOf(task.id, occurrence);
      if (!jobs.some((job) => job.id === id))
        jobs.push({ id, taskId: task.id, occurrence, title: cleanTitle(task.title), status: 'due', createdAt: at, updatedAt: at, attempts: 0 });
    }
    // Occurrence already completed/rolled: close its job instead of leaving it due forever.
    const dueIds = new Set(due.map(({ task, occurrence }) => jobIdOf(task.id, occurrence)));
    const seenSinFecha = new Set<string>();
    for (const job of jobs) {
      if ((job.status === 'due' || job.status === 'claimed') && !dueIds.has(job.id)) {
        job.status = 'done'; job.completedAt = at; job.result = job.result ?? 'Ocurrencia ya completada o rodada.'; delete job.leaseUntil; job.updatedAt = at;
      } else if (job.status === 'due' && job.occurrence === 'sin-fecha') {
        const key = job.title.trim().toLowerCase();
        if (seenSinFecha.has(key)) { job.status = 'cancelled'; job.error = 'Duplicado sin fecha.'; job.updatedAt = at; }
        else seenSinFecha.add(key);
      }
    }
    // A claimed job whose lease ran out goes back to due: a crashed worker must not strand it.
    for (const job of jobs)
      if (job.status === 'claimed' && job.leaseUntil && Date.parse(job.leaseUntil) <= now.getTime()) {
        job.status = 'due';
        job.updatedAt = at;
        delete job.leaseUntil;
      }
    return { ...current, jobs: jobs.slice(-KEEP_JOBS) };
  });
  return doc.jobs.filter((job) => job.status === 'due' || job.status === 'claimed');
}

async function patchJob(docs: Docs, id: string, now: Date, change: (job: AgentJob) => AgentJob): Promise<AgentJob> {
  let found: AgentJob | null = null;
  await docs.update('agentjobs', NO_AGENT_JOBS, (current) => ({
    ...current,
    jobs: (current.jobs ?? []).map((job) => {
      if (job.id !== id) return job;
      found = { ...change(job), updatedAt: now.toISOString() };
      return found;
    }),
  }));
  if (!found) throw capError(404, 'job_not_found', 'Ese trabajo no existe en la cola #lo_hace_helen.');
  return found;
}

export const readJob = (docs: Docs, id: string): AgentJob | undefined => docs.read('agentjobs', NO_AGENT_JOBS).jobs?.find((job) => job.id === id);

/** Claim with a lease. Re-claiming your own live lease is the same claim; someone else's live lease conflicts. */
export async function claimJob(docs: Docs, id: string, worker: string, leaseMinutes: number, now: Date): Promise<AgentJob> {
  const job = readJob(docs, id);
  if (!job) throw capError(404, 'job_not_found', 'Ese trabajo no existe en la cola #lo_hace_helen.');
  if (job.status === 'done' || job.status === 'cancelled') throw capError(409, 'job_conflict', `Ese trabajo ya está ${job.status === 'done' ? 'hecho' : 'cancelado'}.`, { status: job.status });
  if (job.status === 'claimed' && job.claimedBy !== worker && job.leaseUntil && Date.parse(job.leaseUntil) > now.getTime())
    throw capError(409, 'job_conflict', 'Ese trabajo lo tiene reclamado otro agente y su lease sigue vivo.', { claimedBy: job.claimedBy, leaseUntil: job.leaseUntil });
  const leaseUntil = new Date(now.getTime() + Math.min(240, Math.max(1, leaseMinutes)) * 60_000).toISOString();
  return patchJob(docs, id, now, (current) => ({
    ...current,
    status: 'claimed',
    claimedBy: worker,
    claimedAt: current.claimedBy === worker && current.status === 'claimed' ? current.claimedAt : now.toISOString(),
    leaseUntil,
    attempts: current.claimedBy === worker && current.status === 'claimed' ? current.attempts : current.attempts + 1,
    error: undefined,
  }));
}

/** The job, when this worker may close it: nobody else has it claimed. */
export function mineToClose(docs: Docs, id: string, worker: string, now: Date): AgentJob {
  const job = readJob(docs, id);
  if (!job) throw capError(404, 'job_not_found', 'Ese trabajo no existe en la cola #lo_hace_helen.');
  if (job.status === 'claimed' && job.claimedBy !== worker && job.leaseUntil && Date.parse(job.leaseUntil) > now.getTime())
    throw capError(409, 'job_conflict', 'Ese trabajo lo tiene reclamado otro agente.', { claimedBy: job.claimedBy });
  return job;
}

export async function failJob(docs: Docs, id: string, worker: string, error: string, retryable: boolean, now: Date): Promise<AgentJob> {
  const job = mineToClose(docs, id, worker, now);
  if (job.status === 'done') throw capError(409, 'job_conflict', 'Ese trabajo ya está hecho; no se puede marcar fallido.');
  return patchJob(docs, id, now, (current) => ({
    ...current,
    status: retryable ? 'due' : 'failed',
    error: error.slice(0, 500),
    claimedBy: worker,
    leaseUntil: undefined,
  }));
}

export async function finishJob(docs: Docs, id: string, result: string, completionKey: string | undefined, now: Date): Promise<AgentJob> {
  return patchJob(docs, id, now, (current) => ({
    ...current,
    status: 'done',
    result: result.slice(0, 2000),
    error: undefined,
    completedAt: now.toISOString(),
    leaseUntil: undefined,
    ...(completionKey ? { completionKey } : {}),
  }));
}

export async function auditJob(docs: Docs, actor: string, action: string, ok: boolean, now: Date, jobId?: string): Promise<void> {
  await docs
    .update('agentjobs', NO_AGENT_JOBS, (current) => ({
      ...current,
      audit: [...(current.audit ?? []), { at: now.toISOString(), actor: actor.slice(0, 80), action, ...(jobId ? { jobId } : {}), ok }].slice(-KEEP_AUDIT),
    }))
    .catch(() => undefined);
}

/** Fields of the app that `tasks.change` does not know about, like the tags. It can be taken back like any other change. */
export async function patchReminder(ctx: Context, id: string, patch: Partial<Raw>): Promise<Raw> {
  await ctx.tasks.write((data) => {
    const raw = data.tasks.get(id);
    if (!raw || raw.deleted_at) throw capError(404, 'reminder_not_found', 'Ese recordatorio no existe.');
    return [{ ...raw, ...patch }];
  });
  return ctx.tasks.raw(id)!;
}

/** The reminder as the API shows it: list, section, cycle and tags included, unknown app fields left alone on write. */
export function reminderView(raw: Raw, data: Snapshot, item: { done: boolean; due: string | null; allDay?: boolean; overdue?: boolean; list: string; listId: string; priority: string }) {
  const sectionId = String(raw.sectionId ?? raw.section_id ?? '') || null;
  const section = sectionId ? data.sections.get(sectionId) : undefined;
  const cycleDays = customCycle(raw, data);
  return {
    id: raw.id,
    title: cleanTitle(raw.title),
    listId: item.listId,
    list: item.list,
    sectionId,
    section: section ? String(section.name ?? sectionId) : null,
    tags: tagsOf(raw),
    due: item.due,
    ...(item.allDay ? { allDay: true } : {}),
    done: item.done,
    ...(item.overdue ? { overdue: true } : {}),
    priority: item.priority,
    repeats: repeatsOf(raw, data),
    ...(cycleDays ? { cycleDays } : {}),
    cycleId: raw.cycle_id ? String(raw.cycle_id) : null,
    notes: String(raw.description || raw.notes || '').slice(0, 2000),
    version: Number(raw.version ?? 0),
    updatedAt: raw.updated_at ? String(raw.updated_at) : null,
  };
}

export const structureView = (data: Snapshot) => ({
  lists: [...data.lists.values()]
    .filter((list) => !list.deleted_at && list.name && !String(list.id).startsWith('user_preferences_'))
    .map((list) => ({ id: list.id, name: String(list.name), kind: list.listType ?? list.specialType ?? null })),
  sections: [...data.sections.values()]
    .filter((section) => !section.deleted_at)
    .map((section) => ({ id: section.id, name: String(section.name ?? section.id), listId: section.listId ?? section.categoryId ?? null, parentId: section.parentId ?? null })),
  cycles: [...data.cycles.values()]
    .filter((cycle) => !cycle.deleted_at)
    .map((cycle) => ({ id: cycle.id, name: String(cycle.name ?? cycle.id), days: Number(cycle.daysValue ?? 0) || null })),
});

export { listOf };
