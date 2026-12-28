/**
 * What his diet says next to what he has eaten. The same sums for the screen, for what she says and for the Excel.
 * Every date in his time zone: on the server the clock runs in UTC.
 */
import { addDays, instant, wall, weekdayOf } from '../server/time.ts';
import type { Diet, DietMeal, Meal, Moment } from './contract.ts';
import { listed } from './money.ts';

export interface Food {
  meals: Meal[];
  diets: Diet[];
}

/** In the order of the day, with the ways of naming each one. */
export const MOMENTS: Record<Moment, { name: string; the: string; to: string; once: string; often: string }> = {
  desayuno: { name: 'Desayuno', the: 'el desayuno', to: 'para desayunar', once: 'en el desayuno', often: 'en los desayunos' },
  media_manana: { name: 'Media mañana', the: 'lo de media mañana', to: 'a media mañana', once: 'a media mañana', often: 'a media mañana' },
  comida: { name: 'Comida', the: 'la comida', to: 'para comer', once: 'en la comida', often: 'en las comidas' },
  merienda: { name: 'Merienda', the: 'la merienda', to: 'para merendar', once: 'en la merienda', often: 'en las meriendas' },
  cena: { name: 'Cena', the: 'la cena', to: 'para cenar', once: 'en la cena', often: 'en las cenas' },
  otro: { name: 'Entre horas', the: 'lo de entre horas', to: 'entre horas', once: 'entre horas', often: 'entre horas' },
};
export const ORDER = Object.keys(MOMENTS) as Moment[];
/** A day without them is only half told. The rest he may well skip. */
const MAIN: Moment[] = ['desayuno', 'comida', 'cena'];
export const WEEK = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
/** 1 Monday to 7 Sunday. */
export const weekday = (day: string): number => weekdayOf(day) || 7;

// ---------------------------------------------------------------- when he ate it

/** When each one begins, the way he eats: lunch at half past three, dinner at half past ten and also after midnight. */
const BEGINS: Record<Moment, number> = { desayuno: 5, media_manana: 10.5, comida: 13, merienda: 16.5, cena: 20, otro: 25.5 };
const USUAL: Record<Moment, [number, number]> = { desayuno: [9, 0], media_manana: [11, 30], comida: [14, 30], merienda: [18, 0], cena: [21, 30], otro: [23, 30] };

/** The day it counts for, and its hour from 5 to 29: what he eats at one in the morning still belongs to the day before. */
export function eatenAt(at: string | Date, timeZone: string): { day: string; hour: number } {
  const { day, hh, mm } = wall(new Date(at), timeZone);
  return hh < 5 ? { day: addDays(day, -1), hour: hh + 24 + mm / 60 } : { day, hour: hh + mm / 60 };
}
const momentAt = (hour: number): Moment => ORDER.findLast((moment) => hour >= BEGINS[moment])!;
export const momentOf = ({ at, moment }: Pick<Meal, 'at' | 'moment'>, timeZone: string): Moment => moment ?? momentAt(eatenAt(at, timeZone).hour);

/**
 * When he ate it, if all he says is which meal it was: now or, once it has gone by, its usual hour. Without a day it is
 * today, but nobody has had dinner by nine in the morning: that was yesterday.
 */
export function timeOf(moment: Moment, now: Date, timeZone: string, day?: string): Date {
  const { day: today, hour } = eatenAt(now, timeZone);
  const on = day ?? (moment !== 'otro' && BEGINS[moment] - hour > 3 ? addDays(today, -1) : today);
  if (on === today && momentAt(hour) === moment) return now;
  const at = instant(on, ...USUAL[moment], timeZone);
  return at < now ? at : now;
}

// ---------------------------------------------------------------- one day

export interface Sum {
  kcal: number;
  protein: number;
}
type Numbers = Partial<Sum>;
const add = (items: Numbers[]): Sum => items.reduce<Sum>((sum, { kcal = 0, protein = 0 }) => ({ kcal: sum.kcal + kcal, protein: sum.protein + protein }), { kcal: 0, protein: 0 });
const mean = (items: Numbers[]): Sum => {
  const { kcal, protein } = add(items);
  return { kcal: kcal / items.length, protein: protein / items.length };
};

/** One moment of a day. */
export interface Slot {
  moment: Moment;
  /** What his diet has for it. Several are alternatives. */
  options: DietMeal[];
  eaten: Meal[];
  ate: Sum;
  /** The option he ate or, when nobody knows, the mean of them. Null when the diet does not say how much. */
  plan: Sum | null;
}

