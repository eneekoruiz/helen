/** POST /api/aqui: what his iPhone tells by itself (shortcuts, or an app): where he is, where the car is and what Health counts. */
import { z } from 'zod';
import { bearer } from './askRoute.ts';
import { createContext, type Context } from './context.ts';
import { arrived } from './extras/arrive.ts';
import { stayed } from './frecuentes.ts';
import { ApiError, json, limit, readJson, requireSameOrigin, route } from './http.ts';
import { open } from './session.ts';
import { writeWeight } from './cuerpo.ts';
import { alive, moved, readReglas, tickReglas } from './reglas.ts';
import { philipsGeofence } from './philips.ts';
import { homeArrivalPcOff } from './pcCasa.ts';
import { report, tickAway } from './spots.ts';
import { routines } from './tick.ts';
import { DAY, MINUTE, saidAt } from './time.ts';

/** Shortcuts sends figures as text, the Spanish way: "1.234" steps, "1234,5". An empty one is one that is not there. */
const figure = (min: number, max: number, thousands = true) =>
  z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    let text = value.replace(/\s/g, '');
    if (!text) return undefined;
    if (thousands && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, '');
    text = text.replace(',', '.');
    return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : value;
  }, z.number().min(min).max(max).optional());
const text = (max: number) => z.string().trim().max(max).optional();

export const hereBody = z.object({
  /** movimiento: he has just moved, at `cuando`. quieto: he has been still since then. estancia: he was there from `desde` until `cuando`. despierto: he has stopped his alarm, or his phone knows that he is up. */
  que: z.enum(['llego', 'salgo', 'estoy', 'coche', 'salud', 'movimiento', 'quieto', 'estancia', 'despierto']),
  /** The phone itself tells him that he has been sitting too long. */
  avisa: z.boolean().optional(),
  sitio: text(60),
  // A dot in a coordinate is never for thousands.
  lat: figure(-90, 90, false),
  lon: figure(-180, 180, false),
  exactitud: figure(0, 1_000_000),
  cuando: z.union([z.iso.datetime({ offset: true }), z.literal('')]).optional(),
  desde: z.iso.datetime({ offset: true }).optional(),
  dia: z.union([z.iso.date(), z.literal('')]).optional(),
  pasos: figure(0, 200_000),
  minutos: figure(0, 1440),
  entrenos: z.array(z.object({ tipo: z.string().trim().min(1).max(60), minutos: z.preprocess((value) => (typeof value === 'string' ? Number(value.replace(',', '.')) : value), z.number().min(0).max(1440)), inicio: z.iso.datetime({ offset: true }).optional() })).max(30).optional(),
  // Watch and phone health (38): sleep, heart rate and body weight, when the device sends them.
  sueno_minutos: figure(0, 1440),
  frecuencia: figure(20, 240),
  frecuencia_reposo: figure(20, 200),
  peso_kg: figure(20, 400),
  fuente: text(60),
});

