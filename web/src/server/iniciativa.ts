/**
 * Phase 6 + point 102, server side. One document (`iniciativa`) holds the generic watches,
 * the «don't ask me again» rules, fact-review proposals, the pattern ledger, the recurring
 * agent tasks and their runs, the queue for Helen and the calls to Eneko himself.
 * Every notice goes through `notify`, so quiet hours, meetings and the daily maximum hold.
 */
import {
  claimPattern,
  DEFAULT_PERMISSIONS,
  diffLines,
  extractSource,
  hashText,
  neverAskFor,
  permissionsWords,
  quotaFits,
  quotaUsedInWeek,
  repeatedPattern,
  runOpen,
  staleFacts,
  type ActivityItem,
  type FactProposal,
  type HelenQueueItem,
  type IniciativaView,
  type NeverAsk,
  type OwnerCall,
  type PatternLedger,
  type RecurringAgent,
  type RecurringRun,
  type RecurringTask,
  type RunPermissions,
  type SourceKind,
  type SourceWatch,
} from '../lib/iniciativa.ts';
import { euros, people } from '../lib/money.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { quotaOf } from './devices.ts';
import { NO_MEMORY } from './docs.ts';
import { env } from './env.ts';
import { checkUrl, htmlText, transport } from './extras/page.ts';
import { isOpen, readErrands } from './gestiones/store.ts';
import { callable } from './gestiones/contacts.ts';
import { readMoney } from './money.ts';
import { nextRun } from './settings.ts';
import { isOff } from './switches.ts';
import { addDays, DAY, dayOf, HOUR, mondayOf, wall } from './time.ts';
import { auditLine, decideProactive, NO_TOOLS, registerTask, type ProactiveAudit, type ProactiveTask, type ToolRegistry } from '../lib/proactivo.ts';
import { asleep } from './notices.ts';
import { ToolError, type Docs } from './tool.ts';

export interface IniciativaDoc {
  watches: SourceWatch[];
  neverAsk: NeverAsk[];
  proposals: FactProposal[];
  pattern?: PatternLedger;
  recurring: RecurringTask[];
  runs: RecurringRun[];
  helenQueue: HelenQueueItem[];
  calls: OwnerCall[];
  /** Debt reminders already sent, by person+balance, so the gentle nudge does not repeat. */
  debtTold: Record<string, string>;
  lastFactReview?: string;
  proactivas?: ProactiveTask[];
  auditoria?: ProactiveAudit[];
  herramientas?: ToolRegistry;
}
export const NO_INICIATIVA: IniciativaDoc = { watches: [], neverAsk: [], proposals: [], recurring: [], runs: [], helenQueue: [], calls: [], debtTold: {}, proactivas: [], auditoria: [], herramientas: NO_TOOLS };

export const readIniciativa = (docs: Docs): IniciativaDoc => ({ ...NO_INICIATIVA, ...docs.read('iniciativa', NO_INICIATIVA) });
const update = (docs: Docs, change: (doc: IniciativaDoc) => IniciativaDoc) => docs.update('iniciativa', NO_INICIATIVA, (doc) => change({ ...NO_INICIATIVA, ...doc }));

const off = (ctx: Context): boolean => isOff(ctx, 'iniciativa');
export const INICIATIVA_OFF = 'La iniciativa está apagada. Puedes encenderla en Control, en Funciones.';

// ---------------------------------------------------------------- generic watches (13)

export async function addSourceWatch(
  ctx: Context,
  input: { name: string; kind: SourceKind; url: string; selector?: string; everyHours?: number },
): Promise<SourceWatch> {
  const url = checkUrl(input.url).href;
  const watch: SourceWatch = {
    id: newId(),
    name: input.name.trim().slice(0, 120) || url,
    kind: input.kind,
    url,
    ...(input.selector?.trim() ? { selector: input.selector.trim().slice(0, 200) } : {}),
    everyHours: Math.min(168, Math.max(1, Math.round(input.everyHours ?? 6))),
    on: true,
  };
  await update(ctx.docs, (doc) => {
    if (doc.watches.filter((w) => w.on).length >= 20) throw new ToolError('Ya vigilo 20 fuentes. Apaga o quita alguna.');
    return { ...doc, watches: [...doc.watches, watch] };
  });
  // Read it now: today's state is the starting point, and a source that cannot be read is said at once.
  await lookAtSource(ctx, watch.id).catch(() => undefined);
  return readIniciativa(ctx.docs).watches.find((w) => w.id === watch.id) ?? watch;
}

