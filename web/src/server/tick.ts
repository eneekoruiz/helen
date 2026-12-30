/**
 * The heartbeat: whatever is due happens now. The clock of Vercel, every report of a computer and every look at the web
 * call it, at the same time if it comes to that: each thing is claimed in his data before it is done, so it happens once.
 */
import type { Automation, Specialist, TaskItem, Timer } from '../lib/contract.ts';
import { isShut } from './access.ts';
import { syncJobs } from './agentJobs.ts';
import { syncBooks } from './books.ts';
import { tickUni } from './classes.ts';
import { REST } from './calm.ts';
import { tidy } from './cipher.ts';
import { pending, tickCleanup } from './cleanup.ts';
import type { Context } from './context.ts';
import { settled } from './devices.ts';
import { NO_CHAT, NO_CONTACTS, NO_PC } from './docs.ts';
import { redact } from './env.ts';
import { tickBirthdays } from './extras/birthdays.ts';
import { detailTimes } from './extras/details.ts';
import { tickHouse } from './extras/house.ts';
import { tickOut, tickPcOff } from './extras/out.ts';
import { tickWatches } from './extras/watch.ts';
import { offerFor, tickErrands } from './gestiones/index.ts';
import { forgetStays } from './frecuentes.ts';
import { record } from './history.ts';
import { crashed } from './failures.ts';
import { tickInbox } from './inbox.ts';
import { tickLives, tickMoney, tickRest } from './nudges.ts';
import { learn } from './learn.ts';
import { nightShift } from './noche.ts';
import { review, verify } from './verify.ts';
import { ensureWebhook, NO_NUDGES, wakeUp } from './notices.ts';
import { problem, runRoutine, type Said } from './routines.ts';
import { tickKeys } from './keys.ts';
import { nextPerf, tickPerf } from './potencia.ts';
import { alive, readReglas, reglasNext, tickHours, tickReglas, wouldWake } from './reglas.ts';
import { nextSession, tickSessions } from './sessions.ts';
import { sweeping, tickSignups } from './signups.ts';
import { FACTORY, previousRun, readQuiet, readSettings, wakes } from './settings.ts';
import { isOff } from './switches.ts';
import { syncAppleMirror } from './appleMirror.ts';
import { nextAway, tickAway } from './spots.ts';
import { tickThreads } from './threads.ts';
import { tickPantry } from './hogar.ts';
import { tickHome, waitingToGoOff } from './homeDevices.ts';
import { nextAlarm, tickAlarms, tickRain } from './altavoz.ts';
import { isPaused, tickCap } from './permisos.ts';
import { tickIdeas } from './ideas.ts';
import { tickIdeasB } from './ideasB.ts';
import { tickIdeasC } from './ideasC.ts';
import { reviewFacts, tickDebts, tickPatterns, tickRecurring, tickSourceWatches } from './iniciativa.ts';
import { away, comebacks, fell, inTime, stood } from './team.ts';
import { backupBeat } from './backup.ts';
import { addDays, clock, dayOf, HOUR, instant, MINUTE, weekdayOf } from './time.ts';
import { ToolError } from './tool.ts';
import { tickTrips } from './trips.ts';
import { tickDuolingo } from './duolingo.ts';
import { readUni } from './uni.ts';

/** A routine or a timer that nobody could run within this long is let go: a good morning at noon is worse than none. */
const GRACE = 3 * HOUR;
/** He may be waiting for something he has just asked for. */
export const TALKING = 5 * MINUTE;
const TITLES: Partial<Record<Automation['kind'], string>> = { insistir: 'La limpieza' };

type Beat = (ctx: Context) => Promise<unknown>;

const mirror: Beat = async (ctx) => (await syncAppleMirror(ctx), false);
/** With two databases, each one gets what only the other has, and hers a copy of his tasks. */
const settle: Beat = async (ctx) => ctx.store.settle?.();
/** What he has tagged for Muse and it is time for: once noted down she hears of it with the news, without coming to look at the queue. */
const forMuse: Beat = async (ctx) => (await syncJobs(ctx), false);
/** What was left half locked, or half opened. */
const locks: Beat = (ctx) => tidy(ctx.store);
/** A copy a day, unless he has turned copies off. */
const copies: Beat = async (ctx) => (isOff(ctx, 'copias') ? false : backupBeat(ctx));
/** Each spreadsheet keeps its own failures. */
const books: Beat = async (ctx) => (await syncBooks(ctx), false);

