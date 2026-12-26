/**
 * His notebooks: how each thing is said, and everything that comes from adding up what he notes.
 * The server knows his time zone and the browser is in it, so here a day is already a key like 2026-12-23.
 */
import { addDays, addMonths, daysBetween, longDay, mondayOf, sayDay } from '../server/time.ts';
import type { LogBook, LogEntry, LogField, LogGoal } from './contract.ts';
import { listed } from './money.ts';
import type { Cell, Sheet } from './xlsx.ts';

export type Per = LogGoal['per'];
type Value = LogEntry['values'][string];
/** What a notebook is, without what there is in it. */
export type Shape = Pick<LogBook, 'name' | 'fields' | 'goal'>;
export type Dated = LogEntry & { day: string };

export interface Clock {
  today: string;
  day(at: string): string;
  time(at: string): string;
}
/** Some days in a row. The last one is not included. */
export interface Stretch {
  from: string;
  to: string;
}

// ---------------------------------------------------------------- saying it

const SPACE = '\u00a0';
/** "litros" inside a sentence; "TFG" stays. */
export const lower = (name: string): string => (/^\p{Lu}(?!\p{Lu})/u.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);
/** "páginas", "flexiones" and "goles" when there is only one. */
const single = (name: string): string => name.replace(/iones$/, 'ión').replace(/(?<=[aeiou][dlnr])es$/, '').replace(/(?<=[aeiouáéíóú])s$/, '');
export const times = (count: number): string => (count === 1 ? 'una vez' : `${count} veces`);

/** "1 h 30 min", "45 min", "2 h". */
export function duration(minutes: number): string {
  const all = Math.round(minutes);
  const [h, m] = [Math.floor(all / 60), all % 60];
  return [h ? `${h}${SPACE}h` : '', m || !h ? `${m}${SPACE}min` : ''].filter(Boolean).join(SPACE);
}

export const isNumber = ({ type }: LogField): boolean => type === 'numero' || type === 'euros' || type === 'minutos';
/** Whether adding the column up means something. */
export const adds = (field: LogField): boolean => isNumber(field) && field.sum !== false;

/** "38 l", "61,20 €", "1 h 30 min", "8,5". */
export function amount({ type, unit, sum }: LogField, value: number): string {
  if (type === 'minutos') return duration(value);
  // A litre costs 1,459 €: a price that is not added up keeps its third decimal.
  if (type === 'euros') return value.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: sum === false ? 3 : 2 });
  return `${value.toLocaleString('es-ES', { maximumFractionDigits: 2 })}${unit ? SPACE + unit : ''}`;
}

/** The same, with the name of the column when the amount alone does not say what it is: "32 páginas", "nota 8,5". */
export function told(field: LogField, value: Value, fields: LogField[]): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return `${lower(field.name)}: ${value ? 'sí' : 'no'}`;
  const text = amount(field, value);
  const bare = field.type === 'numero' && !field.unit;
  if (bare && adds(field)) return `${text} ${value === 1 ? single(lower(field.name)) : lower(field.name)}`;
  return bare || fields.some((other) => other.key !== field.key && other.type === field.type && other.unit === field.unit) ? `${lower(field.name)} ${text}` : text;
}

/** "Redes, 1 h 30 min". '' when it only says that it happened. */
export const tellEntry = ({ fields }: Shape, { values, note }: Pick<LogEntry, 'values' | 'note'>): string =>
  [...fields.filter(({ key }) => values[key] !== undefined).map((field) => told(field, values[field.key]!, fields)), note].filter(Boolean).join(', ');

// ---------------------------------------------------------------- understanding it

/** In Spanish the comma marks the decimals and a dot before three digits only groups them, unless it is the price of a litre. */
function numberIn(text: string, grouped: boolean): number | null {
  const found = /(-|\bmenos )?(\d[\d.,]*)(?: ?(?:€|euros?))?(?: con (\d{1,2})\b)?/i.exec(text.replace(/(\d) (?=\d{3}(?!\d))/g, '$1'));
  if (!found) return null;
  const digits = found[2]!.replace(/[.,]+$/, '');
  const at = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  const whole = at < 0 || (grouped && /^[1-9]\d{0,2}(?:\.\d{3})+$/.test(digits));
  const value = Number(found[3] ? `${digits.replace(/[.,]/g, '')}.${found[3]}` : whole ? digits.replace(/\./g, '') : `${digits.slice(0, at).replace(/[.,]/g, '')}.${digits.slice(at + 1)}`);
  return Number.isFinite(value) ? (found[1] ? -value : value) : null;
}