async function fetchSource(watch: SourceWatch): Promise<string> {
  let url = checkUrl(watch.url);
  for (let hop = 0; hop <= 3; hop += 1) {
    const response = await transport.get(url, AbortSignal.timeout(10_000));
    if (response.status >= 300 && response.status < 400 && response.headers.location) {
      url = checkUrl(new URL(String(response.headers.location), url).href);
      continue;
    }
    if (response.status !== 200) throw new ToolError(`La fuente contesta con un error (${response.status}).`);
    const raw = response.body.toString('utf8');
    return watch.kind === 'pagina' ? htmlText(raw) : raw;
  }
  throw new ToolError('La fuente redirige demasiadas veces.');
}

/** Looks at one source. Returns the news text when something changed, else null. Only changes are told. */
export async function lookAtSource(ctx: Context, id: string): Promise<string | null> {
  const watch = readIniciativa(ctx.docs).watches.find((w) => w.id === id);
  if (!watch || !watch.on) return null;
  let excerpt: string;
  try {
    excerpt = extractSource(watch.kind, await fetchSource(watch), watch.selector);
  } catch (error) {
    const fails = (watch.fails ?? 0) + 1;
    await update(ctx.docs, (doc) => ({
      ...doc,
      watches: doc.watches.map((w) => (w.id === id ? { ...w, fails, checkedAt: ctx.now.toISOString(), last: error instanceof Error ? error.message : 'No he podido leerla.' } : w)),
    }));
    if (fails === 5) return `Llevo 5 intentos sin poder leer «${watch.name}». Seguiré probando más de tarde en tarde.`;
    throw error instanceof ToolError ? error : new ToolError('No he podido leer la fuente.');
  }
  const hash = hashText(excerpt);
  const changed = Boolean(watch.hash && watch.hash !== hash);
  const diff = changed ? diffLines(watch.excerpt ?? '', excerpt) : { added: [], removed: [] };
  await update(ctx.docs, (doc) => ({
    ...doc,
    watches: doc.watches.map((w) =>
      w.id === id
        ? { ...w, hash, excerpt: excerpt.slice(0, 4000), checkedAt: ctx.now.toISOString(), fails: 0, last: excerpt.split('\n')[0]?.slice(0, 160) ?? 'Sin contenido', ...(changed ? { changedAt: ctx.now.toISOString() } : {}) }
        : w,
    ),
  }));
  if (!changed) return null;
  const parts = [
    ...diff.added.map((line) => `+ ${line}`),
    ...diff.removed.map((line) => `− ${line}`),
  ];
  return parts.length ? `Ha cambiado «${watch.name}»:\n${parts.join('\n')}` : `Ha cambiado «${watch.name}».`;
}

export async function tickSourceWatches(ctx: Context): Promise<void> {
  if (off(ctx)) return;
  const due = readIniciativa(ctx.docs)
    .watches.filter((w) => w.on && (!w.checkedAt || ctx.now.getTime() - Date.parse(w.checkedAt) >= w.everyHours * HOUR * ((w.fails ?? 0) >= 5 ? 4 : 1) - 5 * 60_000))
    .slice(0, 3);
  for (const watch of due) {
    const news = await lookAtSource(ctx, watch.id).catch(() => null);
    if (news) await ctx.notify({ id: `fuente-${watch.id}-${hashText(news)}`, title: watch.name, text: news, buttons: [{ label: 'Abrir la fuente', url: watch.url }] });
  }
}

// ---------------------------------------------------------------- «esto no me lo preguntes más» (52)

export async function addNeverAsk(ctx: Context, topic: string, answer?: string): Promise<NeverAsk> {
  const rule: NeverAsk = { id: newId(), topic: topic.trim().slice(0, 200), ...(answer?.trim() ? { answer: answer.trim().slice(0, 200) } : {}), createdAt: ctx.now.toISOString() };
  if (!rule.topic) throw new ToolError('Falta qué no quieres que te pregunte más.');
  await update(ctx.docs, (doc) => ({ ...doc, neverAsk: [...doc.neverAsk.filter((r) => !r.revokedAt).slice(-49), rule] }));
  return rule;
}

export async function revokeNeverAsk(ctx: Context, idOrTopic: string): Promise<NeverAsk> {
  let found: NeverAsk | undefined;
  await update(ctx.docs, (doc) => {
    found = doc.neverAsk.find((r) => !r.revokedAt && (r.id === idOrTopic || r.topic.toLowerCase().includes(idOrTopic.toLowerCase())));
    return found ? { ...doc, neverAsk: doc.neverAsk.map((r) => (r.id === found!.id ? { ...r, revokedAt: ctx.now.toISOString() } : r)) } : doc;
  });
  if (!found) throw new ToolError('No hay ninguna regla así en pie.');
  return found;
}

