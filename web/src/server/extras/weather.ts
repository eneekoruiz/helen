/** The weather from Open-Meteo, which needs no key. His town is remembered with the rest of what she knows. */
import type { Card } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { NO_MEMORY } from '../docs.ts';
import { ApiError } from '../http.ts';
import { addDays, clock, dayOf, HOUR, instant, sayDay, startOfDay, wall } from '../time.ts';
import { ToolError, understandSpan, type HelenTool, type ToolContext } from '../tool.ts';
import { isOn } from './details.ts';
import { mentions } from './shared.ts';

export type Day = Extract<Card, { kind: 'weather' }>['days'][number];
export interface Forecast {
  place: string;
  days: Day[];
  /** Hour by hour, in his time: "2026-12-22T14:00". */
  hours: Array<{ at: string; temp: number; rain: number; damp: number; light: boolean }>;
}

/** WMO weather codes. */
export function skyOf(code: number): Day['sky'] {
  if (code >= 95) return 'tormenta';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'nieve';
  if (code >= 51) return 'lluvia';
  if (code >= 45) return 'niebla';
  return code >= 2 ? 'nubes' : 'sol';
}

async function getJson(url: string): Promise<any> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok) return await res.json();
  } catch {
    // Said below.
  }
  throw new ApiError(502, 'internal', 'El servicio del tiempo no contesta ahora.');
}