/** What happens by itself, in order, and whose it is: `null` is hers. `false` says nothing about how its owner is: it was not its time. */
export const BEATS: Array<[Specialist | null, Beat]> = [
  [null, tickHome],
  [null, timers],
  [null, tickAlarms],
  [null, tickReglas],
  ['calle', tickHours],
  ['calle', tickRain],
  [null, tickCap],
  [null, tickKeys],
  [null, dueTasks],
  [null, wakeUp],
  [null, ensureWebhook],
  [null, routines],
  ['gente', tickErrands],
  ['gente', tickBirthdays],
  ['gente', tickLives],
  ['dinero', tickMoney],
  ['estudio', tickRest],
  ['ordenadores', tickWatches],
  ['ordenadores', tickSourceWatches],
  ['ordenadores', tickRecurring],
  [null, tickPatterns],
  ['dinero', tickDebts],
  [null, reviewFacts],
  ['ordenadores', tickSessions],
  ['ordenadores', tickPerf],
  ['correo', tickInbox],
  ['correo', tickThreads],
  ['correo', tickCleanup],
  ['correo', tickSignups],
  [null, tickIdeas],
  [null, tickIdeasB],
  [null, tickIdeasC],
  ['estudio', tickUni],
  ['estudio', tickDuolingo],
  ['calle', tickTrips],
  ['calle', tickAway],
  ['calle', forgetStays],
  ['correo', books],
  ['casa', tickHouse],
  ['casa', tickPantry],
  ['calle', tickOut],
  ['ordenadores', tickPcOff],
  [null, forMuse],
  [null, mirror],
  [null, settle],
  [null, locks],
  [null, copies],
  [null, learn],
  [null, nightShift],
  [null, verify],
  [null, review],
];

/** With everything stopped (71): what heats goes off, timers and alarms ring, and his data is still locked and copied. */
const ALWAYS: ReadonlySet<Beat> = new Set<Beat>([tickHome, timers, tickAlarms, settle, locks, copies]);

/** They go by which tasks there are. While Recordatorios does not answer the ones that are seen may not be all of them, so they wait: nothing is taken for deleted. */
const BY_TASKS: ReadonlySet<Beat> = new Set<Beat>([tickThreads, forMuse, mirror]);

export async function tick(ctx: Context): Promise<void> {
  if (ctx.demo || isShut(ctx.store)) return;
  const jobs: Array<Promise<unknown>> = [];
  const well = new Map<Specialist, boolean>();
  const paused = isPaused(ctx);
  for (const [who, beat] of BEATS) {
    if ((paused && !ALWAYS.has(beat)) || (ctx.store.degraded && BY_TASKS.has(beat))) continue;
    if (who && away(ctx, who)) continue;
    try {
      const job = beat(ctx);
      jobs.push(job);
      // Hers wait for what they need; the others cannot keep everyone waiting.
      if ((await (who ? inTime(job) : job)) !== false && who) well.set(who, well.get(who) ?? true);
    } catch (error) {
      console.error(`[helen] tick ${who ?? 'helen'} ${beat.name}:`, redact(error instanceof Error ? error.message : 'unknown'));
      if (who) well.set(who, false);
      await fell(ctx, who, error);
      await crashed(ctx, { tool: beat.name, beat: true }, error);
    }
  }
  for (const [who, all] of well) if (all) await stood(ctx, who);
  // What she has decided by herself, because he had told her to, can be seen and taken back like the rest.
  await record(ctx, 'sola', { only: ALONE, who: ['correo'] });
  await ctx.store.rest?.(nextBeat(ctx));
  // The one that was taking too long may still make it.
  await Promise.allSettled(jobs);
}

/** Timers that end and pages that have been looked at are not things she has done with his. His mail is the only one that decides alone. */
const ALONE = new Set(['inbox', 'money', 'lives']);

