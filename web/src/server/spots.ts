/**
 * Where he goes, how long he stays, where the car is and what his iPhone counts. The phone says where he is (a shortcut,
 * or the card in the chat); the server never knows by itself.
 */
import type { Balance, ByHand, Car, Often, Spot, SpotType, Thing } from '../lib/contract.ts';
import { newId } from './crypto.ts';
import { placeOf } from './extras/arrive.ts';
import { addDays, DAY, dayOf, HOUR, MINUTE, startOfDay } from './time.ts';
import { ToolError, type ToolContext } from './tool.ts';

export interface Visit {
  spot: string;
  in: string;
  out?: string;
}

/** Somewhere without a name, from when to when. */
export interface Stay {
  lat: number;
  lon: number;
  in: string;
  out: string;
}

export interface Health {
  day: string;
  steps?: number;
  minutes?: number;
  workouts?: Array<{ type: string; minutes: number; start?: string }>;
  /** From his watch or phone, when it sends them: sleep, heart rate and body weight (38). */
  sleepMinutes?: number;
  heartRate?: number;
  restingHeartRate?: number;
  weightKg?: number;
  source?: string;
}

export interface SpotsDoc {
  spots: Spot[];
  visits: Visit[];
  health: Health[];
  car?: Car;
  /** Where he has stayed a while and is none of his places. A month of them. */
  stays?: Stay[];
  /** The ones that repeat and he has been asked about. `no`: he does not want to be. */
  asked?: Array<{ lat: number; lon: number; no?: true }>;
  /** Far from home since then. `trip`: what he answered. `told`: he has been asked. */
  away?: { since: string; lat: number; lon: number; city?: string; trip?: boolean; told?: true };
  /** Names already asked to the map, by rounded coordinates. */
  cities?: Record<string, string>;
  balance?: Balance;
  /** What has been said today about how his day goes. */
  day?: { day: string; thing?: Thing; told?: true; off?: true };
  /** How often he does what she proposes. */
  learned?: Partial<Record<Thing, { asked: number; done: number }>>;
}
export const NO_SPOTS: SpotsDoc = { spots: [], visits: [], health: [] };
export const readSpots = (ctx: Pick<ToolContext, 'docs'>): SpotsDoc => ctx.docs.read('spots', NO_SPOTS);
export const editSpots = (ctx: Pick<ToolContext, 'docs'>, change: (doc: SpotsDoc) => SpotsDoc) => ctx.docs.update('spots', NO_SPOTS, change);

export interface Where {
  lat: number;
  lon: number;
  accuracy?: number;
}

const RADIUS = 150;
const DAYS = 60;
/** Nobody stays longer: a longer one is a way out that never arrived. */
const LONGEST = 12 * HOUR;
/** Sport, when he has been this long somewhere to do it. */
export const SPORT = 30;

/** Metres between two points. */
export function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The closest one he is inside of. A vague position widens them, but not much. */
export function nearest(spots: Spot[], at: Where): Spot | undefined {
  return spots
    .flatMap((spot) => (spot.lat === undefined || spot.lon === undefined ? [] : [{ spot, far: distance(at, { lat: spot.lat, lon: spot.lon }) }]))
    .filter(({ spot, far }) => far <= spot.radius + Math.min(at.accuracy ?? 0, 100))
    .sort((a, b) => a.far - b.far)[0]?.spot;
}

export const findSpot = (spots: Spot[], name: string): Spot | undefined => spots.find((spot) => placeOf(spot.name) === placeOf(name));

const TYPES: Array<[SpotType, RegExp]> = [
  ['casa', /^casa\b/],
  ['deporte', /gimnasio|\bgym\b|fronton|piscina|polideportivo|pista|cancha|rocodromo|estadio/],
  ['estudio', /biblioteca|estudio|coworking/],
  ['clase', /\buni\b|universidad|facultad|\bclase\b|\baula|academia|instituto/],
  ['trabajo', /trabajo|oficina|curro/],
];
export const typeOf = (name: string): SpotType => TYPES.find(([, words]) => words.test(placeOf(name)))?.[0] ?? 'otro';