export async function locate(place: string): Promise<{ name: string; latitude: number; longitude: number; timezone?: string }> {
  const found = (await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=${encodeURIComponent(place)}`)).results?.[0];
  if (!found) throw new ToolError(`No encuentro ningún sitio llamado «${place}». Pregúntale el pueblo o la ciudad.`);
  return found;
}

/** Open-Meteo reaches sixteen days at most. */
export async function daysAt({ latitude, longitude }: { latitude: number; longitude: number }, timeZone: string, count: number): Promise<Day[]> {
  return (await askSky({ latitude, longitude }, timeZone, count)).days;
}

async function askSky({ latitude, longitude }: { latitude: number; longitude: number }, timeZone: string, count: number, hourly?: string): Promise<{ days: Day[]; hourly?: any }> {
  const query = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    ...(hourly ? { hourly } : {}),
    timezone: timeZone,
    forecast_days: String(count),
  });
  const found = await getJson(`https://api.open-meteo.com/v1/forecast?${query}`);
  const { daily } = found;
  if (!daily?.time?.length) throw new ToolError('El servicio del tiempo ha contestado vacío.');
  return {
    hourly: found.hourly,
    days: (daily.time as string[]).map((date, i) => ({
      date,
      min: Math.round(daily.temperature_2m_min[i]),
      max: Math.round(daily.temperature_2m_max[i]),
      rain: Math.round(daily.precipitation_probability_max?.[i] ?? 0),
      sky: skyOf(daily.weather_code[i]),
    })),
  };
}

export async function forecast(place: string, ctx: ToolContext): Promise<Forecast> {
  if (ctx.demo) {
    const today = dayOf(ctx.now, ctx.timeZone);
    const sky: Day['sky'][] = ['nubes', 'lluvia', 'sol', 'sol', 'nubes', 'lluvia', 'sol'];
    const days = sky.map((s, i) => ({ date: addDays(today, i), min: 6 + (i % 3), max: 13 + (i % 4), rain: s === 'lluvia' ? 80 : 10, sky: s }));
    const hours = days.flatMap(({ date, min, max, rain }) => Array.from({ length: 24 }, (_, h) => ({ at: `${date}T${String(h).padStart(2, '0')}:00`, temp: h >= 12 && h < 18 ? max : min + 2, rain, damp: rain > 50 ? 90 : 60, light: h >= 8 && h < 19 })));
    return { place, days, hours };
  }
  const found = await locate(place);
  const { days, hourly } = await askSky(found, ctx.timeZone, 7, 'temperature_2m,precipitation_probability,relative_humidity_2m,is_day');
  return {
    place: String(found.name),
    days,
    hours: ((hourly?.time ?? []) as string[]).map((at, i) => ({
      at,
      temp: Math.round(hourly.temperature_2m[i]),
      rain: Math.round(hourly.precipitation_probability?.[i] ?? 0),
      damp: Math.round(hourly.relative_humidity_2m?.[i] ?? 60),
      light: Boolean(hourly.is_day?.[i]),
    })),
  };
}

const CITY = /^(?:su ciudad para el tiempo es|vive en) (.+?)\.?$/i;

export function cityOf(ctx: ToolContext): string | null {
  for (const { text } of [...ctx.docs.read('memory', NO_MEMORY).facts].reverse()) {
    const found = CITY.exec(text);
    if (found) return found[1]!.split(/,| y /)[0]!.trim();
  }
  return null;
}

async function remember(city: string, ctx: ToolContext): Promise<void> {
  await ctx.docs.update('memory', NO_MEMORY, ({ facts }) => ({
    facts: [...facts.filter((fact) => !/^su ciudad para el tiempo es/i.test(fact.text)), { id: newId(), text: `Su ciudad para el tiempo es ${city}`, at: ctx.now.toISOString() }],
  }));
}

/** It rains as he comes back: at the end of the last thing of the day, or at eight. Null when it does not. */
export async function rainOnTheWayBack(ctx: ToolContext, { hours }: Forecast): Promise<string | null> {
  if (!isOn(ctx, 'umbrella')) return null;
  const today = dayOf(ctx.now, ctx.timeZone);
  const events = await ctx.calendar.between(startOfDay(today, ctx.timeZone), startOfDay(addDays(today, 1), ctx.timeZone));
  const last = Math.max(0, ...events.filter((event) => !event.allDay).map((event) => Date.parse(event.end)));
  const back = last && dayOf(last, ctx.timeZone) === today ? new Date(last) : instant(today, 20, 0, ctx.timeZone);
  if (back <= ctx.now) return null;
  const at = `${today}T${String(wall(back, ctx.timeZone).hh).padStart(2, '0')}:00`;
  return hours.some((hour) => hour.at === at && hour.rain >= 45) ? clock(back, ctx.timeZone) : null;
}

type Hour = Forecast['hours'][number];

/** The best run of `long` hours that pass, from the next one on. */
function best(hours: Hour[], from: string, long: number, passes: (hour: Hour) => boolean, score: (hour: Hour) => number): Hour | null {
  let found: Hour | null = null;
  let top = -Infinity;
  for (let i = 0; i + long <= hours.length; i += 1) {
    const slot = hours.slice(i, i + long);
    if (slot[0]!.at <= from || slot[0]!.at.slice(0, 10) !== slot.at(-1)!.at.slice(0, 10) || !slot.every(passes)) continue;
    const value = slot.reduce((sum, hour) => sum + score(hour), 0);
    if (value > top) [found, top] = [slot[0]!, value];
  }
  return found;
}

/** When to hang the washing or to go for a run, as he would read it. */
async function bestTime(what: 'tender' | 'correr', { hours }: Forecast, ctx: ToolContext): Promise<string> {
  if (!isOn(ctx, what === 'tender' ? 'laundry' : 'run')) throw new ToolError('Eso está apagado en Ajustes.');
  const now = wall(ctx.now, ctx.timeZone);
  const from = `${now.day}T${String(now.hh).padStart(2, '0')}:00`;
  const today = now.day;
  const say = (hour: Hour) => `${sayDay(hour.at.slice(0, 10), today)} a las ${Number(hour.at.slice(11, 13))}:00`;
  if (what === 'tender') {
    const found = best(hours.filter((hour) => hour.at < `${addDays(today, 4)}`), from, 4, (hour) => hour.light && hour.rain < 25, (hour) => 2 * hour.temp - hour.damp - hour.rain);
    return found ? `Tiende ${say(found)}: cuatro horas de luz sin lluvia.` : 'En los próximos días no veo un hueco seco para tender.';
  }
  const busy = (await ctx.calendar.between(ctx.now, startOfDay(addDays(today, 2), ctx.timeZone))).filter((event) => !event.allDay);
  const free = (hour: Hour) => {
    const start = instant(hour.at.slice(0, 10), Number(hour.at.slice(11, 13)), 0, ctx.timeZone).getTime();
    return !busy.some((event) => Date.parse(event.start) < start + HOUR && Date.parse(event.end) > start);
  };
  const fits = (hour: Hour) => hour.light && hour.rain < 30 && hour.temp >= 3 && hour.temp <= 28 && free(hour);
  // Today if there is any hour left, otherwise tomorrow.
  const found = [today, addDays(today, 1)].reduce<Hour | null>((chosen, day) => chosen ?? best(hours.filter((hour) => hour.at.startsWith(day)), from, 1, fits, (hour) => -Math.abs(hour.temp - 16) - hour.rain / 10), null);
  return found ? `Sal a correr ${say(found)}: ${found.temp} grados, sin lluvia y con luz.` : 'Ni hoy ni mañana veo una buena hora para correr.';
}

export const weatherTool: HelenTool<{ lugar?: string; cuando?: string; vive_alli?: boolean; para?: 'tender' | 'correr' }> = {
  name: 'el_tiempo',
  description: 'El tiempo de los próximos siete días. «¿Cojo paraguas?» se contesta en una frase. Sin lugar usa su ciudad. Con para: cuándo tender la lavadora o a qué hora salir a correr.',
  status: 'Mirando el tiempo',
  when: (ctx) => mentions(ctx, /tiempo (?:hace|hara|va)|que tiempo|el tiempo en|paragua|llov|lluev|frio|calor|grados|abrig|niev|temperatura|chaqueta|tiendo|tender|lavadora|correr|corro/),
  parameters: {
    type: 'object',
    properties: {
      lugar: { type: 'string', maxLength: 60, description: 'Solo si nombra un sitio' },
      cuando: { type: 'string', maxLength: 60, description: 'Sus palabras: «mañana», «el finde»' },
      vive_alli: { type: 'boolean', description: 'true si dice que ese sitio es donde vive' },
      para: { type: 'string', enum: ['tender', 'correr'] },
    },
  },
  async run({ lugar, cuando, vive_alli, para }, ctx) {
    const known = cityOf(ctx);
    const wanted = lugar?.trim() || known;
    if (!wanted) throw new ToolError('No sé dónde vive. Pregúntale su ciudad y vuelve a llamar con lugar y vive_alli.');
    const found = await forecast(wanted, ctx);
    const { place, days } = found;
    if (lugar && (vive_alli || !known) && !ctx.demo) await remember(place, ctx);
    if (para) {
      const when = await bestTime(para, found, ctx);
      return { result: { lugar: place, cuando: when }, done: when };
    }
    const today = dayOf(ctx.now, ctx.timeZone);
    const span = cuando ? understandSpan(cuando, ctx) : null;
    const chosen = span ? days.filter((d) => d.date >= dayOf(span.from, ctx.timeZone) && d.date <= dayOf(new Date(span.to.getTime() - 1), ctx.timeZone)) : days.slice(0, 3);
    if (!chosen.length) throw new ToolError('Solo tengo el tiempo de los próximos siete días.');
    return {
      result: { lugar: place, dias: chosen.map((d) => ({ dia: sayDay(d.date, today), cielo: d.sky, min: d.min, max: d.max, prob_lluvia: d.rain, paraguas: d.rain >= 45 })) },
      cards: [{ kind: 'weather', place, days: chosen }],
    };
  },
};