/** "1 h 30", "1:30", "2,5 horas", "45 min". A number alone is minutes, unless the column is called hours. */
function minutesIn(text: string, hours: boolean): number | null {
  const words = text.replace(/(\d),(?=\d)/g, '$1.');
  const clock = /(\d{1,3}):([0-5]\d)\b/.exec(words);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const h = /(\d+(?:\.\d+)?) ?h(?:oras?|oritas?)?(?![a-z])/i.exec(words);
  const rest = h ? words.slice(h.index + h[0].length) : words;
  const m = /(\d+(?:\.\d+)?) ?(m(?:in[a-z]*)?(?![a-z]))?/i.exec(rest);
  if (h) return Math.round(Number(h[1]) * 60 + (/\by media\b/i.test(rest) ? 30 : /\by cuarto\b/i.test(rest) ? 15 : Number(m?.[1] ?? 0)));
  return m && Math.round(Number(m[1]) * (hours && !m[2] ? 60 : 1));
}

/** What he says or writes for a column, the way it is kept. Null when it does not fit there. */
export function valueOf(field: Pick<LogField, 'name' | 'type' | 'sum'>, said: Value): Value | null {
  const text = String(said).trim();
  if (field.type === 'texto') return text.slice(0, 120) || null;
  if (field.type === 'si_no') return typeof said === 'boolean' ? said : /^(?:s[ií]|true|1|hecho|vale|claro)(?!\p{L})/iu.test(text) ? true : /^(?:no|false|0|nada)(?!\p{L})/iu.test(text) ? false : null;
  const hours = /\bhoras?\b/i.test(field.name);
  // Nobody says one and a half minutes: that is an hour and a half.
  if (typeof said === 'number') return field.type === 'minutos' ? Math.round(said * (hours || (said % 1 && said < 24) ? 60 : 1)) : said;
  return field.type === 'minutos' ? minutesIn(text, hours) : numberIn(text, !(field.type === 'euros' && field.sum === false));
}

// ---------------------------------------------------------------- days, weeks and months

export const inOrder = ({ entries }: Pick<LogBook, 'entries'>, { day }: Clock): Dated[] => entries.map((entry) => ({ ...entry, day: day(entry.at) })).sort((a, b) => a.at.localeCompare(b.at));
export const within = (entries: Dated[], { from, to }: Stretch): Dated[] => entries.filter(({ day }) => day >= from && day < to);

/** The day, week or month a day belongs to. */
export function around(per: Per, day: string): Stretch {
  const from = per === 'day' ? day : per === 'week' ? mondayOf(day) : `${day.slice(0, 7)}-01`;
  return { from, to: per === 'month' ? addMonths(from, 1) : addDays(from, per === 'week' ? 7 : 1) };
}

/** The one just before, as long as this one. Months are counted as months. */
export function previous({ from, to }: Stretch): Stretch {
  const month = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  const months = from.endsWith('-01') && to.endsWith('-01') ? month(to) - month(from) : 0;
  return { from: months ? addMonths(from, -months) : addDays(from, -daysBetween(from, to)), to: from };
}

/** What there is in each one up to `today`, the empty ones too. */
export function periods(entries: Dated[], per: Per, today: string, max = Infinity): Array<Stretch & { entries: Dated[] }> {
  const out: Array<Stretch & { entries: Dated[] }> = [];
  for (let stretch = around(per, today); entries[0] && stretch.to > entries[0].day && out.length < max; stretch = previous(stretch)) out.unshift({ ...stretch, entries: within(entries, stretch) });
  return out;
}

/** Days from one time to the next, on average. Null until there are three. */
function gap(entries: Dated[]): number | null {
  const days = new Set(entries.map(({ day }) => day)).size;
  return days < 3 ? null : daysBetween(entries[0]!.day, entries.at(-1)!.day) / (days - 1);
}
/** "casi todos los días", "más o menos cada 12 días". '' when it is too soon to know. */
export function often(entries: Dated[]): string {
  const days = gap(entries);
  return days === null ? '' : days < 1.5 ? 'casi todos los días' : `más o menos cada ${Math.round(days)} días`;
}
/** How often it makes sense to look at it: the one of his goal, or weeks for what happens every few days. */
export const rhythm = ({ goal }: Shape, entries: Dated[]): Per => goal?.per ?? ((gap(entries) ?? 0) <= 7 ? 'week' : 'month');