/** "a la biblioteca", "al gimnasio", "del frontón". */
export const to = (preposition: 'a' | 'de', name: string): string => `${preposition} ${name}`.replace(/^(a|de) el /, (_, word) => (word === 'a' ? 'al ' : 'del '));

export const figure = (value: number): string => value.toLocaleString('es-ES', { useGrouping: 'always' });
export const sayMinutes = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`);

const end = (visit: Visit, at: number): string => new Date(Math.max(Date.parse(visit.in), Math.min(at, Date.parse(visit.in) + LONGEST))).toISOString();

/** Minutes of that day in the places that match. */
export function minutesAt(doc: SpotsDoc, day: string, which: (spot: Spot) => boolean, now: Date, timeZone: string): number {
  const ids = new Set(doc.spots.filter(which).map(({ id }) => id));
  const [from, until] = [startOfDay(day, timeZone).getTime(), startOfDay(addDays(day, 1), timeZone).getTime()];
  const total = doc.visits
    .filter(({ spot }) => ids.has(spot))
    .reduce((sum, visit) => sum + Math.max(0, Math.min(until, Date.parse(visit.out ?? end(visit, now.getTime()))) - Math.max(from, Date.parse(visit.in))), 0);
  return Math.round(total / MINUTE);
}

/** He is there from `at`. Wherever else he was, he has left. */
function enter(doc: SpotsDoc, id: string, at: string): SpotsDoc {
  const when = Date.parse(at);
  let there = false;
  const visits = doc.visits
    .filter((visit) => when - Date.parse(visit.in) < DAYS * DAY)
    .map((visit) => {
      if (visit.out || Date.parse(visit.in) > when) return visit;
      if (visit.spot === id && when - Date.parse(visit.in) < LONGEST) return ((there = true), visit);
      return { ...visit, out: end(visit, when) };
    });
  // One that waited for the connection is over if he has been somewhere since.
  const next = visits.filter((visit) => Date.parse(visit.in) > when).sort((a, b) => a.in.localeCompare(b.in))[0];
  if (!there) visits.push({ spot: id, in: at, ...(next ? { out: next.in } : {}) });
  return { ...doc, visits, spots: doc.spots.map((spot) => (spot.id === id && !(spot.last! > at) ? { ...spot, last: at } : spot)) };
}

const leave = (doc: SpotsDoc, which: (visit: Visit) => boolean, at: string): SpotsDoc => ({
  ...doc,
  visits: doc.visits.map((visit) => (!visit.out && Date.parse(visit.in) <= Date.parse(at) && which(visit) ? { ...visit, out: end(visit, Date.parse(at)) } : visit)),
});

/** What he had been there before it had a name counts as his visits. */
export function claim(doc: SpotsDoc, { id, lat, lon, radius }: Spot): SpotsDoc {
  if (lat === undefined || lon === undefined) return doc;
  const there = (stay: Stay) => distance(stay, { lat, lon }) <= radius;
  const past = (doc.stays ?? []).filter(there);
  return past.length ? { ...doc, stays: doc.stays!.filter((stay) => !there(stay)), visits: [...doc.visits, ...past.map((stay) => ({ spot: id, in: stay.in, out: stay.out }))].sort((a, b) => a.in.localeCompare(b.in)) } : doc;
}

/** A new one, or the one with that name, which learns where it is. */
export function upsert(doc: SpotsDoc, name: string, where: Where | undefined, type?: SpotType, move = false): { doc: SpotsDoc; spot: Spot } {
  const old = findSpot(doc.spots, name);
  if (!old && doc.spots.length >= 50) throw new ToolError('Ya hay 50 sitios. Borra alguno en Ajustes.');
  const spot: Spot = { ...(old ?? { id: newId(), name, type: type ?? typeOf(name), radius: RADIUS }), ...(type ? { type } : {}) };
  if (where && (move || spot.lat === undefined)) Object.assign(spot, { lat: where.lat, lon: where.lon, radius: Math.min(500, Math.max(spot.radius, Math.round(where.accuracy ?? 0))) });
  return { doc: { ...doc, spots: old ? doc.spots.map((item) => (item.id === old.id ? spot : item)) : [...doc.spots, spot] }, spot };
}

/** At home he may stay all Sunday: only longer than this is a way out that never arrived. */
const LONGEST_HOME = 36 * HOUR;

export interface Presence {
  where: 'casa' | 'fuera' | 'desconocida';
  /** The one of his places where he is, if it is one of them, and what kind it is. */
  place?: string;
  type?: SpotType;
  since?: string;
}
/** Where he is now, as far as his phone has told. What is not known is said to be so. */
export function presence(ctx: Pick<ToolContext, 'docs' | 'now'>): Presence {
  const { spots, visits } = readSpots(ctx);
  const last = [...visits].sort((a, b) => a.in.localeCompare(b.in)).at(-1);
  if (!last) return { where: 'desconocida' };
  const spot = spots.find(({ id }) => id === last.spot);
  const home = spot?.type === 'casa';
  if (last.out) {
    // He left somewhere and has not got anywhere she knows. After a day that says nothing any more.
    return ctx.now.getTime() - Date.parse(last.out) < DAY && spots.some(({ type }) => type === 'casa') ? { where: 'fuera', since: last.out } : { where: 'desconocida' };
  }
  if (ctx.now.getTime() - Date.parse(last.in) > (home ? LONGEST_HOME : LONGEST)) return { where: 'desconocida' };
  return { where: home ? 'casa' : 'fuera', ...(spot ? { place: spot.name, type: spot.type } : {}), since: last.in };
}

// ---------------------------------------------------------------- what comes from his phone

export interface Report {
  que: 'llego' | 'salgo' | 'estoy' | 'coche' | 'salud';
  sitio?: string;
  where?: Where;
  at: Date;
  dia?: string;
  pasos?: number;
  minutos?: number;
  entrenos?: Array<{ tipo: string; minutos: number; inicio?: string }>;
  suenoMinutos?: number;
  frecuencia?: number;
  frecuenciaReposo?: number;
  pesoKg?: number;
  fuente?: string;
}

/** Keeps it and says what to tell him. `spot`: where he has just got. */
export async function report(ctx: ToolContext, { que, sitio, where, at, dia, pasos, minutos, entrenos, suenoMinutos, frecuencia, frecuenciaReposo, pesoKg, fuente }: Report): Promise<{ di?: string; spot?: Spot }> {
  const time = at.toISOString();
  let said: { di?: string; spot?: Spot } = {};
  await editSpots(ctx, (old) => {
    let doc = old;
    said = {};
    if (where) doc = placeHome(doc, where, time);
    if (que === 'salud') {
      const day = dia ?? dayOf(at, ctx.timeZone);
      const kept = doc.health.find((item) => item.day === day);
      const now: Health = {
        ...kept,
        day,
        ...(pasos === undefined ? {} : { steps: Math.round(pasos) }),
        ...(minutos === undefined ? {} : { minutes: Math.round(minutos) }),
        ...(entrenos ? { workouts: entrenos.map(({ tipo, minutos, inicio }) => ({ type: tipo, minutes: Math.round(minutos), ...(inicio ? { start: inicio } : {}) })) } : {}),
        ...(suenoMinutos === undefined ? {} : { sleepMinutes: Math.round(suenoMinutos) }),
        ...(frecuencia === undefined ? {} : { heartRate: Math.round(frecuencia) }),
        ...(frecuenciaReposo === undefined ? {} : { restingHeartRate: Math.round(frecuenciaReposo) }),
        ...(pesoKg === undefined ? {} : { weightKg: Math.round(pesoKg * 100) / 100 }),
        ...(fuente ? { source: fuente.slice(0, 60) } : {}),
      };
      const since = addDays(dayOf(ctx.now, ctx.timeZone), -DAYS);
      said = { di: now.steps === undefined ? 'Apuntado.' : `Apuntado: ${figure(now.steps)} pasos.` };
      return { ...doc, health: [...doc.health.filter((item) => item.day !== day && item.day > since), now].sort((a, b) => a.day.localeCompare(b.day)) };
    }
    if (que === 'coche') {
      said = { di: sitio ? `Coche guardado: ${sitio}.` : 'Coche guardado.' };
      return { ...doc, car: { at: time, ...(where ? { lat: where.lat, lon: where.lon } : {}), ...(sitio ? { note: sitio } : {}) } };
    }
    const found = (sitio ? findSpot(doc.spots, sitio) : undefined) ?? (!sitio && where ? nearest(doc.spots, where) : undefined);
    if (que === 'salgo') {
      const open = doc.visits.filter((visit) => !visit.out && (!found || visit.spot === found.id)).at(-1);
      const spot = found ?? doc.spots.find(({ id }) => id === open?.spot);
      if (!open) {
        // Leaving home is confirmed away even when no arrival was ever
        // recorded (presence desconocida): without this, «salgo de casa»
        // was a no-op and the purifier geofence never fired. Persist the
        // home spot and a closed visit so presence reads «fuera».
        const name = spot?.name ?? sitio;
        if (!name || typeOf(name) !== 'casa') return doc;
        const kept = spot ? { doc, spot } : upsert(doc, name, where);
        said = { di: `Apuntado: has salido de ${kept.spot.name}.` };
        return { ...kept.doc, visits: [...kept.doc.visits, { spot: kept.spot.id, in: time, out: time }] };
      }
      if (!spot) return doc;
      const out = leave(doc, (visit) => visit === open, time);
      const spent = Math.round((Date.parse(end(open, at.getTime())) - Date.parse(open.in)) / MINUTE);
      said = { di: `Apuntado: ${sayMinutes(spent)} en ${spot.name}.` };
      return out;
    }
    if (que === 'estoy') {
      // Far from a place he had not left, he has left it.
      if (where && !found)
        return leave(doc, (visit) => {
          const spot = doc.spots.find(({ id }) => id === visit.spot);
          return spot?.lat !== undefined && distance(where, { lat: spot.lat, lon: spot.lon! }) > spot.radius + (where.accuracy ?? 0);
        }, time);
      if (!found) return doc;
      said = { di: `Estás en ${found.name}.`, spot: found };
      return enter(doc, found.id, time);
    }
    const name = found?.name ?? sitio;
    if (!name) {
      said = { di: 'No tengo guardado este sitio. Dímelo y lo guardo.' };
      return doc;
    }
    const kept = upsert(doc, name, where);
    said = { di: `Apuntado: has llegado ${to('a', kept.spot.name)}.`, spot: kept.spot };
    const next = enter(kept.doc, kept.spot.id, time);
    if (kept.spot.type !== 'casa' || !next.away) return next;
    const { away: _, ...home } = next;
    return home;
  });
  return said;
}

// ---------------------------------------------------------------- far from home

const FAR = 60_000;
export const AWAY_AFTER = 3 * HOUR;

function placeHome(doc: SpotsDoc, where: Where, at: string): SpotsDoc {
  const homes = doc.spots.filter((spot) => spot.type === 'casa' && spot.lat !== undefined);
  if (!homes.length || (where.accuracy ?? 0) > 10_000) return doc;
  if (homes.every((home) => distance(where, { lat: home.lat!, lon: home.lon! }) > FAR)) return doc.away ? doc : { ...doc, away: { since: at, lat: where.lat, lon: where.lon } };
  if (!doc.away) return doc;
  const { away: _, ...home } = doc;
  return home;
}

/** The town at those coordinates, from OpenStreetMap. Rounded to a kilometre: it needs no more. */
async function cityAt(lat: number, lon: number): Promise<string | undefined> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=es&lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`;
    const reply = await fetch(url, { headers: { 'user-agent': 'Helen/1.0 (personal assistant)' }, signal: AbortSignal.timeout(4000) });
    const { address } = (await reply.json()) as { address?: Record<string, string> };
    return (address?.city ?? address?.town ?? address?.village ?? address?.municipality)?.slice(0, 60);
  } catch {
    return undefined;
  }
}

