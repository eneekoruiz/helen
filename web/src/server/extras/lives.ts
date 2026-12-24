/** What he tells her about other people, kept on their contact: presents, what is going on with them and what he promised. */
import type { Contact, Life } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { NO_CONTACTS } from '../docs.ts';
import { findContact } from '../gestiones/contacts.ts';
import { busyTimes } from '../gestiones/slots.ts';
import { addDays, clock, dayOf, daysBetween, instant, longDay, MINUTE, sayDay, weekdayOf } from '../time.ts';
import { ToolError, understandSpan, understandWhen, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';
import { mentions } from './shared.ts';

export const NO_LIVES: { items: Life[] } = { items: [] };
const MOST = 300;

export const readLives = (ctx: Pick<ToolContext, 'docs'>): Life[] => ctx.docs.read('lives', NO_LIVES).items;
export const about = (items: Life[], who: string): Life[] => items.filter((item) => !item.done && fold(item.who) === fold(who));

/** With another name what was told about them follows; without one it goes with the contact. */
export async function moveLives(docs: ToolContext['docs'], from: string, to?: string): Promise<void> {
  if (!docs.read('lives', NO_LIVES).items.some(({ who }) => who === from)) return;
  await docs.update('lives', NO_LIVES, ({ items }) => ({ items: to ? items.map((item) => (item.who === from ? { ...item, who: to } : item)) : items.filter(({ who }) => who !== from) }));
}

/** Health and what is private are never written on a notice: it is read on a locked screen. */
const PRIVATE = /medic|hospital|operac|operan|doctor|dentist|psicolog|psiquiatr|terap|analisis|biopsia|embaraz|enferm|urgencias|ansiedad|depres|cancer|tumor|diagnos|pastilla|ginecolog|salud|ingresad|aborto|ruptura|lo han dejado|cortado con|divorc|despid|echado|deuda|juicio|denunci|fallec|muert|funeral|entierro/;
export const isPrivate = (text: string): boolean => PRIVATE.test(fold(text));

/** Everyone gets a contact, so there is always a place to see and take away what she keeps. */
async function contactFor(ctx: ToolContext, said: string): Promise<string> {
  let name = said.replace(/\s+/g, ' ').trim().slice(0, 80);
  await ctx.docs.update('contacts', NO_CONTACTS, ({ contacts }) => {
    const old: Contact | null = findContact(contacts, name);
    if (old) {
      name = old.name;
      return { contacts };
    }
    if (contacts.length >= 200) throw new ToolError('Ya hay 200 contactos.');
    return { contacts: [...contacts, { id: newId(), name }] };
  });
  return name;
}

/** When friends meet, unlike a shop: afternoons on weekdays, the whole day at the weekend. Minutes of the day. */
const social = (weekday: number): [number, number] => (weekday === 0 || weekday === 6 ? [660, 1320] : [1020, 1320]);

/** The first free start of each day, leaving a day in between when there are enough. */
export async function meetingTimes(ctx: ToolContext, { from, to }: { from: Date; to: Date }, minutes: number, count = 3): Promise<Date[]> {
  const { now, timeZone } = ctx;
  // Half an hour to get there and back.
  const busy = (await busyTimes(ctx, from, to)).map(({ start, end }) => [Date.parse(start) - 30 * MINUTE, Date.parse(end) + 30 * MINUTE] as const);
  const earliest = Math.max(from.getTime(), now.getTime() + 3 * 60 * MINUTE);
  const free: Array<{ day: string; at: Date }> = [];
  for (let day = dayOf(new Date(earliest), timeZone); instant(day, 0, 0, timeZone) < to; day = addDays(day, 1)) {
    const [open, close] = social(weekdayOf(day));
    for (let start = open; start + minutes <= close; start += 30) {
      const at = instant(day, Math.floor(start / 60), start % 60, timeZone);
      const end = at.getTime() + minutes * MINUTE;
      if (at.getTime() < earliest || end > to.getTime() || busy.some(([a, b]) => at.getTime() < b && end > a)) continue;
      free.push({ day, at });
      break;
    }
  }
  const chosen: typeof free = [];
  for (const one of free) if (chosen.length < count && (!chosen.length || daysBetween(chosen.at(-1)!.day, one.day) > 1)) chosen.push(one);
  for (const one of free) if (chosen.length < count && !chosen.includes(one)) chosen.push(one);
  return chosen.map(({ at }) => at).sort((a, b) => a.getTime() - b.getTime());
}

interface Args {
  hacer: 'guardar' | 'ver' | 'hecho' | 'huecos';
  quien?: string;
  tipo?: Life['kind'];
  texto?: string;
  cuando?: string;
  minutos?: number;
}

export const livesTool: HelenTool<Args> = {
  name: 'de_otros',
  description: 'Lo que cuenta de otros: ideas de regalo, algo suyo (un examen), lo que él les ha prometido. ver: lo pendiente. huecos: tres ratos para quedar.',
  status: 'Con tu gente',
  when: (ctx) => mentions(ctx, /regalo|le gust|le encant|examen|entrevista|le (?:he )?(?:dicho|dije|prometid|promet)|prometi|le paso|le tengo que|le debo|quedar|huecos|pendiente con|sobre |se muda|de viaje|empieza a|ya se lo/),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['guardar', 'ver', 'hecho', 'huecos'] },
      quien: { type: 'string', maxLength: 80 },
      tipo: { type: 'string', enum: ['regalo', 'suyo', 'promesa'] },
      texto: { type: 'string', maxLength: 200, description: 'Solo lo dicho. promesa: «pasarle los apuntes»' },
      cuando: { type: 'string', maxLength: 80, description: 'Sus palabras, si hay fecha o unos días' },
      minutos: { type: 'integer', minimum: 15, maximum: 600 },
    },
    required: ['hacer'],
  },
  async run({ hacer, quien, tipo, texto, cuando, minutos = 90 }, ctx) {
    const today = dayOf(ctx.now, ctx.timeZone);
    if (hacer === 'huecos') {
      const span = cuando ? understandSpan(cuando, ctx) : { from: ctx.now, to: instant(addDays(today, 15), 0, 0, ctx.timeZone) };
      if (!span) throw new ToolError(`No entiendo «${cuando}» como unos días.`);
      const times = await meetingTimes(ctx, span, minutos);
      if (!times.length) throw new ToolError('No le veo huecos libres esos días.');
      // Without "mañana": it may be read another day.
      const said = times.map((at) => `el ${longDay(dayOf(at, ctx.timeZone), today).split(' ').slice(0, 2).join(' ')} a las ${clock(at, ctx.timeZone)}`);
      const line = `¿Te viene bien ${new Intl.ListFormat('es', { type: 'disjunction' }).format(said)}?`;
      return { result: { frase: line }, done: line };
    }
    if (hacer === 'guardar') {
      if (!quien?.trim() || !tipo || !texto?.trim()) throw new ToolError('Hacen falta quién, qué tipo y qué.');
      const date = cuando ? understandWhen(cuando, ctx)?.at : undefined;
      const who = await contactFor(ctx, quien);
      const item: Life = { id: newId(), who, kind: tipo, text: texto.trim().slice(0, 200), at: ctx.now.toISOString(), ...(date ? { date: dayOf(date, ctx.timeZone) } : {}) };
      await ctx.docs.update('lives', NO_LIVES, ({ items }) => {
        // Said again, it is the same thing with its new day.
        const rest = items.filter((old) => !(fold(old.who) === fold(who) && old.kind === tipo && fold(old.text) === fold(item.text)));
        // What is done makes room first.
        return { items: [...rest, item].sort((a, b) => Number(Boolean(b.done)) - Number(Boolean(a.done))).slice(-MOST) };
      });
      const when = item.date ? ` ${sayDay(item.date, today)}` : '';
      const done = { regalo: `Apuntado como idea de regalo para ${who}.`, suyo: `Apuntado en la ficha de ${who}${when ? `, para ${when.trim()}` : ''}.`, promesa: `Apuntado lo que le has prometido a ${who}. Te lo recuerdo${when || ' en un par de días'}.` }[tipo];
      return { result: { guardado: done }, done };
    }
    const all = readLives(ctx);
    const found = quien ? about(all, findContact(ctx.docs.read('contacts', NO_CONTACTS).contacts, quien)?.name ?? quien) : all.filter((item) => !item.done && (!tipo || item.kind === tipo));
    if (hacer === 'hecho') {
      const words = fold(texto ?? '').split(/[^a-z0-9]+/).filter((word) => word.length > 3);
      const mine = found.filter((item) => (!tipo || item.kind === tipo) && (!words.length || words.some((word) => fold(item.text).includes(word))));
      if (mine.length !== 1) throw new ToolError(mine.length ? `Hay varias: ${mine.map((item) => item.text).join('; ')}. ¿Cuál?` : 'No encuentro eso pendiente.');
      await ctx.docs.update('lives', NO_LIVES, ({ items }) => ({ items: items.map((item) => (item.id === mine[0]!.id ? { ...item, done: true as const } : item)) }));
      return { result: { hecho: mine[0]!.text }, done: `Hecho: ${mine[0]!.text}, con ${mine[0]!.who}.` };
    }
    return { result: { pendiente: found.slice(-30).map(({ who, kind, text, date }) => ({ quien: who, tipo: kind, texto: text, ...(date ? { fecha: date } : {}) })) } };
  },
};
