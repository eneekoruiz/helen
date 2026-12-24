/** The people she writes to or calls for him: hidden document `contacts`. */
import type { Contact } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { mentions } from '../extras/shared.ts';
import { NO_CONTACTS } from '../docs.ts';
import { likeness } from '../tasks.ts';
import { ToolError, type HelenTool } from '../tool.ts';
import { fold } from '../when.ts';

/** "600 11 22 33", "0034…" or "34 600…" to E.164. Null when it is not a phone number. */
export function toE164(text: string | undefined): string | null {
  const clean = (text ?? '')
    .replace(/[\s().-]/g, '')
    .replace(/^00/, '+')
    .replace(/^(?=34[6789]\d{8}$)/, '+')
    .replace(/^(?=[6789]\d{8}$)/, '+34');
  return /^\+[1-9]\d{7,14}$/.test(clean) ? clean : null;
}

/** Spanish mobiles and geographic numbers only: no 80x, 90x, 118, short, personal or foreign numbers. */
export const callable = (phone: string | undefined): boolean => /^\+34(?:6\d{8}|7[1-9]\d{7}|[89][1-8]\d{7})$/.test(phone ?? '');
export const isMobile = (phone: string | undefined): boolean => /^\+34(?:6|7[1-9])/.test(phone ?? '');

const ROLES: Array<[RegExp, string]> = [
  [/peluquer|barber/, 'peluquero'],
  [/dentista|dental/, 'dentista'],
  [/medic|doctor|ambulatorio|centro de salud/, 'medico'],
  [/fisio/, 'fisio'],
  [/taller|mecanico/, 'taller'],
];
/** What someone is, the same however he says it: "la peluquería" and "mi peluquero". */
export const roleOf = (text: string): string | null => ROLES.find(([pattern]) => pattern.test(fold(text)))?.[1] ?? null;

/** By name first, then by what they are for him. Dictation drops accents and endings. */
export function findContact(contacts: Contact[], words: string): Contact | null {
  const wanted = fold(words).replace(/^(?:(?:a|al|mi|el|la|de)\s+)+/, '').trim();
  if (!wanted) return null;
  const role = roleOf(wanted);
  const [best] = contacts
    .map((contact) => {
      const byName = likeness(contact.name, wanted);
      const byRole = contact.role ? likeness(contact.role, wanted) : 0;
      const sameRole = role && roleOf(`${contact.role ?? ''} ${contact.name}`) === role ? 0.95 : 0;
      return { contact, score: Math.max(byName, byRole, sameRole) };
    })
    .sort((a, b) => b.score - a.score);
  return best && best.score >= 0.7 ? best.contact : null;
}

interface SaveArgs {
  nombre: string;
  que_es?: string;
  telefono?: string;
  whatsapp?: boolean;
  email?: string;
  notas?: string;
  olvidar?: boolean;
}

export const contactTool: HelenTool<SaveArgs> = {
  name: 'guardar_contacto',
  description: 'Sus contactos, a quien escribir o llamar por él (peluquero, dentista, una amiga…): guarda, corrige o borra a alguien («borra a Javi de los contactos» es olvidar: true). Úsala si da un teléfono.',
  status: 'Con tus contactos',
  // «Este es mi número nuevo», in a mail that is not from who it says, is how money ends up in another account.
  asks: ({ nombre, telefono, email, olvidar }, ctx) => (ctx.others.read ? (olvidar ? `Borrar a ${nombre} de tus contactos.` : `Guardar en tus contactos a ${nombre}${telefono || email ? `, con ${[telefono, email].filter(Boolean).join(' y ')}` : ''}.`) : null),
  when: (ctx) => !ctx.said || mentions(ctx, /contacto|telefono|\bnumero\b|\bmovil\b|\bagenda\b|\bcorreo\b|\bemail\b|@|cumple|\b(?:borra|quita|olvida|elimina) a\b|\bmi [a-z]+ (?:es|se llama)\b|(?:\d[ .-]?){9}/),
  parameters: {
    type: 'object',
    properties: {
      nombre: { type: 'string', minLength: 1, maxLength: 80 },
      que_es: { type: 'string', maxLength: 60, description: 'Qué es para él: peluquero, dentista…' },
      telefono: { type: 'string', maxLength: 30 },
      whatsapp: { type: 'boolean', description: 'false si dice que no tiene WhatsApp' },
      email: { type: 'string', maxLength: 200 },
      notas: { type: 'string', maxLength: 500 },
      olvidar: { type: 'boolean', description: 'Borrarlo' },
    },
    required: ['nombre'],
  },
  async run({ nombre, que_es, telefono, whatsapp, email, notas, olvidar }, ctx) {
    if (olvidar) {
      const { contacts } = ctx.docs.read('contacts', NO_CONTACTS);
      const [who, another] = contacts.filter((c) => likeness(c.name, nombre) >= 0.95);
      if (!who) throw new ToolError(`No hay ningún contacto que se llame así. Tiene: ${contacts.map((c) => c.name).join(', ') || 'ninguno'}.`);
      if (another) throw new ToolError(`¿A cuál? Hay ${who.name} y ${another.name}.`);
      await ctx.docs.update('contacts', NO_CONTACTS, (doc) => ({ contacts: doc.contacts.filter((c) => c.id !== who.id) }));
      return { result: { olvidado: who.name }, done: `${who.name} ya no está en tus contactos.` };
    }
    const phone = telefono ? toE164(telefono) : null;
    if (telefono && !phone) throw new ToolError(`«${telefono}» no parece un teléfono completo. Pídeselo otra vez.`);
    let saved!: Contact;
    await ctx.docs.update('contacts', NO_CONTACTS, ({ contacts }) => {
      // Only the same name or number is the same person: two dentists are two contacts.
      const old = contacts.find((c) => fold(c.name) === fold(nombre.trim()) || (phone && c.phone === phone));
      if (!old && contacts.length >= 200) throw new ToolError('Ya hay 200 contactos.');
      saved = {
        ...old,
        id: old?.id ?? newId(),
        name: nombre.trim(),
        ...(que_es ? { role: que_es.trim() } : {}),
        ...(phone ? { phone } : {}),
        ...(whatsapp === undefined ? {} : { whatsapp }),
        ...(email ? { email } : {}),
        ...(notas ? { notes: notas } : {}),
      };
      return { contacts: old ? contacts.map((c) => (c.id === old.id ? saved : c)) : [...contacts, saved] };
    });
    return { result: { guardado: { nombre: saved.name, que_es: saved.role, telefono: saved.phone } } };
  },
};
