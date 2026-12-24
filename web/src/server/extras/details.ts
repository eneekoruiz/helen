/**
 * The small things a good assistant says without being asked: their switches, their few values and what the settings
 * show of them. Each one is said once and stays silent when it is off.
 */
import type { DetailId, DetailsView } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { addDays, dayOf, instant } from '../time.ts';
import type { ToolContext } from '../tool.ts';
import { fold } from '../when.ts';

export interface DetailsDoc {
  off?: DetailId[];
  trashAt?: string;
  sleepHours?: number;
  /** His town's and region's: "MM-DD", every year. */
  holidays?: Array<{ id: string; day: string; what: string }>;
  /** When the next warning with an hour is due, so the clock is there. */
  soon?: { leave?: string; bed?: string };
}
export const NO_DETAILS: DetailsDoc = {};

/** What he tells her about his home and his way out of it. */
export interface HouseDoc {
  chores: Array<{ id: string; what: string; every?: number; last?: string }>;
  /** `days`: 0 is Sunday. */
  trash: Array<{ id: string; what: string; days: number[] }>;
  loans: Array<{ id: string; what: string; who: string; at: string }>;
  /** Sizes and models. */
  facts: Array<{ id: string; what: string; value: string }>;
  /** `what` is the place. */
  trips: Array<{ id: string; what: string; minutes: number }>;
  /** For the backpack: on those weekdays, or when the day has something called `about`. */
  bag: Array<{ id: string; what: string; days?: number[]; about?: string }>;
}
export const NO_HOUSE: HouseDoc = { chores: [], trash: [], loans: [], facts: [], trips: [], bag: [] };

export const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const TRASH_AT = '21:00';
export const SLEEP_HOURS = 8;

type Around = Pick<ToolContext, 'docs' | 'now' | 'timeZone'>;

export const settingsOf = ({ docs }: Pick<ToolContext, 'docs'>): DetailsDoc => docs.read('details', NO_DETAILS);
export const houseOf = ({ docs }: Pick<ToolContext, 'docs'>): HouseDoc => ({ ...NO_HOUSE, ...docs.read('house', NO_HOUSE) });
export const isOn = (ctx: Pick<ToolContext, 'docs'>, id: DetailId): boolean => !settingsOf(ctx).off?.includes(id);

export const onDays = (days: number[]): string => new Intl.ListFormat('es').format(days.map((day) => WEEKDAYS[day]!));

/** Each thing of `house`, in a line he can read and remove. */
function lines(ctx: Around): DetailsView['house'] {
  const { chores, trash, loans, facts, trips, bag } = houseOf(ctx);
  const date = (day: string) => day.split('-').reverse().join('/');
  return [
    ...chores.map(({ id, what, every, last }) => ({ id, text: [what, every && `cada ${every} días`, last && `última vez ${date(last)}`].filter(Boolean).join(', ') })),
    ...trash.map(({ id, what, days }) => ({ id, text: `Basura: ${what}, ${onDays(days)}` })),
    ...loans.map(({ id, what, who, at }) => ({ id, text: `Prestado a ${who}: ${what}, desde el ${date(at)}` })),
    ...facts.map(({ id, what, value }) => ({ id, text: `${what}: ${value}` })),
    ...trips.map(({ id, what, minutes }) => ({ id, text: `Camino a ${what}: ${minutes} minutos` })),
    ...bag.map(({ id, what, days, about }) => ({ id, text: `Mochila: ${what}${days ? `, ${onDays(days)}` : ''}${about ? `, con ${about}` : ''}` })),
  ];
}

export function detailsView(ctx: Around): DetailsView {
  const { off = [], trashAt = TRASH_AT, sleepHours = SLEEP_HOURS, holidays = [] } = settingsOf(ctx);
  return { off, trashAt, sleepHours, holidays, house: lines(ctx) };
}

