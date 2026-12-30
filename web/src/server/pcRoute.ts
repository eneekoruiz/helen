/** POST /api/pc: a computer tells how it is and takes the work it is given. The other end is src/assistant/cloudLink.ts. */
import { z } from 'zod';
import type { AgentTask, PcJob, PcReply, PcReport } from '../lib/contract.ts';
import { isShut } from './access.ts';
import { finishApproval } from './approvals.ts';
import { howAll, keepCheckpoint } from './bunker.ts';
import { listen, shortcut } from './calm.ts';
import { createContext, type Context } from './context.ts';
import { canonical } from './crypto.ts';
import { AGENTS, chooseDevice, share, startsAt } from './devices.ts';
import { NO_CHAT, NO_PC, type PcDoc, type StoredJob } from './docs.ts';
import { noticeIntents } from './extras/index.ts';
import { ApiError, json, limit, readJson, route } from './http.ts';
import { SILENCE } from './pc.ts';
import { env } from './env.ts';
import { ownerClaims, ownerToken, renewedOwner } from './identity.ts';
import { hasOwnDb, ownStore, withOwnDb } from './ownStore.ts';
import { RemoteStore } from './recordatorios.ts';
import { requireOwner } from './session.ts';
import { followed, ofTask } from './sessions.ts';
import { endRuns, readRuns, type Kept } from './terminal.ts';
import { nextTimer, TALKING, tick } from './tick.ts';
import { dayOf, MINUTE } from './time.ts';

const text = (max: number) => z.string().transform((value) => value.slice(0, max));
/** Keeps what is well formed of a list and drops the rest: one odd item must not silence a whole computer. */
const list = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(z.unknown())
    .transform((items) => items.slice(0, max).flatMap((value) => { const parsed = item.safeParse(value); return parsed.success ? [parsed.data as z.output<T>] : []; }))
    .optional();
const iso = z.string().max(40).refine((value) => !Number.isNaN(Date.parse(value)));
const agent = z.enum(['claude', 'codex', 'antigravity', 'opencode']);
const percent = z.number().min(0).max(100);

const reportSchema = z.object({
  device: z.object({ id: z.string().regex(/^[\w-]{1,80}$/), name: text(60), kind: z.enum(['sobremesa', 'portatil']), always: z.boolean().optional() }),
  hello: z.literal(true).optional(),
  version: text(40),
  load: z.object({ cpu: percent, memory: percent, battery: z.object({ percent, charging: z.boolean() }).optional() }).optional().catch(undefined),
  repos: list(z.object({ name: text(120), url: z.url().max(300), ci: z.enum(['ok', 'failing', 'running', 'none']), since: iso.optional(), prs: z.number(), alerts: z.number().optional(), project: text(260).optional() }), 60),
  share: z.string().max(80).optional().catch(undefined),
  lan: z.object({ mac: z.string().regex(/^(?:[\da-f]{2}[:-]){5}[\da-f]{2}$/i), broadcast: z.ipv4() }).optional().catch(undefined),
  tasks: list(
    z.object({ id: z.string().max(120), agent, goal: text(400), project: text(260), status: z.enum(['waiting', 'blocked', 'running', 'done', 'failed']), runAt: iso.nullable(), reason: text(300).optional(), answer: text(1200).optional(), finishedAt: iso.optional() }),
    60,
  ),
  sessions: list(z.object({ id: z.string().max(80), agent, project: text(260), goal: text(400), state: z.enum(['working', 'waiting', 'stopped']), why: z.enum(['permission', 'question', 'done', 'half', 'quota', 'failed', 'stopped']).optional().catch(undefined), ask: text(600).optional(), options: list(text(100), 6), left: z.object({ done: z.int().min(0), total: z.int().min(0), next: text(200).optional() }).optional().catch(undefined), resetsAt: iso.optional(), permission: z.string().max(80).optional(), doing: text(400).optional(), last: text(600), updatedAt: iso }), 20),
  quotas: list(z.object({ agent, window: text(30), usedPercent: percent.nullable(), resetsAt: iso.nullable() }), 12),
  projects: list(z.string().max(260), 100),
  can: list(z.enum(['open', 'volume', 'media', 'lock', 'screenshot', 'notify', 'sleep', 'shutdown', 'wake', 'power', 'terminal']), 12),
  asks: z.boolean().optional().catch(undefined),
  power: z.object({ cpuMax: z.number().min(1).max(100), mode: z.enum(['pleno', 'equilibrado', 'silencioso']).optional() }).optional().catch(undefined),
  results: list(z.object({ job: z.string().max(120), ok: z.boolean(), taskId: z.string().max(120).optional(), message: text(400).optional(), output: text(4000).optional() }), 50),
});