/** When there will be something to do again. What is not here (pages she watches, errands, birthdays) can wait for the longest rest. */
export function nextBeat(ctx: Context): number {
  const { now, timeZone, docs } = ctx;
  const today = dayOf(now, timeZone);
  const quietTo = readQuiet(docs).to;
  const lastTurn = Date.parse(docs.read('chat', NO_CHAT).turns.at(-1)?.at ?? '');
  const coming = [
    nextTimer(ctx) ?? Infinity,
    nextSession(ctx) ?? Infinity,
    // One that does not go off is tried again every minute.
    ...waitingToGoOff(docs).map(({ offAt }) => Math.max(Date.parse(offAt), now.getTime() + MINUTE)),
    // Half way through his mail it goes on soon.
    pending(ctx) || sweeping(ctx) ? now.getTime() + MINUTE : Infinity,
    nextAway(ctx),
    ...ctx.tasks.all().map((task) => rings(ctx, task) ?? Infinity),
    ...readSettings(docs, now, timeZone).automations.map(({ nextAt }) => (nextAt ? Date.parse(nextAt) : Infinity)),
    ...(docs.read('nudges', NO_NUDGES).held.length ? [today, addDays(today, 1)].map((day) => instant(day, Number(quietTo.slice(0, 2)), Number(quietTo.slice(3, 5)), timeZone).getTime()) : []),
    ...comebacks(ctx),
    Date.parse(readUni(ctx).wake ?? '') || Infinity,
    ...detailTimes(ctx),
    ...reglasNext(ctx),
    ...nextPerf(ctx),
    // While he talks, the computers come back often.
    lastTurn + TALKING,
  ].filter((at) => at > now.getTime());
  return Math.min(now.getTime() + REST, settled(docs.read('pc', NO_PC).jobs, ctx.pc.state()), ...coming);
}

/** When the next timer or alarm rings, to be there on time. */
export function nextTimer(ctx: Context): number | null {
  const next = Math.min(nextAlarm(ctx) ?? Infinity, ...ctx.docs.read('settings', FACTORY).timers.map(({ endsAt }) => Date.parse(endsAt)));
  return Number.isFinite(next) ? next : null;
}

async function timers(ctx: Context): Promise<void> {
  const rung = ({ endsAt }: Timer) => Date.parse(endsAt) <= ctx.now.getTime();
  if (!ctx.docs.read('settings', FACTORY).timers.some(rung)) return;
  let mine: Timer[] = [];
  await ctx.docs.update('settings', FACTORY, (doc) => {
    mine = doc.timers.filter(rung);
    return { ...doc, timers: doc.timers.filter((timer) => !rung(timer)) };
  });
  for (const timer of mine) {
    if (ctx.now.getTime() - Date.parse(timer.endsAt) > GRACE) continue;
    const text = `Se acabó el tiempo: ${timer.label}.`;
    for (const { id, online, can } of ctx.pc.state()) if (online && can.includes('notify')) await ctx.pc.enqueue({ kind: 'do', action: 'notify', arg: text }, { device: id });
    await ctx.notify({ id: `timer-${timer.id}`, title: 'Temporizador', text, loud: true });
  }
}

/** When he has to hear about a thing with an hour: then, or an hour before if it is an appointment. */
function rings({ tasks }: Context, task: TaskItem): number | null {
  const kind = tasks.kind(task.listId);
  if (task.done || task.allDay || !task.due || !['plain', 'expiry', 'events'].includes(kind)) return null;
  return Date.parse(task.due) - (kind === 'events' ? HOUR : 0);
}

/** Things with an hour, when it comes. */
async function dueTasks(ctx: Context): Promise<void> {
  const { now, timeZone, tasks, docs } = ctx;
  const { told } = docs.read('nudges', NO_NUDGES);
  const { contacts } = docs.read('contacts', NO_CONTACTS);
  for (const task of tasks.all()) {
    const kind = tasks.kind(task.listId);
    const at = rings(ctx, task);
    const id = `due-${task.id}-${task.due}`;
    if (at === null || now.getTime() < at || now.getTime() - at > 45 * MINUTE || told[id]) continue;
    const hour = clock(new Date(task.due!), timeZone);
    const offer = kind === 'events' ? null : offerFor(task, contacts);
    await ctx.notify({
      id,
      title: kind === 'events' ? `${task.title}, a las ${hour}` : task.title,
      text: [kind === 'events' ? task.notes || 'Falta una hora o menos.' : `Era para las ${hour}.`, offer?.question].filter(Boolean).join(' '),
      buttons: [
        ...(offer ? [{ label: 'Sí, pídela', say: offer.say }] : []),
        ...(kind === 'events' ? [] : [{ label: 'Hecho', act: { action: 'complete' as const, id: task.id } }, { label: 'En una hora', act: { action: 'move' as const, id: task.id, due: new Date(now.getTime() + HOUR).toISOString() } }]),
      ],
      loud: true,
      // Recordatorios already rings for what has an hour.
      app: false,
    });
  }
}

