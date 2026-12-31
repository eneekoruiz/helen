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
/**
 * Home is the house, not the neighbourhood (Eneko, 2026-12-31): he is only
 * confirmed home when distance + accuracy fits in 60 m, and only confirmed
 * out when distance − accuracy passes 120 m. Between the two he is in the
 * neighbourhood band: unknown, and nothing acts on it. Accuracy never widens
 * a fence; a vague fix confirms less, never more.
 */
export const HOME_RADIUS = 60;
export const HOME_EXIT = 120;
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

/** The radius that counts: home never more than 60 m, whatever was saved before. */
export const effectiveRadius = (spot: Spot): number => (spot.type === 'casa' ? Math.min(spot.radius || HOME_RADIUS, HOME_RADIUS) : spot.radius);
const normalizedRadius = (type: SpotType, radius: number): number => (type === 'casa' ? Math.min(radius || HOME_RADIUS, HOME_RADIUS) : radius);

export type HomeVerdict = 'casa' | 'fuera' | 'desconocida';
/**
 * The precise home fence. `casa` only when the whole accuracy circle fits in
 * the effective radius; `fuera` only past the 120 m exit hysteresis; the band
 * between (the neighbourhood, or a fix too vague to tell) is `desconocida`.
 * Without coordinates, or without a home placed on the map, it says so.
 */
export function homeVerdict(spots: Spot[], at?: Where): HomeVerdict {
  const homes = spots.filter((spot) => spot.type === 'casa' && spot.lat !== undefined && spot.lon !== undefined);
  if (!at || !homes.length) return 'desconocida';
  const accuracy = Math.max(0, at.accuracy ?? 0);
  const far = homes.map((home) => ({ home, metres: distance(at, { lat: home.lat!, lon: home.lon! }) }));
  if (far.some(({ home, metres }) => metres + accuracy <= effectiveRadius(home))) return 'casa';
  if (far.every(({ metres }) => metres - accuracy > HOME_EXIT)) return 'fuera';
  return 'desconocida';
}