/** Beat of the clock, and after each report: one question for each time he is away. */
export async function tickAway(ctx: ToolContext): Promise<false | void> {
  const due = ({ away }: SpotsDoc) => Boolean(away && !away.told && ctx.now.getTime() - Date.parse(away.since) >= AWAY_AFTER);
  if (!due(readSpots(ctx))) return false;
  const { away, cities = {} } = readSpots(ctx);
  const key = `${away!.lat.toFixed(2)},${away!.lon.toFixed(2)}`;
  const city = cities[key] ?? (await cityAt(away!.lat, away!.lon));
  let mine = false;
  await editSpots(ctx, (doc) => {
    mine = due(doc);
    if (!mine) return doc;
    return { ...doc, away: { ...doc.away!, told: true, ...(city ? { city } : {}) }, ...(city ? { cities: Object.fromEntries(Object.entries({ ...doc.cities, [key]: city }).slice(-30)) } : {}) };
  });
  if (!mine) return;
  await ctx.notify({
    id: `away-${away!.since}`,
    title: city ? `Estás en ${city}` : 'Estás lejos de casa',
    text: '¿Vas de viaje?',
    sensitive: true,
    buttons: [
      { label: 'Sí, de viaje', act: { action: 'trip', yes: true } },
      { label: 'No', act: { action: 'trip', yes: false } },
    ],
  });
}
export const nextAway = (ctx: ToolContext): number => {
  const { away } = readSpots(ctx);
  return away && !away.told ? Date.parse(away.since) + AWAY_AFTER : Infinity;
};