/** `later` runs the clock once the computer has its answer: it only waits fifteen seconds. */
export const pcRoute = (later: (job: () => Promise<void>) => void) => route(async (req) => {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new ApiError(401, 'signed_out', 'Falta la sesión de este ordenador. Repite helen conectar.', { retry: false });
  const report = (await readJson(req, reportSchema, 1_000_000)) as PcReport;
  // Helen's own session: no Recordatorios in the way. A Recordatorios
  // session still works as the old way in, until he reconnects the computer.
  const own = ownerClaims(token);
  if (!own) requireOwner(token);
  const remote = own ? null : new RemoteStore(token);
  const store = own ? ownStore() : withOwnDb(remote);
  const email = own?.email ?? remote!.email;
  limit(`pc ${store.accountId} ${report.device.id}`, 60, 60);
  const answer = (reply: PcReply, fresh = renewedOwner(token)) => json(reply, fresh ? { headers: { 'x-refreshed-token': fresh } } : {});
  const nothing = await shortcut(email, token, report, alike);
  if (nothing) return answer(nothing);
  await store.load();
  // Everything is closed: it is neither listened to nor given anything to do.
  if (isShut(store)) return json({ ok: true, jobs: [], next: 300 } satisfies PcReply);
  const ctx = createContext(store, { channel: 'cron' });
  // First, that it is there: the rest may take a while.
  const kept = await listen(email, token, null, report, { next: 60 });
  store.heard = { ...store.heard, [report.device.id]: { at: ctx.now.toISOString(), report } };
  const reply = await receive(report, ctx, kept);
  if (reply.leave) return json(reply);
  const { next, peers } = reply;
  later(async () => {
    await tick(ctx);
    await listen(email, token, store.mark ?? null, report, { next, peers });
  });
  // Recordatorios has just said that it is him: from now on this computer has a session of Helen's, and goes on when that one is down.
  return answer(reply, remote ? (hasOwnDb() ? ownerToken(env.ownerEmail ?? email) : remote.renewed ? remote.token : null) : undefined);
});

const FINAL = new Set<AgentTask['status']>(['done', 'failed']);
/** Kinds of job an older version may have left waiting. */
const GONE = new Set<string>(['whatsapp', 'browse']);

/**
 * Takes in a report: closes what has finished, shares out what waits and says when to come back.
 * `kept`: what it says is also in the cache, so the database is only told what calls for something.
 */