/** Keeps what has been told about where he is or how his day goes, and tells him whatever was waiting for that. */
export async function takeIn(ctx: Context, told: z.infer<typeof hereBody>): Promise<{ di?: string }> {
  const { que, sitio, lat, lon, exactitud, cuando, dia, pasos, minutos, entrenos, sueno_minutos, frecuencia, frecuencia_reposo, peso_kg, fuente, avisa, desde } = told;
  const where = lat === undefined || lon === undefined || (!lat && !lon) ? undefined : { lat, lon, accuracy: exactitud };
  if (['llego', 'estoy', 'coche'].includes(que) && !sitio && !where) throw new ApiError(400, 'internal', 'Falta el sitio o la ubicación.', { retry: false });
  if (que === 'salud' && pasos === undefined && minutos === undefined && !entrenos?.length && sueno_minutos === undefined && frecuencia === undefined && peso_kg === undefined) throw new ApiError(400, 'internal', 'Faltan los pasos, los minutos, los entrenos, el sueño, la frecuencia o el peso.', { retry: false });
  // One that waited for the connection counts from when it happened, within a week.
  const then = saidAt(cuando || undefined);
  const at = then && ctx.now.getTime() - then.getTime() < 7 * DAY && then <= ctx.now ? then : ctx.now;
  if (que === 'movimiento' || que === 'quieto' || que === 'despierto') {
    // The good morning goes out now, not when somebody next looks at the clock.
    if (que === 'despierto' ? await alive(ctx, at) : await moved(ctx, at, avisa)) await routines(ctx);
    await tickReglas(ctx);
    return {};
  }
  if (que === 'estancia') {
    const from = new Date(desde ?? NaN);
    if (!where || !(from < at)) throw new ApiError(400, 'internal', 'Falta la ubicación, o desde cuándo.', { retry: false });
    await stayed(ctx, where, from, at);
    await tickReglas(ctx);
    return {};
  }
  let { di, spot, home, precise } = await report(ctx, { que, sitio: sitio || undefined, where, at, dia: dia || undefined, pasos, minutos, entrenos, suenoMinutos: sueno_minutos, frecuencia, frecuenciaReposo: frecuencia_reposo, pesoKg: peso_kg, fuente: fuente || undefined });
  if (que === 'salud' && peso_kg !== undefined) await writeWeight(ctx, dia || at.toISOString().slice(0, 10), peso_kg).catch(() => false);
  // Getting somewhere, or leaving it, is having moved. Only if somebody is counting it.
  if ((que === 'llego' || que === 'salgo') && readReglas(ctx.docs).move) await moved(ctx, at, readReglas(ctx.docs).move!.local);
  // What he asked to be reminded of there. Not for an arrival that is told long after.
  if (spot && ctx.now.getTime() - at.getTime() < 30 * MINUTE) {
    const due = await arrived(spot.name, ctx);
    if (due) {
      di = due;
      await ctx.notify({ id: `arrive-${spot.id}-${at.toISOString()}`, title: 'Has llegado', text: due, sensitive: true, loud: true });
    }
  }
  // Geofence for the purifier: home confirmed → sleep, away confirmed →
  // turbo, the neighbourhood band → nothing. `report` decides with the
  // precise fence (60 m in, 120 m out, accuracy never widening); the
  // signal's word alone never confirms home when coordinates say otherwise.
  // A fresh `estoy` is evaluated too, so the first precise fix at home after
  // a rejected neighbourhood arrival puts sleep on in real time, and the
  // first precise fix away puts turbo on. A failure is told, never
  // swallowed as done.
  if ((que === 'llego' || que === 'salgo' || que === 'estoy') && home && ctx.now.getTime() - at.getTime() < 30 * MINUTE) {
    try {
      const done = await philipsGeofence(ctx.docs, home);
      if (done.acted) di = [di, `${done.name} en modo ${done.mode === 'sleep' ? 'sueño' : 'turbo'}, comprobado.`].filter(Boolean).join(' ');
      else if (done.already && que !== 'estoy') di = [di, `${done.name} ya estaba en modo ${done.mode === 'sleep' ? 'sueño' : 'turbo'}, comprobado; no lo he tocado.`].filter(Boolean).join(' ');
    } catch (error) {
      await ctx.notify({
        id: `philips-geofence-${at.toISOString()}`,
        title: 'No he podido poner el purificador',
        text: error instanceof Error ? error.message : 'Philips no ha contestado: el purificador consta como estaba.',
        loud: true,
      });
    }
  }
  // Home computer off on arrival (Eneko, 2027-01-01, standing consent in
  // pcCasa.ts): only a fresh, precise home confirmation — never the
  // neighbourhood band, unknown, away, the signal's word alone, or
  // leaving (nothing is turned on). Ordered is not off: pcCasa verifies
  // by disconnection on the heartbeat.
  if ((que === 'llego' || que === 'estoy') && home === 'casa' && precise && ctx.now.getTime() - at.getTime() < 30 * MINUTE) {
    try {
      const said = await homeArrivalPcOff(ctx);
      if (said) di = [di, said].filter(Boolean).join(' ');
    } catch (error) {
      await ctx.notify({
        id: `pc-casa-${at.toISOString()}`,
        title: 'No he podido apagar el PC de casa',
        text: error instanceof Error ? error.message : 'No consta apagado: se ha quedado como estaba.',
        loud: true,
      });
    }
  }
  await tickAway(ctx);
  await tickReglas(ctx);
  return di ? { di } : {};
}

export const hereRoute = route(async (req) => {
  let store;
  let headers = new Headers();
  if (req.headers.has('authorization')) store = await bearer(req);
  else {
    requireSameOrigin(req);
    ({ store, headers } = await open(req));
    if (store.demo) throw new ApiError(401, 'signed_out', 'Falta la clave de este dispositivo.', { retry: false });
  }
  limit(`aqui ${store.accountId}`, 60, 60);
  const told = await readJson(req, hereBody, 16_000);
  return json({ ok: true, ...(await takeIn(createContext(store, { channel: 'siri' }), told)) }, { headers });
});
