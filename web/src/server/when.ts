/**
 * Dates as he says them, turned into instants by code: the model only passes his words on.
 * "luego", "mañana por la tarde", "el jueves a las 5 y media", "en 3 semanas", "dentro de un año", "el 3 de marzo".
 */
import type { Repeats } from '../lib/contract.ts';
import { addDays, addMonths, DAY, dayOf, HOUR, instant, MINUTE, mondayOf, parseWhen, startOfDay, wall, weekdayOf } from './time.ts';

export interface When {
  at: Date;
  allDay: boolean;
  /** He named a day. "a las 10" alone does not. */
  hasDay: boolean;
}

export interface Around {
  now: Date;
  /** When he said it, if it was not now: his words count from there. */
  saidAt?: Date;
  timeZone: string;
  /** What is being moved: "a las 10" keeps its day, "una hora antes" counts from it. */
  from?: Date;
  /** About something that has already happened: "el lunes" is last Monday. */
  past?: boolean;
  /** What it is about, when it says which half of the day it is: a dinner "a las nueve" is not in the morning. */
  about?: string;
}

export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const UNITS =
  'cero un dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiun veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve'.split(
    ' ',
  );
const TENS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const unit = (word: string): number => UNITS.indexOf(word.replace(/un[oa]$/, 'un'));
const NUMBER = `(?:${UNITS.slice(1).join('|')}|una|uno|veintiuna|veintiuno)`;
const HUNDREDS: Record<string, number> = { cien: 1, doscient: 2, trescient: 3, cuatrocient: 4, quinient: 5, seiscient: 6, setecient: 7, ochocient: 8, novecient: 9 };

