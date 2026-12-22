/** When he is really free for an appointment, and how to say it. */
import type { Slot } from '../../lib/contract.ts';
import { NO_MEMORY } from '../docs.ts';
import { addDays, clock, DAY, dayOf, instant, longDay, MINUTE, wall, weekdayOf } from '../time.ts';
import { ToolError, understandSpan, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';

export type Part = 'mañana' | 'tarde';
type Range = [number, number];

/** Opening hours in minutes of the day. Sundays nothing is open. */
const hours = (weekday: number): Range[] => (weekday === 0 ? [] : weekday === 6 ? [[600, 840]] : [[570, 840], [990, 1200]]);
/** Fixed national holidays. */
const HOLIDAYS = new Set(['01-01', '01-06', '05-01', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25']);

const at = (day: string, minutes: number, timeZone: string): number => instant(day, Math.floor(minutes / 60), minutes % 60, timeZone).getTime();
const QUARTER = 15 * MINUTE;

export interface FreeArgs {
  now: Date;
  timeZone: string;
  from: Date;
  to: Date;
  busy: Slot[];
  /** Minutes the appointment takes. */
  duration: number;
  /** Minutes to get there and back from whatever else he has. */
  travel?: number;
  part?: Part;
  max?: number;
}

/** Every stretch of opening hours long enough and clear of what he has, in order. */
export function allSlots({ now, timeZone, from, to, busy, duration, travel = 30, part }: FreeArgs): Slot[] {
  const taken = busy.map(({ start, end }): Range => [Date.parse(start) - travel * MINUTE, Date.parse(end) + travel * MINUTE]).sort((a, b) => a[0] - b[0]);
  // Nobody gets an appointment for right now.
  const earliest = Math.ceil(Math.max(from.getTime(), now.getTime() + 3 * 60 * MINUTE) / QUARTER) * QUARTER;
  const out: Slot[] = [];
  for (let day = dayOf(new Date(earliest), timeZone); at(day, 0, timeZone) < to.getTime(); day = addDays(day, 1)) {
    if (HOLIDAYS.has(day.slice(5))) continue;
    for (const [open, close] of hours(weekdayOf(day))) {
      if (part && (open < 900 ? 'mañana' : 'tarde') !== part) continue;
      let start = Math.max(at(day, open, timeZone), earliest);
      const end = Math.min(at(day, close, timeZone), to.getTime());
      const piece = (until: number) => {
        if (until - start >= duration * MINUTE) out.push({ start: new Date(start).toISOString(), end: new Date(until).toISOString() });
      };
      for (const [a, b] of taken) {
        if (b <= start || a >= end) continue;
        piece(Math.floor(a / QUARTER) * QUARTER);
        start = Math.max(start, Math.ceil(b / QUARTER) * QUARTER);
      }
      piece(end);
    }
  }
  return out;
}

/** At most `max`, on different days and alternating mornings and afternoons as far as it can. */
export function freeSlots(args: FreeArgs): Slot[] {
  const { timeZone, max = 5 } = args;
  const all = allSlots(args);
  const length = (s: Slot) => Date.parse(s.end) - Date.parse(s.start);
  const byDay = new Map<string, Slot[]>();
  for (const slot of all) {
    const day = dayOf(slot.start, timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), slot]);
  }
  const chosen: Slot[] = [];
  let afternoon = true;
  for (const slots of byDay.values()) {
    if (chosen.length >= max) break;
    const longest = [...slots].sort((a, b) => length(b) - length(a));
    chosen.push(longest.find((s) => wall(new Date(s.start), timeZone).hh >= 15 === afternoon) ?? longest[0]!);
    afternoon = !afternoon;
  }
  for (const slot of all) if (chosen.length < max && !chosen.includes(slot)) chosen.push(slot);
  return chosen.sort((a, b) => a.start.localeCompare(b.start));
}

/** The appointment starts and ends inside one of them. */
export const fits = (slots: Slot[], start: Date, duration: number): boolean =>
  slots.some((s) => start.getTime() >= Date.parse(s.start) && start.getTime() + duration * MINUTE <= Date.parse(s.end));

export const clashes = (busy: Slot[], start: Date, duration: number, travel = 30): boolean =>
  busy.some((b) => start.getTime() < Date.parse(b.end) + travel * MINUTE && start.getTime() + duration * MINUTE > Date.parse(b.start) - travel * MINUTE);

// ---------------------------------------------------------------- in words

const NUMBERS = ['doce', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once'];
/** "las cinco", "la una y media", "las cinco menos cuarto". */
function hourWords(at: Date, timeZone: string): string {
  const { hh, mm } = wall(at, timeZone);
  const hour = (mm === 45 ? hh + 1 : hh) % 12;
  const tail = mm === 0 ? '' : mm === 15 ? ' y cuarto' : mm === 30 ? ' y media' : mm === 45 ? ' menos cuarto' : null;
  if (tail === null) return `las ${clock(at, timeZone)}`;
  return `${hour === 1 ? 'la' : 'las'} ${NUMBERS[hour]}${tail}`;
}

/** "el jueves 24 por la tarde a partir de las cinco". No "mañana": the other side may read it tomorrow. */
export function saySlot({ start, end }: Slot, now: Date, timeZone: string): string {
  const from = new Date(start);
  const to = new Date(end);
  const w = wall(from, timeZone);
  const words = longDay(w.day, dayOf(now, timeZone)).split(' ');
  const day = `el ${w.day.slice(0, 7) === dayOf(now, timeZone).slice(0, 7) ? words.slice(0, 2).join(' ') : words.join(' ')}`;
  const afternoon = w.hh >= 15;
  const window = hours(w.weekday).find(([, close]) => (afternoon ? close > 900 : close <= 900));
  const fromOpen = window && from.getTime() <= at(w.day, window[0], timeZone);
  const toClose = window && to.getTime() >= at(w.day, window[1], timeZone);
  const part = `${day} por la ${afternoon ? 'tarde' : 'mañana'}`;
  if (fromOpen && toClose) return part;
  if (fromOpen) return `${part} hasta ${hourWords(to, timeZone)}`;
  if (toClose) return `${part} a partir de ${hourWords(from, timeZone)}`;
  return `${part} de ${hourWords(from, timeZone)} a ${hourWords(to, timeZone)}`;
}

export function saySlots(slots: Slot[], now: Date, timeZone: string): string {
  const all = slots.map((slot) => saySlot(slot, now, timeZone));
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} o ${all.at(-1)}` : (all[0] ?? '');
}

// ---------------------------------------------------------------- what he has

const WEEK = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const BUSY = /\b(?:tiene|trabaja|curra|clases?|practicas|entrena|entreno|gimnasio|gym|laboratorio|turno|reunion)\b/;

export interface Habit {
  days: number[];
  from: number;
  to: number;
}

/** "Los martes por la tarde tiene prácticas": the facts she remembers that keep him busy every week. */
export function habits(facts: string[]): Habit[] {
  return facts.flatMap((text) => {
    const words = fold(text);
    if (!BUSY.test(words) || /\b(?:no|libre|sin)\b/.test(words)) return [];
    let days = WEEK.flatMap((name, i) => (new RegExp(`\\b${name}s?\\b`).test(words) ? [i] : []));
    const range = /\bde (lunes|martes|miercoles|jueves) a (martes|miercoles|jueves|viernes|sabado)\b/.exec(words);
    if (range) days = Array.from({ length: WEEK.indexOf(range[2]!) - WEEK.indexOf(range[1]!) + 1 }, (_, i) => WEEK.indexOf(range[1]!) + i);
    if (/\bentre semana\b/.test(words)) days = [1, 2, 3, 4, 5];
    if (/\btodos los dias\b/.test(words)) days = [0, 1, 2, 3, 4, 5, 6];
    if (!days.length) return [];
    const times = /\bde (?:las )?(\d{1,2})(?:[:.](\d\d))? a (?:las )?(\d{1,2})(?:[:.](\d\d))?/.exec(words);
    const one = /\ba las? (\d{1,2})(?:[:.](\d\d))?/.exec(words);
    // "de 5 a 7" is the afternoon.
    const minutes = (h: string, m = '0') => ((Number(h) < 8 ? Number(h) + 12 : Number(h)) % 24) * 60 + Number(m);
    let from = 0;
    let to = 24 * 60;
    if (times) {
      from = minutes(times[1]!, times[2]);
      to = minutes(times[3]!, times[4]);
      if (to <= from) to += 12 * 60;
    } else if (one) {
      from = minutes(one[1]!, one[2]);
      to = from + 60;
    } else if (/\bpor la manana|\bmananas\b/.test(words)) [from, to] = [8 * 60, 14 * 60];
    else if (/\bpor la tarde|\btardes\b/.test(words)) [from, to] = [15 * 60, 21 * 60];
    else if (/\bpor la noche|\bnoches\b/.test(words)) [from, to] = [20 * 60, 24 * 60];
    return [{ days, from, to: Math.min(to, 24 * 60) }];
  });
}

/** Everything that takes his time between two instants: appointments, tasks with a clock time and weekly habits. */
export async function busyTimes(ctx: ToolContext, from: Date, to: Date): Promise<Slot[]> {
  const { timeZone } = ctx;
  const events = await ctx.calendar.between(new Date(from.getTime() - DAY), new Date(to.getTime() + DAY));
  // Birthdays and the like last all day and take no time.
  const busy: Slot[] = events.filter((event) => !event.allDay).map(({ start, end }) => ({ start, end }));
  const push = (start: number, minutes: number) => busy.push({ start: new Date(start).toISOString(), end: new Date(start + minutes * MINUTE).toISOString() });
  const known = new Set(events.map((event) => event.id));
  const days: string[] = [];
  for (let day = dayOf(from, timeZone); instant(day, 0, 0, timeZone) < to; day = addDays(day, 1)) days.push(day);
  for (const task of ctx.tasks.all()) {
    if (task.done || !task.due || task.allDay || known.has(task.id) || ctx.tasks.kind(task.listId) === 'shopping') continue;
    const due = wall(new Date(task.due), timeZone);
    if (task.repeats !== 'day' && task.repeats !== 'week') push(Date.parse(task.due), 30);
    else for (const day of days) if (task.repeats === 'day' || weekdayOf(day) === due.weekday) push(at(day, due.hh * 60 + due.mm, timeZone), 30);
  }
  for (const habit of habits(ctx.docs.read('memory', NO_MEMORY).facts.map((fact) => fact.text)))
    for (const day of days) if (habit.days.includes(weekdayOf(day))) push(at(day, habit.from, timeZone), habit.to - habit.from);
  return busy;
}

export interface Search {
  duracion?: number;
  cuando?: string;
  franja?: Part;
}

/** His free slots for a request in his words. The next two weeks unless he says otherwise. */
export async function searchSlots(ctx: ToolContext, { duracion = 45, cuando, franja }: Search): Promise<Slot[]> {
  const { now, timeZone } = ctx;
  const span = cuando ? understandSpan(cuando, { now, timeZone }) : { from: now, to: new Date(now.getTime() + 14 * DAY) };
  if (!span) throw new ToolError(`No entiendo «${cuando}» como unos días. Pregúntale qué días quiere.`);
  const slots = freeSlots({ now, timeZone, ...span, busy: await busyTimes(ctx, span.from, span.to), duration: duracion, part: franja });
  if (!slots.length) throw new ToolError('No le veo ningún hueco libre en horario comercial para esos días. Pregúntale si mira otros.');
  return slots;
}

export const searchParameters = {
  duracion: { type: 'integer', minimum: 10, maximum: 240, description: 'Minutos que dura. 45 si no se sabe' },
  cuando: { type: 'string', maxLength: 100, description: 'Sus palabras: «la semana que viene», «el jueves»' },
  franja: { type: 'string', enum: ['mañana', 'tarde'] },
} as const;

export const slotsTool: HelenTool<Search> = {
  name: 'buscar_huecos',
  description: 'Sus huecos libres de verdad en horario comercial. Para saber cuándo puede ir a algo; para pedir la cita usa pedir_cita, que ya los busca.',
  status: 'Mirando tus huecos',
  readOnly: true,
  parameters: { type: 'object', properties: searchParameters },
  async run(args, ctx) {
    const slots = await searchSlots(ctx, args);
    return { result: { huecos: saySlots(slots, ctx.now, ctx.timeZone), franjas: slots } };
  },
};