// ---------------------------------------------------------------- by hand and from the card

export async function saveHere(ctx: ToolContext, { as, name, type, ...where }: Where & { as: 'coche' | 'sitio'; name?: string; type?: SpotType }): Promise<void> {
  const at = ctx.now.toISOString();
  if (as === 'sitio' && !name) throw new ToolError('Falta el nombre del sitio.');
  await editSpots(ctx, (doc) => {
    if (as === 'coche') return { ...doc, car: { at, lat: where.lat, lon: where.lon, ...(name ? { note: name } : {}) } };
    const kept = upsert(doc, name!, where, type, true);
    return enter(kept.doc, kept.spot.id, at);
  });
}

export async function saveSpot(ctx: ToolContext, { id, ...spot }: ByHand['spot']): Promise<void> {
  await editSpots(ctx, (doc) => {
    const same = findSpot(doc.spots, spot.name);
    if (same && same.id !== id) throw new ToolError('Ya tienes un sitio con ese nombre.');
    const old = doc.spots.find((item) => item.id === id);
    if (id && !old) throw new ToolError('Ese sitio ya no está.');
    if (!old && doc.spots.length >= 50) throw new ToolError('Ya hay 50 sitios. Borra alguno.');
    const next: Spot = { ...spot, id: old?.id ?? newId(), ...(old?.last ? { last: old.last } : {}) };
    return claim({ ...doc, spots: old ? doc.spots.map((item) => (item === old ? next : item)) : [...doc.spots, next] }, next);
  });
}

export const deleteSpot = async (ctx: ToolContext, id: string): Promise<void> =>
  void (await editSpots(ctx, (doc) => ({ ...doc, spots: doc.spots.filter((spot) => spot.id !== id), visits: doc.visits.filter((visit) => visit.spot !== id) })));

export const forgetCar = async (ctx: ToolContext): Promise<void> => void (await editSpots(ctx, ({ car: _, ...doc }) => doc));

export const answerTrip = async (ctx: ToolContext, yes: boolean): Promise<void> =>
  void (await editSpots(ctx, (doc) => (doc.away ? { ...doc, away: { ...doc.away, trip: yes } } : doc)));

/** What the screens show. */
export function publicPlaces(ctx: ToolContext, often: Often[] = []) {
  const { spots, car, health } = readSpots(ctx);
  const last = health.at(-1);
  if (!spots.length && !car && !last && !often.length) return undefined;
  return { spots, ...(often.length ? { often } : {}), ...(car ? { car } : {}), ...(last ? { health: { day: last.day, steps: last.steps, minutes: last.minutes, sleepMinutes: last.sleepMinutes, heartRate: last.heartRate, restingHeartRate: last.restingHeartRate, weightKg: last.weightKg, source: last.source } } : {}) };
}
