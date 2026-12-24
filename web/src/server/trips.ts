/** A trip of his in one place: what to take, the weather there, the bookings his mail has, and what it has cost. */
import type { Money, Trip } from '../lib/contract.ts';
import { euros, listed } from '../lib/money.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { daysAt, forecast, locate } from './extras/weather.ts';
import { accounts, as } from './google/accounts.ts';
import { search } from './google/gmail.ts';
import { mailLink } from './inbox.ts';
import { readMoney } from './money.ts';
import { readSpots } from './spots.ts';
import { asleep } from './notices.ts';
import { addDays, dayOf, daysBetween, instant, sayDay, wall } from './time.ts';
import { ToolError, understandWhen, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

export interface TripsDoc {
  trips: Trip[];
  /** The one without a name that he has removed, by when he left, so it is not opened again. */
  dropped?: string;
}
export const NO_TRIPS: TripsDoc = { trips: [] };
export const readTrips = (ctx: Pick<ToolContext, 'docs'>): Trip[] => ctx.docs.read('trips', NO_TRIPS).trips;
const change = (ctx: Pick<ToolContext, 'docs'>, id: string, how: (trip: Trip) => Trip, quiet = false) =>
  ctx.docs.update('trips', NO_TRIPS, (doc) => ({ ...doc, trips: doc.trips.map((trip) => (trip.id === id ? how(trip) : trip)) }), quiet);

/** "del 3 al 6 de abril", "del 28 de diciembre al 2 de enero". The first day borrows the month of the last. */
export function datesOf(text: string, ctx: ToolContext): { from: string; to: string } {
  const [, first = text, last = text] = /^(?:\s*(?:del|desde el|desde|el)\s+)?(.+?)\s+(?:al|hasta el|hasta)\s+(.+)$/i.exec(text.trim()) ?? [];
  const end = understandWhen(last, ctx);
  const month = /\bde\s+[a-záéíóú]+(?:\s+(?:de\s+)?\d{4})?\s*$/i.exec(last)?.[0] ?? '';
  const start = understandWhen(/^\d{1,2}$/.test(first.trim()) ? `el ${first.trim()} ${month}` : first, ctx);
  if (!start || !end) throw new ToolError(`No entiendo las fechas «${text}». Pregúntale qué día va y qué día vuelve.`);
  const [from, to] = [dayOf(start.at, ctx.timeZone), dayOf(end.at, ctx.timeZone)];
  if (from < dayOf(ctx.now, ctx.timeZone) || to < from) throw new ToolError('Las fechas no cuadran: pregúntale qué día va y qué día vuelve.');
  return { from, to };
}

/** What he notes with «del viaje» on those days. */
export const spentOn = ({ movements }: Pick<Money, 'movements'>, { from, to }: Trip, timeZone: string): number =>
  movements.reduce((sum, { kind, total, what = '', at }) => {
    const day = dayOf(at, timeZone);
    return (kind === 'gasto' || kind === 'compra' || kind === 'pago') && /\bviaje\b/.test(fold(what)) && day >= from && day <= to ? sum + total : sum;
  }, 0);

/** "Allí es una hora menos." */
export function hourThere({ zone, from }: Trip, timeZone: string, now: Date): string {
  if (!zone || zone === timeZone) return '';
  const at = instant(from, 12, 0, timeZone);
  const minutes = (where: string) => {
    const { y, m, d, hh, mm } = wall(at, where);
    return Date.UTC(y, m - 1, d, hh, mm) / 60_000;
  };
  const apart = (minutes(zone) - minutes(timeZone)) / 60;
  if (!apart) return '';
  const here = wall(now, zone);
  const n = Math.abs(apart);
  return `Allí ${n === 1 ? 'es una hora' : `son ${String(n).replace('.', ',')} horas`} ${apart < 0 ? 'menos' : 'más'} (ahora las ${here.hh}:${String(here.mm).padStart(2, '0')}).`;
}

/** The weather of the days of the trip that the forecast reaches, said in a sentence. */
export function skyText({ from, to, sky }: Trip): string {
  if (!sky.length) return 'La previsión todavía no llega hasta esos días.';
  const rain = sky.filter(({ rain }) => rain >= 45).length;
  return `Allí, de ${Math.min(...sky.map(({ min }) => min))} a ${Math.max(...sky.map(({ max }) => max))} grados${rain ? `, con lluvia ${rain === 1 ? 'un día' : `${rain} días`}` : ''}${sky.length < daysBetween(from, to) + 1 ? ` (la previsión solo llega hasta ${sayDay(sky.at(-1)!.date, from)})` : ''}.`;
}

/** What to take, by the days he is away and by the weather there, as far as it is known. */
export function suitcase({ from, to, sky }: Trip): string[] {
  const days = daysBetween(from, to) + 1;
  const min = sky.length ? Math.min(...sky.map((day) => day.min)) : null;
  return [
    'DNI o pasaporte',
    'Cargador',
    'Neceser',
    `${Math.min(days, 8)} mudas de ropa interior y calcetines`,
    `${Math.min(days, 7)} camisetas`,
    `${Math.ceil(days / 3)} pantalones`,
    ...(days > 1 ? ['Pijama'] : []),
    ...(min !== null && min < 15 ? [min < 8 ? 'Abrigo' : 'Chaqueta'] : []),
    ...(sky.some(({ rain }) => rain >= 45) ? ['Paraguas'] : []),
  ];
}
const items = (names: string[]) => names.map((name) => ({ id: newId(), name }));

/** Looks at the weather there again. Without an answer, what there was stays. */
export async function lookSky(ctx: ToolContext, trip: Trip): Promise<Trip> {
  const last = addDays(dayOf(ctx.now, ctx.timeZone), 15);
  if (trip.from > last) return trip;
  try {
    const days = ctx.demo ? (await forecast(trip.name, ctx)).days : await daysAt(await locate(trip.name), trip.zone ?? ctx.timeZone, 16);
    const sky = days.filter(({ date }) => date >= trip.from && date <= trip.to).map(({ date, min, max, rain }) => ({ date, min, max, rain }));
    const next = { ...trip, sky };
    // Only adds what the weather asks for: what he took out stays out.
    const extra = suitcase(next).filter((name) => ['Abrigo', 'Chaqueta', 'Paraguas'].includes(name) && !suitcase(trip).includes(name) && !trip.packing.some((item) => item.name === name));
    const fresh = { ...next, packing: [...next.packing, ...items(extra)] };
    await change(ctx, trip.id, () => fresh, true);
    return fresh;
  } catch {
    return trip;
  }
}

export async function newTrip(ctx: ToolContext, place: string, { from, to }: Pick<Trip, 'from' | 'to'>, leave?: string): Promise<Trip> {
  if (to < from || to < dayOf(ctx.now, ctx.timeZone) || daysBetween(from, to) > 90) throw new ToolError('Las fechas no cuadran: pregúntale qué día va y qué día vuelve.');
  const found = ctx.demo ? { name: place, timezone: undefined } : await locate(place);
  const old = readTrips(ctx).find((trip) => fold(trip.name) === fold(found.name) && trip.to >= dayOf(ctx.now, ctx.timeZone));
  // Said again with other dates, it is the same trip.
  const base: Trip = { ...(old ?? { id: newId(), packing: [], bookings: [] }), name: found.name, from, to, sky: [], ...(leave ? { leave } : {}), ...(found.timezone ? { zone: found.timezone } : {}) };
  const trip = old ? base : { ...base, packing: items(suitcase(base)) };
  await ctx.docs.update('trips', NO_TRIPS, (doc) => ({ ...doc, trips: [...doc.trips.filter(({ id }) => id !== trip.id), trip].sort((a, b) => a.from.localeCompare(b.from)).slice(-20) }));
  return lookSky(ctx, trip);
}

/** Bookings that his mail has about that place. It only reads: nothing is ever booked or paid. */
export async function findBookings(ctx: ToolContext, trip: Trip): Promise<Trip['bookings']> {
  const place = trip.name.replace(/["(){}]/g, ' ');
  const query = `newer_than:1y "${place}" (reserva OR booking OR vuelo OR flight OR billete OR hotel OR alojamiento OR tren)`;
  const found = (await Promise.all(accounts(ctx.docs).map(async ({ email }) => (await search(as(ctx.docs, email), query, 10)).map((one) => ({ one, email }))))).flat();
  const bookings = found.slice(0, 10).map(({ one, email }) => ({ id: one.id, name: one.messages[0]!.subject.replace(/https?:\/\/\S+|[\p{Cc}\p{Cf}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Sin asunto', url: mailLink({ account: email, id: one.id }) }));
  await change(ctx, trip.id, (old) => ({ ...old, bookings }));
  return bookings;
}

export async function deleteTrip(ctx: Pick<ToolContext, 'docs'>, id: string): Promise<void> {
  await ctx.docs.update('trips', NO_TRIPS, (doc) => ({ trips: doc.trips.filter((trip) => trip.id !== id), dropped: id.startsWith('away-') ? id : doc.dropped }));
}

export async function pack(ctx: Pick<ToolContext, 'docs'>, id: string, { item, text, done, remove }: { item?: string; text?: string; done?: boolean; remove?: boolean }): Promise<void> {
  if (!readTrips(ctx).some((trip) => trip.id === id)) throw new ToolError('Ese viaje ya no está.');
  await change(ctx, id, (trip) => ({
    ...trip,
    packing: text
      ? [...trip.packing, ...items([text])].slice(-60)
      : trip.packing.flatMap((one) => (one.id !== item ? [one] : remove ? [] : [done ? { ...one, done: true as const } : { id: one.id, name: one.name }])),
  }));
}

// ---------------------------------------------------------------- ahead of time

/** Far from home and he has said that it is a trip: one without a name, that grows while he is away. */
async function followAway(ctx: Context, today: string): Promise<boolean> {
  const { away } = readSpots(ctx);
  if (!away?.trip) return false;
  const id = `away-${away.since}`;
  const from = dayOf(away.since, ctx.timeZone);
  const { trips, dropped } = ctx.docs.read('trips', NO_TRIPS);
  // One that he had named already covers it.
  if (dropped !== id && !trips.some((trip) => !trip.away && trip.from <= today && trip.to >= today)) {
    const old = trips.find((trip) => trip.id === id);
    const trip: Trip = { id, away: true, name: away.city ?? old?.name ?? 'Fuera de casa', from, to: today, packing: old?.packing ?? [], bookings: old?.bookings ?? [], sky: [] };
    await ctx.docs.update('trips', NO_TRIPS, (doc) => ({ ...doc, trips: [...doc.trips.filter((one) => one.id !== id), trip].slice(-20) }), true);
  }
  return true;
}

/** A week before, the evening before, the morning of and when he is back. Each, once. */
export async function tickTrips(ctx: Context): Promise<boolean> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const away = await followAway(ctx, today);
  const soon = readTrips(ctx).filter(({ from, to }) => daysBetween(today, from) <= 7 && daysBetween(to, today) <= 3);
  if (!soon.length || asleep(ctx)) return false;
  const { hh } = wall(ctx.now, ctx.timeZone);
  for (let trip of soon) {
    const until = daysBetween(today, trip.from);
    const tell = (when: string, text: string) => ctx.notify({ id: `trip-${trip.id}-${when}`, title: trip.away ? 'Tu viaje' : `Viaje a ${trip.name}`, text, sensitive: true });
    // Without a name there is nothing to get ready: only what it has cost, once he is home.
    if (trip.away) {
      const spent = away ? 0 : spentOn(readMoney(ctx), trip, ctx.timeZone);
      if (spent) await tell('back', `De vuelta a casa: has gastado ${euros(spent)} en el viaje.`);
    } else if (until > 1) await tell('week', `En ${until} días te vas a ${trip.name}. Mira el DNI o el pasaporte y ten a mano las reservas. ${hourThere(trip, ctx.timeZone, ctx.now)}`.trim());
    else if (until === 1 && hh >= 19) {
      trip = await lookSky(ctx, trip);
      const left = trip.packing.filter(({ done }) => !done).map(({ name }) => name);
      await tell('eve', [`Mañana a ${trip.name}.`, left.length ? `Te queda en la maleta: ${listed(left)}.` : 'La maleta está lista.', skyText(trip), trip.leave ? `Sal de casa a las ${trip.leave}.` : ''].filter(Boolean).join(' '));
    } else if (until === 0) await tell('day', `Hoy te vas a ${trip.name}. Lo primero: DNI o pasaporte, móvil y cargador.${trip.leave ? ` Sal a las ${trip.leave}.` : ''}`);
    else if (today > trip.to) {
      const spent = spentOn(readMoney(ctx), trip, ctx.timeZone);
      await tell('back', spent ? `De vuelta de ${trip.name}: has gastado ${euros(spent)}.` : `De vuelta de ${trip.name}: no apuntaste gastos del viaje.`);
    }
  }
  return true;
}
