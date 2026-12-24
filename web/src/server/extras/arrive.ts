/** «Cuando llegue a casa, recuérdame…»: kept by place until an iPhone shortcut says «he llegado a casa». */
import { newId } from '../crypto.ts';
import { likeness, tokens } from '../tasks.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';
import { mentions, notHis, plain } from './shared.ts';

export interface PlaceItem {
  id: string;
  place: string;
  what: string;
  /** Stays after being said. */
  always?: boolean;
}
export interface PlacesDoc {
  items: PlaceItem[];
}
export const NO_PLACES: PlacesDoc = { items: [] };
const read = (ctx: ToolContext) => ctx.docs.read('places', NO_PLACES).items;

/** "la uni", "a casa" → "uni", "casa". */
export const placeOf = (text: string): string => fold(text).replace(/[.!?¿¡,]/g, '').trim().replace(/^(?:(?:a|al|en|el|la|mi)\s+)+/, '').trim();

const ARRIVAL = /^(?:(?:oye )?(?:helen )?)?(?:ya )?(?:he llegado|llegue|acabo de llegar|estoy) (?:a |al |en )(.+?)[.!]?$/;

/**
 * What to answer when a message is only «he llegado a…». Null when it is something else, so the chat goes on as
 * always. The reminders said here are dropped unless they are for every time.
 */
export async function arrivedAt(text: string, ctx: ToolContext): Promise<string | null> {
  const found = ARRIVAL.exec(fold(text).replace(/,/g, '').trim());
  if (!found) return null;
  const place = placeOf(found[1]!);
  const due = await arrived(place, ctx);
  if (due) return due;
  // "Estoy en un lío" is not a place.
  return /llega|llegue/.test(found[0]) && tokens(place).length <= 2 ? `No tenías nada apuntado para ${place}.` : null;
}

/** What he wanted to hear on getting there, or null. The ones said are dropped unless they are for every time. */
export async function arrived(name: string, ctx: ToolContext): Promise<string | null> {
  const place = placeOf(name);
  const here = (item: PlaceItem) => placeOf(item.place) === place;
  const items = read(ctx).filter(here);
  if (!items.length) return null;
  await ctx.docs.update('places', NO_PLACES, (doc) => ({ items: doc.items.filter((item) => !here(item) || item.always) }));
  return `Has llegado a ${place}. Recuerda: ${items.map((item) => item.what).join('; ')}.`;
}

interface Args {
  hacer: 'apuntar' | 'ver' | 'quitar';
  lugar?: string;
  que?: string;
  siempre?: boolean;
}

export const arriveTool: HelenTool<Args> = {
  name: 'al_llegar',
  description: 'Recordatorios al llegar a un sitio: «cuando llegue a casa, recuérdame…». Con día u hora, apuntar.',
  status: 'Apuntándolo para cuando llegues',
  asks: ({ hacer, lugar, que }, ctx) => (hacer === 'apuntar' && notHis(ctx, /lleg|cuando|vuelv|recuerd|avis/) ? `Al llegar a ${lugar ?? 'ese sitio'}, recordarte: «${que ?? ''}».` : null),
  when: (ctx) => mentions(ctx, /llegu|llegar|llego|al volver|vuelva a|cuando (?:este|vaya|pase por)/) || read(ctx).length > 0,
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['apuntar', 'ver', 'quitar'] },
      lugar: { type: 'string', maxLength: 40, description: '«casa», «la uni», «el gimnasio»' },
      que: { type: 'string', maxLength: 200 },
      siempre: { type: 'boolean', description: 'Cada vez que llegue, no solo la próxima' },
    },
    required: ['hacer'],
  },
  async run({ hacer, lugar, que, siempre }, ctx) {
    const all = read(ctx);
    if (hacer === 'ver') return { result: { al_llegar: all.map(({ place, what }) => ({ lugar: place, que: what })) } };
    if (hacer === 'quitar') {
      const there = lugar ? all.filter((item) => placeOf(item.place) === placeOf(lugar)) : all;
      const found = que ? there.find((item) => likeness(item.what, que) >= 0.6) : there.length === 1 ? there[0] : undefined;
      if (!found) throw new ToolError(there.length ? `¿Cuál? Hay: ${there.map((item) => item.what).join('; ')}.` : 'No hay nada apuntado para eso.');
      await ctx.docs.update('places', NO_PLACES, (doc) => ({ items: doc.items.filter((item) => item.id !== found.id) }));
      return { result: { quitado: found.what } };
    }
    const place = placeOf(lugar ?? '');
    if (!place || !que?.trim()) throw new ToolError('Hacen falta el sitio y qué recordarle.');
    const item: PlaceItem = { id: newId(), place, what: plain(que), ...(siempre ? { always: true } : {}) };
    await ctx.docs.update('places', NO_PLACES, (doc) => {
      if (doc.items.length >= 50) throw new ToolError('Ya hay 50 recordatorios de sitios. Que quite alguno.');
      return { items: [...doc.items, item] };
    });
    const first = !all.some((old) => old.place === place);
    return { result: { apuntado: item.what, al_llegar_a: place, ...(first ? { una_vez: `En el iPhone, una automatización de Atajos al llegar a ${place} tiene que mandarte «he llegado a ${place}».` } : {}) } };
  },
};
