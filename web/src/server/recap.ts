/** What a week, a month or a year has been like, one thing per page. It is there for when he feels like it: nobody insists. */
import type { Recap, RecapPage, TaskItem } from '../lib/contract.ts';
import { about, dish, lookAt, sumUp as sumFood } from '../lib/diet.ts';
import { amount, groupings, inOrder, mainField, measure, shares, within } from '../lib/logs.ts';
import { buyers, euros, sumUp } from '../lib/money.ts';
import type { Context } from './context.ts';
import { readFood } from './diet.ts';
import type { SettingsDoc } from './docs.ts';
import { clockOf, readLogs } from './logs.ts';
import { readMoney } from './money.ts';
import { FACTORY } from './settings.ts';
import { addDays, addMonths, DAY, dayOf, HOUR, mondayOf, startOfDay } from './time.ts';
import type { Docs } from './tool.ts';

export type Length = 'week' | 'month' | 'year';

interface Stretch {
  /** Its length says what it is: "2026-12-14" is the week that begins there; "2026-12", the month; "2026", the year. */
  id: string;
  length: Length;
  from: string;
  /** The day after the last one. */
  to: string;
}

export const recapId = (length: Length, day: string): string => (length === 'week' ? mondayOf(day) : day.slice(0, length === 'month' ? 7 : 4));

function stretch(id: string): Stretch {
  const length: Length = id.length === 4 ? 'year' : id.length === 7 ? 'month' : 'week';
  const day = `${id}-01-01`.slice(0, 10);
  const from = length === 'week' ? mondayOf(day) : day;
  return { id: recapId(length, from), length, from, to: length === 'week' ? addDays(from, 7) : addMonths(from, length === 'month' ? 1 : 12) };
}
const before = ({ length, from }: Stretch): Stretch => stretch(recapId(length, addDays(from, -1)));

/** The week can be looked at from Sunday evening, the month from its last evening and the year when there is little of it left. */
const EARLY: Record<Length, number> = { week: 6 * HOUR, month: 6 * HOUR, year: 17 * DAY };
/** The last one that has finished. */
export const lastRecap = (length: Length, { now, timeZone }: Pick<Context, 'now' | 'timeZone'>): string => before(stretch(recapId(length, dayOf(new Date(now.getTime() + EARLY[length]), timeZone)))).id;

// ---------------------------------------------------------------- how it is called

const written = (day: string, options: Intl.DateTimeFormatOptions): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', ...options });
const monthOf = (day: string): string => written(day, { month: 'long' });
const THE_ONE_BEFORE: Record<Length, string> = { week: 'la semana anterior', month: 'el mes anterior', year: 'el año anterior' };

function names({ length, from, to }: Stretch): Pick<Recap, 'title' | 'when'> {
  if (length === 'year') return { title: `Tu ${from.slice(0, 4)}`, when: 'De enero a diciembre' };
  if (length === 'month') return { title: `Tu ${monthOf(from)}`, when: `Todo ${monthOf(from)} de ${from.slice(0, 4)}` };
  const last = addDays(to, -1);
  return { title: 'Tu semana', when: `Del ${from.slice(5, 7) === last.slice(5, 7) ? Number(from.slice(8)) : written(from, { day: 'numeric', month: 'long' })} al ${written(last, { day: 'numeric', month: 'long' })}` };
}

// ---------------------------------------------------------------- the pages

type Make = (ctx: Context, stretch: Stretch) => Array<RecapPage | false>;

const instants = ({ from, to }: Stretch, timeZone: string): [Date, Date] => [startOfDay(from, timeZone), startOfDay(to, timeZone)];
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** One bar for each day, or for each month of a year. */
function bars({ length, from, to }: Stretch, days: string[], unit: [string, string]): NonNullable<RecapPage['bars']> {
  const [size, count] = [length === 'year' ? 7 : 10, new Map<string, number>()];
  for (const day of days) count.set(day.slice(0, size), (count.get(day.slice(0, size)) ?? 0) + 1);
  const all: NonNullable<RecapPage['bars']> = [];
  for (let day = from; day < to; day = length === 'year' ? addMonths(day, 1) : addDays(day, 1)) {
    const value = count.get(day.slice(0, size)) ?? 0;
    const name = length === 'year' ? monthOf(day) : length === 'month' ? String(Number(day.slice(8))) : written(day, { weekday: 'long' });
    // Miércoles is the X, so that it is not taken for martes.
    all.push({ name: length === 'month' ? name : name === 'miércoles' ? 'X' : name.charAt(0).toUpperCase(), value, says: `${name}, ${plural(value, ...unit)}` });
  }
  return all;
}

function finished({ tasks, timeZone }: Context, period: Stretch): Array<{ task: TaskItem; at: number }> {
  return tasks.finishings(...instants(period, timeZone)).filter(({ task }) => !['gym', 'shopping'].includes(tasks.kind(task.listId)));
}