export async function receive({ results = [], hello, ...report }: PcReport, ctx: Context, kept = false): Promise<PcReply> {
  const id = report.device.id;
  const removed = ctx.docs.read('pc', NO_PC).left?.includes(id);
  if (removed && !hello) return { ok: true, jobs: [], next: 3600, leave: true };
  const at = ctx.now.toISOString();
  const closed: Closed[] = [];
  let unsure: StoredJob[] = [];
  let late: StoredJob[] = [];
  let finished: AgentTask[] = [];
  let over: Array<Pick<AgentTask, 'agent' | 'project' | 'goal'>> = [];
  let send: StoredJob[] = [];
  let moved = false;
  const legacy: StoredJob[] = [];

  await ctx.docs.update('pc', NO_PC, (doc) => {
    closed.length = 0;
    const before = doc.devices[id];
    const asked = new Set(doc.asked);
    // Jobs of what Muse does now (WhatsApp, the browser) never go out from here: they are dropped and he is told, once.
    legacy.length = 0;
    legacy.push(...doc.jobs.filter(({ kind }) => GONE.has(kind)));
    let jobs = doc.jobs.filter(({ kind }) => !GONE.has(kind)).flatMap((job): StoredJob[] => {
      const result = results.find((item) => item.job === job.id);
      if (!result) return [job];
      if (result.taskId && job.kind === 'queue' && result.ok) asked.add(result.taskId);
      // Not allowed or not there on this one: maybe on another. Antigravity has nothing to retry: it says no because it leaves the work ready to paste.
      const { device: _, sentAt: __, ...rest } = { ...job, tried: [...(job.tried ?? []), id] };
      const again = rest as StoredJob;
      if (!result.ok && job.kind === 'queue' && job.agent !== 'antigravity' && job.agent !== 'opencode' && !job.fixed && chooseDevice(again, ctx.pc.state(doc))) return [again];
      closed.push({ job, ok: result.ok, message: result.output || result.message });
      return [];
    });
    finished = (report.tasks ?? []).filter((task) => asked.has(task.id) && (FINAL.has(task.status) || task.status === 'blocked'));
    for (const task of finished) if (FINAL.has(task.status)) asked.delete(task.id);

    // What has ended since the last report, whoever asked for it: he may be waiting for that.
    const ended = <T extends { id: string }>(now: T[] = [], then: T[] = [], over: (item: T) => boolean) => now.filter((item) => over(item) && then.some((old) => old.id === item.id && !over(old)));
    moved = howAll(before?.report.sessions) !== howAll(report.sessions);
    over = [...ended(report.tasks, before?.report.tasks, ({ status }) => FINAL.has(status)), ...ended(report.sessions, before?.report.sessions, ({ state }) => state !== 'working')];

    // A pace it said it could not apply is not «told»: forgetting it makes the heartbeat ask again.
    const power = { ...doc.power };
    for (const { job, ok } of closed) if (!ok && job.kind === 'do' && job.action === 'power') delete power[id];
    const devices: PcDoc['devices'] = { ...doc.devices, [id]: { ...before, report, at } };
    // Seen through the same eyes as the screens, with this report already in.
    const states = ctx.pc.state({ ...doc, devices });
    ({ jobs, unsure, late } = share(jobs, states, ctx.now));
    const goes = (job: StoredJob) => job.device === id && startsAt(job) <= ctx.now.getTime();
    jobs = jobs.map((job) => (goes(job) && !job.sentAt ? { ...job, sentAt: at } : job));
    send = jobs.filter(goes);
    const sessions = followed(doc.sessions, before?.report.sessions, report.sessions, ctx.now);
    const next: PcDoc = { ...doc, devices, jobs, power, asked: [...asked].slice(-50), ...(sessions ? { sessions } : {}), ...(removed ? { left: doc.left!.filter((one) => one !== id) } : {}) };
    // Saying the same again every few seconds is not worth a write: only that it is still there, now and then.
    const quiet = before && (kept ? alike(before.report, report) : Date.parse(at) - Date.parse(before.at) < SILENCE / 2 && same(before.report, report));
    return quiet && sessions === doc.sessions && JSON.stringify(doc.jobs) === JSON.stringify(jobs) ? doc : next;
  });

  if (moved) await keepCheckpoint(ctx);
  const { over: ended, back } = await endRuns(ctx, results, { late, unsure });
  if (ended.length) await finishApproval(ctx, ended);
  for (const job of legacy)
    await ctx.notify({
      id: `job-${job.id}`,
      title: 'Un encargo se ha quedado sin hacer',
      text: `${(job.kind as string) === 'whatsapp' ? 'Tu WhatsApp' : 'Lo que ibas a hacer en una web'} esperaba a un ordenador, y ya no se hace desde aquí: eso lo hace Muse. Pídeselo a ella.`,
      sensitive: true,
    });
  for (const { agent, project, goal } of over) await noticeIntents({ type: 'agent_done', agent: AGENTS[agent], project, goal }, ctx);
  // One that ends asking is told as a question, with what he can answer.
  await tell(ctx, { closed, unsure, late, back: back.filter(({ id: run }) => !closed.some(({ job }) => job.id === run)), finished: finished.filter((task) => task.status !== 'done' || !report.sessions?.some((session) => session.why && session.why !== 'done' && ofTask(session, task))) });
  return { ok: true, jobs: send.slice(0, 50).map(bare), next: pace(ctx), peers: peers(ctx, id) };
}

const bare = ({ createdAt: _, device: _1, fixed: _2, sentAt: _3, tried: _4, tell: _5, ...job }: StoredJob): PcJob => job as PcJob;
/** The load moves all the time and says nothing new. */
const same = ({ load: _, ...a }: PcReport, { load: __, ...b }: PcReport): boolean => canonical(a) === canonical(b);
/** What may call for doing something. The rest (quotas, repositories, the last words of a conversation) is only to look at. */
const matters = ({ device, version, share, lan, projects, can, asks, power, tasks = [], sessions = [] }: PcReport): string =>
  canonical({ device, version, share, lan, projects, can, asks, power, tasks: tasks.map(({ id, status }) => [id, status]), sessions: sessions.map(({ id, state, why, permission }) => [id, state, why, permission]) });
const alike = (a: PcReport, b: PcReport): boolean => matters(a) === matters(b);

