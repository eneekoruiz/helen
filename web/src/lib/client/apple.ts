/** What her page does inside his iPhone with what only an app can touch: Health is told to her, and Apple's Reminders and hers say the same. */
import { APPLE_LIST, HALF_DAY, SEEN_MAX, whatCounts, type MirrorOp } from '../appleMirror';
import { appleHealthSummary, appleReminderComplete, appleReminderDelete, appleReminders, appleReminderSave } from '../appleNative';
import type { ActionRequest } from '../contract';
import { dayKey } from '../dates';
import { api } from './api';

type Act = (request: ActionRequest, preview?: undefined, onError?: (message: string) => void) => Promise<{ ops?: MirrorOp[] } | null>;
type Result = NonNullable<Extract<ActionRequest, { action: 'apple' }>['results']>[number];

const EVERY = 15 * 60_000;
/** Each time he opens the app would be too often. */
function isTime(what: string): boolean {
  const key = `helen:apple:${what}`;
  try {
    if (Date.now() - Number(localStorage.getItem(key) ?? 0) < EVERY) return false;
    localStorage.setItem(key, String(Date.now()));
  } catch {
    // Without a place to write it down, once each time she opens.
  }
  return true;
}

export async function tellHealth(): Promise<void> {
  if (!isTime('health')) return;
  const read = await appleHealthSummary();
  if (!read.available) return;
  const { at, stepsToday, sleepHours, heartRate, weight } = read.data;
  const dia = dayKey(new Date(at));
  const today = <T extends { at: number }>(one?: T) => (one && dayKey(new Date(one.at)) === dia ? one : undefined);
  const told = {
    ...(stepsToday ? { pasos: stepsToday } : {}),
    ...(sleepHours ? { sueno_minutos: Math.round(sleepHours * 60) } : {}),
    ...(today(heartRate) ? { frecuencia: heartRate!.bpm } : {}),
    ...(today(weight) ? { peso_kg: weight!.kg } : {}),
  };
  if (Object.keys(told).length) await api('/api/aqui', { que: 'salud', dia, fuente: 'Salud', ...told });
}

/** What is asked for, done there. Something that is no longer there is as good as ticked off or deleted. */
async function doThere({ op, appleId, payload }: MirrorOp): Promise<Omit<Result, 'opId'>> {
  if (op === 'completar' || op === 'borrar') {
    const done = await (op === 'completar' ? appleReminderComplete : appleReminderDelete)(appleId ?? '');
    return done.available || done.code === 'missing' ? {} : { error: done.why };
  }
  const { title, notes, due, allDay, priority } = payload!;
  const made = await appleReminderSave({ title, notes, allDay, priority, list: APPLE_LIST, ...(appleId ? { id: appleId } : {}), ...(due ? { due: Date.parse(due) + (allDay ? HALF_DAY : 0) } : {}) });
  return made.available ? { appleId: made.data.id } : { error: made.why };
}

export async function mirrorReminders(act: Act): Promise<void> {
  if (!isTime('reminders')) return;
  const read = await appleReminders();
  // An older app does not say what he has ticked off, and it would look deleted.
  if (!read.available || !read.data.done) return;
  const quiet = () => undefined;
  const { ops = [] } = (await act({ action: 'apple', seen: whatCounts(read.data).slice(0, SEEN_MAX) }, undefined, quiet)) ?? {};
  const results: Result[] = [];
  for (const op of ops) results.push({ opId: op.id, ...(await doThere(op)) });
  if (results.length) await act({ action: 'apple', results }, undefined, quiet);
}