/** Numbers in words become digits, and halves become whole smaller units. */
export function digits(text: string): string {
  return text
    .replace(new RegExp(`\\b(${Object.keys(TENS).join('|')})(?: y (${NUMBER}))?\\b`, 'g'), (_, ten: string, rest?: string) => String(TENS[ten]! + (rest ? unit(rest) : 0)))
    .replace(new RegExp(`\\b${NUMBER}\\b`, 'g'), (word) => String(unit(word)))
    .replace(new RegExp(`\\b(${Object.keys(HUNDREDS).join('|')})(?:t?[oa]s?)?(?: (\\d{1,2}))?\\b`, 'g'), (_, name: string, rest = '0') => String(HUNDREDS[name]! * 100 + Number(rest)))
    .replace(/\b(?:(\d{1,3}) )?mil(?: (\d{1,3}))?\b/g, (_, many = '1', rest = '0') => String(Number(many) * 1000 + Number(rest)))
    .replace(/\bprimero de\b/g, '1 de')
    .replace(/\b1 par de\b/g, '2')
    .replace(/\b(?:(\d+) )?horas? y (media|cuarto|\d+)(?: minutos?)?\b/g, (_, h = '1', m: string) => `${Number(h) * 60 + (m === 'media' ? 30 : m === 'cuarto' ? 15 : Number(m))} minutos`)
    .replace(/\b(?:1 )?media hora\b/g, '30 minutos')
    .replace(/\b(?:(\d) )?cuartos? de hora\b/g, (_, n = '1') => `${Number(n) * 15} minutos`)
    .replace(/\b(?:1 )?medio ano\b/g, '6 meses')
    .replace(/\b(?:(\d+) )?anos? y medio\b/g, (_, n = '1') => `${Number(n) * 12 + 6} meses`)
    .replace(/\b(?:1 )?mes y medio\b/g, '45 dias');
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTH = `(${MONTHS.join('|')}|setiembre)`;
const monthOf = (word: string): number => (word === 'setiembre' ? 9 : MONTHS.indexOf(word) + 1);
const HOLIDAYS: Array<[RegExp, number, number]> = [
  [/\bnochebuena\b/, 12, 24],
  [/\bnavidad(?:es)?\b/, 12, 25],
  [/\bnochevieja\b|\bfin de ano\b/, 12, 31],
  [/\bano nuevo\b/, 1, 1],
  [/\breyes\b/, 1, 6],
  // A season begins when it begins: "para el verano" is before it gets here.
  [/\bprimavera\b(?: que viene)?/, 3, 20],
  [/\bveranos?\b(?: que viene)?/, 6, 21],
  [/\botono\b(?: que viene)?/, 9, 22],
  [/\binvierno\b(?: que viene)?/, 12, 21],
];
/** Things that say by themselves in which half of the day they are. */
const EVENING = /\bcen(?:a|as|ar|amos)\b|\bcopas\b|\bfiesta\b|\bconcierto\b|\bcine\b|\bteatro\b|\bmonologo\b|\bdiscoteca\b/;
const AFTERNOON = /\bcomida\b|\bcomer\b|\bsiesta\b|\bmeriend\w+|\bmerendar\b|\bcafe\b/;

/** Easter Sunday of that year (Meeus). */
function easter(year: number): string {
  const [a, b, c] = [year % 19, Math.floor(year / 100), year % 100];
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}
/** Moments with a name: usual hour, and the last one that still counts as that moment. */
const MOMENTS: Array<[RegExp, number, number]> = [
  [/\b(?:a )?primera hora\b|\btemprano\b|\b(?:al|cuando me) levant\w+\b|\bantes de desayunar\b/, 8, 10],
  [/\bantes de comer\b/, 13.5, 14],
  [/\b(?:a|al) mediodia\b|\ba la hora de comer\b/, 14, 15],
  [/\bdespues de comer\b|\bde sobremesa\b/, 16, 17.5],
  [/\ba ultima hora(?: de la tarde)?\b|\bantes de cenar\b/, 20, 21],
  [/\ba la hora de cenar\b/, 21, 22],
  [/\bdespues de cenar\b/, 22, 23],
  [/\bantes de (?:dormir|acostarme|irme a la cama)\b/, 23, 23.75],
];
const PARTS: Record<string, [number, number]> = { manana: [9, 13], tarde: [17, 20.5], noche: [21, 23.5], madrugada: [6, 7] };

const REPEATS: Array<[RegExp, Repeats]> = [
  [/\b(?:cada|todos los) dias?\b(?! \d)|\ba diario\b|\bdiari(?:o|a|amente)\b|\btodas las (?:mananas|tardes|noches)\b|\bcada (?:manana|tarde|noche)\b/, 'day'],
  [new RegExp(`\\b(?:cada|todas las) semanas?\\b|\\bsemanal(?:es|mente)?\\b|\\b(?:cada|todos los|los) (?:${WEEKDAYS.join('|')})s?\\b`), 'week'],
  [/\b(?:cada|todos los) mes(?:es)?\b|\bmensual(?:es|mente)?\b|\bde cada mes\b|\b(?:cada|todos los) dias? \d+\b/, 'month'],
  [/\b(?:cada|todos los) anos?\b|\banual(?:es|mente)?\b|\bde cada ano\b/, 'year'],
];
const SHORT = ['ene|jan', 'feb', 'mar', 'abr|apr', 'may', 'jun', 'jul', 'ago|aug', 'sep|set', 'oct', 'nov', 'dic|dec'];
/** That day is written there, in any of the usual ways. `from`: the day it was written, for "mañana", "el viernes" and "en 7 días". */
export function mentionsDay(text: string, day: string, from: string): boolean {
  const words = fold(text);
  const [, m, d] = day.split('-').map(Number) as [number, number, number];
  const away = Math.round((Date.parse(day) - Date.parse(from)) / DAY);
  const month = `(?:${SHORT[m - 1]})[a-z]*`;
  return [
    day,
    `(?<![\\d/.-])0*${d} *[/.-] *0*${m}(?!\\d)`,
    `(?<!\\d)0*${d}(?:st|nd|rd|th|)(?: de| of|) ${month}`,
    `\\b${month}\\.? 0*${d}(?!\\d)`,
    ...(Math.abs(away) < 28 ? [`\\b(?:el|al|dia) 0*${d}(?! *[/.-]? *\\d)(?! de [a-z])`] : []),
    ...(away >= 0 && away <= 7 ? [`\\b${WEEKDAYS[weekdayOf(day)]}\\b`] : []),
    ...(away >= 0 ? [`\\b(?:en|in) ${away} (?:dias?|days?)\\b`] : []),
    ...(away === 0 ? ['\\bhoy\\b|\\btoday\\b'] : away === 1 ? ['(?<!pasado |la )\\bmanana\\b|\\btomorrow\\b'] : away === 2 ? ['\\bpasado manana\\b'] : []),
  ].some((way) => new RegExp(way).test(words));
}

/** Something Recordatorios cannot repeat: it only knows day, week, month and year. */
const ODD_REPEAT = /\bde lunes a (?:jueves|viernes|sabado)\b|\bentre semana\b|\blaborables\b|\bcada (?:[2-9]|\d\d+) (?:dias|semanas|meses|anos)\b/;

/** How often, when his words say so. 'odd' is a rhythm the app does not have. */
export function repeatsIn(text: string): Repeats | 'odd' | null {
  const words = digits(fold(text));
  if (ODD_REPEAT.test(words)) return 'odd';
  return REPEATS.find(([pattern]) => pattern.test(words))?.[1] ?? null;
}

const FILLER =
  /\b(?:en punto|mas o menos|y pico|a partir|el|la|los|las|lo|a|al|de|del|en|por|para|y|o|que|sobre|hacia|eso|dia|dias|este|esta|hora|horas|h|como|antes|desde|bueno|pues|asi|mejor|proxim[oa]|siguiente|cada|todos|todas|semanas?|meses|mes|anos?|mananas?|tardes?|noches?|diari[oa]|diario|semanal|mensual|anual|mismo|misma|justo|vez)\b/g;

/** "Una semana antes del 15 de marzo", "la víspera de Reyes", "dos días después del viernes": counted from that other date. */
function fromAnother(words: string, around: Around): When | null {
  const [, amount, name = 'dia', side, other] = /^ (?:(\d+) (dia|semana|mes|ano|hora|minuto)(?:s|es)?|el dia|la noche) (antes|despues) (?:de(?:l| la| los| las| el)?|a|al) (.+) $/.exec(words) ?? [];
  const eve = /^ (?:la )?vispera (?:de(?:l| la| los| las)?) (.+) $/.exec(words)?.[1];
  const target = other ?? eve;
  const base = target && understandWhen(target, { ...around, from: undefined });
  if (!base) return null;
  const count = Number(amount ?? 1) * (side === 'despues' ? 1 : -1);
  if (name === 'hora' || name === 'minuto') return base.allDay ? null : { at: new Date(base.at.getTime() + count * (name === 'hora' ? HOUR : MINUTE)), allDay: false, hasDay: true };
  const day = dayOf(base.at, around.timeZone);
  const moved = name === 'mes' || name === 'ano' ? addMonths(day, name === 'ano' ? count * 12 : count) : addDays(day, name === 'semana' ? count * 7 : count);
  const { hh, mm } = wall(base.at, around.timeZone);
  return { at: base.allDay ? startOfDay(moved, around.timeZone) : instant(moved, hh, mm, around.timeZone), allDay: base.allDay, hasDay: true };
}

/** Null when some of the words are not a date: better to ask than to guess. */
export function understandWhen(text: string, around: Around): When | null {
  const { now: here, saidAt: now = here, timeZone, from, past = false, about = '' } = around;
  const iso = parseWhen(text, timeZone);
  if (iso) return { ...iso, hasDay: true };

  let rest = ` ${digits(fold(text)).replace(/[^a-z0-9:/.,-]+/g, ' ').trim()} `;
  if (/ (?:antes|despues|vispera) (?:del?|al?) /.test(rest)) {
    const other = fromAnother(rest, around);
    if (other) return other;
  }
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    if (match) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
    return match;
  };
  const today = dayOf(now, timeZone);
  // At two in the morning the day is not over for whoever is still awake: "mañana" is what comes after sleeping.
  const awake = !past && wall(now, timeZone).hh < 5 ? addDays(today, -1) : today;
  const base = from ? dayOf(from, timeZone) : null;
  const clock = wall(from ?? now, timeZone);

  // --- so long from now, or from what is being moved
  const LENGTH = '(?:unos |unas )?(\\d+) ?(minut\\w+|mins?|horas?|horitas?|h|dias?|semanas?|mes|meses|anos?)\\b';
  const span = take(new RegExp(`\\b(en|dentro de|de aqui a|hace) ${LENGTH}(?: (mas tarde|despues|antes)\\b)?`)) ?? take(new RegExp(`\\b()${LENGTH} (mas tarde|despues|antes)\\b`));
  let day: string | null = null;
  if (span) {
    const [, lead, amount, name = '', shift] = span;
    // Before what? It is not a week before today.
    if (shift === 'antes' && !from) return null;
    const count = Number(amount) * (lead === 'hace' || shift === 'antes' ? -1 : 1);
    if (Math.abs(count) > 1000) return null;
    const start = shift && from ? from : now;
    const exact = name.startsWith('min') ? MINUTE : name.startsWith('h') ? HOUR : 0;
    if (exact) return { at: new Date(Math.ceil((start.getTime() + count * exact) / MINUTE) * MINUTE), allDay: false, hasDay: true };
    const first = dayOf(start, timeZone);
    day = /^(?:mes|ano)/.test(name) ? addMonths(first, name.startsWith('ano') ? count * 12 : count) : addDays(first, name.startsWith('sem') ? count * 7 : count);
  }

  // --- clock time
  let hour: number | null = null;
  let minute = 0;
  let sure = false;
  const exactTime = take(/\b(?:a )?(?:las? )?(\d{1,2})(?::|h)(\d{2})\s*h?\b/) ?? take(/\blas? (\d{1,2})\.(\d{2})\b/);
  const spoken = exactTime ? null : take(new RegExp(`\\blas? (\\d{1,2})(?: y (media|cuarto|\\d{1,2})| menos (cuarto|\\d{1,2})| ([0-5]\\d)(?! ?(?:de )?${MONTH}))?\\b`)) ?? take(/\b(\d{1,2}) ?(?:h|horas)\b/);
  const time = exactTime ?? spoken;
  if (time) {
    const amount = (word: string) => (word === 'media' ? 30 : word === 'cuarto' ? 15 : Number(word));
    hour = Number(time[1]);
    minute = time[2] ? amount(time[2]) : time[3] ? -amount(time[3]) : Number(time[4] ?? 0);
    if (hour > 24 || minute > 59) return null;
    sure = hour === 0 || hour > 12 || time[1]!.startsWith('0');
    if (minute < 0) {
      minute += 60;
      hour = hour === 1 && !sure ? 12 : hour - 1;
    }
    const half = take(/\b(?:([ap]) ?\.?m\b\.?)/);
    if (half) {
      hour = (hour % 12) + (half[1] === 'p' ? 12 : 0);
      sure = true;
    }
  }

  // --- moment of the day
  let moment: [number, number] | null = null;
  for (const [pattern, usual, last] of MOMENTS) if (!moment && take(pattern)) moment = [usual, last];
  let part = take(/\b(?:por|de|en|a) la (manana|tarde|noche|madrugada)\b/)?.[1] ?? take(/\bde (tarde|noche|madrugada)\b/)?.[1] ?? take(/\btodas las (mananas|tardes|noches)\b/)?.[1]?.slice(0, -1) ?? take(/\bcada (manana|tarde|noche)\b/)?.[1] ?? null;
  if (moment && moment[0] < 12 && part === 'tarde') moment = null;
  const midnight = take(/\b(?:a )?medianoche\b/);
  if (take(/\bdel? mediodia\b/)) sure = true;
  const now1 = take(/\besta (manana|tarde|noche)\b/);
  if (now1) {
    part = now1[1]!;
    day = today;
  }
  if (take(/\banoche\b/)) {
    part = 'noche';
    day = addDays(today, -1);
  }

  // --- day
  const setDay = (value: string) => (day ??= value);
  const nextWeek = take(/\b(?:de |en )?(?:la )?(?:semana que viene|proxima semana|semana proxima|semana siguiente)\b/);
  const nextMonth = take(/\b(?:de|a|en)?l? ?(?:mes que viene|proximo mes|mes proximo|mes siguiente)\b/);
  const nextYear = take(/\b(?:de|a|en)?l? ?(?:ano que viene|proximo ano|ano proximo)\b/);
  const direction = past ? -1 : 1;
  /** That day of the year, the nearest one on the right side of today. */
  const inYear = (month: number, d: number, year?: number): string | null => {
    const thisYear = Number(today.slice(0, 4)) + (nextYear ? 1 : 0);
    const make = (y: number) => {
      const value = `${y}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      return parseWhen(value, timeZone) ? value : null;
    };
    if (year || nextYear) return make(year ?? thisYear);
    const near = make(thisYear);
    if (near && (past ? near <= today : near >= today)) return near;
    return make(thisYear + direction) ?? make(thisYear + direction * 2) ?? make(thisYear + direction * 3) ?? make(thisYear + direction * 4);
  };

  if (take(/\bpasado manana\b/)) setDay(addDays(awake, 2));
  if (take(/\b(?:anteayer|antes de ayer)\b/)) setDay(addDays(today, -2));
  if (take(/\bayer\b/)) setDay(addDays(today, -1));
  if (take(/\bhoy\b/)) setDay(today);
  if (take(/(?<!\b(?:la|cada) )\bmanana\b/)) setDay(addDays(awake, 1));

  for (const [pattern, month, d] of HOLIDAYS) if (!day && take(pattern)) setDay(inYear(month, d)!);
  if (!day && take(/\bsemana santa\b/)) {
    const holy = (more: number) => addDays(easter(Number(today.slice(0, 4)) + more), -3);
    const here = holy(0);
    setDay(past ? (here <= today ? here : holy(-1)) : here >= today ? here : holy(1));
  }

  const weekend = take(/\b(?:el |este |proximo )*(?:fin de semana|finde)\b(?: que viene| proximo)?/);
  if (weekend) {
    const w = weekdayOf(today);
    const saturday = addDays(mondayOf(today), 5);
    setDay(nextWeek || ((w === 6 || w === 0) && /viene|proximo/.test(weekend[0])) ? addDays(saturday, 7) : w === 0 ? today : saturday);
  }

  const edge = take(new RegExp(`\\b(?:a |al |el )?(principios?|primeros|inicios?|mediados|finales|final|fin|ultimos|ultimo dia)\\b(?: del? (?:este )?(?:${MONTH}|mes\\b))?`));
  const dated = take(new RegExp(`\\b(\\d{1,2})(?: de)? ${MONTH}\\b(?: del? (\\d{4})\\b)?`));
  const slashed = take(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?\b/);
  if (dated) {
    const found = inYear(monthOf(dated[2]!), Number(dated[1]), dated[3] ? Number(dated[3]) : undefined);
    if (!found) return null;
    setDay(found);
  } else if (slashed) {
    const year = slashed[3] ? Number(slashed[3].length === 2 ? `20${slashed[3]}` : slashed[3]) : undefined;
    const found = Number(slashed[2]) <= 12 ? inYear(Number(slashed[2]), Number(slashed[1]), year) : null;
    if (!found) return null;
    setDay(found);
  }
  // "el jueves 24": the number says which one.
  rest = rest.replace(new RegExp(`\\b(?:${WEEKDAYS.join('|')}) (?:dia )?(\\d{1,2})\\b`), 'dia $1');
  const named = edge?.[2] ?? take(new RegExp(`\\b${MONTH}\\b`))?.[1];
  if (!day && (edge || named || nextMonth)) {
    const month = named
      ? `${inYear(monthOf(named), monthOf(named) === Number(today.slice(5, 7)) ? Number(today.slice(8)) : 1)!.slice(0, 7)}-01`
      : addMonths(`${today.slice(0, 7)}-01`, nextMonth ? 1 : 0);
    const last = addDays(addMonths(month, 1), -1);
    const middle = `${month.slice(0, 8)}15`;
    const where = edge?.[1] ?? '';
    const pick = /^(?:fin|ultimo)/.test(where) ? last : where === 'mediados' ? middle : month;
    // "a primeros de mes" said on the 22nd is about the next one.
    setDay(pick < today && !past ? (named ? today : addMonths(pick, 1)) : pick);
  }

  const weekday = take(new RegExp(`\\b(?:el |este |proximo |todos los |cada |los )*(${WEEKDAYS.join('|')})s?\\b(?: que viene| proximo| siguiente| pasado)?`));
  if (weekday && !dated && !slashed) {
    const target = WEEKDAYS.indexOf(weekday[1]!);
    if (nextWeek) setDay(addDays(addDays(mondayOf(today), 7), (target + 6) % 7));
    else {
      const ahead = (target - weekdayOf(awake) + 7) % 7;
      const back = past || weekday[0].includes('pasado');
      // "este martes" said on a Tuesday is today; "el martes" is the next one.
      setDay(addDays(awake, back ? ahead - 7 : ahead || (weekday[0].includes('este ') ? 0 : 7)));
    }
  } else if (nextWeek) setDay(addDays(mondayOf(today), 7));
  if (take(/(?<!\b(?:mes|semana|ano|dia) )\bpasado\b/)) setDay(addDays(awake, 2));
  if (nextYear) setDay(`${Number(today.slice(0, 4)) + 1}-01-01`);

  const bare = day && !nextMonth ? null : take(/\b(?:el |los )?dias? (\d{1,2})\b|\bel (\d{1,2})\b/);
  if (bare) {
    const d = Number(bare[1] ?? bare[2]);
    let month = `${today.slice(0, 7)}-01`;
    if (nextMonth) month = addMonths(month, 1);
    for (let tries = 0; ; tries += 1, month = addMonths(month, direction)) {
      const found = `${month.slice(0, 8)}${String(d).padStart(2, '0')}`;
      if (parseWhen(found, timeZone) && (nextMonth || (past ? found <= today : found >= today))) {
        day = found;
        break;
      }
      if (tries > 3) return null;
    }
  }

  // --- vague
  const soon = take(/\b(?:ahora(?: mismo)?|ya(?: mismo)?|cuanto antes|lo antes posible|enseguida)\b/);
  const while1 = take(/\b(?:en|dentro de|hace) (?:1 )?(?:rato|ratito|momento|nada|breve)\b/);
  const later = take(/\b(?:luego|mas tarde|despues)\b/);
  if (/[a-z0-9]/.test(rest.replace(FILLER, ' '))) return null;

  if (midnight && hour === null) [hour, minute, sure] = [23, 59, true];
  const hasDay = day !== null;
  const at = (d: string, h: number, m = 0) => ({ at: instant(d, h, m, timeZone), allDay: false, hasDay });

  if (hour === null && !moment && !part && (!day || (day === today && (soon || while1 || later)))) {
    if (soon) return { at: now, allDay: false, hasDay: true };
    if (while1) return { at: new Date(Math.ceil((now.getTime() + (while1[0].includes('hace') ? -1 : 1) * HOUR) / (5 * MINUTE)) * 5 * MINUTE), allDay: false, hasDay: true };
    if (!later) return null;
    // A while from now, but never while he sleeps.
    if (clock.hh >= 22) return { ...at(addDays(today, 1), 9), hasDay: true };
    if (clock.hh < 7) return { ...at(today, 9), hasDay: true };
    const wait = clock.hh >= 19 ? 1 : 3;
    const later1 = new Date(Math.ceil((now.getTime() + wait * HOUR) / (30 * MINUTE)) * 30 * MINUTE);
    return { at: later1, allDay: false, hasDay: true };
  }

  const where = day ?? (base && base >= today ? base : null);
  if (hour !== null) {
    if (moment && moment[0] >= 13) part ??= moment[0] >= 20 ? 'noche' : 'tarde';
    if (!sure && !part && about) {
      const what = fold(about);
      if (EVENING.test(what) && hour >= 6 && hour < 12) part = 'noche';
      else if (AFTERNOON.test(what) && hour < 9) part = 'tarde';
      else if (/\bdesayun/.test(what)) sure = true;
    }
    if (part === 'noche' && hour === 12) [hour, minute, sure] = [23, 59, true];
    if (hour === 24) [hour, minute, sure] = [23, 59, true];
    if ((part === 'tarde' && hour < 12) || (part === 'noche' && hour >= 5 && hour < 12)) hour += 12;
    if (part) sure = true;
    const readings = sure ? [hour] : hour <= 6 ? [hour + 12] : hour === 12 ? [12] : [hour, hour + 12];
    // "mejor a las 8" about something at nine in the evening is the evening too.
    if (from && clock.hh >= 13) readings.reverse();
    if (where && where !== today) return at(where, readings[0]!, minute);
    const side = (d: string, h: number) => (instant(d, h, minute, timeZone).getTime() - now.getTime()) * direction > 0;
    const nearest = (past ? [...readings].reverse() : readings).find((h) => side(today, h));
    if (nearest !== undefined) return at(today, nearest, minute);
    return at(where ?? addDays(today, direction), past ? readings.at(-1)! : readings[0]!, minute);
  }

  const window = moment ?? (part ? PARTS[part]! : null);
  if (window) {
    const [usual, last] = window;
    const make = (d: string, h: number) => at(d, Math.floor(h), Math.round((h % 1) * 60));
    if ((where ?? today) !== today || past) return make(where ?? (make(today, usual).at > now ? addDays(today, -1) : today), usual);
    if (make(today, usual).at > now) return make(today, usual);
    // "esta tarde" said at six: an hour from now, while it is still the afternoon.
    const inAWhile = Math.ceil((clock.hh + clock.mm / 60 + 1) * 2) / 2;
    if (!from && inAWhile <= last) return make(today, inAWhile);
    if (!from && clock.hh + clock.mm / 60 < last) return make(today, last);
    return make(where ?? addDays(today, 1), usual);
  }
  return { at: startOfDay(day!, timeZone), allDay: true, hasDay };
}

export interface Span {
  from: Date;
  /** Not included. */
  to: Date;
}

/** A day or a stretch of days: "hoy", "esta semana", "el finde", "en enero", "los próximos 10 días". */
export function understandSpan(text: string, around: Around): Span | null {
  const { now: here, saidAt: now = here, timeZone } = around;
  const words = digits(fold(text));
  const today = dayOf(now, timeZone);
  const span = (first: string, days: number): Span => ({ from: startOfDay(first, timeZone), to: startOfDay(addDays(first, days), timeZone) });
  const until = (first: string, end: string): Span => ({ from: startOfDay(first, timeZone), to: startOfDay(end, timeZone) });
  const monday = mondayOf(today);

  const count = /\b(?:proxim[oa]s|siguientes) (\d+) (dias|semanas|meses)\b|\b(?:en|los) (\d+) (dias|semanas|meses)\b/.exec(words);
  if (count) {
    const n = Math.min(366, Number(count[1] ?? count[3]));
    return (count[2] ?? count[4]) === 'dias' ? span(today, n) : (count[2] ?? count[4]) === 'semanas' ? span(today, n * 7) : until(today, addMonths(today, n));
  }
  if (/\bproximos dias\b|\bproximamente\b/.test(words)) return span(today, 7);
  const last = around.past && /\bultim[oa]s (\d+) (dias|semanas|meses)\b/.exec(words);
  if (last) {
    const n = Math.min(3660, Number(last[1]));
    const tomorrow = addDays(today, 1);
    return until(last[2] === 'meses' ? addMonths(tomorrow, -n) : addDays(tomorrow, -n * (last[2] === 'semanas' ? 7 : 1)), tomorrow);
  }
  if (/\bfin de semana\b|\bfinde\b/.test(words)) {
    const first = understandWhen(words, around);
    if (!first) return null;
    const start = dayOf(first.at, timeZone);
    return span(start, weekdayOf(start) === 0 ? 1 : 2);
  }
  const weekday = WEEKDAYS.some((name) => words.includes(name));
  if (!weekday && /\bsemana (?:que viene|proxima|siguiente)\b|\bproxima semana\b/.test(words)) return span(addDays(monday, 7), 7);
  if (!weekday && /\bsemana pasada\b/.test(words)) return span(addDays(monday, -7), 7);
  if (!weekday && /\bsemana\b/.test(words)) return until(around.past ? monday : today, addDays(monday, 7));
  const month = `${today.slice(0, 7)}-01`;
  if (!/\d|principio|primeros|mediados|final|fin de|ultimo/.test(words)) {
    if (/\bmes (?:que viene|proximo|siguiente)\b|\bproximo mes\b/.test(words)) return until(addMonths(month, 1), addMonths(month, 2));
    if (/\bmes pasado\b/.test(words)) return until(addMonths(month, -1), month);
    if (/\bmes\b/.test(words)) return until(around.past ? month : today, addMonths(month, 1));
    if (new RegExp(`\\b${MONTH}\\b`).test(words)) {
      const first = understandWhen(words, around);
      if (first) return until(dayOf(first.at, timeZone), addMonths(`${dayOf(first.at, timeZone).slice(0, 7)}-01`, 1));
    }
    const year = Number(today.slice(0, 4));
    if (/\bano pasado\b/.test(words)) return until(`${year - 1}-01-01`, `${year}-01-01`);
    if (/\beste ano\b/.test(words)) return until(around.past ? `${year}-01-01` : today, `${year + 1}-01-01`);
  }
  const single = understandWhen(words, around);
  return single && span(dayOf(single.at, timeZone), 1);
}

/** Days are compared as keys, so this only makes sense for whole days. */
export const spanDays = ({ from, to }: Span): number => Math.round((to.getTime() - from.getTime()) / DAY);
