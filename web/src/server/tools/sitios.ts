/** His places, the car and how the day goes, spoken. */
import type { Card, SpotType } from '../../lib/contract.ts';
import { howItGoes } from '../balance.ts';
import { own } from '../context.ts';
import { mentions, plain } from '../extras/shared.ts';
import { editSpots, findSpot, minutesAt, readSpots, sayMinutes, to } from '../spots.ts';
import { addDays, dayOf, sayWhen } from '../time.ts';
import { ToolError, type HelenTool } from '../tool.ts';

interface Args {
  hacer: 'guardar_sitio' | 'aparcar' | 'donde_coche' | 'cuanto' | 'ver';
  nombre?: string;
  tipo?: SpotType;
  nota?: string;
}

const sitios: HelenTool<Args> = {
  name: 'sitios',
  description: 'Sus sitios y su coche: «guarda este sitio como la biblioteca», «he dejado el coche aquí», «¿dónde está el coche?», «¿cuánto llevo en la biblioteca?».',
  status: 'Con tus sitios',
  when: (ctx) => mentions(ctx, /sitio|coche|aparc|cuanto (?:llevo|tiempo|he estado)|donde (?:estoy|deje|he dejado)|biblioteca como|como (?:mi casa|la biblioteca|el gimnasio)/),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['guardar_sitio', 'aparcar', 'donde_coche', 'cuanto', 'ver'] },
      nombre: { type: 'string', maxLength: 40, description: '«casa», «la biblioteca»' },
      tipo: { type: 'string', enum: ['casa', 'estudio', 'deporte', 'clase', 'trabajo', 'otro'] },
      nota: { type: 'string', maxLength: 80, description: 'Del coche: «planta 2, plaza 14»' },
    },
    required: ['hacer'],
  },
  async run({ hacer, nombre, tipo, nota }, ctx) {
    const doc = readSpots(ctx);
    const at = ctx.now.toISOString();
    const name = plain(nombre ?? '', 40);
    if (hacer === 'guardar_sitio') {
      if (!name) throw new ToolError('Falta el nombre del sitio. Pregúntaselo.');
      const card: Card = { kind: 'here', as: 'sitio', at, name, ...(tipo ? { type: tipo } : {}) };
      return { result: { pendiente: 'La tarjeta le pide la ubicación.' }, cards: [card], done: 'Dame la ubicación en la tarjeta y lo guardo.' };
    }
    if (hacer === 'aparcar') {
      const note = plain(nota ?? '', 80);
      // Kept at once: what he said is not lost if the phone does not give its position.
      await editSpots(ctx, (old) => ({ ...old, car: { at, ...(note ? { note } : {}) } }));
      return { result: { coche: 'apuntado' }, cards: [{ kind: 'here', as: 'coche', at, ...(note ? { name: note } : {}) }], done: `Apuntado el coche${note ? `: ${note}` : ''}.` };
    }
    if (hacer === 'donde_coche') {
      const { car } = doc;
      if (!car) return { result: { coche: null }, done: 'No me has dicho dónde lo has dejado.' };
      const when = sayWhen(car.at, false, ctx.now, ctx.timeZone);
      return { result: { coche: car }, cards: [{ kind: 'car', car }], done: car.note ? `Lo dejaste en ${car.note}, ${when}.` : `Lo dejaste ${when}.` };
    }
    const today = dayOf(ctx.now, ctx.timeZone);
    const spent = (id: string, days = 1) => Array.from({ length: days }, (_, back) => minutesAt(doc, addDays(today, -back), (spot) => spot.id === id, ctx.now, ctx.timeZone)).reduce((a, b) => a + b, 0);
    if (hacer === 'cuanto' && name) {
      const spot = findSpot(doc.spots, name);
      if (!spot) throw new ToolError(`No tiene guardado ningún sitio llamado ${name}.`);
      const [now, week] = [spent(spot.id), spent(spot.id, 7)];
      return { result: { hoy_minutos: now, siete_dias_minutos: week }, done: `Hoy llevas ${sayMinutes(now)} en ${spot.name}; en los últimos siete días, ${sayMinutes(week)}.` };
    }
    return { result: { sitios: doc.spots.map((spot) => ({ nombre: spot.name, tipo: spot.type, hoy_minutos: spent(spot.id), ...(spot.lat === undefined ? { sin_ubicacion: true } : {}) })), ...(doc.away ? { lejos_de_casa: doc.away.city ?? true } : {}) } };
  },
};

const day: HelenTool = {
  name: 'como_va_el_dia',
  description: 'Cómo lleva el día: estudio, cuerpo, bienestar, casa y gente. Para «¿cómo llevo el día?».',
  status: 'Mirando tu día',
  readOnly: true,
  when: (ctx) => mentions(ctx, /llevo el dia|mi dia\b|como voy hoy|equilibrio|he hecho (?:de todo )?hoy/),
  parameters: { type: 'object', properties: {} },
  async run(_, ctx) {
    const text = await howItGoes(own(ctx));
    return { result: { dia: text }, done: text };
  },
};

export const sitiosTools: HelenTool[] = [sitios, day];