/** Waiting for less than this says nothing. */
const LONG: Record<Length, number> = { week: 14, month: 21, year: 45 };
const OFTEN: Record<Length, number> = { week: 3, month: 6, year: 20 };

const things: Make = (ctx, period) => {
  const { tasks, timeZone, now } = ctx;
  const all = finished(ctx, period);
  if (!all.length) return [];
  const days = all.map(({ at }) => dayOf(at, timeZone));
  const each = bars(period, days, ['cosa', 'cosas']);
  const best = Math.max(...each.map(({ value }) => value));
  const top = each.filter(({ value }) => value === best);
  const [, over] = instants(period, timeZone);
  const more = now >= over || period.length === 'year' ? all.length - finished(ctx, before(period)).length : 0;
  const peak = top.length === 1 && best > 1 && all.length > best ? `Tu mejor ${period.length === 'year' ? 'mes fue' : 'día fue el'} ${top[0]!.says.split(',')[0]}, con ${best}.` : '';

  const times = new Map<string, number>();
  for (const { task } of all) times.set(task.title, (times.get(task.title) ?? 0) + 1);
  const [habit] = [...times].sort((a, b) => b[1] - a[1]);
  // What he has done more than once was not waiting.
  const once = all.filter(({ task }) => !task.repeats && tasks.raw(task.id)?.completionHistory?.length === 1);
  const waits = once.map(({ task, at }) => ({ task, days: Math.floor((at - Date.parse(tasks.raw(task.id)?.created_at)) / DAY) }));
  const [oldest] = waits.filter((item) => item.days >= LONG[period.length]).sort((a, b) => b.days - a.days);
  return [
    {
      big: String(all.length),
      is: all.length === 1 ? 'cosa hecha' : 'cosas hechas',
      // Fewer than the last time is not worth telling.
      text: [peak, more > 0 && more < all.length ? `Son ${more} más que ${THE_ONE_BEFORE[period.length]}.` : ''].filter(Boolean).join(' '),
      bars: each,
      says: `has hecho ${plural(all.length, 'cosa', 'cosas')}`,
    },
    oldest !== undefined && { big: `${oldest.days} días`, is: 'llevaba esperando, y lo has hecho', text: oldest.task.title },
    habit !== undefined && habit[1] >= OFTEN[period.length] && { big: `${habit[1]} veces`, is: habit[0], text: 'Es lo que más has repetido.' },
  ];
};

const accounts: Make = (ctx, period) => {
  const money = readMoney(ctx);
  const inside = (some: Stretch) => {
    const [from, to] = instants(some, ctx.timeZone).map((at) => at.toISOString()) as [string, string];
    return money.movements.filter(({ at }) => at >= from && at < to);
  };
  const lines = inside(period);
  const { sold, cards, earned, blind, spent, categories } = sumUp(lines, money);
  const [best] = buyers(lines);
  // Without knowing what they cost him, what he has earned would be a lie.
  const known = sold > 0 && !blind;
  const was = sumUp(inside(before(period)), money).spent;
  const less = was - spent;
  return [
    sold > 0 && {
      big: euros(known ? earned : sold),
      is: known ? 'ganados vendiendo' : 'en ventas',
      text: [cards && known ? `Con ${plural(cards, 'tarjeta', 'tarjetas')} por ${euros(sold)}.` : cards ? `Son ${plural(cards, 'tarjeta', 'tarjetas')}.` : '', best && new Set(lines.map(({ who }) => who)).size > 1 ? `Quien más te ha comprado es ${best.who}.` : ''].filter(Boolean).join(' '),
      says: known ? `has ganado ${euros(earned)}` : `has vendido ${euros(sold)}`,
    },
    spent > 0 && {
      big: euros(spent),
      is: 'gastados',
      text: was && less ? `${euros(Math.abs(less))} ${less > 0 ? 'menos' : 'más'} que ${THE_ONE_BEFORE[period.length]}.` : undefined,
      items: categories.slice(0, 4).map(([name, cents]) => `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${euros(cents)}`),
      says: `has gastado ${euros(spent)}`,
    },
  ];
};

const food: Make = ({ docs, timeZone, now }, period) => {
  const all = readFood(docs);
  const today = dayOf(now, timeZone);
  const last = addDays(period.to, -1);
  const { noted, whole, ate, plan, close, over, under } = sumFood(lookAt(period.from, last < today ? last : today, all, timeZone));
  const days = over + under + close;
  const from = startOfDay(period.from, timeZone).toISOString();
  const to = startOfDay(period.to, timeZone).toISOString();
  const times = new Map<string, number>();
  for (const { at, text } of all.meals) if (at >= from && at < to) times.set(dish(text, 60), (times.get(dish(text, 60)) ?? 0) + 1);
  const [plate] = [...times].sort((a, b) => b[1] - a[1]);
  const favourite = plate && plate[1] >= OFTEN[period.length] ? `Lo que más has comido: ${plate[0]}, ${plate[1]} veces.` : undefined;
  // Less than half would sound like a telling-off: then, only how much it was.
  if (plan && days > 2 && close * 2 >= days) return [{ big: `${close} de ${days}`, is: close === 1 ? 'días, justo como dice tu dieta' : 'días como dice tu dieta', text: favourite, says: `has clavado la dieta ${plural(close, 'día', 'días')}` }];
  if (whole.length > 2) return [{ big: `${about(ate.kcal)} kcal`, is: 'al día, de media', text: favourite }];
  return [favourite !== undefined && noted > 2 && { big: `${plate![1]} veces`, is: plate![0], text: 'Es lo que más has comido.' }];
};

