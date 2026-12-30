/**
 * Duolingo streak, read from his public profile: no password, no session, no official API.
 * The endpoint the web app itself uses answers for a public username with the current streak
 * and the last day it covers (`currentStreak.endDate`). When that day is today, his daily
 * Duolingo task is marked done by herself, once, without notes. A private profile or a wrong
 * username answers with no users: that is said as it is, never guessed.
 */
import type { Context } from './context.ts';
import { dayOf, HOUR } from './time.ts';
import { fold } from './when.ts';

export interface DuolingoDoc {
  /** His public Duolingo username. The only thing connecting needs. */
  username?: string;
  /** Last look, ISO. The heartbeat looks at most once an hour. */
  checkedAt?: string;
  /** Last streak read, and the last day it covered. */
  streak?: number;
  streakDay?: string;
  /** Day (his wall clock) whose daily task she already marked from the streak. */
  markedDay?: string;
  /** Why the last look did not settle it, in words he can act on. */
  problem?: string;
}
export const NO_DUOLINGO: DuolingoDoc = {};

export interface Streak {
  username: string;
  streak: number;
  /** Last day the current streak covers, YYYY-MM-DD. */
  day: string;
}

/** What the public endpoint answers, or null when it knows no such public profile. */
export function parseStreak(data: unknown): Streak | null {
  const users = (data as { users?: unknown })?.users;
  const user = Array.isArray(users) ? users[0] : undefined;
  if (!user || typeof user !== 'object') return null;
  const { username, streak, streakData } = user as Record<string, unknown>;
  const current = (streakData as Record<string, unknown> | undefined)?.currentStreak as Record<string, unknown> | undefined;
  const day = typeof current?.endDate === 'string' ? current.endDate : '';
  if (typeof username !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const length = typeof current?.length === 'number' ? current.length : typeof streak === 'number' ? streak : 0;
  return { username, streak: length, day };
}

export async function readStreak(username: string, fetchFn: typeof fetch = fetch): Promise<Streak | null> {
  const fields = 'users{username,streak,streakData{currentStreak,previousStreak}}';
  const url = `https://www.duolingo.com/2017-06-30/users?username=${encodeURIComponent(username)}&fields=${encodeURIComponent(fields)}`;
  const answer = await fetchFn(url, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!answer.ok) throw new Error(`Duolingo ha contestado ${answer.status}`);
  return parseStreak(await answer.json());
}

export function duolingoState(ctx: Context) {
  const doc = ctx.docs.read('duolingo', NO_DUOLINGO);
  const today = dayOf(ctx.now, ctx.timeZone);
  return {
    conectado: Boolean(doc.username),
    ...(doc.username ? { usuario: doc.username } : {}),
    ...(doc.streak !== undefined ? { racha: doc.streak, racha_hasta: doc.streakDay } : {}),
    hecha_hoy_segun_racha: doc.streakDay === today,
    ...(doc.markedDay ? { tarea_marcada_el: doc.markedDay } : {}),
    ...(doc.checkedAt ? { mirado_el: doc.checkedAt } : {}),
    ...(doc.problem ? { problema: doc.problem } : {}),
    como_conectar:
      'Solo hace falta su nombre de usuario público de Duolingo (hacer: conectar, usuario: …). Sin contraseña ni sesión. Si el perfil es privado, Duolingo no lo enseña: hay que hacerlo público o decir el usuario exacto.',
  };
}

/** Connect by username only, checked against Duolingo before it is kept. */
export async function connectDuolingo(ctx: Context, username: string): Promise<ReturnType<typeof duolingoState>> {
  const clean = username.trim().replace(/^@/, '');
  if (!/^[\w.-]{2,60}$/.test(clean)) throw new Error('Ese no parece un nombre de usuario de Duolingo.');
  const streak = await readStreak(clean);
  if (!streak) {
    throw new Error(
      `Duolingo no enseña ningún perfil público «${clean}»: o el usuario no es ese o el perfil es privado. No lo dejo conectado a ciegas.`,
    );
  }
  const seen = await settle(ctx, streak);
  await ctx.docs.update('duolingo', NO_DUOLINGO, (doc) => ({ ...doc, ...seen, username: streak.username, checkedAt: ctx.now.toISOString() }));
  return duolingoState(ctx);
}

export async function disconnectDuolingo(ctx: Context): Promise<ReturnType<typeof duolingoState>> {
  await ctx.docs.update('duolingo', NO_DUOLINGO, () => ({}));
  return duolingoState(ctx);
}

/** Marks his daily task when the streak already covers today, and says what to remember of this look. */
async function settle(ctx: Context, { streak, day }: Streak): Promise<DuolingoDoc> {
  const seen: DuolingoDoc = { streak, streakDay: day, problem: undefined };
  const today = dayOf(ctx.now, ctx.timeZone);
  if (day !== today || ctx.docs.read('duolingo', NO_DUOLINGO).markedDay === today) return seen;
  const mine = ctx.tasks.all().filter((task) => fold(task.title).includes('duolingo'));
  const [task] = mine
    .filter((task) => !task.done && (!task.due || dayOf(task.due, ctx.timeZone) <= today))
    .sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'));
  if (task) await ctx.tasks.setDone([task.id], true);
  // His lists may be unreachable: the day is not claimed, and the next look tries again.
  else if (!mine.some((task) => task.done)) return { ...seen, problem: 'La racha de hoy ya está ganada, pero no encuentro su tarea diaria de Duolingo para marcarla.' };
  return { ...seen, markedDay: today };
}

/** One look an hour at most, and none once today is settled. The look is claimed in the document, so two heartbeats at once ask Duolingo once. */
export async function tickDuolingo(ctx: Context, force = false): Promise<boolean> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const due = ({ username, checkedAt, markedDay }: DuolingoDoc): boolean =>
    Boolean(username) && markedDay !== today && (force || !checkedAt || ctx.now.getTime() - Date.parse(checkedAt) >= HOUR);
  const { username } = ctx.docs.read('duolingo', NO_DUOLINGO);
  if (ctx.demo || !username || !due(ctx.docs.read('duolingo', NO_DUOLINGO))) return false;
  let claimed = false;
  await ctx.docs.update('duolingo', NO_DUOLINGO, (doc) => {
    claimed = due(doc);
    return claimed ? { ...doc, checkedAt: ctx.now.toISOString() } : doc;
  });
  if (!claimed) return false;
  let seen: DuolingoDoc;
  try {
    const streak = await readStreak(username);
    seen = streak ? await settle(ctx, streak) : { problem: `Duolingo ya no enseña el perfil público «${username}»: puede haberse hecho privado.` };
  } catch (error) {
    seen = { problem: `No he podido mirar la racha: ${error instanceof Error ? error.message : 'error desconocido'}.` };
  }
  await ctx.docs.update('duolingo', NO_DUOLINGO, (doc) => (doc.username === username ? { ...doc, ...seen } : doc));
  return true;
}