export interface DayLook {
  day: string;
  diet?: Diet;
  /** Only the moments with something planned or eaten. */
  slots: Slot[];
  ate: Sum;
  /** For the whole day: what the diet says or, if it does not, what its moments add up to. */
  plan: Sum | null;
  /** The main meals he has not noted. */
  missing: Moment[];
  /** How many of what he has eaten do not say their protein: he has had at least the rest. */
  blank: number;
  noted: boolean;
  /** Everything is there, so it counts for the averages. */
  whole: boolean;
  /** What can be put side by side: the whole day or, when it is half told, only the moments he has noted. */
  fair: { ate: Sum; plan: Sum } | null;
}

/** The diet of that day: the last one that had begun and had not ended. */
/** The one marked active wins over a newer one: he said which is in force (9). */
export const dietOn = (diets: Diet[], day: string): Diet | undefined => {
  const there = diets.filter(({ from, until }) => from <= day && (!until || day <= until));
  const active = there.filter(({ active }) => active);
  return (active.length ? active : there).reduce<Diet | undefined>((last, diet) => (last && last.from > diet.from ? last : diet), undefined);
};

function lookDay(day: string, meals: Meal[], diets: Diet[], timeZone: string): DayLook {
  const diet = dietOn(diets, day);
  const options = (moment: Moment) => (diet?.meals ?? []).filter((meal) => meal.moment === moment && (!meal.days.length || meal.days.includes(weekday(day))));
  const mains = MAIN.filter((moment) => options(moment).length);
  /** The menu of a day. With only a dinner in it, the diet says nothing about the rest. */
  const menu = mains.length > 1;
  const slots = ORDER.map((moment): Slot => {
    const [there, eaten] = [options(moment), meals.filter((meal) => momentOf(meal, timeZone) === moment)];
    const his = there.filter(({ id }) => eaten.some(({ planned }) => planned === id));
    const known = (his.length ? his : there).filter(({ kcal }) => kcal);
    return { moment, options: there, eaten, ate: add(eaten), plan: known.length ? mean(known) : menu && !there.length ? add([]) : null };
  }).filter((slot) => slot.options.length || slot.eaten.length);

  const planned = add(slots.map(({ plan }) => plan ?? {}));
  const kcal = diet?.kcal ?? (menu ? planned.kcal : 0);
  const plan = kcal ? { kcal, protein: diet?.protein ?? planned.protein } : null;
  const ate = add(meals);
  const missing = (menu ? mains : (['comida', 'cena'] as Moment[])).filter((moment) => !slots.some((slot) => slot.moment === moment && slot.eaten.length));
  // The ones from before she worked it out for him: a day with one of them cannot be added up.
  const blind = meals.some((meal) => meal.kcal === undefined);
  const whole = meals.length > 0 && !missing.length && !blind;
  const blank = meals.filter(({ protein, state }) => protein === undefined && state !== 'saltada').length;
  const told = slots.filter((slot) => slot.eaten.length && slot.plan);
  const part = { ate: add(told.map((slot) => slot.ate)), plan: add(told.map((slot) => slot.plan!)) };
  return { day, ...(diet ? { diet } : {}), slots, ate, plan, missing, blank, noted: meals.length > 0, whole, fair: whole && plan ? { ate, plan } : !blind && part.plan.kcal ? part : null };
}

/** Every day from one to another, both included, and the empty ones too. */
export function lookAt(from: string, to: string, { meals, diets }: Food, timeZone: string): DayLook[] {
  const days = new Map<string, Meal[]>();
  // First by the text of the date: finding out the local day of everything he has ever eaten is slow.
  const [first, last] = [addDays(from, -1), addDays(to, 2)];
  for (const meal of meals) {
    if (meal.at < first || meal.at >= last) continue;
    const { day } = eatenAt(meal.at, timeZone);
    days.set(day, [...(days.get(day) ?? []), meal].sort((a, b) => a.at.localeCompare(b.at)));
  }
  const looks: DayLook[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) looks.push(lookDay(day, days.get(day) ?? [], diets, timeZone));
  return looks;
}
export const lookOne = (day: string, food: Food, timeZone: string): DayLook => lookAt(day, day, food, timeZone)[0]!;

// ---------------------------------------------------------------- a stretch of days

/** 1 above what was planned, -1 below. Up to a twentieth of the day is neither. */
const side = ({ fair, plan }: DayLook): number => {
  const more = fair!.ate.kcal - fair!.plan.kcal;
  return Math.abs(more) <= (plan ?? fair!.plan).kcal * 0.05 ? 0 : Math.sign(more);
};