// ---------------------------------------------------------------- adding up

function group(entries: Dated[], by: (entry: Dated) => string): Map<string, Dated[]> {
  const all = new Map<string, Dated[]>();
  for (const entry of entries) {
    const key = by(entry);
    const some = all.get(key);
    if (some) some.push(entry);
    else all.set(key, [entry]);
  }
  return all;
}

/** Without the tail that computers leave when they add decimals. */
const tidy = (value: number): number => Math.round(value * 1000) / 1000;

export interface Point {
  value: number;
  day: string;
}
export interface Measure {
  count: number;
  sum: number;
  mean: number;
  min: Point;
  max: Point;
  first: Point;
  last: Point;
  /** The one before the last. */
  before?: Point;
}

/** What a column comes to in some of the entries, the oldest first. Null when none of them has it. */
export function measure({ key }: LogField, entries: Dated[]): Measure | null {
  const seen = entries.flatMap(({ values, day }): Point[] => (typeof values[key] === 'number' ? [{ value: values[key], day }] : []));
  if (!seen.length) return null;
  const sum = tidy(seen.reduce((total, { value }) => total + value, 0));
  const [min, max] = [seen.reduce((a, b) => (b.value < a.value ? b : a)), seen.reduce((a, b) => (b.value > a.value ? b : a))];
  return { count: seen.length, sum, mean: tidy(sum / seen.length), min, max, first: seen[0]!, last: seen.at(-1)!, before: seen.at(-2) };
}

/** The column that matters most: the one of his goal, or the first that is added up. Without any, what counts is how many times. */
export const mainField = ({ fields, goal }: Shape): LogField | undefined => (goal ? fields.find(({ key }) => key === goal.field) : fields.find(adds));

/** "74 l y 118,40 € en 2 veces", "3 veces". */
export function comesTo({ fields }: Shape, entries: Dated[]): string {
  const sums = fields.filter(adds).flatMap((field) => {
    const all = measure(field, entries);
    return all ? [told(field, all.sum, fields)] : [];
  });
  return sums.length ? `${listed(sums.slice(0, 3))} en ${times(entries.length)}` : times(entries.length);
}

export interface Share {
  name: string;
  value: number;
  times: number;
}

/** What each value of a text column comes to, the largest first: the hours of each subject. */
export function shares(book: Shape, { key }: LogField, entries: Dated[]): Share[] {
  const main = mainField(book);
  const groups = group(entries.filter(({ values }) => values[key] !== undefined), ({ values }) => String(values[key]));
  return [...groups].map(([name, some]) => ({ name, value: main ? (measure(main, some)?.sum ?? 0) : some.length, times: some.length })).sort((a, b) => b.value - a.value || b.times - a.times);
}

/** The text columns worth splitting by: those that say the same again, like a subject and not like a comment. */
export const groupings = ({ fields }: Shape, entries: Dated[]): LogField[] =>
  fields.filter(({ key, type }) => {
    const all = entries.flatMap(({ values }) => (type === 'texto' && values[key] !== undefined ? [values[key]] : []));
    const kinds = new Set(all).size;
    return kinds > 1 && kinds < all.length;
  });

// ---------------------------------------------------------------- his goal

const reached = ({ amount: wanted, way }: LogGoal, value: number): boolean => (way === 'al_menos' ? value >= wanted : value <= wanted);
/** What counts for his goal in some of the entries. */
export function towards(book: Shape, entries: Dated[]): number {
  const field = mainField(book);
  return field ? (measure(field, entries)?.sum ?? 0) : entries.length;
}
/** An amount of what his goal is about: "7 h 30 min", or "3" times. */
export function inGoal(book: Shape, value: number): string {
  const field = mainField(book);
  return field ? told(field, value, []) : String(value);
}

const EACH: Record<Per, string> = { day: 'al día', week: 'a la semana', month: 'al mes' };
/** "Al menos 10 h a la semana", "Como mucho 3 veces al día". */
export const goalName = (book: Shape, goal: LogGoal): string => `${goal.way === 'al_menos' ? 'Al menos' : 'Como mucho'} ${goal.field ? inGoal(book, goal.amount) : times(goal.amount)} ${EACH[goal.per]}`;

