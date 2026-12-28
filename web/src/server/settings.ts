/** What Helen does by herself and how far she can go: routines, timers and who gets the work. */
import type { Look } from '../lib/cara.ts';
import type { AgentPolicy, Automation, Timer } from '../lib/contract.ts';
import { newId } from './crypto.ts';
import type { Quiet, SettingsDoc } from './docs.ts';
import { addDays, addMonths, DAY, dayOf, instant, MINUTE, weekdayOf } from './time.ts';
import { ToolError, type Docs } from './tool.ts';

const routine = (kind: Exclude<Automation['kind'], 'orden'>, name: string, what: string, at: string, days: number[] = []) => ({ id: kind, kind, name, what, on: true, at, days, lastAt: null });
const REVIEW =
  'Hazme el repaso de la semana: qué he terminado, qué se ha quedado atascado y qué estoy esperando de otras personas. Después propón como mucho tres prioridades para la semana que viene, según las citas y los huecos que tenga.';

export const FACTORY: SettingsDoc = {
  automations: [
    routine('manana', 'Buenos días', 'Lo que tienes hoy y lo que se te ha pasado', '08:30'),
    routine('noche', 'Cierre del día', 'Lo que ha quedado y lo de mañana', '22:00'),
    routine('repos', 'Ronda de repositorios', 'CI en rojo, PR paradas y alertas de seguridad', '10:00', [1]),
    routine('insistir', 'Insistir con la limpieza', 'Te lo recuerda hasta que lo haces, o propone el plan de emergencia', '19:00'),
    routine('equilibrio', 'El equilibrio del día', 'Si algo está a cero, te propone lo mínimo', '19:00'),
    { id: 'semana', kind: 'orden', name: 'Reunión semanal del equipo', what: REVIEW, on: false, at: '19:00', days: [7], lastAt: null },
  ],
  timers: [],
  policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' },
};

/** The good morning waits for him to wake up unless he has given it an hour. The others, only if he says so. */
export const wakes = ({ wake, kind }: Pick<Automation, 'wake' | 'kind'>): boolean => wake ?? kind === 'manana';

/** The next time it is due, or null when it is off. */
export function nextRun({ on, at, days, monthDay }: Pick<Automation, 'on' | 'at' | 'days' | 'monthDay'>, now: Date, timeZone: string): string | null {
  if (!on) return null;
  const [hh, mm] = at.split(':').map(Number) as [number, number];
  const today = dayOf(now, timeZone);
  if (monthDay) {
    for (let months = 0; ; months += 1) {
      const last = addDays(addMonths(`${today.slice(0, 7)}-01`, months + 1), -1);
      const when = instant(`${last.slice(0, 8)}${String(Math.min(monthDay, Number(last.slice(8)))).padStart(2, '0')}`, hh, mm, timeZone);
      if (when > now) return when.toISOString();
    }
  }
  for (let ahead = 0; ; ahead += 1) {
    const day = addDays(today, ahead);
    const when = instant(day, hh, mm, timeZone);
    if (when > now && (days.length === 0 || days.includes(weekdayOf(day) || 7))) return when.toISOString();
  }
}

/** The last time it should have run, or null when it is off or was too long ago to matter. */
export function previousRun(item: Pick<Automation, 'on' | 'at' | 'days' | 'monthDay'>, now: Date, timeZone: string): Date | null {
  // The next one after yesterday at this hour is today's, and only what is recent matters.
  const next = nextRun(item, new Date(now.getTime() - DAY), timeZone);
  return next && new Date(next) <= now ? new Date(next) : null;
}

export interface Settings {
  automations: Automation[];
  timers: Timer[];
  policy: AgentPolicy;
}

/** A routine added to the factory ones later on reaches those who already had theirs saved. */
const withFactory = (doc: SettingsDoc): SettingsDoc => {
  const missing = FACTORY.automations.filter(({ id }) => !doc.automations.some((item) => item.id === id) && !doc.gone?.includes(id));
  return missing.length ? { ...doc, automations: [...doc.automations, ...missing] } : doc;
};

export function readSettings(docs: Docs, now: Date, timeZone: string): Settings {
  const { automations, timers, policy } = withFactory(docs.read('settings', FACTORY));
  return {
    automations: automations.map(({ since: _, ...item }) => ({ ...item, wake: wakes(item), nextAt: wakes(item) ? null : nextRun(item, now, timeZone) })),
    timers: timers.filter((timer) => Date.parse(timer.endsAt) > now.getTime()),
    policy,
  };
}

export type AutomationInput = Pick<Automation, 'kind' | 'name' | 'what' | 'on' | 'at' | 'wake' | 'days' | 'monthDay'> & { id?: string };