/** The kcal beyond the plan, or short of it, that something adds up to. */
export interface Drift<K> {
  what: K;
  times: number;
  kcal: number;
}
function drifts<K>(all: Array<[K, number]>): Array<Drift<K>> {
  const sums = new Map<K, Drift<K>>();
  for (const [what, kcal] of all) sums.set(what, { what, times: (sums.get(what)?.times ?? 0) + 1, kcal: (sums.get(what)?.kcal ?? 0) + kcal });
  return [...sums.values()].sort((a, b) => b.kcal - a.kcal);
}

export interface Period {
  /** Days with something noted. */
  noted: number;
  /** The ones that have everything, from the highest to the lowest: the averages come from them. */
  whole: DayLook[];
  /** What he eats in a day and what was planned for those same days, on average. Without a whole day, only of what he has noted. */
  ate: Sum;
  plan: Sum | null;
  over: number;
  under: number;
  close: number;
  /** What pulls it up, from the most to the least; below zero, what pulls it down. */
  moments: Array<Drift<Moment>>;
  weekdays: Array<Drift<number>>;
  foods: Array<Drift<string>>;
}

export function sumUp(days: DayLook[]): Period {
  const noted = days.filter((day) => day.noted);
  const compared = noted.filter(({ fair }) => fair);
  const sides = compared.map(side);
  const moments: Array<[Moment, number]> = [];
  const foods: Array<[string, number]> = [];
  const names = new Map<string, string>();
  for (const { slots, whole } of compared)
    for (const { moment, eaten, ate, plan } of slots) {
      // What he skips on a day that is all there he has not eaten; on the others, he may not have said it.
      if (!plan || (!eaten.length && !whole)) continue;
      const more = ate.kcal - plan.kcal;
      moments.push([moment, more]);
      const extra = more > 0 ? eaten.filter(({ planned }) => !planned) : [];
      for (const { text, kcal = 0 } of extra) {
        const key = text.toLowerCase();
        names.set(key, names.get(key) ?? text);
        foods.push([key, (more * kcal) / (add(extra).kcal || 1)]);
      }
    }
  const all = noted.filter(({ whole }) => whole).sort((a, b) => b.ate.kcal - a.ate.kcal);
  // The days before his first diet have nothing to be compared with: the two averages are always about the same days.
  const planned = all.filter(({ plan }) => plan);
  const whole = planned.length ? planned : all;
  const pairs = (planned.length ? planned : all.length ? [] : compared).map(({ fair }) => fair!);
  const counted = whole.length ? whole : noted;
  // The protein, only from the days that say it all: a day without it would bring the average down.
  const told = counted.filter(({ blank }) => !blank);
  return {
    noted: noted.length,
    whole,
    ate: { kcal: mean(pairs.length ? pairs.map(({ ate }) => ate) : counted.map(({ ate }) => ate)).kcal, protein: told.length ? mean(told.map(({ ate }) => ate)).protein : 0 },
    plan: pairs.length ? mean(pairs.map(({ plan }) => plan)) : null,
    over: sides.filter((value) => value > 0).length,
    under: sides.filter((value) => value < 0).length,
    close: sides.filter((value) => value === 0).length,
    moments: drifts(moments),
    weekdays: drifts(compared.map(({ day, fair }): [number, number] => [weekday(day), fair!.ate.kcal - fair!.plan.kcal])),
    foods: drifts(foods).map((drift) => ({ ...drift, what: names.get(drift.what)! })),
  };
}

// ---------------------------------------------------------------- saying it

export const thousands = (value: number): string => value.toLocaleString('es-ES', { useGrouping: 'always' });
/** "2.310". They are never exact, so neither is the way of saying them. */
export const about = (kcal: number): string => thousands(Math.round(kcal / 10) * 10);
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** A dish inside a sentence, without the grams: "avena con leche y plátano". */
export function dish(text: string, max = 70): string {
  const clean = text
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\b\d+(?:[.,]\d+)? ?(?:gr?|gramos|kg|ml|cl)\b\.?(?: de\b)? ?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,.;])|[\s.,;]+$/g, '')
    .trim();
  return `${clean.charAt(0).toLowerCase()}${clean.length > max ? `${clean.slice(1, max).replace(/[\s,;]+\S*$/, '')}…` : clean.slice(1)}`;
}
/** Only what it is: "tortilla francesa", "arroz con pollo". */
const brief = (text: string): string => {
  const [first = '', second = ''] = dish(text, 50).split(/(?= con | y |, | \+ )/);
  return first.includes(' ') ? first : first + second;
};
/** "tortilla francesa o merluza con patata". */
export const either = (options: DietMeal[], short = false): string => new Intl.ListFormat('es', { type: 'disjunction' }).format(options.map(({ text }) => (short ? brief(text) : dish(text))));
/** "el sábado", or "el sábado 12" when there is more than one. */
export const sayDate = (day: string, long = false): string => `el ${WEEK[weekday(day) - 1]}${long ? ` ${Number(day.slice(8))}` : ''}`;
/** "110 más de lo previsto", after the word that says it is not exact. */
export const away = (kcal: number, some = 'unas '): string => (Math.abs(kcal) < 25 ? 'justo lo previsto' : `${some}${about(Math.abs(kcal))} ${kcal > 0 ? 'más' : 'menos'} de lo previsto`);
/** "Llevas 1.450 de 2.200." */
export const soFar = ({ ate, plan }: DayLook): string => (plan ? `Llevas ${about(ate.kcal)} de ${about(plan.kcal)}.` : `Hoy llevas unas ${about(ate.kcal)} kcal.`);

