/**
 * Where he goes again and again and she does not know yet. His iPhone tells each place where he has stayed a while; here
 * they are put together and, when one repeats, he is asked what it is. One tap makes it one of his places.
 */
import type { Often, Spot, SpotType } from '../lib/contract.ts';
import { env } from './env.ts';
import { claim, distance, editSpots, findSpot, nearest, readSpots, sayMinutes, upsert, type Stay, type Where } from './spots.ts';
import { DAY, dayOf, HOUR, instant, MINUTE, sayWhen } from './time.ts';
import { ToolError, type ToolContext } from './tool.ts';

/** Metres: close enough to be the same one. */
const NEAR = 150;
/** Less than this is passing by. */
const LEAST = 20 * MINUTE;
/** Different days before it is one that repeats. */
const TIMES = 3;
const KEEP = 30 * DAY;
/** What one of them is called until he says another thing. */
const NAMES: Record<SpotType, string> = { casa: 'casa', deporte: 'gimnasio', trabajo: 'trabajo', clase: 'clase', estudio: 'biblioteca', otro: 'otro sitio' };

/** He was there while everybody sleeps. */
const slept = (stay: Stay, timeZone: string): boolean => {
  const four = instant(dayOf(stay.out, timeZone), 4, 0, timeZone).getTime();
  return Date.parse(stay.in) <= four && four <= Date.parse(stay.out);
};

/** The ones that repeat, the most visited first, without the ones he already has or does not want. */
export function often(ctx: ToolContext): Often[] {
  const { spots, stays = [], asked = [] } = readSpots(ctx);
  const home = spots.some(({ type, lat }) => type === 'casa' && lat !== undefined);
  const groups: Array<{ lat: number; lon: number; stays: Stay[] }> = [];
  for (const stay of stays) {
    const near = groups.find((one) => distance(one, stay) <= NEAR);
    if (!near) {
      groups.push({ lat: stay.lat, lon: stay.lon, stays: [stay] });
      continue;
    }
    near.stays.push(stay);
    near.lat += (stay.lat - near.lat) / near.stays.length;
    near.lon += (stay.lon - near.lon) / near.stays.length;
  }
  return groups
    .filter((one) => !nearest(spots, one) && !asked.some(({ no, ...at }) => no && distance(at, one) <= NEAR))
    .map(({ lat, lon, stays }) => {
      const minutes = Math.round(stays.reduce((sum, stay) => sum + Date.parse(stay.out) - Date.parse(stay.in), 0) / stays.length / MINUTE);
      const type: SpotType = !home && stays.some((stay) => slept(stay, ctx.timeZone)) ? 'casa' : minutes >= 240 ? 'trabajo' : 'otro';
      return { id: `${lat.toFixed(4)},${lon.toFixed(4)}`, lat, lon, days: new Set(stays.map((stay) => dayOf(stay.in, ctx.timeZone))).size, minutes, last: stays.map(({ out }) => out).sort().at(-1)!, type };
    })
    .filter(({ days }) => days >= TIMES)
    .sort((a, b) => b.days - a.days);
}

/** His phone says where he has been and for how long. In one of his places it only fills the gap, if nobody saw him arrive. */
export async function stayed(ctx: ToolContext, where: Where, from: Date, to: Date): Promise<void> {
  if (to.getTime() - from.getTime() < LEAST || to.getTime() - from.getTime() > 3 * DAY || (where.accuracy ?? 0) > 300) return;
  const stay: Stay = { lat: where.lat, lon: where.lon, in: from.toISOString(), out: to.toISOString() };
  await editSpots(ctx, (doc) => {
    const spot = nearest(doc.spots, where);
    if (!spot) return { ...doc, stays: [...(doc.stays ?? []).filter((one) => ctx.now.getTime() - Date.parse(one.out) < KEEP && one.in !== stay.in), stay].slice(-150) };
    const seen = doc.visits.some((visit) => visit.spot === spot.id && Date.parse(visit.in) < to.getTime() && (!visit.out || Date.parse(visit.out) > from.getTime()));
    return seen ? doc : { ...doc, visits: [...doc.visits, { spot: spot.id, in: stay.in, out: stay.out }].sort((a, b) => a.in.localeCompare(b.in)) };
  });
  const { asked = [] } = readSpots(ctx);
  const one = often(ctx).find((place) => !asked.some((old) => distance(old, place) <= NEAR));
  if (!one) return;
  await editSpots(ctx, (doc) => ({ ...doc, asked: [...(doc.asked ?? []), { lat: one.lat, lon: one.lon }].slice(-100) }));
  const act = (type?: SpotType) => ({ action: 'often' as const, id: one.id, ...(type ? { type } : {}) });
  await ctx.notify({
    id: `sitio-${one.id}`,
    title: one.type === 'casa' ? '¿Esta es tu casa?' : 'Un sitio que repites',
    text: `Has estado ${one.days} días en un sitio que no tengo guardado, ${sayMinutes(one.minutes)} cada vez. La última acabó ${sayWhen(one.last, false, ctx.now, ctx.timeZone)}. ${one.type === 'casa' ? 'Si lo guardo, sé cuándo estás en casa.' : '¿Qué es?'}`,
    buttons: [
      ...(one.type === 'casa' ? [{ label: 'Es mi casa', act: act('casa') }] : [{ label: 'El gimnasio', act: act('deporte') }, { label: 'El trabajo', act: act('trabajo') }, { label: 'Clase', act: act('clase') }]),
      ...(env.address ? [{ label: 'Verlo y ponerle nombre', url: `${env.address}/settings#sitios` }] : []),
      { label: 'No me preguntes por él', act: act() },
    ],
    sensitive: true,
  });
}

/** Beat of the clock: a month later, the ones without a name are forgotten. */
export async function forgetStays(ctx: ToolContext): Promise<false | void> {
  const old = ({ out }: Stay) => ctx.now.getTime() - Date.parse(out) >= KEEP;
  if (!readSpots(ctx).stays?.some(old)) return false;
  await editSpots(ctx, (doc) => ({ ...doc, stays: doc.stays?.filter((stay) => !old(stay)) }));
}

/** What he has answered. Without a type, she does not ask about it again nor keep it. */
export async function settleOften(ctx: ToolContext, id: string, type?: SpotType): Promise<Spot | undefined> {
  const [lat = NaN, lon = NaN] = id.split(',').map(Number);
  const one = often(ctx).find((place) => distance(place, { lat, lon }) <= NEAR);
  if (!one) throw new ToolError('Ese sitio ya no está en la lista.');
  let spot: Spot | undefined;
  await editSpots(ctx, (doc) => {
    if (!type) return { ...doc, stays: doc.stays?.filter((stay) => distance(stay, one) > NEAR), asked: [...(doc.asked ?? []).filter((old) => distance(old, one) > NEAR), { lat: one.lat, lon: one.lon, no: true as const }].slice(-100) };
    // With that name there may be another one somewhere else: this is a second one.
    let name = NAMES[type];
    for (let n = 2; findSpot(doc.spots, name)?.lat !== undefined; n += 1) name = `${NAMES[type]} ${n}`;
    const kept = upsert(doc, name, { lat: one.lat, lon: one.lon }, type);
    spot = kept.spot;
    return claim(kept.doc, kept.spot);
  });
  return spot;
}
