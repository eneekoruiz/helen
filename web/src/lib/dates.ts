/** Dates the way Eneko says them. Everything in the local time zone of the device. */

const LOCALE = 'es-ES';
const clockFormat = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const weekdayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'long' });
const dayMonthFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const dayMonthYearFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
const headingFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric' });
const longDayFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long' });
const monthShortFormat = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
const monthFormat = new Intl.DateTimeFormat(LOCALE, { month: 'long' });
const headingMonthFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Calendar days from today: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFrom(iso: string, now: Date): number {
  const date = new Date(iso);
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((day - today) / 86_400_000);
}

export const clock = (iso: string) => clockFormat.format(new Date(iso));

/** "hoy", "mañana", "jueves", "3 ene", "3 ene 2028". */
export function dayName(iso: string, now: Date): string {
  const days = daysFrom(iso, now);
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  if (days === -1) return 'ayer';
  const date = new Date(iso);
  if (days > 1 && days < 7) return weekdayFormat.format(date);
  return (date.getFullYear() === now.getFullYear() || (days > 0 && days < 90) ? dayMonthFormat : dayMonthYearFormat).format(date);
}

/** "hoy 17:00", "mañana", "jueves 9:30". */
export function when(iso: string, allDay: boolean | undefined, now: Date): string {
  return allDay ? dayName(iso, now) : `${dayName(iso, now)} ${clock(iso)}`;
}

/** What <input type="datetime-local"> holds: that instant, as the clock of here says it. */
export function localValue(at: string | Date): string {
  const date = new Date(at);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Heading of a group of days: "Hoy", "Mañana", "Ayer", "Jueves 24", "Lunes 12 de enero". */
export function dayHeading(iso: string, now: Date): string {
  const days = daysFrom(iso, now);
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  if (days === -1) return 'Ayer';
  const date = new Date(iso);
  return capital((date.getMonth() === now.getMonth() && days > 0 ? headingFormat : headingMonthFormat).format(date));
}

/** "ahora", "hace 5 min", "hace 3 h", "ayer", "hace 4 días", "3 nov". */
export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const days = -daysFrom(iso, now);
  if (days < 1 || minutes < 360) return `hace ${Math.floor(minutes / 60)} h`;
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  return dayName(iso, now);
}

/** "desde hoy", "desde hace 4 días", "desde el 3 nov". */
export function since(iso: string, now: Date): string {
  const days = -daysFrom(iso, now);
  return days < 1 ? 'desde hoy' : days === 1 ? 'desde ayer' : days < 21 ? `desde hace ${days} días` : `desde el ${dayName(iso, now)}`;
}

/** "3 de noviembre" and "nov". */
export const dayMonth = (iso: string) => longDayFormat.format(new Date(iso));
/** A calendar day ("2026-12-29") the way it is said: "29 de diciembre". */
export const spoken = (day: string) => dayMonth(`${day}T12:00:00`);
export const monthShort = (iso: string) => monthShortFormat.format(new Date(iso)).slice(0, 3);
/** Months since year zero, to compare them and count them. `% 12` is the month of the year. */
export const monthOf = (at: string | Date): number => new Date(at).getFullYear() * 12 + new Date(at).getMonth();
export const monthName = (month: number) => capital(monthFormat.format(new Date(2026, month, 15)));

/** The day on his calendar, as date fields write it: "2026-12-23". Today without a date. */
export function dayKey(at: string | Date = new Date()): string {
  const date = new Date(at);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Local midnight of a day, as the ISO instant the server expects. */
export function dayAt(now: Date, plusDays: number, hours = 0): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + plusDays, hours).toISOString();
}