const ROW: Record<Per, string> = { day: 'días seguidos', week: 'semanas seguidas', month: 'meses seguidos' };
/** "5 días seguidos", "2 semanas seguidas". '' when it is not worth saying. */
export function inARow(book: Shape, entries: Dated[], today: string, paused = false): string {
  // In viaje/exámenes/enfermo/día malo the streak pauses instead of breaking (point 77).
  if (paused) return 'en pausa por tu modo';
  const count = streak(book, entries, today);
  return count > (book.goal ? 1 : 2) ? `${count} ${ROW[book.goal?.per ?? 'day']}` : '';
}

/** How many days, weeks or months in a row he has kept to his goal or, without one, how many days in a row there is something. This one counts as soon as it is done. */
function streak(book: Shape, entries: Dated[], today: string): number {
  const { goal } = book;
  const per = goal?.per ?? 'day';
  const groups = group(entries, ({ day }) => around(per, day).from);
  const good = (from: string): boolean => (goal ? reached(goal, towards(book, groups.get(from) ?? [])) : groups.has(from));
  const now = around(per, today);
  // A limit is not kept until the day is over, but it can already be broken.
  if (goal?.way === 'como_mucho' && !good(now.from)) return 0;
  let count = goal?.way !== 'como_mucho' && good(now.from) ? 1 : 0;
  for (let stretch = previous(now); entries[0] && stretch.to > entries[0].day && good(stretch.from); stretch = previous(stretch)) count += 1;
  return count;
}

// ---------------------------------------------------------------- how it is going, in words

export const NOW: Record<Per, string> = { day: 'Hoy', week: 'Esta semana', month: 'Este mes' };
export const BEFORE: Record<Per, string> = { day: 'Ayer', week: 'La semana pasada', month: 'El mes pasado' };

/** "Esta semana", "Del 7 al 13 de diciembre", "Noviembre". */
export function periodName(per: Per, { from, to }: Stretch, today: string): string {
  const now = around(per, today);
  if (from === now.from) return NOW[per];
  if (from === previous(now).from) return BEFORE[per];
  const [first, last] = [from, addDays(to, -1)].map((day) => longDay(day, today).split(' ').slice(1)) as [string[], string[]];
  if (per === 'day') return `El ${first.join(' ')}`;
  if (per === 'month') return `${first[2]!.charAt(0).toUpperCase()}${first.slice(2).join(' ').slice(1)}`;
  return `Del ${first[2] === last[2] ? first[0] : first.slice(0, 3).join(' ')} al ${last.join(' ')}`;
}

/** "Esta semana llevas 7 h 30 min de 10 h." */
export function goalLine(book: Shape & { goal: LogGoal }, entries: Dated[], today: string): string {
  const { goal } = book;
  const value = towards(book, within(entries, around(goal.per, today)));
  const [so, wanted] = [inGoal(book, value), inGoal(book, goal.amount)];
  if (goal.way === 'al_menos') return `${NOW[goal.per]} llevas ${so} de ${wanted}${value >= goal.amount ? ': meta cumplida' : ''}.`;
  return `${NOW[goal.per]} llevas ${so}${value > goal.amount ? ` y querías ${wanted}` : ` de ${wanted}`} como mucho.`;
}

/** "En noviembre fueron 108 l y 171,20 € en 3 veces. Kilómetros: de 43.890 km a 44.570 km." */
export function review(book: Shape, entries: Dated[], label: string, now: boolean): string {
  if (!entries.length) return `${label} no hay nada apuntado.`;
  const levels = book.fields.filter((field) => isNumber(field) && !adds(field)).flatMap((field) => {
    const all = measure(field, entries);
    if (!all) return [];
    return [`${field.name}: ${all.count > 1 && all.first.value !== all.last.value ? `de ${amount(field, all.first.value)} a ` : ''}${amount(field, all.last.value)}.`];
  });
  // How many times he took his temperature is not what he wants to know.
  if (levels.length && !book.fields.some(adds)) return `${label}, ${lower(levels.join(' '))}`;
  const total = comesTo(book, entries);
  return [`${label} ${now ? 'llevas' : total === 'una vez' ? 'fue' : 'fueron'} ${total}.`, ...levels.slice(0, 2)].join(' ');
}