/** For anything about to ask him something: the rule that says not to, with the answer to assume. Every notice goes through it in `notify`. */
export const silenced = (ctx: Pick<Context, 'docs'>, question: string): NeverAsk | undefined => neverAskFor(readIniciativa(ctx.docs).neverAsk, question);

// ---------------------------------------------------------------- forgetting what no longer serves (34)

/** Weekly review: stale facts become proposals. Nothing is deleted without his yes; important ones say so. */
export async function reviewFacts(ctx: Context, force = false): Promise<FactProposal[]> {
  if (off(ctx)) return [];
  const doc = readIniciativa(ctx.docs);
  if (!force && doc.lastFactReview && ctx.now.getTime() - Date.parse(doc.lastFactReview) < 7 * 24 * HOUR) return doc.proposals.filter((p) => p.status === 'pendiente');
  const facts = ctx.docs.read('memory', NO_MEMORY).facts;
  const known = new Set(doc.proposals.map((p) => p.factId));
  const fresh = staleFacts(facts, ctx.now)
    .filter(({ fact }) => !known.has(fact.id))
    .map(({ fact, reason, important }): FactProposal => ({ id: newId(), factId: fact.id, text: fact.text, reason, important, at: ctx.now.toISOString(), status: 'pendiente' }));
  await update(ctx.docs, (old) => ({ ...old, proposals: [...old.proposals, ...fresh].slice(-60), lastFactReview: ctx.now.toISOString() }));
  if (fresh.length && !asleep(ctx))
    await ctx.notify({
      id: `hechos-${dayOf(ctx.now, ctx.timeZone)}`,
      title: 'Cosas que sé de ti y quizá ya no sirven',
      text: fresh.map((p) => `«${p.text}» (${p.reason}${p.important ? '; es importante, no lo suelto sin que me lo digas' : ''})`).join('\n'),
      sensitive: true,
    });
  return readIniciativa(ctx.docs).proposals.filter((p) => p.status === 'pendiente');
}

/** His answer to a proposal. `aceptada` is the only path that forgets, and only that fact. */
export async function decideFactProposal(ctx: Context, id: string, status: 'aceptada' | 'descartada' | 'sigue'): Promise<FactProposal> {
  let proposal: FactProposal | undefined;
  await update(ctx.docs, (doc) => {
    proposal = doc.proposals.find((p) => p.id === id && p.status === 'pendiente');
    return proposal ? { ...doc, proposals: doc.proposals.map((p) => (p.id === id ? { ...p, status } : p)) } : doc;
  });
  if (!proposal) throw new ToolError('Esa propuesta ya no está pendiente.');
  if (status === 'aceptada')
    await ctx.docs.update('memory', NO_MEMORY, ({ facts }) => ({ facts: facts.filter((fact) => fact.id !== proposal!.factId) }));
  return { ...proposal, status };
}

// ---------------------------------------------------------------- patterns, one a day globally (54)

/**
 * The single gate every pattern detector goes through (money nudges included, via `patternNotice`).
 * The first pattern of the day wins; the rest wait for another day instead of stacking up.
 */
export async function claimTodayPattern(ctx: Context, key: string): Promise<boolean> {
  // Initiative off: the generic detector does not run, and the money patterns keep their old behaviour.
  if (off(ctx)) return true;
  const day = dayOf(ctx.now, ctx.timeZone);
  let allowed = false;
  await update(ctx.docs, (doc) => {
    const claimed = claimPattern(doc.pattern, day, key);
    allowed = claimed.allowed;
    return claimed.allowed && claimed.ledger !== doc.pattern ? { ...doc, pattern: claimed.ledger } : doc;
  });
  return allowed;
}

/** Generic repeated-pattern detector over his open tasks: same thing noted again and again. */
export async function tickPatterns(ctx: Context): Promise<void> {
  if (off(ctx) || asleep(ctx)) return;
  const { hh } = wall(ctx.now, ctx.timeZone);
  if (hh < 10 || hh >= 22) return;
  const open = ctx.tasks.all().filter((task) => !task.done && !silenced(ctx, task.title));
  const found = repeatedPattern(open.map((task) => ({ text: task.title, at: task.due ?? ctx.now.toISOString() })), ctx.now);
  if (!found) return;
  if (!(await claimTodayPattern(ctx, found.key))) return;
  await ctx.notify({
    id: `${found.key}-${dayOf(ctx.now, ctx.timeZone)}`,
    title: 'Esto se repite',
    text: `«${found.text}» aparece ${found.count} veces entre lo pendiente. ¿Lo convertimos en rutina, o lo dejamos?`,
    buttons: [{ label: 'No me lo preguntes más', act: { action: 'neverAsk', topic: found.text.slice(0, 200) } }],
  });
}

// ---------------------------------------------------------------- debts, a gentle reminder (50)

