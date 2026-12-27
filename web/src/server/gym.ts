/**
 * His gym, the way Recordatorios keeps it: each exercise is a task of the gym list with every set he has noted inside,
 * and the days of his routine are sections of that list. Which one comes next is worked out as in trainingDays.ts of the
 * app, so that both say the same.
 */
import { capital } from '../lib/diet.ts';
import { listed } from '../lib/money.ts';
import type { Context } from './context.ts';
import { cleanTitle, listOf, stamps } from './lists.ts';
import type { Raw } from './recordatorios.ts';
import { likeness } from './tasks.ts';
import { dayOf } from './time.ts';
import { fold } from './when.ts';

export interface GymSet {
  /** Zero: with his own body, or he did not say. */
  kilos: number;
  reps?: number;
  /** How many more he could have done: 0 is to the limit. */
  rir?: number;
}
/** What he did of an exercise in one day. */
export interface Session {
  day: string;
  sets: GymSet[];
}

/** What is not in his routine ends up in «Qué he hecho» with this in front. */
export const LOOSE = /^Gimnasio · /;
export const nameOf = (raw: Raw): string => capital(cleanTitle(raw.title).replace(LOOSE, ''));

const alive = (ctx: Context, kind: string): Raw[] => [...ctx.store.data.tasks.values()].filter((raw) => !raw.deleted_at && !raw.isRest && !raw.parentId && raw.title && ctx.tasks.kind(listOf(raw)) === kind);
/** The ones of his routines. */
export const exercises = (ctx: Context): Raw[] => alive(ctx, 'gym').filter(({ status }) => status !== 'archived');
/** Everything he has ever done there, in a routine or not. */
export const everDone = (ctx: Context): Raw[] => [...exercises(ctx), ...alive(ctx, 'log').filter(({ title }) => LOOSE.test(title))];

/** What he has noted, the latest day first. The same exercise may be in two days of the routine. */
export function sessions(raws: Raw[], timeZone: string): Session[] {
  const days = new Map<string, Array<{ at: number; set: number } & GymSet>>();
  for (const { date, set = 0, weightKg = 0, reps, rir } of raws.flatMap(({ weightLogs }) => (Array.isArray(weightLogs) ? weightLogs : []))) {
    const at = Date.parse(date ?? '');
    if (!at || !(weightKg > 0 || reps > 0)) continue;
    const day = dayOf(at, timeZone);
    days.set(day, [...(days.get(day) ?? []), { at, set, kilos: weightKg, ...(reps > 0 ? { reps } : {}), ...(rir >= 0 ? { rir } : {}) }]);
  }
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, sets]) => ({ day, sets: sets.sort((a, b) => a.at - b.at || a.set - b.set).map(({ kilos, reps, rir }) => ({ kilos, ...(reps ? { reps } : {}), ...(rir === undefined ? {} : { rir }) })) }));
}

/** The heaviest one and, with the same weight, the one with more repetitions. */
export const best = (sets: GymSet[]): GymSet => sets.reduce((a, b) => (b.kilos > a.kilos || (b.kilos === a.kilos && (b.reps ?? 0) > (a.reps ?? 0)) ? b : a));

// ---------------------------------------------------------------- saying it

const number = (kilos: number): string => kilos.toLocaleString('es-ES', { maximumFractionDigits: 1 });
/** "60 kg por 10", "12 repeticiones". */
export const sayOne = ({ kilos, reps }: GymSet): string => (kilos ? `${number(kilos)} kg${reps ? ` por ${reps}` : ''}` : reps ? `${reps} ${reps === 1 ? 'repetición' : 'repeticiones'}` : '');

/** "3 de 10 con 60 kg", "10, 10 y 8 con 60 kg", "80 kg por 8, 85 por 6 y 90 por 4". '' when it is not known what it was like. */
export function saySets(all: GymSet[]): string {
  const sets = all.filter(({ kilos, reps }) => kilos || reps);
  if (!sets.length) return all.length > 1 ? `${all.length} series` : '';
  const weight = ({ kilos }: GymSet) => (kilos ? ` con ${number(kilos)} kg` : '');
  /** The ones in a row that are the same. */
  const runs: Array<{ set: GymSet; times: number }> = [];
  for (const set of sets) {
    const last = runs.at(-1);
    if (last && last.set.kilos === set.kilos && last.set.reps === set.reps) last.times += 1;
    else runs.push({ set, times: 1 });
  }
  if (runs.length > 1 && sets.every(({ kilos, reps }) => reps && kilos === sets[0]!.kilos)) return `${listed(sets.map(({ reps }) => String(reps)))}${weight(sets[0]!) || ' repeticiones'}`;
  // One by one, the unit is said once.
  if (runs.length === sets.length) return listed(sets.map((set, i) => (i ? sayOne(set).replace(' kg', '') : sayOne(set))));
  return listed(runs.map(({ set, times }) => (times === 1 ? sayOne(set) : `${times} ${set.reps ? `de ${set.reps}` : 'series'}${weight(set)}`)));
}