export async function setDetails(
  ctx: Pick<ToolContext, 'docs'>,
  { toggle, trashAt, sleepHours, holiday }: { toggle?: { id: DetailId; on: boolean }; trashAt?: string; sleepHours?: number; holiday?: { day: string; what: string } },
): Promise<void> {
  const id = newId();
  await ctx.docs.update('details', NO_DETAILS, (doc) => ({
    ...doc,
    ...(toggle ? { off: [...(doc.off ?? []).filter((one) => one !== toggle.id), ...(toggle.on ? [] : [toggle.id])] } : {}),
    ...(trashAt ? { trashAt } : {}),
    ...(sleepHours ? { sleepHours } : {}),
    ...(holiday ? { holidays: [...(doc.holidays ?? []).filter((old) => old.day !== holiday.day), { id, ...holiday }].sort((a, b) => a.day.localeCompare(b.day)) } : {}),
  }));
}

/** Removes a thing of `house`, or a holiday of his. */
export async function forgetDetail(ctx: Pick<ToolContext, 'docs'>, id: string): Promise<void> {
  if (settingsOf(ctx).holidays?.some((one) => one.id === id)) await ctx.docs.update('details', NO_DETAILS, (doc) => ({ ...doc, holidays: doc.holidays?.filter((one) => one.id !== id) }));
  else
    await ctx.docs.update('house', NO_HOUSE, (doc) =>
      Object.fromEntries(Object.entries({ ...NO_HOUSE, ...doc }).map(([field, items]) => [field, items.filter((item: { id: string }) => item.id !== id)])) as unknown as HouseDoc,
    );
}

// ---------------------------------------------------------------- holidays

/** Sunday of Easter (Meeus). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

const NATIONAL: Record<string, string> = {
  '01-01': 'Año Nuevo', '01-06': 'Reyes', '05-01': 'el Día del Trabajador', '08-15': 'la Asunción', '10-12': 'la Fiesta Nacional',
  '11-01': 'Todos los Santos', '12-06': 'el Día de la Constitución', '12-08': 'la Inmaculada', '12-25': 'Navidad',
};

/** What is celebrated that day: national ones of Spain and the ones he has added. */
export function holidayOn(ctx: Pick<ToolContext, 'docs'>, day: string): string | null {
  if (day === addDays(easter(Number(day.slice(0, 4))), -2)) return 'Viernes Santo';
  const key = day.slice(5);
  return settingsOf(ctx).holidays?.find((one) => one.day === key)?.what ?? NATIONAL[key] ?? null;
}

// ---------------------------------------------------------------- when the clock has to come

const at = (day: string, time: string, timeZone: string): number => {
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return instant(day, hh, mm, timeZone).getTime();
};

/** The hours at which something of this may be due, today and tomorrow. The past ones are dropped by who asks. */
export function detailTimes(ctx: Around): number[] {
  const { trash, chores, loans } = houseOf(ctx);
  const { trashAt = TRASH_AT, soon } = settingsOf(ctx);
  const today = dayOf(ctx.now, ctx.timeZone);
  const hours = [...(trash.length && isOn(ctx, 'trash') ? [trashAt] : []), ...((chores.length && isOn(ctx, 'chores')) || (loans.length && isOn(ctx, 'loans')) ? ['10:00'] : [])];
  return [
    ...[today, addDays(today, 1)].flatMap((day) => [
      ...hours.map((time) => at(day, time, ctx.timeZone)),
      ...(isOn(ctx, 'holiday') && holidayOn(ctx, addDays(day, 1)) ? [at(day, '17:00', ctx.timeZone)] : []),
    ]),
    ...Object.values(soon ?? {}).map((iso) => Date.parse(iso)),
  ];
}

/** His words for one of the things he has, the closest first. */
export const named = <T extends { what: string }>(items: T[], words: string): T | undefined => {
  const wanted = fold(words).trim();
  return items.find((item) => fold(item.what) === wanted) ?? items.find((item) => fold(item.what).includes(wanted) || wanted.includes(fold(item.what)));
};