/** Once per balance, in the daytime: who owes what, with a kind draft offered. Never writes to anyone. */
export async function tickDebts(ctx: Context): Promise<void> {
  if (off(ctx) || asleep(ctx)) return;
  const { hh } = wall(ctx.now, ctx.timeZone);
  if (hh < 10 || hh >= 21) return;
  const doc = readIniciativa(ctx.docs);
  const owing = people(readMoney(ctx).movements).filter((person) => person.cents !== 0 && ctx.now.getTime() - Date.parse(person.since) > 14 * 24 * HOUR);
  for (const person of owing.slice(0, 3)) {
    const key = `${person.who}|${person.cents}`;
    if (doc.debtTold[key]) continue;
    await update(ctx.docs, (old) => ({ ...old, debtTold: { ...old.debtTold, [key]: ctx.now.toISOString() } }));
    const mine = person.cents > 0;
    await ctx.notify({
      id: `deuda-${hashText(key)}`,
      title: mine ? `${person.who} te debe ${euros(person.cents)}` : `Le debes ${euros(-person.cents)} a ${person.who}`,
      text: mine
        ? `Lleva así desde el ${person.since.slice(0, 10)}. Si quieres, te preparo un mensaje amable; no se lo mando sin que lo veas.`
        : `Lleva así desde el ${person.since.slice(0, 10)}. Cuando puedas, queda saldado.`,
      sensitive: true,
      buttons: mine ? [{ label: 'Preparar mensaje', say: `Prepara un WhatsApp amable para ${person.who} recordándole los ${euros(person.cents)}` }] : [],
    });
  }
}

// ---------------------------------------------------------------- voice call to Eneko (14)

/** What is missing for a call to Eneko himself. Twilio exists for third parties; his number is not assumed. */
export function ownerCallReady(): { ready: boolean; missing?: string } {
  const read = (name: string) => process.env[name]?.trim() || undefined;
  if (!read('HELEN_OWNER_PHONE')) return { ready: false, missing: 'falta tu número (HELEN_OWNER_PHONE en el servidor; nunca en el repo)' };
  if (!callable(read('HELEN_OWNER_PHONE'))) return { ready: false, missing: 'tu número no es un fijo o móvil español válido' };
  if (!(read('TWILIO_ACCOUNT_SID') && read('TWILIO_AUTH_TOKEN') && read('TWILIO_FROM') && env.address && env.channels))
    return { ready: false, missing: 'falta el proveedor de llamadas (Twilio) configurado, como el de las gestiones' };
  return { ready: true };
}

/**
 * Records a call to Eneko after his confirmation. Without number/provider it stays `bloqueada`
 * with the reason, and he hears it by Telegram instead: never a silent failure, never a surprise call.
 */
export async function requestOwnerCall(ctx: Context, reason: string, confirmed: boolean): Promise<OwnerCall> {
  if (!confirmed) throw new ToolError('Una llamada a ti necesita tu sí de ese momento: te lo pregunto antes de marcar.');
  const ready = ownerCallReady();
  const call: OwnerCall = {
    id: newId(),
    reason: reason.trim().slice(0, 300),
    at: ctx.now.toISOString(),
    status: ready.ready ? 'confirmada' : 'bloqueada',
    ...(ready.missing ? { blocked: ready.missing } : {}),
  };
  await update(ctx.docs, (doc) => ({ ...doc, calls: [...doc.calls, call].slice(-30) }));
  if (!ready.ready)
    await ctx.notify({ id: `llamada-bloqueada-${call.id}`, title: 'No puedo llamarte todavía', text: `Quería llamarte por: ${call.reason}. Pero ${ready.missing}. Te lo digo por aquí.`, sensitive: true });
  return call;
}

// ---------------------------------------------------------------- recurring tasks for another AI (102)

export interface RecurringInput {
  name: string;
  what: string;
  agent: RecurringAgent;
  device?: string;
  project?: string;
  at: string;
  days?: number[];
  monthDay?: number;
  permissions?: Partial<RunPermissions>;
  quotaPerRun?: number;
  quotaPerWeek?: number;
}

