import type { Card, HelenState, TaskItem } from './contract.ts';
import { clock, dayName, daysFrom } from './dates.ts';
import { pressing } from './matters.ts';
import { forHim } from './whatsapp.ts';
import { people } from './money.ts';
import { yours } from './sessions.ts';

/** What she says and shows when the app opens. Built here from his own data: opening the app spends no model credit. */
export interface Greeting {
  text: string;
  cards: Card[];
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many.replace('%', String(count)));

/** Lower-case start for a title that goes inside a sentence, unless it looks like a name or an acronym. */
function inline(title: string): string {
  const clean = title.trim().replace(/[.…]+$/, '');
  return /^\p{Lu}\p{Ll}*\s\p{Ll}/u.test(clean) ? clean.charAt(0).toLowerCase() + clean.slice(1) : clean;
}

function hello(hour: number, name: string): string {
  const words = hour >= 6 && hour < 13 ? 'Buenos días' : hour >= 13 && hour < 21 ? 'Buenas tardes' : 'Buenas noches';
  return name ? `${words}, ${name}.` : `${words}.`;
}

function describe(task: Pick<TaskItem, 'title' | 'due' | 'allDay'>, now: Date): string {
  return task.due && !task.allDay && daysFrom(task.due, now) === 0 ? `${inline(task.title)} a las ${clock(task.due)}` : inline(task.title);
}

export function greet(state: HelenState, name: string, now: Date): Greeting {
  const parts = [hello(now.getHours(), name)];
  const cards: Card[] = [];
  const { overdue, today, emergency } = state;
  const total = today.length + state.events.filter((event) => daysFrom(event.start, now) === 0).length;
  const days = emergency?.daysSinceLast ?? null;
  const hurry = emergency !== null && !emergency.active && (emergency.stage === 2 || emergency.stage === 3);

  const waiting = state.errands.find((errand) => errand.status === 'needs_you');
  if (waiting) {
    parts.push(waiting.detail);
    cards.push({ kind: 'errand', errand: waiting });
  }

  if (total + overdue.length > 0) {
    const things = [total > 0 ? plural(total, 'una cosa para hoy', '% cosas para hoy') : '', overdue.length > 0 ? plural(overdue.length, 'una atrasada', '% atrasadas') : ''].filter(Boolean);
    const cleaning = hurry && days !== null && days > 1 ? `, y llevas ${days} días sin ${undone(emergency)}` : '';
    const only = total + overdue.length === 1 ? `: ${describe((today[0] ?? overdue[0])!, now)}` : '';
    parts.push(`Tienes ${things.join(' y ')}${only}${cleaning}.`);
    const items = [...overdue, ...today].slice(0, 3);
    if (items.length > 0) cards.push({ kind: 'tasks', title: 'Lo que corre prisa', action: 'found', items });
  } else {
    const next = state.upcoming.find((task) => task.due);
    parts.push(next?.due ? `Hoy no tienes nada apuntado. Lo siguiente es ${inline(next.title)}, ${dayName(next.due, now)}.` : 'Hoy no tienes nada apuntado.');
  }

  if (emergency && (hurry || emergency.active)) {
    parts.push(emergency.active ? 'El plan de emergencia sigue en marcha.' : '¿Hacemos aunque sea el plan de emergencia?');
    cards.push({ kind: 'emergency', plan: emergency });
  }
  return { text: parts.join(' '), cards };
}

/** Things waiting for a decision of his: errands, mails that cannot wait, blocked jobs and conversations where it is his turn. */
export function needsHim(state: HelenState, now = new Date()): number {
  const agents = state.devices.reduce((sum, device) => sum + device.tasks.filter((task) => task.status === 'blocked').length + device.sessions.filter(yours).length, 0);
  const { waiting, talks } = forHim(state, now);
  return waiting.length + talks.length + state.errands.filter((errand) => errand.status === 'needs_you').length + (state.inbox?.matters ?? []).filter((matter) => pressing(matter, now)).length + agents;
}

/** "limpiar" for the cleaning list; any other list keeps its name. */
export const undone = (plan: { list: string }) => (/limpi/i.test(plan.list) ? 'limpiar' : `tocar «${plan.list}»`);

/** Things worth saying right now. Tapping one sends it as if he had said it. */
export function suggestions(state: HelenState | null, now: Date): string[] {
  const list: string[] = [];
  if (state) {
    const busy = state.devices.some((device) => device.sessions.some((session) => session.state === 'working' || yours(session)) || device.tasks.some((task) => task.status === 'running'));
    if (busy) list.push('¿Cómo van mis IA?');
    if (state.devices.some((device) => device.repos.some((repo) => repo.ci === 'failing'))) list.push('Arregla la CI que falla');
    if (state.overdue.length > 0) list.push('Ayúdame con lo atrasado');
    if (state.shopping.length > 0) list.push('¿Qué me falta por comprar?');
    if (people(state.money.movements).some(({ cents }) => cents > 0)) list.push('¿Quién me debe dinero?');
  }
  const hour = now.getHours();
  list.push(hour >= 18 ? '¿Qué ceno hoy?' : hour >= 11 ? '¿Qué como hoy?' : '¿Qué tengo hoy?');
  list.push(hour >= 18 ? '¿Qué tengo mañana?' : 'Recuérdame una cosa');
  if (list.length < 5) list.push('Pídeme cita en el dentista');
  return [...new Set(list)].slice(0, 5);
}
