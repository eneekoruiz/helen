/** Dates in Eneko's time zone. A "day" is a key like 2026-12-22; an instant is a Date. */
import type { Repeats } from '../lib/contract.ts';

export const DEFAULT_TIME_ZONE = 'Europe/Madrid';
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function safeTimeZone(value: unknown): string {
  if (typeof value !== 'string' || !value) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return value;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface Wall {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  /** 0 is Sunday. */
  weekday: number;
  day: string;
}

/** What the clock on his wall says at that instant. */
export function wall(at: Date | number, timeZone: string): Wall {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
    });
    formats.set(timeZone, format);
  }
  const p = Object.fromEntries(format.formatToParts(at).map((part) => [part.type, part.value])) as Record<string, string>;
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: Number(p.hour), mm: Number(p.minute),
    weekday: WEEKDAYS.indexOf(p.weekday!), day: `${p.year}-${p.month}-${p.day}`,
  };
}

export const dayOf = (at: Date | number | string, timeZone: string): string =>
  wall(typeof at === 'string' ? new Date(at) : at, timeZone).day;

/** The instant his clock shows that time. When the clocks change and the time does not exist, the next one that does. */
export function instant(day: string, hh: number, mm: number, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(y, m - 1, d, hh, mm);
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const w = wall(guess, timeZone);
    const off = target - Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm);
    if (off === 0) return new Date(guess);
    guess += off;
  }
  return new Date(guess + HOUR);
}

export const startOfDay = (day: string, timeZone: string): Date => instant(day, 0, 0, timeZone);

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Same day of the month some months later; 31 January plus one month is the last day of February. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Whole days from one day to another. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

export const weekdayOf = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Monday of that week. */
export const mondayOf = (day: string): string => addDays(day, -((weekdayOf(day) + 6) % 7));

export const step = (day: string, every: Repeats): string =>
  every === 'day' ? addDays(day, 1) : every === 'week' ? addDays(day, 7) : addMonths(day, every === 'month' ? 1 : 12);

/**
 * A date written by the model: "2026-12-23", "2026-12-23T09:00" (his local time) or a full ISO instant.
 * Null when it is not a real date, 30 February included.
 */
export function parseWhen(text: string, timeZone: string): { at: Date; allDay: boolean } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(text.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm, offset] = match;
  const day = `${y}-${m}-${d}`;
  const real = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== day) return null;
  if (hh === undefined) return { at: startOfDay(day, timeZone), allDay: true };
  if (Number(hh) > 23 || Number(mm) > 59) return null;
  if (offset) return { at: new Date(text.trim().replace(' ', 'T')), allDay: false };
  return { at: instant(day, Number(hh), Number(mm), timeZone), allDay: false };
}

// ---------------------------------------------------------------- in words

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const clock = (at: Date | number, timeZone: string): string => {
  const { hh, mm } = wall(at, timeZone);
  return `${hh}:${String(mm).padStart(2, '0')}`;
};

/** "jueves 24 de diciembre", with the year when it is not this one. */
export function longDay(day: string, today: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return `${DAYS[weekdayOf(day)]} ${d} de ${MONTHS[m - 1]}${today.startsWith(String(y)) ? '' : ` de ${y}`}`;
}

/** "hoy", "mañana", "el viernes", "el 3 de marzo", "el 22 de diciembre de 2027". */
export function sayDay(day: string, today: string): string {
  const days = daysBetween(today, day);
  const near: Record<number, string> = { [-1]: 'ayer', 0: 'hoy', 1: 'mañana', 2: 'pasado mañana' };
  if (near[days]) return near[days];
  if (days > 2 && days < 7) return `el ${DAYS[weekdayOf(day)]}`;
  return `el ${longDay(day, today).split(' ').slice(1).join(' ')}`;
}

export function sayWhen(at: string | Date, allDay: boolean | undefined, now: Date, timeZone: string): string {
  const date = new Date(at);
  const w = wall(date, timeZone);
  const day = sayDay(w.day, dayOf(now, timeZone));
  if (allDay) return day;
  return `${day} a la${w.hh === 1 ? '' : 's'} ${clock(date, timeZone)}`;
}

/**
 * The calendar the model reads instead of doing sums: the next two weeks day by day, and the jumps people name.
 */
export function anchors(now: Date, timeZone: string): string {
  const today = dayOf(now, timeZone);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i + 1));
  const jumps: Array<[string, string]> = [
    ['en 3 semanas', addDays(today, 21)],
    ['en un mes', addMonths(today, 1)],
    ['fin de mes', addDays(addMonths(`${today.slice(0, 7)}-01`, 1), -1)],
    ['primero del mes que viene', addMonths(`${today.slice(0, 7)}-01`, 1)],
    ['en 3 meses', addMonths(today, 3)],
    ['en 6 meses', addMonths(today, 6)],
    ['en un año', addMonths(today, 12)],
  ];
  const short = (day: string) => `${DAYS[weekdayOf(day)]!.slice(0, 3)} ${day}`;
  return `${days.map((day, i) => `${i === 0 ? 'mañana ' : i === 1 ? 'pasado ' : ''}${short(day)}`).join(', ')}. ${jumps.map(([name, day]) => `${name}: ${short(day)}`).join(', ')}.`;
}