/** The moment that pulls the most to one side. Fifty kcal are half a banana: not worth a word. */
const pull = (moments: Period['moments'], way: 1 | -1): Moment | undefined => (way > 0 ? moments : [...moments].reverse()).find(({ kcal, times }) => (kcal * way) / times >= 50)?.what;

/** How a day or a stretch of days went, in a sentence or two. `label` is what he calls it: "Esta semana". */
export function tell(days: DayLook[], label: string, now: Date, timeZone: string): string {
  const { day: today, hour } = eatenAt(now, timeZone);
  const open = days.some(({ day }) => day === today);
  const { noted, whole, ate, plan, moments } = sumUp(days);
  if (!noted) return `${label} ${open ? 'no has apuntado nada de lo que has comido' : 'no hay nada apuntado'}.`;
  const [single, long] = [days.length === 1, days.length > 7];
  const more = plan && ate.kcal - plan.kcal;

  const told: string[] = [];
  if (single && !whole.length) {
    const [{ ate: eaten, plan: goal, missing }] = days as [DayLook];
    // What he has not had time to eat is not missing.
    const lost = missing.filter((moment) => !open || hour >= BEGINS[ORDER[ORDER.indexOf(moment) + 1]!]).map((moment) => MOMENTS[moment].the);
    told.push(open ? `${label} llevas unas ${about(eaten.kcal)} kcal${goal ? ` de ${about(goal.kcal)}` : ''}.` : `${label} apuntaste unas ${about(eaten.kcal)} kcal.`);
    if (lost.length) told.push(`${lost.length === 1 ? 'Falta' : 'Faltan'} ${listed(lost)}.`);
    if (!open && more !== null) told.push(`En lo demás, ${away(more)}.`);
    return told.join(' ');
  }
  if (single) told.push(`${label} ${open ? 'has comido' : 'comiste'} unas ${about(ate.kcal)} kcal${more === null ? '' : `, ${away(more, '')}`}.`);
  else if (!whole.length) told.push(`${label} no hay ningún día completo${more === null ? ', así que no te puedo decir la media' : `. En lo apuntado, de media, ${away(more)}`}.`);
  else if (whole.length === 1) told.push(`${label} solo hay un día completo, ${sayDate(whole[0]!.day, long)}: unas ${about(ate.kcal)} kcal${more === null ? '' : `, ${away(more, '')}`}.`);
  else {
    const count = whole.length < days.filter(({ day }) => day < today).length ? ` en los ${whole.length} días que hay completos` : '';
    told.push(`${label} ${open ? 'llevas' : 'comiste'} ${about(ate.kcal)} kcal de media${count}${more === null ? '' : `, ${away(more)}`}.`);
  }
  if (more === null) return told.join(' ');

  const way = Math.abs(more) <= plan!.kcal * 0.05 ? 0 : Math.sign(more);
  const [exceed, fall] = open ? ['te pasas', 'te quedas corto'] : ['te pasaste', 'te quedaste corto'];
  const [up, down] = [pull(moments, 1), pull(moments, -1)].map((moment) => moment && MOMENTS[moment][single ? 'once' : 'often']);
  const where = way > 0 ? up && `${exceed} sobre todo ${up}` : way < 0 ? down && `${fall} sobre todo ${down}` : listed([...(up ? [`${exceed} un poco ${up}`] : []), ...(down ? [`${fall} ${down}`] : [])]);
  const peak = way && whole.length > 2 && `${sayDate((way > 0 ? whole[0] : whole.at(-1))!.day, long)} fue el día más ${way > 0 ? 'alto' : 'bajo'}`;
  const rest = [where, peak].filter(Boolean).join('; ');
  if (rest) told.push(`${capital(rest)}.`);
  return told.join(' ');
}
