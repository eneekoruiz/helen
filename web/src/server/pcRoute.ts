/** POST /api/pc: a computer tells how it is and takes the work it is given. The other end is src/assistant/cloudLink.ts. */
import { z } from 'zod';
import type { AgentTask, PcJob, PcReply, PcReport } from '../lib/contract.ts';
import { isShut } from './access.ts';
import { listen, shortcut } from './calm.ts';
import { createContext, type Context } from './context.ts';
import { canonical } from './crypto.ts';
import { AGENTS, chooseDevice, share } from './devices.ts';
import { NO_CHAT, NO_PC, type PcDoc, type StoredJob } from './docs.ts';
import { intentNumbers, noticeIntents } from './extras/index.ts';
import { handleErrandReply, handleErrandResult, watchedNumbers } from './gestiones/index.ts';
import { unsent } from './google/send.ts';
import { ApiError, json, limit, readJson, route } from './http.ts';
import { SILENCE } from './pc.ts';
import { peopleFromWhatsApp } from './people.ts';
import { RemoteStore } from './recordatorios.ts';
import { requireOwner } from './session.ts';
import { followed, ofTask } from './sessions.ts';
import { nextTimer, TALKING, tick } from './tick.ts';
import { MINUTE } from './time.ts';
import { chatting, delivered, heard, looks, talkNumbers } from './whatsapp.ts';

const text = (max: number) => z.string().transform((value) => value.slice(0, max));
/** Keeps what is well formed of a list and drops the rest: one odd item must not silence a whole computer. */
const list = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(z.unknown())
    .transform((items) => items.slice(0, max).flatMap((value) => { const parsed = item.safeParse(value); return parsed.success ? [parsed.data as z.output<T>] : []; }))
    .optional();
const iso = z.string().max(40).refine((value) => !Number.isNaN(Date.parse(value)));
const agent = z.enum(['claude', 'codex', 'antigravity']);
const percent = z.number().min(0).max(100);
const phone = z.string().regex(/^\+\d{6,15}$/);
const count = z.int().min(0);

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
  sessions: list(z.object({ id: z.string().max(80), agent, project: text(260), goal: text(400), state: z.enum(['working', 'waiting', 'stopped']), why: z.enum(['permission', 'question', 'done', 'half', 'quota', 'failed', 'stopped']).optional().catch(undefined), ask: text(600).optional(), options: list(text(100), 6), left: z.object({ done: z.int().min(0), total: z.int().min(0), next: text(200).optional() }).optional().catch(undefined), resetsAt: iso.optional(), permission: z.string().max(80).optional(), last: text(600), updatedAt: iso }), 20),
  quotas: list(z.object({ agent, window: text(30), usedPercent: percent.nullable(), resetsAt: iso.nullable() }), 12),
  projects: list(z.string().max(260), 100),
  can: list(z.enum(['open', 'volume', 'media', 'lock', 'screenshot', 'notify', 'sleep', 'shutdown', 'wake']), 12),
  tools: list(z.enum(['whatsapp', 'browse']), 2),
  results: list(z.object({ job: z.string().max(120), ok: z.boolean(), taskId: z.string().max(120).optional(), message: text(400).optional(), basket: z.any().optional() }), 50),
  messages: list(z.object({ id: z.string().max(200), from: z.string().max(20), text: text(2000), at: iso, mine: z.literal(true).optional() }), 50),
  whatsapp: z
    .object({
      recent: list(z.object({ phone, name: text(80).optional() }), 12),
      waiting: list(z.object({ phone, name: text(80).optional(), since: iso, last: iso, due: iso, texts: count, audios: count, seconds: count, asks: z.literal(true).optional(), seldom: z.literal(true).optional() }), 20),
    })
    .transform(({ recent = [], waiting = [] }) => ({ recent, waiting }))
    .optional()
    .catch(undefined),
  people: list(z.object({ phone, name: text(80) }), 1500),
});

/** `later` runs the clock once the computer has its answer: it only waits fifteen seconds. */
export const pcRoute = (later: (job: () => Promise<void>) => void) => route(async (req) => {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new ApiError(401, 'signed_out', 'Falta la sesión de Recordatorios de este ordenador.', { retry: false });
  const { people, ...report } = (await readJson(req, reportSchema, 1_000_000)) as PcReport;
  requireOwner(token);
  const store = new RemoteStore(token);
  limit(`pc ${store.accountId} ${report.device.id}`, 60, 60);
  const nothing = people ? null : await shortcut(store.email, token, report, alike);
  if (nothing) return json(nothing);
  await store.load();
  // Everything is closed: it is neither listened to nor given anything to do.
  if (isShut(store)) return json({ ok: true, jobs: [], next: 300, watch: [], look: false } satisfies PcReply);
  const ctx = createContext(store, { channel: 'cron' });
  // First, that it is there: the rest may take a while.
  const kept = await listen(store.email, token, null, report, { next: 60 });
  store.heard = { ...store.heard, [report.device.id]: { at: ctx.now.toISOString(), report } };
  const reply = await receive(report, ctx, kept);
  if (reply.leave) return json(reply);
  if (people) await peopleFromWhatsApp(ctx.docs, people);
  const { next, watch, peers } = reply;
  later(async () => {
    await tick(ctx);
    await listen(store.email, token, store.mark, report, { next, watch, peers });
  });
  return json(reply, store.renewed ? { headers: { 'x-refreshed-token': store.token } } : {});
});