/** The closest one he is confirmed inside of. Accuracy never widens a place. */
export function nearest(spots: Spot[], at: Where): Spot | undefined {
  const accuracy = Math.max(0, at.accuracy ?? 0);
  return spots
    .flatMap((spot) => (spot.lat === undefined || spot.lon === undefined ? [] : [{ spot, far: distance(at, { lat: spot.lat, lon: spot.lon }) }]))
    .filter(({ spot, far }) => far + accuracy <= effectiveRadius(spot))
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
export function claim(doc: SpotsDoc, spot: Spot): SpotsDoc {
  const { id, lat, lon } = spot;
  if (lat === undefined || lon === undefined) return doc;
  const there = (stay: Stay) => distance(stay, { lat, lon }) <= effectiveRadius(spot);
  const past = (doc.stays ?? []).filter(there);
  return past.length ? { ...doc, stays: doc.stays!.filter((stay) => !there(stay)), visits: [...doc.visits, ...past.map((stay) => ({ spot: id, in: stay.in, out: stay.out }))].sort((a, b) => a.in.localeCompare(b.in)) } : doc;
}

/** A new one, or the one with that name, which learns where it is. */
export function upsert(doc: SpotsDoc, name: string, where: Where | undefined, type?: SpotType, move = false): { doc: SpotsDoc; spot: Spot } {
  const old = findSpot(doc.spots, name);
  if (!old && doc.spots.length >= 50) throw new ToolError('Ya hay 50 sitios. Borra alguno en Ajustes.');
  const kind = type ?? old?.type ?? typeOf(name);
  const spot: Spot = { ...(old ?? { id: newId(), name, type: kind, radius: normalizedRadius(kind, RADIUS) }), type: kind };
  // A vague fix never widens the fence, and home is normalized to 60 m even
  // when an older, wider radius is still saved.
  spot.radius = normalizedRadius(kind, spot.radius);
  if (where && (move || spot.lat === undefined)) Object.assign(spot, { lat: where.lat, lon: where.lon });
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

/**
 * Keeps it and says what to tell him. `spot`: where he has just got. `home`:
 * the precise fence's verdict for the purifier (`desconocida` acts on
 * nothing); `precise` is false when it rests on the signal's word alone.
 */
export async function report(
  ctx: ToolContext,
  { que, sitio, where, at, dia, pasos, minutos, entrenos, suenoMinutos, frecuencia, frecuenciaReposo, pesoKg, fuente }: Report,
): Promise<{ di?: string; spot?: Spot; home?: HomeVerdict; precise?: boolean }> {
  const time = at.toISOString();
  let said: { di?: string; spot?: Spot; home?: HomeVerdict; precise?: boolean } = {};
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
    // The precise home fence decides casa/fuera whenever coordinates and a
    // placed home exist; the signal's word alone is only compatibility, and
    // is marked as not precise. The neighbourhood band confirms neither.
    const placedHome = doc.spots.some((spot) => spot.type === 'casa' && spot.lat !== undefined && spot.lon !== undefined);
    const verdict = where && placedHome ? homeVerdict(doc.spots, where) : undefined;
    const precise = verdict !== undefined;
    const compat = precise ? '' : ' (sin coordenadas precisas de casa: compatibilidad, no geovalla precisa)';
    const homeNamed = found ? found.type === 'casa' : sitio !== undefined && typeOf(sitio) === 'casa';
    const barrio = 'Estás por el barrio, en la banda de la geovalla de casa: todavía no consta que estés en casa, así que no apunto la llegada ni toco el purificador.';
    const leaveFar = (from: SpotsDoc): SpotsDoc =>
      where
        ? leave(from, (visit) => {
            const spot = from.spots.find(({ id }) => id === visit.spot);
            if (!spot || spot.lat === undefined || spot.lon === undefined) return false;
            const threshold = spot.type === 'casa' ? HOME_EXIT : effectiveRadius(spot);
            return distance(where, { lat: spot.lat, lon: spot.lon }) - Math.max(0, where.accuracy ?? 0) > threshold;
          }, time)
        : from;
    if (que === 'salgo') {
      if (homeNamed && verdict === 'desconocida') {
        said = { di: 'Sigues dentro de la banda de la geovalla de casa (barrio o ubicación imprecisa): no confirmo que hayas salido ni pongo el purificador en turbo.', home: 'desconocida', precise };
        return doc;
      }
      if (homeNamed && verdict === 'casa') {
        said = { di: 'Las coordenadas precisas te sitúan todavía en casa: no confirmo la salida.', home: 'casa', precise };
        return doc;
      }
      const open = doc.visits.filter((visit) => !visit.out && (!found || visit.spot === found.id)).at(-1);
      const spot = found ?? doc.spots.find(({ id }) => id === open?.spot);
      const away: HomeVerdict = homeNamed || !where ? 'fuera' : (verdict ?? 'fuera');
      if (!open) {
        // Leaving home is confirmed away even when no arrival was ever
        // recorded (presence desconocida): without this, «salgo de casa»
        // was a no-op and the purifier geofence never fired. Persist the
        // home spot and a closed visit so presence reads «fuera». The exit
        // point never teaches where home is.
        const name = spot?.name ?? sitio;
        if (!name || (spot ? spot.type !== 'casa' : typeOf(name) !== 'casa')) return doc;
        const kept = spot ? { doc, spot } : upsert(doc, name, undefined, 'casa');
        said = { di: `Apuntado: has salido de ${kept.spot.name}.${compat}`, home: 'fuera', precise };
        return { ...kept.doc, visits: [...kept.doc.visits, { spot: kept.spot.id, in: time, out: time }] };
      }
      if (!spot) return doc;
      const out = leave(doc, (visit) => visit === open, time);
      const spent = Math.round((Date.parse(end(open, at.getTime())) - Date.parse(open.in)) / MINUTE);
      said = { di: `Apuntado: ${sayMinutes(spent)} en ${spot.name}.${spot.type === 'casa' ? compat : ''}`, home: spot.type === 'casa' ? 'fuera' : away, precise };
      return out;
    }
    if (que === 'estoy') {
      if (homeNamed && verdict && verdict !== 'casa') {
        if (verdict === 'fuera') {
          said = { di: 'Las coordenadas precisas te sitúan fuera de casa, no en casa.', home: 'fuera', precise };
          return leaveFar(doc);
        }
        said = { di: barrio, home: 'desconocida', precise };
        return leaveFar(doc);
      }
      if (!found) {
        // A precise fix at home enters even when the arrival was rejected
        // from the neighbourhood: the next precise signal puts sleep on in
        // real time. A precise fix away leaves, past the exit hysteresis.
        const home = verdict === 'casa' ? doc.spots.find((spot) => spot.type === 'casa' && spot.lat !== undefined) : undefined;
        if (home) {
          said = { di: `Estás en ${home.name}.`, spot: home, home: 'casa', precise };
          const next = enter(doc, home.id, time);
          if (!next.away) return next;
          const { away: _, ...back } = next;
          return back;
        }
        if (verdict === 'desconocida') said = { di: barrio, home: 'desconocida', precise };
        else if (verdict === 'fuera') said = { home: 'fuera', precise };
        return leaveFar(doc);
      }
      const kept = found.type === 'casa' && where && found.lat === undefined ? upsert(doc, found.name, where, 'casa') : { doc, spot: found };
      said = { di: `Estás en ${kept.spot.name}.${kept.spot.type === 'casa' ? compat : ''}`, spot: kept.spot, home: kept.spot.type === 'casa' ? 'casa' : 'fuera', precise };
      const next = enter(kept.doc, kept.spot.id, time);
      if (kept.spot.type !== 'casa' || !next.away) return next;
      const { away: _, ...back } = next;
      return back;
    }
    if (homeNamed && verdict && verdict !== 'casa') {
      if (verdict === 'fuera') {
        said = { di: 'No consta que estés en casa: las coordenadas precisas te sitúan fuera de la geovalla precisa de casa. No apunto la llegada a casa.', home: 'fuera', precise };
        return leaveFar(doc);
      }
      said = { di: barrio, home: 'desconocida', precise };
      return doc;
    }
    const name = found?.name ?? sitio;
    if (!name) {
      if (verdict === 'desconocida') {
        said = { di: barrio, home: 'desconocida', precise };
        return doc;
      }
      said = { di: 'No tengo guardado este sitio. Dímelo y lo guardo.', ...(verdict === 'fuera' ? { home: 'fuera' as const, precise } : {}) };
      return verdict === 'fuera' ? leaveFar(doc) : doc;
    }
    const kept = upsert(doc, name, where);
    said = {
      di: `Apuntado: has llegado ${to('a', kept.spot.name)}.${kept.spot.type === 'casa' ? compat : ''}`,
      spot: kept.spot,
      home: kept.spot.type === 'casa' ? 'casa' : 'fuera',
      precise,
    };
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
    const next: Spot = { ...spot, radius: normalizedRadius(spot.type, spot.radius), id: old?.id ?? newId(), ...(old?.last ? { last: old.last } : {}) };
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
