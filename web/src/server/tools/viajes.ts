/** Trips by voice. */
import type { Card, Trip } from '../../lib/contract.ts';
import { euros, listed } from '../../lib/money.ts';
import { mentions } from '../extras/shared.ts';
import { readMoney } from '../money.ts';
import { dayOf, sayDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { datesOf, deleteTrip, findBookings, hourThere, newTrip, pack, readTrips, skyText, spentOn } from '../trips.ts';
import { fold } from '../when.ts';

interface Args {
  hacer: 'crear' | 'ver' | 'reservas' | 'maleta' | 'salida' | 'borrar';
  sitio?: string;
  fechas?: string;
  cosa?: string;
  quitar?: boolean;
  hecho?: boolean;
  hora?: string;
}

function theTrip(ctx: ToolContext, place = ''): Trip {
  const today = dayOf(ctx.now, ctx.timeZone);
  const all = readTrips(ctx);
  const found = place ? all.findLast(({ name }) => fold(name).includes(fold(place).trim())) : (all.find(({ to }) => to >= today) ?? all.at(-1));
  if (!found) throw new ToolError(place ? `No tiene ningún viaje a ${place}.` : 'No tiene ningún viaje apuntado. Pregúntale adónde va y qué días.');
  return found;
}

function cards(ctx: ToolContext, trip: Trip): Card[] {
  const today = dayOf(ctx.now, ctx.timeZone);
  const spent = spentOn(readMoney(ctx), trip, ctx.timeZone);
  const packed = trip.packing.filter(({ done }) => done).length;
  return [
    {
      kind: 'lines',
      title: `${trip.name}, del ${sayDay(trip.from, today)} al ${sayDay(trip.to, today)}`,
      lines: [
        { name: 'Maleta', value: `${packed} de ${trip.packing.length}`, note: trip.packing.filter(({ done }) => !done).map(({ name }) => name).join(', ') || undefined },
        { name: 'Reservas', value: String(trip.bookings.length) },
        ...(spent ? [{ name: 'Gastado', value: euros(spent) }] : []),
      ],
    },
    { kind: 'link', label: 'Ver el viaje', href: '/control#viajes' },
  ];
}

const tool: HelenTool<Args> = {
  name: 'viaje',
  description: 'Sus viajes: «me voy a Lisboa del 3 al 6 de abril», la maleta, a qué hora sale y, si lo pide, las reservas de su correo (solo leer). Sus gastos van a finanzas con «del viaje».',
  status: 'Preparando el viaje',
  theirs: ({ hacer }) => hacer === 'reservas',
  when: (ctx) => mentions(ctx, /viaj|me voy|nos vamos|maleta|vuelo|reserva|escapada|vacaciones/),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['crear', 'ver', 'reservas', 'maleta', 'salida', 'borrar'] },
      sitio: { type: 'string', maxLength: 60 },
      fechas: { type: 'string', maxLength: 80, description: 'Sus palabras: «del 3 al 6 de abril»' },
      cosa: { type: 'string', maxLength: 60, description: 'De la maleta' },
      quitar: { type: 'boolean' },
      hecho: { type: 'boolean', description: 'Ya está en la maleta' },
      hora: { type: 'string', maxLength: 5, description: 'A la que sale de casa, 07:30' },
    },
    required: ['hacer'],
  },
  async run({ hacer, sitio, fechas, cosa, quitar, hecho, hora }, ctx) {
    const today = dayOf(ctx.now, ctx.timeZone);
    if (hacer === 'crear') {
      if (!sitio?.trim() || !fechas) throw new ToolError('Falta adónde va o qué días.');
      const trip = await newTrip(ctx, sitio.trim(), datesOf(fechas, ctx));
      return { result: {}, cards: cards(ctx, trip), done: `Apuntado: ${trip.name}, del ${sayDay(trip.from, today)} al ${sayDay(trip.to, today)}. ${skyText(trip)} ${hourThere(trip, ctx.timeZone, ctx.now)}`.trim() };
    }
    const trip = theTrip(ctx, sitio);
    if (hacer === 'borrar') {
      await deleteTrip(ctx, trip.id);
      return { result: {}, done: `He quitado el viaje a ${trip.name}.` };
    }
    if (hacer === 'reservas') {
      const found = await findBookings(ctx, trip);
      return { result: { asuntos_de_correos: found.map(({ name }) => name) }, cards: cards(ctx, { ...trip, bookings: found }), ...(found.length ? {} : { done: `En tu correo no veo reservas de ${trip.name}.` }) };
    }
    if (hacer === 'salida') {
      if (!/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(hora ?? '')) throw new ToolError('La hora va como 07:30.');
      await ctx.docs.update('trips', { trips: [] as Trip[] }, (doc) => ({ trips: doc.trips.map((one) => (one.id === trip.id ? { ...one, leave: hora!.padStart(5, '0') } : one)) }));
      return { result: {}, done: `Vale, el ${sayDay(trip.from, today)} sales a las ${hora}.` };
    }
    if (hacer === 'maleta' && cosa?.trim()) {
      const item = trip.packing.find(({ name }) => fold(name).includes(fold(cosa).trim()));
      if ((quitar || hecho) && !item) throw new ToolError(`En la maleta no está «${cosa}».`);
      await pack(ctx, trip.id, item && (quitar || hecho) ? { item: item.id, done: hecho, remove: quitar } : { text: cosa.trim() });
      return { result: {}, done: quitar ? `Fuera de la maleta: ${item!.name}.` : hecho ? `Metido: ${item!.name}.` : `Añadido a la maleta: ${cosa.trim()}.` };
    }
    const spent = spentOn(readMoney(ctx), trip, ctx.timeZone);
    return {
      result: { sitio: trip.name, ida: trip.from, vuelta: trip.to, maleta_pendiente: listed(trip.packing.filter(({ done }) => !done).map(({ name }) => name)), tiempo: skyText(trip), hora: hourThere(trip, ctx.timeZone, ctx.now), reservas: trip.bookings.map(({ name }) => name), gastado: euros(spent) },
      cards: cards(ctx, trip),
    };
  },
};

export const viajeTools: HelenTool[] = [tool];