/** The ones whose hour has come, or that were waiting for him to wake up. `here`: he is looking, so only the good morning, and it is not sent to his phone too. */
export async function routines(ctx: Context, here = false): Promise<void> {
  if (isOff(ctx, 'rutinas')) return;
  const { woke } = readReglas(ctx.docs);
  const up = ({ on, days }: Pick<Automation, 'on' | 'days'>) => (on && woke && (!days.length || days.includes(weekdayOf(dayOf(woke, ctx.timeZone)) || 7)) ? new Date(woke) : null);
  const due = (item: Omit<Automation, 'nextAt'> & { since?: string }): boolean => {
    if (here && !(item.kind === 'manana' && wakes(item))) return false;
    const at = wakes(item) ? up(item) : previousRun(item, ctx.now, ctx.timeZone);
    if (!at || ctx.now.getTime() - at.getTime() > GRACE) return false;
    // One good morning a day, however many times he gets up.
    if (wakes(item) && item.lastAt && dayOf(item.lastAt, ctx.timeZone) === dayOf(at, ctx.timeZone)) return false;
    return !(item.lastAt && Date.parse(item.lastAt) >= at.getTime()) && !(item.since && Date.parse(item.since) > at.getTime());
  };
  if (!ctx.docs.read('settings', FACTORY).automations.some(due)) return;
  let mine: Array<Omit<Automation, 'nextAt'>> = [];
  await ctx.docs.update('settings', FACTORY, (doc) => {
    mine = doc.automations.filter(due);
    return { ...doc, automations: doc.automations.map((item) => (due(item) ? { ...item, lastAt: ctx.now.toISOString() } : item)) };
  });
  for (const item of mine) await launch(ctx, item, here);
}

/** He has just opened her or said something. If it is the first thing of the morning, she says good morning before anything else. */
export async function heIsHere(ctx: Context, here = true): Promise<void> {
  if (!ctx.demo && wouldWake(ctx) && (await alive(ctx)) && !isPaused(ctx)) await routines(ctx, here);
}

/** Runs one, tells him and writes down how it went. */
export async function launch(ctx: Context, item: Omit<Automation, 'nextAt'>, here = false): Promise<void> {
  let said: Said | null = null;
  let last = 'No había nada que decir';
  try {
    said = await runRoutine(ctx, item);
    if (said) last = said.text.split('\n')[0]!.slice(0, 140);
  } catch (error) {
    last = problem(error);
    console.error(`[helen] routine ${item.kind}:`, redact(error instanceof Error ? error.message : 'unknown'));
  }
  if (said && !here) await ctx.notify({ id: `routine-${item.id}-${ctx.now.toISOString()}`, title: TITLES[item.kind] ?? item.name, text: said.text, buttons: said.buttons, sensitive: true, loud: true });
  await ctx.docs.update('settings', FACTORY, (doc) => ({ ...doc, automations: doc.automations.map((old) => (old.id === item.id ? { ...old, last } : old)) }));
}

/** The one of the button in Control: now, whatever its hour is. */
export async function launchById(ctx: Context, id: string): Promise<void> {
  if (isOff(ctx, 'rutinas')) throw new ToolError('Las rutinas están apagadas. Puedes encenderlas en Control, en Funciones.');
  const item = readSettings(ctx.docs, ctx.now, ctx.timeZone).automations.find((other) => other.id === id);
  if (!item) throw new ToolError('Esa automatización ya no existe.');
  await launch(ctx, { ...item, lastAt: null });
}