export async function addRecurring(ctx: Context, input: RecurringInput): Promise<RecurringTask> {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.at)) throw new ToolError('La hora va como 09:30.');
  const device = input.device && input.agent !== 'helen' ? ctx.pc.named(input.device) : undefined;
  const task: RecurringTask = {
    id: newId(),
    name: input.name.trim().slice(0, 120) || input.what.slice(0, 60),
    what: input.what.trim().slice(0, 1900),
    agent: input.agent,
    ...(device ? { deviceId: device.id, deviceName: device.name } : {}),
    ...(input.project?.trim() ? { project: input.project.trim().slice(0, 120) } : {}),
    at: input.at,
    days: [...new Set((input.days ?? []).filter((day) => day >= 1 && day <= 7))],
    ...(input.monthDay ? { monthDay: Math.min(31, Math.max(1, Math.round(input.monthDay))) } : {}),
    // Fixed at creation. Spending, publishing and calling are never pre-authorized.
    permissions: { ...DEFAULT_PERMISSIONS, ...input.permissions, gastarPublicarLlamar: false },
    quotaPerRun: Math.min(90, Math.max(1, Math.round(input.quotaPerRun ?? 20))),
    quotaPerWeek: Math.min(100, Math.max(1, Math.round(input.quotaPerWeek ?? 60))),
    on: true,
    createdAt: ctx.now.toISOString(),
  };
  if (!task.what) throw new ToolError('Falta qué tiene que hacer.');
  await update(ctx.docs, (doc) => {
    if (doc.recurring.filter((t) => t.on).length >= 20) throw new ToolError('Ya hay 20 tareas periódicas. Apaga alguna.');
    return { ...doc, recurring: [...doc.recurring, task] };
  });
  return task;
}

export async function setRecurring(ctx: Context, id: string, change: Partial<Pick<RecurringTask, 'on'>>): Promise<RecurringTask> {
  let found: RecurringTask | undefined;
  await update(ctx.docs, (doc) => {
    found = doc.recurring.find((t) => t.id === id);
    return found ? { ...doc, recurring: doc.recurring.map((t) => (t.id === id ? { ...t, ...change } : t)) } : doc;
  });
  if (!found) throw new ToolError('Esa tarea periódica ya no existe.');
  return { ...found, ...change };
}

/** Cancels the open run of a task (and its queued job when it has one). The task itself stays. */
export async function stopRun(ctx: Context, runId: string): Promise<void> {
  const run = readIniciativa(ctx.docs).runs.find((r) => r.id === runId && runOpen(r));
  if (!run) throw new ToolError('Esa ejecución ya no está en marcha.');
  if (run.jobId) await ctx.pc.cancel(run.jobId).catch(() => undefined);
  await update(ctx.docs, (doc) => ({
    ...doc,
    runs: doc.runs.map((r) => (r.id === runId ? { ...r, status: 'cancelada' as const, updatedAt: ctx.now.toISOString() } : r)),
    helenQueue: doc.helenQueue.filter((item) => item.runId !== runId || item.status !== 'pendiente'),
  }));
}

const goalOf = (task: RecurringTask): string =>
  `${task.what}\n\nPermisos fijados al crear esta tarea periódica: ${permissionsWords(task.permissions)}. No los amplíes: si algo pide gastar, publicar o llamar, para y déjalo como pregunta pendiente para Eneko. Presupuesto de cuota de esta vez: un ${task.quotaPerRun} % de tu ventana; si no cabe, para y dilo.`;

/**
 * The heartbeat of point 102. A due slot becomes exactly one run; if the computer is off or the
 * quota does not fit, the run waits (it is neither lost nor repeated) and goes out when it can.
 * Helen runs go to her queue (Drive/Gmail per the agreed design) with the same fixed permissions.
 */
