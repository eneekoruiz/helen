/** His notebooks, all in one document: reading them, checking what goes in and writing it down. */
import type { LogBook, LogEntry, LogField } from '../lib/contract.ts';
import { adds, isNumber, toSheets, type Clock } from '../lib/logs.ts';
import type { Book } from './books.ts';
import { newId } from './crypto.ts';
import { clock, DAY, dayOf } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

const NO_LOGS: { books: LogBook[] } = { books: [] };
const MAX_BOOKS = 30;
export const MAX_FIELDS = 12;
const MAX_ENTRIES = 5000;
/** The whole document travels each time something is noted. */
const MAX_ALL = 20_000;

export const readLogs = (docs: Docs): LogBook[] => docs.read('logs', NO_LOGS).books;

export const clockOf = ({ now, timeZone }: Pick<ToolContext, 'now' | 'timeZone'>): Clock => ({ today: dayOf(now, timeZone), day: (at) => dayOf(at, timeZone), time: (at) => clock(new Date(at), timeZone).padStart(5, '0') });

/** One Excel for each notebook with something in it. */
export const notebooks = (ctx: ToolContext): Book[] => readLogs(ctx.docs).filter(({ entries }) => entries.length).map((book) => ({ folder: 'Cuadernos', name: book.name, sheets: toSheets(book, clockOf(ctx)) }));

export type Shape = Omit<LogBook, 'id' | 'entries'>;
export type Draft = Omit<LogEntry, 'id'> & { id?: string };

// What goes in has to make sense, whoever writes it: Helen or a form.

function checkShape({ name, fields, goal }: Shape, others: LogBook[], old?: LogBook): Shape {
  const title = name.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!title) throw new ToolError('Falta cómo se llama el cuaderno.');
  if (others.some((other) => fold(other.name) === fold(title))) throw new ToolError(`Ya hay un cuaderno que se llama «${title}».`);
  if (fields.length > MAX_FIELDS) throw new ToolError(`En un cuaderno caben ${MAX_FIELDS} columnas.`);
  for (const [i, field] of fields.entries()) {
    if (!field.name.trim()) throw new ToolError('A una columna le falta el nombre.');
    if (fields.some((other, j) => j < i && (other.key === field.key || fold(other.name.trim()) === fold(field.name.trim())))) throw new ToolError(`Hay dos columnas que se llaman «${field.name}».`);
    const before = old?.fields.find(({ key }) => key === field.key);
    if (before && before.type !== field.type && old!.entries.some(({ values }) => values[field.key] !== undefined)) throw new ToolError(`En «${before.name}» ya hay cosas apuntadas de otra clase. Para eso, otra columna.`);
  }
  const counted = goal?.field === undefined ? undefined : fields.find(({ key }) => key === goal.field);
  if (goal && !(goal.amount > 0)) throw new ToolError('Falta de cuánto es la meta.');
  if (goal?.field !== undefined && !(counted && adds(counted))) throw new ToolError('La meta tiene que ser de una columna que se suma, o de cuántas veces.');
  return { name: title, fields, ...(goal ? { goal } : {}) };
}

/** What a column admits. */
const TYPES: Record<LogField['type'], string> = { numero: 'number', euros: 'number', minutos: 'number', texto: 'string', si_no: 'boolean' };

function checkEntry({ id, at, allDay, values, note }: Draft, fields: LogField[], now: Date): LogEntry {
  const when = new Date(at);
  if (!(when.getTime() > Date.UTC(2000, 0)) || when.getTime() > now.getTime() + DAY) throw new ToolError('Esa fecha no puede ser: tiene que ser de hoy o de antes.');
  const kept = fields.flatMap((field): Array<[string, LogEntry['values'][string]]> => {
    const value = values[field.key];
    if (value === undefined || value === '') return [];
    if (typeof value !== TYPES[field.type] || (isNumber(field) && !(Math.abs(value as number) <= 1e9))) throw new ToolError(`Lo que pone en «${field.name}» no vale.`);
    return [[field.key, typeof value === 'string' ? value.trim().slice(0, 120) : value]];
  });
  return { id: id ?? newId(), at: when.toISOString(), ...(allDay ? { allDay } : {}), values: Object.fromEntries(kept), ...(note?.trim() ? { note: note.trim().slice(0, 200) } : {}) };
}

export interface Change {
  /** Without it, the notebook stays as it is. */
  shape?: Shape;
  /** New, or with the id of the one they change. */
  entries?: Draft[];
  drop?: string[];
}

/** Changes a notebook, or makes one when there is no id. Everything goes in at once or not at all. */
export async function saveLog(docs: Docs, now: Date, id: string | null, { shape, entries = [], drop = [] }: Change): Promise<{ book: LogBook; saved: LogEntry[] }> {
  let book!: LogBook;
  let saved: LogEntry[] = [];
  await docs.update('logs', NO_LOGS, ({ books }) => {
    const old = books.find((other) => other.id === id);
    if (id && !old) throw new ToolError('Ese cuaderno ya no está.');
    if (!old && books.length >= MAX_BOOKS) throw new ToolError(`Ya hay ${MAX_BOOKS} cuadernos, que es lo que cabe. Borra alguno que no uses.`);
    const next = checkShape(shape ?? old!, books.filter((other) => other !== old), old);
    saved = entries.map((entry) => checkEntry(entry, next.fields, now));
    const fresh = new Map(saved.map((entry) => [entry.id, entry]));
    const lost = (old?.fields ?? []).filter(({ key }) => !next.fields.some((field) => field.key === key)).map(({ key }) => key);
    const kept = (old?.entries ?? []).filter((entry) => !drop.includes(entry.id)).map((entry) => {
      const mine = fresh.get(entry.id) ?? (lost.length ? { ...entry, values: Object.fromEntries(Object.entries(entry.values).filter(([key]) => !lost.includes(key))) } : entry);
      fresh.delete(entry.id);
      return mine;
    });
    book = { id: old?.id ?? newId(), ...next, entries: [...kept, ...fresh.values()] };
    const all = old ? books.map((other) => (other === old ? book : other)) : [...books, book];
    if (book.entries.length > MAX_ENTRIES || all.reduce((sum, other) => sum + other.entries.length, 0) > MAX_ALL) throw new ToolError('Ya no caben más apuntes. Descárgate el Excel y borra los más viejos.');
    return { books: all };
  });
  return { book, saved };
}

export async function deleteLog(docs: Docs, id: string): Promise<LogBook | undefined> {
  let gone: LogBook | undefined;
  await docs.update('logs', NO_LOGS, ({ books }) => {
    gone = books.find((book) => book.id === id);
    return { books: books.filter((book) => book !== gone) };
  });
  return gone;
}