export async function saveAutomation(docs: Docs, input: AutomationInput, now: Date, timeZone: string): Promise<Automation> {
  const id = input.id ?? newId();
  const settings = await docs.update('settings', FACTORY, (saved) => {
    const doc = withFactory(saved);
    const old = doc.automations.find((item) => item.id === id);
    if (!old && input.kind !== 'orden') throw new ToolError('Las rutinas de serie se cambian, no se crean otra vez.');
    if (!old && doc.automations.length >= 30) throw new ToolError('Ya hay 30 rutinas. Borra alguna antes de añadir otra.');
    // What a built-in one does is code: only when and whether can change.
    const next = { ...(old ?? { lastAt: null }), ...input, id, since: now.toISOString(), kind: old?.kind ?? input.kind, ...(old && old.kind !== 'orden' ? { what: old.what } : {}) };
    if (input.monthDay === undefined) delete next.monthDay;
    return { ...doc, automations: old ? doc.automations.map((item) => (item === old ? next : item)) : [...doc.automations, next] };
  });
  const saved = settings.automations.find((item) => item.id === id)!;
  const { since: _, ...item } = saved;
  return { ...item, wake: wakes(saved), nextAt: wakes(saved) ? null : nextRun(saved, now, timeZone) };
}

export async function deleteAutomation(docs: Docs, id: string): Promise<void> {
  await docs.update('settings', FACTORY, (doc) => {
    if (doc.automations.some((item) => item.id === id && item.kind !== 'orden')) throw new ToolError('Esa viene de serie: se puede apagar, pero no borrar.');
    return { ...doc, automations: doc.automations.filter((item) => item.id !== id), gone: [...(doc.gone ?? []), id].slice(-20) };
  });
}

export async function startTimer(docs: Docs, minutes: number, label: string, now: Date): Promise<Timer> {
  const timer = { id: newId(), label, minutes, endsAt: new Date(now.getTime() + minutes * MINUTE).toISOString() };
  await docs.update('settings', FACTORY, (doc) => {
    // The ones that rang long ago go away; the recent ones may still have to be announced.
    const timers = doc.timers.filter((old) => Date.parse(old.endsAt) > now.getTime() - 60 * MINUTE);
    if (timers.length >= 20) throw new ToolError('Ya hay 20 temporizadores en marcha.');
    return { ...doc, timers: [...timers, timer] };
  });
  return timer;
}

export const stopTimer = async (docs: Docs, id: string): Promise<void> =>
  void (await docs.update('settings', FACTORY, (doc) => ({ ...doc, timers: doc.timers.filter((timer) => timer.id !== id) })));

export const setLook = async (docs: Docs, look: Look): Promise<void> => void (await docs.update('settings', FACTORY, (doc) => ({ ...doc, look })));
export const setPolicy = async (docs: Docs, policy: AgentPolicy): Promise<void> => void (await docs.update('settings', FACTORY, (doc) => ({ ...doc, policy })));

// ---------------------------------------------------------------- quiet hours

export type { Quiet };

export const DEFAULT_QUIET: Quiet = { from: '23:00', to: '08:00' };

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const cleanMax = (max: unknown): number | undefined => (typeof max === 'number' && Number.isFinite(max) && max >= 0 ? Math.floor(max) : undefined);

/** His quiet hours, or the factory ones when he has not set them (or what is saved makes no sense). */
export function readQuiet(docs: Docs): Quiet {
  const quiet = docs.read('settings', FACTORY).quiet;
  if (!quiet) return { ...DEFAULT_QUIET };
  const max = cleanMax(quiet.max);
  return {
    from: CLOCK.test(quiet.from ?? '') ? quiet.from : DEFAULT_QUIET.from,
    to: CLOCK.test(quiet.to ?? '') ? quiet.to : DEFAULT_QUIET.to,
    ...(max === undefined ? {} : { max }),
  };
}

/** What he has left for another time, and until when. */
const NO_LATER: { until: Record<string, string> } = { until: {} };
const alive = (until: Record<string, string>, now: Date) => Object.entries(until).filter(([, at]) => Date.parse(at) > now.getTime());
export const readLater = (docs: Docs, now: Date): Record<string, string> => Object.fromEntries(alive(docs.read('later', NO_LATER).until, now));
/** Without `until`, it waits again. A week at most: this is not a way to lose things. */
export async function leaveFor(docs: Docs, now: Date, id: string, until?: string): Promise<void> {
  if (until && Date.parse(until) - now.getTime() > 7 * DAY) throw new ToolError('Como mucho, una semana.');
  await docs.update('later', NO_LATER, (doc) => ({ until: Object.fromEntries([...alive(doc.until, now).filter(([key]) => key !== id), ...(until ? [[id, until] as const] : [])].slice(-200)) }), true);
}

export async function setQuiet(docs: Docs, quiet: Quiet): Promise<Quiet> {
  if (!CLOCK.test(quiet?.from ?? '') || !CLOCK.test(quiet?.to ?? '')) throw new ToolError('Las horas tranquilas van como 23:00 y 08:00.');
  const max = cleanMax(quiet.max);
  if (quiet.max !== undefined && max === undefined) throw new ToolError('El máximo de avisos al día es un número, o 0 para sin límite.');
  const saved: Quiet = { from: quiet.from, to: quiet.to, ...(max === undefined ? {} : { max }) };
  await docs.update('settings', FACTORY, (doc) => ({ ...doc, quiet: saved }));
  return saved;
}