const FINAL = new Set<AgentTask['status']>(['done', 'failed']);

/**
 * Takes in a report: closes what has finished, shares out what waits and says when to come back.
 * `kept`: what it says is also in the cache, so the database is only told what calls for something.
 */
export async function receive({ results = [], messages = [], hello, ...report }: PcReport, ctx: Context, kept = false): Promise<PcReply> {
  const id = report.device.id;
  const removed = ctx.docs.read('pc', NO_PC).left?.includes(id);
  if (removed && !hello) return { ok: true, jobs: [], next: 3600, leave: true };
  const at = ctx.now.toISOString();
  const closed: Array<{ job: StoredJob; ok: boolean; message?: string }> = [];
  let unsure: StoredJob[] = [];
  let late: StoredJob[] = [];
  let finished: AgentTask[] = [];
  let over: Array<Pick<AgentTask, 'agent' | 'project' | 'goal'>> = [];
  let send: StoredJob[] = [];

  await ctx.docs.update('pc', NO_PC, (doc) => {
    closed.length = 0;
    const before = doc.devices[id];
    const asked = new Set(doc.asked);
    let jobs = doc.jobs.flatMap((job): StoredJob[] => {
      const result = results.find((item) => item.job === job.id);
      if (!result) return [job];
      if (result.taskId && job.kind === 'queue' && result.ok) asked.add(result.taskId);
      // Not allowed or not there on this one: maybe on another. Antigravity has nothing to retry: it says no because it leaves the work ready to paste.
      const { device: _, sentAt: __, ...rest } = { ...job, tried: [...(job.tried ?? []), id] };
      const again = rest as StoredJob;
      if (!result.ok && job.kind === 'queue' && job.agent !== 'antigravity' && !job.fixed && chooseDevice(again, ctx.pc.state(doc))) return [again];
      closed.push({ job, ok: result.ok, message: result.message });
      return [];
    });
    finished = (report.tasks ?? []).filter((task) => asked.has(task.id) && (FINAL.has(task.status) || task.status === 'blocked'));
    for (const task of finished) if (FINAL.has(task.status)) asked.delete(task.id);

    // What has ended since the last report, whoever asked for it: he may be waiting for that.
    const ended = <T extends { id: string }>(now: T[] = [], then: T[] = [], over: (item: T) => boolean) => now.filter((item) => over(item) && then.some((old) => old.id === item.id && !over(old)));
    over = [...ended(report.tasks, before?.report.tasks, ({ status }) => FINAL.has(status)), ...ended(report.sessions, before?.report.sessions, ({ state }) => state !== 'working')];

    const devices: PcDoc['devices'] = { ...doc.devices, [id]: { ...before, report, at } };
    // Seen through the same eyes as the screens, with this report already in.
    const states = ctx.pc.state({ ...doc, devices });
    ({ jobs, unsure, late } = share(jobs, states, ctx.now));
    jobs = jobs.map((job) => (job.device === id && !job.sentAt ? { ...job, sentAt: at } : job));
    send = jobs.filter((job) => job.device === id);
    const sessions = followed(doc.sessions, before?.report.sessions, report.sessions, ctx.now);
    const next: PcDoc = { ...doc, devices, jobs, asked: [...asked].slice(-50), ...(sessions ? { sessions } : {}), ...(removed ? { left: doc.left!.filter((one) => one !== id) } : {}) };
    // Saying the same again every few seconds is not worth a write: only that it is still there, now and then.
    const quiet = before && (kept ? alike(before.report, report) : Date.parse(at) - Date.parse(before.at) < SILENCE / 2 && same(before.report, report));
    return quiet && sessions === doc.sessions && JSON.stringify(doc.jobs) === JSON.stringify(jobs) ? doc : next;
  });

  const errands = results.filter(({ job }) => closed.some((item) => item.job.id === job && (item.job.kind === 'whatsapp' || item.job.kind === 'browse')));
  const cut = unsure.filter((job) => job.kind === 'whatsapp' || job.kind === 'browse');
  await handleErrandResult([...errands, ...cut.map((job) => ({ job: job.id, ok: false, message: 'El ordenador se apagó a medias y no sé si llegó a hacerlo.' }))], ctx);
  await delivered(ctx, closed.filter(({ job }) => job.kind === 'whatsapp').map(({ job, ok }) => ({ id: job.id, ok })).concat([...cut, ...late].map(({ id }) => ({ id, ok: false }))));
  await heard(ctx, messages);
  const theirs = messages.filter(({ mine }) => !mine);
  await handleErrandReply(theirs, ctx);
  for (const { from, text } of theirs) await noticeIntents({ type: 'message', from, text }, ctx);
  for (const { agent, project, goal } of over) await noticeIntents({ type: 'agent_done', agent: AGENTS[agent], project, goal }, ctx);
  // One that ends asking is told as a question, with what he can answer.
  await tell(ctx, { closed, unsure, late, finished: finished.filter((task) => task.status !== 'done' || !report.sessions?.some((session) => session.why && session.why !== 'done' && ofTask(session, task))) });
  // One odd number and the computer would refuse the whole answer.
  const watch = [...new Set([...watchedNumbers(ctx), ...talkNumbers(ctx), ...intentNumbers(ctx)])].filter((number) => /^\+\d{6,15}$/.test(number)).slice(0, 50);
  return { ok: true, jobs: send.slice(0, 50).map(bare), next: pace(ctx), watch, peers: peers(ctx, id), look: looks(ctx) };
}

