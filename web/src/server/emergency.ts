/**
 * The cleaning of the month and its emergency plan: only the essentials when there is no energy for everything.
 * Same rules as src/utils/emergencyPlan.ts in Recordatorios, so both say the same.
 */
import type { EmergencyPlan, TaskItem } from '../lib/contract.ts';
import { stamps } from './lists.ts';
import type { Store } from './recordatorios.ts';
import type { StoreTasks } from './tasks.ts';
import { addDays, addMonths, DAY, dayOf, daysBetween } from './time.ts';
import { fold } from './when.ts';

const HOME = /limpieza|quehacer|casa|hogar/;
const ESSENTIAL = [/lavadora|colada|ropa/, /sabana|cama/, /bano|inodoro|ducha|lavabo/, /cocina|nevera|basura|fregar|suelo|aspirar/];
const WEIGHT = { high: 3, normal: 1, low: 0 };

function essentialsOf(monthly: TaskItem[], tasks: StoreTasks): TaskItem[] {
  const marked = monthly.filter((task) => tasks.raw(task.id)?.isEssential === true);
  if (marked.length) return marked;
  const picked = new Set<TaskItem>();
  for (const pattern of ESSENTIAL) {
    const match = monthly.find((task) => !picked.has(task) && pattern.test(fold(task.title)));
    if (match) picked.add(match);
  }
  for (const task of [...monthly].sort((a, b) => WEIGHT[b.priority] - WEIGHT[a.priority])) if (picked.size < 4) picked.add(task);
  return [...picked];
}

/** Null when he has no monthly cleaning to look after. */
export function emergencyPlan(store: Store, tasks: StoreTasks, now: Date, timeZone: string): EmergencyPlan | null {
  const today = dayOf(now, timeZone);
  const month = today.slice(0, 7);
  const monthly = tasks.all().filter((task) => task.repeats === 'month' && tasks.kind(task.listId) === 'plain');
  const lists = tasks
    .lists()
    .filter((list) => list.kind === 'plain' && monthly.some((task) => task.listId === list.id))
    .map((list) => ({ ...list, raw: store.data.lists.get(list.id), home: /limpieza/.test(fold(`${list.id} ${list.name}`)) ? 2 : HOME.test(fold(`${list.id} ${list.name}`)) ? 1 : 0 }))
    .map((list) => ({ ...list, active: Boolean(list.raw?.emergencyModeActive) && (list.raw?.emergencyModeMonth ?? month) === month }))
    .sort((a, b) => Number(b.active) - Number(a.active) || b.home - a.home);
  const list = lists.find(({ active, home }) => active || home > 0);
  if (!list) return null;

  const own = monthly.filter((task) => task.listId === list.id);
  const essentials = essentialsOf(own, tasks);
  const pending = own.filter((task) => !task.done).length;
  const daysLeft = daysBetween(today, addDays(addMonths(`${month}-01`, 1), -1));
  const untracked = Number(list.raw?.untrackedUntil) || 0;
  const last = Math.max(untracked, ...own.flatMap((task) => stamps(tasks.raw(task.id)?.completionHistory)).filter((at) => at <= now.getTime()));
  const daysSinceLast = last > 0 ? Math.floor((now.getTime() - last) / DAY) : null;
  const daysIn = Number(today.slice(8));

  let stage: EmergencyPlan['stage'] = 0;
  if (list.active) stage = essentials.every((task) => task.done) ? 5 : 4;
  // In exams or on holiday nobody insists on the cleaning.
  else if (pending === 0 || (untracked && dayOf(untracked, timeZone).startsWith(month)) || modeOf(store, now).mode !== 'normal') stage = 0;
  // The demo shows her insisting whatever the day of the month.
  else if (store.demo) stage = 2;
  else if (daysLeft <= 1) stage = 3;
  else if (daysLeft <= 4) stage = 2;
  else if (((daysSinceLast ?? daysIn) >= 7 && daysIn >= 10) || daysLeft <= 9) stage = 1;
  return { listId: list.id, list: list.name, active: list.active, stage, daysLeft, daysSinceLast, essentials, pending };
}

export async function setEmergency(store: Store, listId: string, active: boolean, now: Date, timeZone: string): Promise<boolean> {
  const list = store.data.lists.get(listId);
  if (!list || list.deleted_at) return false;
  await store.write((data) => ({
    lists: [{ ...data.lists.get(listId)!, emergencyModeActive: active, emergencyModeMonth: active ? dayOf(now, timeZone).slice(0, 7) : undefined }],
  }));
  return true;
}

export type Mode = { mode: 'normal' | 'examenes' | 'vacaciones'; until?: string };

export function modeOf(store: Store, now: Date): Mode {
  const { mode, until } = store.data.preferences.activeMode ?? {};
  const end = until ? new Date(until) : null;
  const over = end && Number.isFinite(end.getTime()) && end <= now;
  if ((mode !== 'examenes' && mode !== 'vacaciones') || over) return { mode: 'normal' };
  return { mode, ...(end && Number.isFinite(end.getTime()) ? { until: end.toISOString() } : {}) };
}