export async function tickRecurring(ctx: Context): Promise<void> {
  if (off(ctx)) return;
  const doc = readIniciativa(ctx.docs);
  // 1) New due slots → one run each.
  for (const task of doc.recurring.filter((t) => t.on)) {
    // The latest due slot, however long the heartbeat was away: older missed slots collapse into it,
    // so a week with the computer off is one run waiting, not seven queued up.
    let slot: Date | null = null;
    for (let back = 0; back <= 62 && !slot; back += 1) {
      const next = nextRun({ on: true, at: task.at, days: task.days, monthDay: task.monthDay }, new Date(ctx.now.getTime() - back * DAY), ctx.timeZone);
      if (next && new Date(next) <= ctx.now) slot = new Date(next);
    }
    if (!slot || Date.parse(task.createdAt) > slot.getTime()) continue;
    const slotIso = slot.toISOString();
    if (task.lastSlot === slotIso || doc.runs.some((run) => run.taskId === task.id && run.slot === slotIso)) continue;
    const run: RecurringRun = { id: newId(), taskId: task.id, slot: slotIso, status: task.agent === 'helen' ? 'para_helen' : 'esperando_ordenador', at: ctx.now.toISOString(), updatedAt: ctx.now.toISOString() };
    await update(ctx.docs, (old) => ({
      ...old,
      recurring: old.recurring.map((t) => (t.id === task.id ? { ...t, lastSlot: slotIso } : t)),
      runs: [...old.runs, run].slice(-120),
      ...(task.agent === 'helen'
        ? { helenQueue: [...old.helenQueue, { id: newId(), taskId: task.id, runId: run.id, what: goalOf(task), permissions: task.permissions, at: ctx.now.toISOString(), status: 'pendiente' as const }].slice(-60) }
        : {}),
    }));
    if (task.agent === 'helen')
      await ctx.notify({ id: `periodica-helen-${run.id}`, title: `Encargo periódico para Helen: ${task.name}`, text: 'Queda en su cola con los permisos fijados. Te aviso con el resultado o con su pregunta.', sensitive: true });
  }

  // 2) Waiting runs → out when computer and quota allow; finished jobs → result or pending question.
  const fresh = readIniciativa(ctx.docs);
  const devices = ctx.pc.state();
  const today = dayOf(ctx.now, ctx.timeZone);
  const monday = mondayOf(today);
  const sunday = addDays(monday, 6);
  for (const run of fresh.runs.filter(runOpen)) {
    const task = fresh.recurring.find((t) => t.id === run.taskId);
    if (!task || !task.on || task.agent === 'helen') continue;
    if (run.jobId) {
      const job = devices.flatMap((device) => device.tasks).find((t) => t.id === run.jobId);
      if (!job || job.status === 'requested' || job.status === 'waiting') continue;
      const status = job.status === 'running' ? 'en_marcha' : job.status === 'done' ? 'hecha' : job.status === 'blocked' ? 'pregunta' : 'fallo';
      if (status === run.status) continue;
      await update(ctx.docs, (old) => ({
        ...old,
        runs: old.runs.map((r) => (r.id === run.id ? { ...r, status, updatedAt: ctx.now.toISOString(), ...(job.answer ? { result: job.answer.slice(0, 600) } : {}), ...(job.reason ? { question: job.reason.slice(0, 300) } : {}) } : r)),
        recurring: old.recurring.map((t) => (t.id === task.id ? { ...t, last: status === 'hecha' ? 'Hecha' : status === 'pregunta' ? 'Espera tu respuesta' : status === 'fallo' ? 'Ha fallado' : 'En marcha' } : t)),
      }));
      if (status !== 'en_marcha')
        await ctx.notify({
          id: `periodica-${run.id}-${status}`,
          title: `Tarea periódica: ${task.name}`,
          text: status === 'hecha' ? job.answer?.slice(0, 600) || 'Hecha.' : status === 'pregunta' ? `Pregunta pendiente: ${job.reason ?? 'te necesita'}` : `Ha fallado: ${job.reason ?? 'sin motivo claro'}`,
          sensitive: true,
        });
      continue;
    }
    const device = task.deviceId ? devices.find((d) => d.id === task.deviceId) : devices.find((d) => d.online && (!task.project || d.projects.includes(task.project)));
    const used = quotaUsedInWeek(fresh.runs, task.id, monday, sunday);
    const free = quotaOf(devices, task.agent, ctx.now)?.free ?? null;
    const fits = quotaFits(task, used, free);
    if (!device?.online || (task.project && !device.projects.includes(task.project))) {
      if (run.status !== 'esperando_ordenador')
        await update(ctx.docs, (old) => ({ ...old, runs: old.runs.map((r) => (r.id === run.id ? { ...r, status: 'esperando_ordenador' as const, updatedAt: ctx.now.toISOString() } : r)) }));
      continue;
    }
    if (!fits.fits) {
      if (run.status !== 'esperando_cuota')
        await update(ctx.docs, (old) => ({ ...old, runs: old.runs.map((r) => (r.id === run.id ? { ...r, status: 'esperando_cuota' as const, updatedAt: ctx.now.toISOString(), question: fits.why } : r)) }));
      continue;
    }
    const jobId = await ctx.pc.enqueue({ kind: 'queue', agent: task.agent, goal: goalOf(task), project: task.project, runAt: ctx.now.toISOString() }, { device: task.deviceId, tell: true });
    await update(ctx.docs, (old) => ({
      ...old,
      runs: old.runs.map((r) => (r.id === run.id ? { ...r, status: 'en_cola' as const, jobId, quotaUsed: task.quotaPerRun, updatedAt: ctx.now.toISOString() } : r)),
    }));
  }
}

