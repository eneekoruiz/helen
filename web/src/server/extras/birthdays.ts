/** Birthdays of his contacts: the day before and on the day, with the greeting one tap away. */
import type { Card, Contact } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { NO_CONTACTS } from '../docs.ts';
import { findContact, isMobile } from '../gestiones/contacts.ts';
import { addDays, dayOf, daysBetween, sayDay, wall } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';
import { once } from './intents.ts';
import { mentions } from './shared.ts';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "3 de marzo", "3/3/2001" or "2001-03-03" → "03-03" or "2001-03-03". Null when it is not a date. */
export function birthdayOf(text: string): string | null {
  const words = fold(text);
  let day: number, month: number, year: number | undefined;
  let found = /\b(\d{4})-(\d\d)-(\d\d)\b/.exec(words);
  if (found) [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  else if ((found = new RegExp(`\\b(\\d{1,2}) (?:de )?(${MONTHS.join('|')})(?: (?:de(?:l)? )?(\\d{4}))?`).exec(words)))
    [day, month, year] = [Number(found[1]), MONTHS.indexOf(found[2]!) + 1, found[3] ? Number(found[3]) : undefined];
  else if ((found = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b/.exec(words))) [day, month, year] = [Number(found[1]), Number(found[2]), found[3] ? Number(found[3]) : undefined];
  else return null;
  // 2000 was a leap year, so the 29th of February is a date.
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year ?? 2000, month, 0)).getUTCDate()) return null;
  const tail = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return year ? `${year}-${tail}` : tail;
}

/** The next time it is celebrated, today included. The 29th of February is the 28th in other years. */
export function nextBirthday(birthday: string, today: string): string {
  const tail = birthday.slice(-5);
  for (let year = Number(today.slice(0, 4)); ; year += 1) {
    const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
    const day = `${year}-${tail === '02-29' && !leap ? '02-28' : tail}`;
    if (day >= today) return day;
  }
}

const contacts = (ctx: ToolContext): Contact[] => ctx.docs.read('contacts', NO_CONTACTS).contacts;

/** Who has one in the next `days` days, soonest first. */
export function upcoming(ctx: ToolContext, days: number): Array<{ contact: Contact; day: string }> {
  const today = dayOf(ctx.now, ctx.timeZone);
  return contacts(ctx)
    .flatMap((contact) => (contact.birthday ? [{ contact, day: nextBirthday(contact.birthday, today) }] : []))
    .filter(({ day }) => daysBetween(today, day) <= days)
    .sort((a, b) => a.day.localeCompare(b.day));
}

const greeting = (contact: Contact) => `¡Feliz cumpleaños, ${contact.name.split(' ')[0]}! Que tengas un día genial.`;
const waLink = (contact: Contact) =>
  contact.phone && contact.whatsapp !== false && isMobile(contact.phone) ? `https://wa.me/${contact.phone.slice(1)}?text=${encodeURIComponent(greeting(contact))}` : null;

export async function tickBirthdays(ctx: ToolContext): Promise<void> {
  const { hh } = wall(ctx.now, ctx.timeZone);
  if (hh < 9 || hh >= 22) return;
  const today = dayOf(ctx.now, ctx.timeZone);
  for (const { contact, day } of upcoming(ctx, 1)) {
    const eve = day === addDays(today, 1);
    const id = `cumple-${contact.id}-${day}-${eve ? 'vispera' : 'dia'}`;
    if (!(await once(ctx, id))) continue;
    const link = waLink(contact);
    await ctx.notify({
      id,
      title: eve ? `Mañana es el cumple de ${contact.name}` : `Hoy cumple años ${contact.name}`,
      text: `¿Le escribes? Te propongo: «${greeting(contact)}»`,
      sensitive: true,
      buttons: [{ label: 'Escribir felicitación', say: `Escribe un WhatsApp a ${contact.name} felicitándole el cumpleaños` }, ...(link ? [{ label: 'Abrir WhatsApp', url: link }] : [])],
    });
  }
}

interface Args {
  hacer: 'guardar' | 'ver';
  nombre?: string;
  fecha?: string;
}

export const birthdayTool: HelenTool<Args> = {
  name: 'cumpleanos',
  description: 'Guarda el cumpleaños de alguien o mira los que vienen. Para felicitar usa redactar_whatsapp si la tienes; si no, la tarjeta ya trae el enlace.',
  status: 'Con los cumpleaños',
  when: (ctx) => mentions(ctx, /cumple|felicit|nacio/) || upcoming(ctx, 1).length > 0,
  parameters: {
    type: 'object',
    properties: { hacer: { type: 'string', enum: ['guardar', 'ver'] }, nombre: { type: 'string', maxLength: 80 }, fecha: { type: 'string', maxLength: 60, description: 'Sus palabras: «3 de marzo»' } },
    required: ['hacer'],
  },
  async run({ hacer, nombre, fecha }, ctx) {
    const today = dayOf(ctx.now, ctx.timeZone);
    if (hacer === 'guardar') {
      const birthday = fecha && birthdayOf(fecha);
      if (!nombre || !birthday) throw new ToolError('Hacen falta el nombre y el día, como «3 de marzo».');
      await ctx.docs.update('contacts', NO_CONTACTS, ({ contacts: all }) => {
        const old = findContact(all, nombre);
        if (!old && all.length >= 200) throw new ToolError('Ya hay 200 contactos.');
        return { contacts: old ? all.map((c) => (c.id === old.id ? { ...c, birthday } : c)) : [...all, { id: newId(), name: nombre.trim(), birthday }] };
      });
      return { result: { guardado: nombre, proximo: sayDay(nextBirthday(birthday, today), today) } };
    }
    const found = nombre ? upcoming(ctx, 366).filter(({ contact }) => findContact([contact], nombre)) : upcoming(ctx, 60);
    const cards: Card[] = found
      .filter(({ day }) => day === today)
      .flatMap(({ contact }) => {
        const href = waLink(contact);
        return href ? [{ kind: 'link' as const, label: `Felicitar a ${contact.name}`, href, hint: greeting(contact) }] : [];
      });
    return { result: { cumples: found.slice(0, 10).map(({ contact, day }) => ({ quien: contact.name, cuando: sayDay(day, today) })) }, cards };
  },
};