function peers(ctx: Context, id: string): PcReply['peers'] {
  return Object.entries(ctx.docs.read('pc', NO_PC).devices)
    .filter(([other, { report }]) => other !== id && report.share)
    .slice(0, 20)
    .map(([, { report, name }]) => ({ name: (name ?? report.device.name).slice(0, 80), share: report.share! }));
}

/** Soon while he is talking, somebody waits for his permission or a timer is about to ring; otherwise once a minute. What it finishes it tells at once. */
function pace(ctx: Context): number {
  const asks = ctx.pc.state().flatMap(({ online, sessions }) => (online ? sessions.filter(({ permission }) => permission) : []));
  const last = ctx.docs.read('chat', NO_CHAT).turns.at(-1);
  const talking = last && ctx.now.getTime() - Date.parse(last.at) < TALKING;
  const timer = nextTimer(ctx);
  // He is at a terminal: what he writes next should not take a minute to get there.
  const typing = readRuns(ctx.docs).some(({ at, endedAt }) => ctx.now.getTime() - Date.parse(endedAt ?? at) < 5 * MINUTE);
  const calm = typing ? 4 : asks.length ? (asks.some(({ updatedAt }) => ctx.now.getTime() - Date.parse(updatedAt) < 5 * MINUTE) ? 6 : 20) : talking ? 10 : 60;
  return timer === null ? calm : Math.min(calm, Math.max(3, Math.ceil((timer - ctx.now.getTime()) / 1000)));
}

interface Closed {
  job: StoredJob;
  ok: boolean;
  message?: string;
}
const said = (command: string, output: string): string => `$ ${command.slice(0, 300)}\n${output}`;

/** He hears about what he was waiting for, and about nothing else. */
async function tell(ctx: Context, news: { closed: Closed[]; unsure: StoredJob[]; late: StoredJob[]; back: Kept[]; finished: AgentTask[] }): Promise<void> {
  const name = (id?: string) => ctx.pc.state().find((state) => state.id === id)?.name ?? 'El ordenador';
  for (const { job, ok, message } of news.closed) {
    // What he runs from the panel he is watching there.
    if (!job.tell && (ok || job.kind === 'terminal')) continue;
    if (ok && !message) continue;
    const title = job.kind === 'queue' ? `Encargo a ${AGENTS[job.agent]}` : name(job.device);
    // The pace is tried again by itself: that it cannot be done is news once a day.
    const id = job.kind === 'do' && job.action === 'power' ? `power-${job.device}-${job.arg}-${dayOf(ctx.now, ctx.timeZone)}` : `job-${job.id}`;
    const text = message || 'No ha podido hacerlo.';
    // He has just asked for it and is waiting: it does not keep until the morning.
    const loud = job.kind === 'terminal' && ctx.now.getTime() - Date.parse(job.createdAt) < 10 * MINUTE;
    await ctx.notify({ id, title, text: job.kind === 'terminal' ? said(job.command, text) : text, sensitive: true, ...(loud ? { loud } : {}) });
  }
  for (const run of news.back) await ctx.notify({ id: `job-${run.id}-fin`, title: run.where, text: said(run.command, run.output || 'Hecho.'), sensitive: true });
  for (const job of news.unsure) {
    const what = job.kind === 'terminal' ? `«${job.command.slice(0, 200)}»` : job.kind === 'queue' ? `lo que hacía ${AGENTS[job.agent]}` : null;
    if (job.kind === 'do') await ctx.notify({ id: `job-${job.id}`, title: name(job.device), text: 'Se ha apagado justo cuando le pedía algo y no sé si llegó a hacerlo.' });
    else if (what) await ctx.notify({ id: `job-${job.id}`, title: name(job.device), text: `Se fue a medias con ${what} y no ha vuelto: no sé cómo acabó.`, sensitive: true });
  }
  for (const job of news.late)
    if (job.tell) await ctx.notify({ id: `job-${job.id}`, title: name(job.device), text: 'No se ha encendido a tiempo, así que lo he dejado.' });
  for (const task of news.finished) {
    const said = { done: 'ha terminado', failed: 'no ha podido', blocked: 'te necesita' }[task.status as 'done' | 'failed' | 'blocked'];
    await ctx.notify({ id: `task-${task.id}-${task.status}`, title: `${AGENTS[task.agent]} ${said}`, text: `${task.goal}${task.answer || task.reason ? `\n${task.answer ?? task.reason}` : ''}`.slice(0, 900), sensitive: true });
  }
}