const gym: Make = ({ tasks, timeZone }, period) => {
  const days = new Set(tasks.finishings(...instants(period, timeZone)).filter(({ task }) => tasks.kind(task.listId) === 'gym').map(({ at }) => dayOf(at, timeZone))).size;
  return [days > 0 && { big: plural(days, 'día', 'días'), is: 'de gimnasio', says: `has entrenado ${plural(days, 'día', 'días')}` }];
};

/** The two notebooks he has written most in. */
const notebooks: Make = (ctx, period) => {
  const books = readLogs(ctx.docs).map((book) => ({ book, entries: within(inOrder(book, clockOf(ctx)), period) }));
  return books
    .filter(({ entries }) => entries.length > 1)
    .sort((a, b) => b.entries.length - a.entries.length)
    .slice(0, 2)
    .map(({ book, entries }) => {
      const main = mainField(book);
      const sum = main && measure(main, entries)?.sum;
      const times = `${entries.length} veces`;
      const [group] = groupings(book, entries);
      const [first] = group ? shares(book, group, entries) : [];
      return { big: sum ? amount(main, sum) : times, is: book.name, text: [sum ? `En ${times}.` : '', first ? `Lo que más, ${first.name}${main ? `: ${amount(main, first.value)}` : ''}.` : ''].filter(Boolean).join(' ') };
    });
};

const ahead: Make = ({ tasks, timeZone, now }, period) => {
  // Only while what comes after is still to come.
  if (period.length !== 'week' || startOfDay(addDays(period.to, 7), timeZone) < now) return [];
  const [from, to] = [startOfDay(period.to, timeZone), startOfDay(addDays(period.to, 7), timeZone)];
  const next = tasks.all().filter(({ done, due, listId }) => !done && due && new Date(due) >= from && new Date(due) < to && ['plain', 'events', 'expiry'].includes(tasks.kind(listId))).sort((a, b) => a.due!.localeCompare(b.due!));
  return [next.length > 0 && { big: String(next.length), is: `${next.length === 1 ? 'cosa' : 'cosas'} para la semana que empieza`, items: next.slice(0, 4).map(({ title }) => title) }];
};

/** Each module adds here what it has to tell. A page that has nothing to say is not there. */
export const PAGES: Make[] = [things, accounts, food, gym, notebooks, ahead];

const pagesOf = (ctx: Context, period: Stretch): RecapPage[] => PAGES.flatMap((make) => make(ctx, period)).filter((page) => page !== false);

const LAST: Record<string, Length> = { semanal: 'week', mensual: 'month', anual: 'year' };

/** `id` can also be "semanal", "mensual" or "anual": the last one of those. */
export function recap(ctx: Context, id: string): Recap {
  const period = stretch(LAST[id] ? lastRecap(LAST[id], ctx) : id);
  const others = (['week', 'month', 'year'] as const).filter((length) => length !== period.length).map((length) => stretch(lastRecap(length, ctx)));
  return { id: period.id, ...names(period), pages: pagesOf(ctx, period), others: others.filter((other) => pagesOf(ctx, other).length).map((other) => ({ id: other.id, title: names(other).title })) };
}

// ---------------------------------------------------------------- whether to say that it is there

/** For how many days after it is over, the longest first. Then it is old news. */
const FRESH: Array<[Length, number]> = [['year', 10], ['month', 5], ['week', 3]];

export function newRecap(ctx: Context): Pick<Recap, 'id' | 'title'> | undefined {
  const { recaps: seen = [] } = ctx.docs.read<SettingsDoc>('settings', FACTORY);
  const today = dayOf(ctx.now, ctx.timeZone);
  for (const [length, days] of FRESH) {
    const last = stretch(lastRecap(length, ctx));
    if (!seen.includes(last.id) && addDays(last.to, days) > today && pagesOf(ctx, last).length > 2) return { id: last.id, title: names(last).title };
  }
  return undefined;
}

export const sawRecap = (docs: Docs, id: string): Promise<unknown> => docs.update<SettingsDoc>('settings', FACTORY, (doc) => ({ ...doc, recaps: [...(doc.recaps ?? []).filter((other) => other !== id), id].slice(-12) }), true);