const bare = ({ createdAt: _, device: _1, fixed: _2, sentAt: _3, tried: _4, tell: _5, ...job }: StoredJob): PcJob => job as PcJob;
/** The load moves all the time and says nothing new. */
const same = ({ load: _, ...a }: PcReport, { load: __, ...b }: PcReport): boolean => canonical(a) === canonical(b);
/** What may call for doing something. The rest (quotas, repositories, the last words of a conversation) is only to look at. */
const matters = ({ device, version, share, lan, projects, can, tools, whatsapp, tasks = [], sessions = [] }: PcReport): string =>
  canonical({ device, version, share, lan, projects, can, tools, waiting: whatsapp?.waiting.map(({ phone, last }) => [phone, last]), tasks: tasks.map(({ id, status }) => [id, status]), sessions: sessions.map(({ id, state, why, permission }) => [id, state, why, permission]) });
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
  const talking = chatting(ctx) || (last && ctx.now.getTime() - Date.parse(last.at) < TALKING);
  const timer = nextTimer(ctx);
  const calm = asks.length ? (asks.some(({ updatedAt }) => ctx.now.getTime() - Date.parse(updatedAt) < 5 * MINUTE) ? 6 : 20) : talking ? 10 : 60;
  return timer === null ? calm : Math.min(calm, Math.max(3, Math.ceil((timer - ctx.now.getTime()) / 1000)));
}

async function notSent(ctx: Context, job: StoredJob, why = 'El ordenador no ha podido.'): Promise<void> {
  if (job.kind === 'whatsapp' && job.errand) await unsent(ctx, job.errand);
  await ctx.notify({ id: `job-${job.id}`, title: 'Tu WhatsApp no ha salido', text: `${why.replace(/[.\s]*$/, '.')} Lo tienes en la conversación, por si quieres probar otra vez.`, sensitive: true });
}

/** He hears about what he was waiting for, and about nothing else. */
async function tell(ctx: Context, news: { closed: Array<{ job: StoredJob; ok: boolean; message?: string }>; unsure: StoredJob[]; late: StoredJob[]; finished: AgentTask[] }): Promise<void> {
  const name = (id?: string) => ctx.pc.state().find((state) => state.id === id)?.name ?? 'El ordenador';
  // A draft of his is only news when it does not go out. The rest of the messages and the browser belong to Gestiones, which tells him.
  const mine = (job: StoredJob) => job.kind === 'whatsapp' && job.tell;
  for (const { job, ok, message } of news.closed) {
    if (job.kind === 'whatsapp' || job.kind === 'browse') {
      if (!ok && mine(job)) await notSent(ctx, job, message);
      continue;
    }
    if (ok && !(job.tell && message)) continue;
    const title = job.kind === 'queue' ? `Encargo a ${AGENTS[job.agent]}` : name(job.device);
    await ctx.notify({ id: `job-${job.id}`, title, text: message ?? 'No ha podido hacerlo.', sensitive: true });
  }
  for (const job of news.unsure)
    if (mine(job)) await ctx.notify({ id: `job-${job.id}`, title: 'Tu WhatsApp', text: 'El ordenador se ha apagado justo cuando lo mandaba y no sé si salió. Míralo en el móvil.', sensitive: true });
    else if (job.kind === 'do') await ctx.notify({ id: `job-${job.id}`, title: name(job.device), text: 'Se ha apagado justo cuando le pedía algo y no sé si llegó a hacerlo.' });
  for (const job of news.late)
    if (mine(job)) await notSent(ctx, job, 'Ningún ordenador lo ha recogido a tiempo.');
    else if (job.tell) await ctx.notify({ id: `job-${job.id}`, title: name(job.device), text: 'No se ha encendido a tiempo, así que lo he dejado.' });
  for (const task of news.finished) {
    const said = { done: 'ha terminado', failed: 'no ha podido', blocked: 'te necesita' }[task.status as 'done' | 'failed' | 'blocked'];
    await ctx.notify({ id: `task-${task.id}-${task.status}`, title: `${AGENTS[task.agent]} ${said}`, text: `${task.goal}${task.answer || task.reason ? `\n${task.answer ?? task.reason}` : ''}`.slice(0, 900), sensitive: true });
  }
}