/** "Kilómetros: 45.210 km, 640 km más que el 2 de diciembre." */
function level(field: LogField, entries: Dated[], today: string): string[] {
  const all = measure(field, entries);
  if (!all) return [];
  const change = all.before ? tidy(all.last.value - all.before.value) : 0;
  const than = all.before && (all.before.day === all.last.day ? 'antes' : sayDay(all.before.day, today));
  return [`${field.name}: ${amount(field, all.last.value)}${change ? `, ${amount(field, Math.abs(change))} ${change > 0 ? 'más' : 'menos'} que ${than}` : ''}.`];
}

/** How a notebook is going, in sentences: the first one says what matters. */
export function summary(book: Shape, entries: Dated[], today: string, paused = false): string[] {
  const last = entries.at(-1);
  if (!last) return ['Todavía no hay nada apuntado.'];
  const per = book.goal?.per ?? 'month';
  const [here, there] = [within(entries, around(per, today)), within(entries, previous(around(per, today)))];
  const levels = book.fields.filter((field) => isNumber(field) && !adds(field)).flatMap((field) => level(field, entries, today));
  const counts = book.goal || book.fields.some(adds) || !levels.length;
  const main = book.goal ? goalLine({ ...book, goal: book.goal }, entries, today) : here.length ? `${NOW[per]} llevas ${comesTo(book, here)}.` : `${NOW[per]} no hay nada apuntado.`;
  const [row, every] = [inARow(book, entries, today, paused), often(entries)];
  return [
    ...(counts ? [main] : levels.slice(0, 1)),
    ...(counts && there.length ? [`${BEFORE[per]} ${comesTo(book, there) === 'una vez' ? 'fue' : 'fueron'} ${comesTo(book, there)}.`] : []),
    ...(counts ? levels : levels.slice(1)).slice(0, 3),
    ...(row ? [paused ? 'Racha y meta en pausa por tu modo: no se rompe nada.' : `Llevas ${row}${book.goal ? ' cumpliéndolo' : ''}.`] : []),
    `La última vez, ${sayDay(last.day, today)}${every ? `; ${every}` : ''}.`,
  ];
}

// ---------------------------------------------------------------- Excel

/** The notebook for Excel: what he has noted, and what each month and each week comes to. */
export function toSheets(book: LogBook, clock: Clock): Sheet[] {
  const entries = inOrder(book, clock);
  const cell = ({ type }: LogField, value: Value | undefined): Cell =>
    typeof value === 'number' && type === 'euros' ? { value, as: 'euros' } : typeof value === 'number' && type === 'minutos' ? { value: value / 1440, as: 'time' } : typeof value === 'boolean' ? (value ? 'Sí' : 'No') : value;
  const title = ({ name, unit }: LogField) => (unit ? `${name} (${unit})` : name);
  const notes = entries.some(({ note }) => note);
  /** What a period says of each column, with the title of each thing. */
  const columns = book.fields.flatMap((field): Array<[string, (some: Dated[]) => Cell]> => {
    if (field.type === 'si_no') return [[`${field.name}: sí`, (some) => some.filter(({ values }) => values[field.key] === true).length]];
    if (!isNumber(field)) return [];
    if (adds(field)) return [[title(field), (some) => cell(field, measure(field, some)?.sum)]];
    return [[`${title(field)}, media`, (some) => cell(field, measure(field, some)?.mean)], [`${title(field)}, última`, (some) => cell(field, measure(field, some)?.last.value)]];
  });
  const rows = (per: Per, name: string): Cell[][] =>
    periods(entries, per, entries.at(-1)?.day ?? clock.today)
      .filter((period) => period.entries.length)
      .map((period) => [name, { value: period.from, as: 'date' }, period.entries.length, ...columns.map(([, of]) => of(period.entries))]);
  return [
    { name: 'Apuntes', head: ['Fecha', 'Hora', ...book.fields.map(title), ...(notes ? ['Nota'] : [])], rows: entries.map((entry) => [{ value: entry.day, as: 'date' }, entry.allDay ? null : clock.time(entry.at), ...book.fields.map((field) => cell(field, entry.values[field.key])), ...(notes ? [entry.note] : [])]) },
    { name: 'Resumen', head: ['Cada', 'Desde', 'Veces', ...columns.map(([name]) => name)], rows: [...rows('month', 'Mes'), ...rows('week', 'Semana')] },
  ];
}