// ---------------------------------------------------------------- his routine

/** The three routines the app offers live together in the list: only the days of the one he follows count. */
function routineOf({ id, name }: Raw): string {
  const words = fold(`${name ?? ''}`);
  if (id.includes('ppl') || /empuje|tiron|push|pull/.test(words)) return 'ppl_3d';
  if (id.includes('fb') || /full body|cuerpo completo/.test(words)) return 'fullbody_3d';
  return id.includes('sup') || id.includes('inf') || /superior|inferior|torso/.test(words) ? 'torso_pierna_4d' : '';
}

/** The last time he did something of it: finished it or, when he left it half way, whatever he did. */
function touched({ completionHistory, currentCount, targetCount, updated_at }: Raw): number {
  const halfway = currentCount > 0 && currentCount < targetCount;
  return Math.max(0, ...stamps(completionHistory), ...(halfway ? stamps([updated_at]) : []));
}

export interface RoutineDay {
  /** "día 2: Tren Inferior A". */
  name: string;
  exercises: Raw[];
  /** The ones he has not touched today. */
  left: Raw[];
}

/** The day he is on, or the one after the last he did, and the next one. Null when his list does not go by days. */
export function routine(ctx: Context): { now: RoutineDay; next: RoutineDay } | null {
  const { store, tasks, timeZone } = ctx;
  const today = dayOf(ctx.now, timeZone);
  const sections = [...store.data.sections.values()].filter((section) => !section.deleted_at);
  const root = (id: string | undefined, depth = 0): string | undefined => {
    const parent = depth < 10 && sections.find((section) => section.id === id)?.parentId;
    return parent ? root(parent, depth + 1) : id;
  };
  for (const { id } of tasks.lists().filter(({ kind }) => kind === 'gym')) {
    const list = store.data.lists.get(id);
    const all = sections.filter(({ listId, parentId, name }) => listId === id && !parentId && /^\s*dia\s*\d/.test(fold(`${name ?? ''}`))).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const mine = all.filter((section) => routineOf(section) === (list?.activeRoutineSplit ?? 'torso_pierna_4d'));
    const his = exercises(ctx).filter((raw) => listOf(raw) === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const days = (mine.length > 1 ? mine : all).map((section) => {
      const inside = his.filter((raw) => root(raw.sectionId) === section.id);
      return { id: section.id, name: String(section.name).trim().replace(/^D/, 'd'), exercises: inside, left: inside.filter((raw) => dayOf(touched(raw), timeZone) !== today), last: Math.max(0, ...inside.map(touched)) };
    });
    if (days.length < 2) continue;
    const latest = days.reduce((a, b) => (b.last > a.last ? b : a));
    // In the app he can choose another one, only for that day.
    const chosen = list?.activeGymDaySetAt && dayOf(new Date(list.activeGymDaySetAt), timeZone) === today ? days.find((day) => day.id === list.activeGymDaySectionId) : undefined;
    const at = chosen ? days.indexOf(chosen) : !latest.last ? 0 : days.indexOf(latest) + (dayOf(latest.last, timeZone) === today ? 0 : 1);
    return { now: days[at % days.length]!, next: days[(at + 1) % days.length]! };
  }
  return null;
}

/** The exercises he may mean, the best first. Said with more words than it has is fine too: "press inclinado con mancuernas". */
export function named(said: string, raws: Raw[]): Raw[] {
  const last = ({ weightLogs }: Raw) => Math.max(0, ...stamps((weightLogs ?? []).map(({ date }: { date?: string }) => date)));
  return raws
    .map((raw) => ({ raw, score: Math.max(likeness(nameOf(raw), said), likeness(said, nameOf(raw))) }))
    .filter(({ score }) => score >= 1)
    .sort((a, b) => b.score - a.score || last(b.raw) - last(a.raw))
    .map(({ raw }) => raw);
}