/** Helen answers from her queue: result or pending question, told to Eneko either way. */
export async function answerHelenQueue(ctx: Context, id: string, answer: { result?: string; question?: string }): Promise<HelenQueueItem> {
  let item: HelenQueueItem | undefined;
  await update(ctx.docs, (doc) => {
    item = doc.helenQueue.find((q) => q.id === id && q.status === 'pendiente');
    if (!item) return doc;
    const status = answer.question ? ('pregunta' as const) : ('hecha' as const);
    return {
      ...doc,
      helenQueue: doc.helenQueue.map((q) => (q.id === id ? { ...q, status, ...(answer.result ? { result: answer.result.slice(0, 1000) } : {}), ...(answer.question ? { question: answer.question.slice(0, 500) } : {}) } : q)),
      runs: doc.runs.map((r) => (r.id === item!.runId ? { ...r, status: answer.question ? ('pregunta' as const) : ('hecha' as const), updatedAt: ctx.now.toISOString(), ...(answer.result ? { result: answer.result.slice(0, 600) } : {}), ...(answer.question ? { question: answer.question.slice(0, 300) } : {}) } : r)),
    };
  });
  if (!item) throw new ToolError('Ese encargo de la cola de Helen ya no está pendiente.');
  await ctx.notify({
    id: `helen-cola-${id}`,
    title: answer.question ? 'Helen tiene una pregunta' : 'Helen ha terminado un encargo',
    text: answer.question ?? answer.result ?? 'Hecho.',
    sensitive: true,
  });
  return { ...item, status: answer.question ? 'pregunta' : 'hecha' };
}

// ---------------------------------------------------------------- activity panel (12) + background errands (11)

/** What she is doing right now, across errands, agents, watches and recurring tasks; each stoppable. */
export function activityOf(ctx: Context): ActivityItem[] {
  const doc = readIniciativa(ctx.docs);
  const items: ActivityItem[] = [];
  for (const device of ctx.pc.state())
    for (const task of device.tasks.filter((t) => ['requested', 'waiting', 'blocked', 'running'].includes(t.status)))
      items.push({ id: `ia-${task.id}`, kind: 'ia', title: `${task.agent} en ${device.name}`, detail: task.goal.slice(0, 160), status: task.status, stop: 'Parar este encargo' });
  for (const errand of readErrands(ctx.docs).filter(isOpen))
    items.push({ id: `gestion-${errand.id}`, kind: 'gestion', title: errand.reason, detail: errand.detail ?? errand.status, status: errand.status, stop: 'Cancelar la gestión' });
  for (const run of doc.runs.filter(runOpen)) {
    const task = doc.recurring.find((t) => t.id === run.taskId);
    items.push({ id: `periodica-${run.id}`, kind: 'periodica', title: task?.name ?? 'Tarea periódica', detail: run.question ?? task?.what.slice(0, 160) ?? '', status: run.status, stop: 'Parar esta ejecución' });
  }
  for (const item of doc.helenQueue.filter((q) => q.status === 'pendiente'))
    items.push({ id: `helen-${item.id}`, kind: 'helen', title: 'En la cola de Helen', detail: item.what.slice(0, 160), status: 'pendiente', stop: 'Retirar de la cola' });
  for (const watch of doc.watches.filter((w) => w.on))
    items.push({ id: `fuente-${watch.id}`, kind: 'vigilancia', title: `Vigilo: ${watch.name}`, detail: watch.last ?? 'Sin mirar todavía', status: watch.fails ? 'fallando' : 'vigilando', stop: 'Dejar de vigilar' });
  return items;
}

/** Stops one activity item by its panel id. Returns what was stopped, in his words. */
export async function stopActivity(ctx: Context, id: string): Promise<string> {
  const [kind, rest] = [id.slice(0, id.indexOf('-')), id.slice(id.indexOf('-') + 1)];
  if (kind === 'ia') {
    await ctx.pc.cancel(rest);
    return 'Encargo parado (o pedido que pare, si ya estaba en marcha).';
  }
  if (kind === 'periodica') {
    await stopRun(ctx, rest);
    return 'Ejecución periódica parada. La tarea sigue existiendo; apágala si no quieres más.';
  }
  if (kind === 'helen') {
    await update(ctx.docs, (doc) => ({ ...doc, helenQueue: doc.helenQueue.filter((q) => q.id !== rest) }));
    return 'Retirado de la cola de Helen.';
  }
  if (kind === 'fuente') {
    await update(ctx.docs, (doc) => ({ ...doc, watches: doc.watches.map((w) => (w.id === rest ? { ...w, on: false } : w)) }));
    return 'Dejo de vigilar esa fuente. Lo que sabía se conserva.';
  }
  if (kind === 'gestion') {
    const { cancelErrand } = await import('./gestiones/index.ts');
    await cancelErrand(ctx, rest);
    return 'Gestión cancelada.';
  }
  throw new ToolError('Eso ya no está en marcha.');
}

