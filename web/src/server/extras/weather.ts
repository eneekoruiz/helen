/** The weather from Open-Meteo, which needs no key. His town is remembered with the rest of what she knows. */
import type { Card } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { NO_MEMORY } from '../docs.ts';
import { ApiError } from '../http.ts';
import { addDays, dayOf, sayDay } from '../time.ts';
import { ToolError, understandSpan, type HelenTool, type ToolContext } from '../tool.ts';
import { mentions } from './shared.ts';

export type Day = Extract<Card, { kind: 'weather' }>['days'][number];
export interface Forecast {
  place: string;
  days: Day[];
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
  const query = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: timeZone,
    forecast_days: String(count),
  });
  const daily = (await getJson(`https://api.open-meteo.com/v1/forecast?${query}`)).daily;
  if (!daily?.time?.length) throw new ToolError('El servicio del tiempo ha contestado vacío.');
  return (daily.time as string[]).map((date, i) => ({
    date,
    min: Math.round(daily.temperature_2m_min[i]),
    max: Math.round(daily.temperature_2m_max[i]),
    rain: Math.round(daily.precipitation_probability_max?.[i] ?? 0),
    sky: skyOf(daily.weather_code[i]),
  }));
}

export async function forecast(place: string, ctx: ToolContext): Promise<Forecast> {
  if (ctx.demo) {
    const today = dayOf(ctx.now, ctx.timeZone);
    const sky: Day['sky'][] = ['nubes', 'lluvia', 'sol', 'sol', 'nubes', 'lluvia', 'sol'];
    return { place, days: sky.map((s, i) => ({ date: addDays(today, i), min: 6 + (i % 3), max: 13 + (i % 4), rain: s === 'lluvia' ? 80 : 10, sky: s })) };
  }
  const found = await locate(place);
  return { place: String(found.name), days: await daysAt(found, ctx.timeZone, 7) };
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

export const weatherTool: HelenTool<{ lugar?: string; cuando?: string; vive_alli?: boolean }> = {
  name: 'el_tiempo',
  description: 'El tiempo de los próximos siete días. «¿Cojo paraguas?» se contesta en una frase. Sin lugar usa su ciudad.',
  status: 'Mirando el tiempo',
  when: (ctx) => mentions(ctx, /tiempo (?:hace|hara|va)|que tiempo|el tiempo en|paragua|llov|lluev|frio|calor|grados|abrig|niev|temperatura|chaqueta/),
  parameters: {
    type: 'object',
    properties: {
      lugar: { type: 'string', maxLength: 60, description: 'Solo si nombra un sitio' },
      cuando: { type: 'string', maxLength: 60, description: 'Sus palabras: «mañana», «el finde»' },
      vive_alli: { type: 'boolean', description: 'true si dice que ese sitio es donde vive' },
    },
  },
  async run({ lugar, cuando, vive_alli }, ctx) {
    const known = cityOf(ctx);
    const wanted = lugar?.trim() || known;
    if (!wanted) throw new ToolError('No sé dónde vive. Pregúntale su ciudad y vuelve a llamar con lugar y vive_alli.');
    const { place, days } = await forecast(wanted, ctx);
    if (lugar && (vive_alli || !known) && !ctx.demo) await remember(place, ctx);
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
