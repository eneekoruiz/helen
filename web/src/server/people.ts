/** Everyone he may write to: who he has told her about, the address book of his phone and, with Google, the people in his mail. */
import type { Contact, Draft, Found, Person } from '../lib/contract.ts';
import { tellPhone } from '../lib/whatsapp.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { NO_CONTACTS } from './docs.ts';
import { findPerson } from './google/people.ts';
import { isAddress } from './google/gmail.ts';
import { toE164 } from './gestiones/contacts.ts';
import { likeness } from './tasks.ts';
import { ToolError, type Docs } from './tool.ts';
import { fold } from './when.ts';

export interface PeopleDoc {
  people: Person[];
  /** When he brought them. */
  at?: string;
  /** The ones of his WhatsApp that are not among the others. They come by themselves from his computer. */
  whatsapp?: Person[];
}
export const NO_PEOPLE: PeopleDoc = { people: [] };
const MOST = 3000;

/** The address book of his phone, whole: it takes the place of the one there was. */
export async function importPeople(docs: Docs, people: Array<{ name: string; phones?: string[]; emails?: string[] }>, now: Date): Promise<number> {
  const clean = people.flatMap(({ name, phones = [], emails = [] }): Person[] => {
    const numbers = [...new Set(phones.map(toE164).filter((phone) => phone !== null))].slice(0, 4);
    const addresses = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(isAddress))].slice(0, 4);
    const called = name.replace(/\s+/g, ' ').trim().slice(0, 80);
    return called && (numbers.length || addresses.length) ? [{ name: called, ...(numbers.length ? { phones: numbers } : {}), ...(addresses.length ? { emails: addresses } : {}) }] : [];
  });
  if (!clean.length) throw new ToolError('En ese archivo no hay ningún contacto con teléfono o correo.');
  if (clean.length > MOST) throw new ToolError(`Son demasiados contactos: caben ${MOST}.`);
  await docs.update('people', NO_PEOPLE, ({ whatsapp }) => ({ people: clean, at: now.toISOString(), ...(whatsapp ? { whatsapp } : {}) }));
  return clean.length;
}

/** The people of his WhatsApp, as his computer tells them. */
export async function peopleFromWhatsApp(docs: Docs, people: Array<{ name: string; phone: string }>): Promise<void> {
  await docs.update('people', NO_PEOPLE, (doc) => {
    const there = new Set(doc.people.flatMap(({ phones = [] }) => phones));
    return { ...doc, whatsapp: people.filter(({ phone }) => !there.has(phone)).map(({ name, phone }) => ({ name, phones: [phone] })) };
  });
}

/** So that the next time she knows who it is. */
export async function remember(docs: Docs, { name, email, phone }: Pick<Contact, 'name' | 'email' | 'phone'>): Promise<void> {
  await docs.update('contacts', NO_CONTACTS, ({ contacts }) => {
    const old = contacts.find((contact) => (email && contact.email === email) || (phone && contact.phone === phone) || fold(contact.name) === fold(name));
    if (!old && contacts.length >= 200) return { contacts };
    const saved: Contact = { ...(old ?? { id: newId(), name }), ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
    return { contacts: old ? contacts.map((contact) => (contact === old ? saved : contact)) : [...contacts, saved] };
  });
}

/** "ait" is the beginning of Nerea: for when he is still writing it. */
const begins = (name: string, words: string[]): boolean => {
  const there = fold(name).split(/[^a-z0-9]+/);
  return words.length > 0 && words.every((word) => there.some((other) => other.startsWith(word)));
};

/** The people it can be, the likeliest first. Without words, or with `told`, only among the ones he has told her about. */
export async function findPeople(ctx: Context, said: string, via: Draft['via'], { told = false } = {}): Promise<Found[]> {
  const words = fold(said).replace(/^(?:(?:a|al|mi|el|la|de|para)\s+)+/, '').trim();
  const typed = words.split(/[^a-z0-9]+/).filter(Boolean);
  const gmail = via === 'gmail';
  const found = new Map<string, Found & { score: number }>();
  const add = (to: string | undefined, name: string, note: string | undefined, score: number) => {
    if (to && score >= 0.95 && !(found.get(to)?.score! >= score)) found.set(to, { to, name, ...(note ? { note } : {}), score });
  };
  const scoreOf = (name: string) => (words ? Math.max(likeness(name, words), begins(name, typed) ? 1 : 0) : 0);

  for (const { name, role, phone, email } of ctx.docs.read('contacts', NO_CONTACTS).contacts) {
    const score = words ? Math.max(scoreOf(name), role ? scoreOf(role) : 0) : 1;
    // They go before somebody with the same name in his phone.
    add(gmail ? email : phone, name, role, score >= 0.95 ? score + 1 : 0);
  }
  const { people, whatsapp = [] } = ctx.docs.read('people', NO_PEOPLE);
  // With nothing written yet, the ones he has just been talking with.
  if (!words && !gmail) for (const [i, { phone, name }] of (ctx.pc.state().find((pc) => pc.whatsapp)?.whatsapp?.recent ?? []).entries()) add(phone, found.get(phone)?.name ?? name ?? tellPhone(phone), found.get(phone)?.note, 3 - i / 100);
  if (words && !told) {
    for (const { name, phones = [], emails = [] } of [...people, ...whatsapp]) for (const to of gmail ? emails : phones) add(to, name, undefined, scoreOf(name));
    if (gmail && ctx.google === 'connected' && !ctx.demo) for (const { to, name, note } of await findPerson(ctx.docs, words)) add(to, name, note, scoreOf(`${name} ${to.split('@')[0]!.replace(/[._-]/g, ' ')}`));
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 8).map(({ score: _, ...person }) => person);
}
