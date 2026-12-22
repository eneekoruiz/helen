/**
 * The heartbeat: whatever is due happens now. The scheduled workflow, every report of a computer and every look at the web
 * call it, at the same time if it comes to that: each thing is claimed in his data before it is done, so it happens once.
 */
import type { Automation, Timer } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { NO_CONTACTS } from './docs.ts';
import { redact } from './env.ts';
import { tickExtras } from './extras/index.ts';
import { offerFor, tickErrands } from './gestiones/index.ts';
import { ensureWebhook, NO_NUDGES, wakeUp } from './notices.ts';
import { problem, runRoutine, type Said } from './routines.ts';
import { FACTORY, previousRun, readSettings } from './settings.ts';
import { clock, HOUR, MINUTE } from './time.ts';
import { ToolError } from './tool.ts';

/** A routine or a timer that nobody could run within this long is let go: a good morning at noon is worse than none. */
const GRACE = 3 * HOUR;
const TITLES: Partial<Record<Automation['kind'], string>> = { insistir: 'La limpieza' };

export async function tick(ctx: Context): Promise<void> {
  if (ctx.demo) return;
  for (const beat of [timers, dueTasks, wakeUp, ensureWebhook, routines, tickErrands, tickExtras])
    try {
      await beat(ctx);
    } catch (error) {
      console.error(`[helen] tick ${beat.name}:`, redact(error instanceof Error ? error.message : 'unknown'));
    }
}

/** When the next timer rings, to be there on time. */
export function nextTimer(ctx: Context): number | null {
  const ends = ctx.docs.read('settings', FACTORY).timers.map(({ endsAt }) => Date.parse(endsAt));
  return ends.length ? Math.min(...ends) : null;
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

/** Things with an hour, when it comes; appointments, an hour before. */
async function dueTasks(ctx: Context): Promise<void> {
  const { now, timeZone, tasks, docs } = ctx;
  const { told } = docs.read('nudges', NO_NUDGES);
  const { contacts } = docs.read('contacts', NO_CONTACTS);
  for (const task of tasks.all()) {
    const kind = tasks.kind(task.listId);
    if (task.done || task.allDay || !task.due || !['plain', 'expiry', 'events'].includes(kind)) continue;
    const before = kind === 'events' ? HOUR : 0;
    const late = now.getTime() - (Date.parse(task.due) - before);
    const id = `due-${task.id}-${task.due}`;
    if (late < 0 || late > 45 * MINUTE || told[id]) continue;
    const hour = clock(new Date(task.due), timeZone);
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

async function routines(ctx: Context): Promise<void> {
  const due = (item: Omit<Automation, 'nextAt'> & { since?: string }): boolean => {
    const at = previousRun(item, ctx.now, ctx.timeZone);
    if (!at || ctx.now.getTime() - at.getTime() > GRACE) return false;
    return !(item.lastAt && Date.parse(item.lastAt) >= at.getTime()) && !(item.since && Date.parse(item.since) > at.getTime());
  };
  if (!ctx.docs.read('settings', FACTORY).automations.some(due)) return;
  let mine: Array<Omit<Automation, 'nextAt'>> = [];
  await ctx.docs.update('settings', FACTORY, (doc) => {
    mine = doc.automations.filter(due);
    return { ...doc, automations: doc.automations.map((item) => (due(item) ? { ...item, lastAt: ctx.now.toISOString() } : item)) };
  });
  for (const item of mine) await launch(ctx, item);
}

/** Runs one, tells him and writes down how it went. */
export async function launch(ctx: Context, item: Omit<Automation, 'nextAt'>): Promise<void> {
  let said: Said | null = null;
  let last = 'No había nada que decir';
  try {
    said = await runRoutine(ctx, item);
    if (said) last = said.text.split('\n')[0]!.slice(0, 140);
  } catch (error) {
    last = problem(error);
    console.error(`[helen] routine ${item.kind}:`, redact(error instanceof Error ? error.message : 'unknown'));
  }
  if (said) await ctx.notify({ id: `routine-${item.id}-${ctx.now.toISOString()}`, title: TITLES[item.kind] ?? item.name, text: said.text, buttons: said.buttons, sensitive: true, loud: true });
  await ctx.docs.update('settings', FACTORY, (doc) => ({ ...doc, automations: doc.automations.map((old) => (old.id === item.id ? { ...old, last } : old)) }));
}

/** The one of the button in Control: now, whatever its hour is. */
export async function launchById(ctx: Context, id: string): Promise<void> {
  const item = readSettings(ctx.docs, ctx.now, ctx.timeZone).automations.find((other) => other.id === id);
  if (!item) throw new ToolError('Esa automatización ya no existe.');
  await launch(ctx, { ...item, lastAt: null });
}