export function iniciativaView(ctx: Context): IniciativaView {
  const doc = readIniciativa(ctx.docs);
  const today = dayOf(ctx.now, ctx.timeZone);
  return {
    activity: activityOf(ctx),
    watches: doc.watches,
    neverAsk: doc.neverAsk.filter((rule) => !rule.revokedAt),
    proposals: doc.proposals.filter((p) => p.status === 'pendiente'),
    recurring: doc.recurring,
    runs: doc.runs.slice(-30).reverse(),
    helenQueue: doc.helenQueue.slice(-20).reverse(),
    calls: doc.calls.slice(-10).reverse(),
    callReady: ownerCallReady(),
    proactivas: doc.proactivas ?? [],
    auditoria: (doc.auditoria ?? []).slice(-20).reverse(),
    herramientas: doc.herramientas?.tools ?? [],
    ...(doc.pattern?.day === today && doc.pattern.key ? { patternToday: doc.pattern.key } : {}),
  };
}

export { permissionsWords };
export type { RecurringAgent, RunPermissions, SourceKind };

// ---------------------------------------------------------------- motor proactivo

/** Registra una tarea hecha: si se repite, se convierte en herramienta reutilizable probada. */
export async function noteRepeatedTask(ctx: Context, text: string): Promise<string | null> {
  if (off(ctx)) return null;
  let note: string | null = null;
  await update(ctx.docs, (doc) => {
    const result = registerTask(doc.herramientas ?? NO_TOOLS, text, ctx.now.toISOString(), newId);
    if (result.promoted && result.tool) note = `He convertido «${result.tool.name}» en herramienta reutilizable (v${result.tool.version}, probada). La tienes en Control con su interruptor.`;
    else if (result.reused && result.tool) note = `Reutilizada la herramienta «${result.tool.name}» en vez de rehacerla.`;
    return { ...doc, herramientas: result.registry };
  });
  return note;
}

export async function setReusableTool(ctx: Context, id: string, on: boolean): Promise<void> {
  await update(ctx.docs, (doc) => ({
    ...doc,
    herramientas: { ...(doc.herramientas ?? NO_TOOLS), tools: (doc.herramientas?.tools ?? []).map((t) => (t.id === id ? { ...t, on, updatedAt: ctx.now.toISOString() } : t)) },
  }));
}

/**
 * Una pasada del motor proactivo: varias tareas a la vez, decisión por contexto
 * (hora, presencia desconocida si no hay dato, calendario, cuota, modo tranquilo).
 * Solo leer/preparar actúa solo; gastar/enviar/borrar/publicar pide su sí.
 * Lo conectado se delega a Helen de Muse por su cola; lo que cambia el plan, contraste.
 */
export async function tickProactive(ctx: Context): Promise<void> {
  if (off(ctx)) return;
  const doc = readIniciativa(ctx.docs);
  const open = (doc.proactivas ?? []).filter((t) => t.state === 'en_curso' || t.state === 'esperando_contexto');
  if (!open.length) return;
  const snapshot = {
    now: ctx.now,
    hour: wall(ctx.now, ctx.timeZone).hh,
    presence: 'desconocida' as const,
    busy: false,
    quotaFree: null,
    claudeAvailable: true,
    claudeQuotaLow: false,
    localAvailable: true,
    iniciativaOn: true,
    quiet: asleep(ctx),
  };
  const audits: ProactiveAudit[] = [];
  const queue: HelenQueueItem[] = [];
  const states = new Map<string, ProactiveTask['state']>();
  for (const task of open.slice(0, 10)) {
    const decision = decideProactive(task, snapshot);
    audits.push(auditLine(task, decision, ctx.now.toISOString()));
    if (decision.do === 'actuar') states.set(task.id, 'hecha');
    else if (decision.do === 'pedir_si') states.set(task.id, 'esperando_si');
    else if (decision.do === 'delegar_claude' || decision.do === 'contrastar') {
      states.set(task.id, 'delegada_claude');
      queue.push({ id: newId(), what: `${decision.do === 'contrastar' ? 'Contraste (cambia el plan): ' : ''}${task.title}: ${task.action}`, permissions: DEFAULT_PERMISSIONS, at: ctx.now.toISOString(), status: 'pendiente' });
    } else states.set(task.id, 'esperando_contexto');
  }
  await update(ctx.docs, (current) => ({
    ...current,
    proactivas: (current.proactivas ?? []).map((t) => (states.has(t.id) ? { ...t, state: states.get(t.id)!, updatedAt: ctx.now.toISOString(), last: audits.find((a) => a.taskId === t.id)?.line } : t)),
    auditoria: [...(current.auditoria ?? []), ...audits].slice(-100),
    helenQueue: [...current.helenQueue, ...queue],
  }));
  for (const audit of audits.filter((a) => a.decision !== 'esperar'))
    await ctx.notify({ id: audit.id, title: 'Iniciativa', text: audit.line }).catch(() => undefined);
}
