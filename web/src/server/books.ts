/** The spreadsheets Helen keeps in his Drive: one for each thing, always whole and always up to date. */
import type { BookState } from '../lib/contract.ts';
import { dietSheets } from '../lib/dietBook.ts';
import { toXlsx, type Sheet } from '../lib/xlsx.ts';
import { createContext, type Context } from './context.ts';
import { canonical, sign } from './crypto.ts';
import { readFood } from './diet.ts';
import { redact } from './env.ts';
import { NO_GOOGLE } from './google/auth.ts';
import { herFolder, inFolder, put, SHEET, still, XLSX, type DriveFile } from './google/drive.ts';
import { ApiError } from './http.ts';
import { notebooks } from './logs.ts';
import { moneyBook } from './money.ts';
import { away } from './team.ts';
import { dayOf, MINUTE } from './time.ts';
import type { Docs } from './tool.ts';

export interface Book {
  /** Folder inside "Helen": "Finanzas". */
  folder: string;
  /** "Cuentas". */
  name: string;
  sheets: Sheet[];
  /** Kept up to date without him asking. */
  always?: true;
}

/** Each module adds here what it has to keep right now; nothing when there is nothing yet. */
export const BOOKS: Array<(ctx: Context) => Book[]> = [
  moneyBook,
  ({ docs, now, timeZone }) => (readFood(docs).diets.length ? [{ folder: 'Dieta', name: 'Dieta y comidas', sheets: dietSheets(readFood(docs), now, timeZone), always: true }] : []),
  notebooks,
];

/** What is remembered of one, in the document `google`. */
export interface Kept {
  /** Only when he has said: until then it is what the book says of itself. */
  on?: boolean;
  id?: string;
  url?: string;
  /** What it had in it the last time it went up, and when that was. */
  print?: string;
  at?: string;
  /** Until then nobody else touches it: it is being written, or it has just failed. */
  until?: string;
  /** Why the last time did not work. */
  problem?: string;
}

const CLAIM = 2 * MINUTE;
const REST = 30 * MINUTE;

const keyOf = ({ folder, name }: Pick<Book, 'folder' | 'name'>): string => `${folder}/${name}`;
const kept = (docs: Docs): Record<string, Kept> => docs.read('google', NO_GOOGLE).books ?? {};
const isOn = ({ always }: Book, saved?: Kept): boolean => saved?.on ?? always ?? false;
const printOf = ({ sheets }: Book): string => sign('book', canonical(sheets));
const note = (docs: Docs, key: string, change: (saved: Kept) => Kept) =>
  docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, books: { ...doc.books, [key]: change(doc.books?.[key] ?? {}) } }));

/** All there is to put in a spreadsheet, kept or not. */
export function readBooks({ store, now }: Context): Book[] {
  // Always in the time zone of his account: with the one of each browser, the same book would look new after every trip.
  const home = createContext(store, { now });
  return BOOKS.flatMap((make) => {
    try {
      return make(home);
    } catch (error) {
      console.error('[helen] book:', redact(error instanceof Error ? error.message : 'unknown'));
      return [];
    }
  });
}

/** What the screen shows of each one. */
export const bookStates = (ctx: Context): BookState[] => {
  const saved = kept(ctx.docs);
  return readBooks(ctx).map((book) => {
    const { url, at, problem } = saved[keyOf(book)] ?? {};
    return { folder: book.folder, name: book.name, on: isOn(book, saved[keyOf(book)]), ...(url ? { url, at } : {}), ...(problem ? { problem } : {}) };
  });
};

/** Over its own file, so that its link never changes. If he has thrown it away, or there was none, a new one in its folder. */
async function write({ docs }: Context, book: Book): Promise<Kept> {
  const content = { bytes: await toXlsx(book.sheets), type: XLSX };
  let old: DriveFile | null | undefined = await still(docs, kept(docs)[keyOf(book)]?.id);
  let folder = '';
  if (!old) {
    folder = (await herFolder(docs, book.folder)).id;
    // A server that was cut half way may have left it there without having noted it down.
    old = await inFolder(docs, folder, book.name, SHEET);
  }
  const { id, webViewLink } = await put(docs, { mimeType: SHEET, ...(old ? {} : { name: book.name, parents: [folder] }) }, content, old?.id);
  return { id, url: webViewLink, print: printOf(book), at: new Date().toISOString() };
}

/**
 * Takes to his Drive what has changed in the ones that are kept. It costs nothing when nothing has: no call and no
 * write. After each message it runs from several places at once, so each book is claimed before it is written.
 */
export async function syncBooks(ctx: Context): Promise<void> {
  const { docs, now } = ctx;
  if (ctx.demo || ctx.google !== 'connected' || away(ctx, 'correo')) return;
  const all = readBooks(ctx).map((book) => ({ book, key: keyOf(book), print: printOf(book) }));
  const due = (saved: Record<string, Kept> = {}) => all.filter(({ book, key, print }) => isOn(book, saved[key]) && saved[key]?.print !== print && !(Date.parse(saved[key]?.until ?? '') > now.getTime()));
  if (!due(kept(docs)).length) return;
  const until = (ms: number) => new Date(now.getTime() + ms).toISOString();
  let mine: typeof all = [];
  await docs.update('google', NO_GOOGLE, (doc) => {
    mine = due(doc.books);
    return { ...doc, books: { ...doc.books, ...Object.fromEntries(mine.map(({ key }) => [key, { ...doc.books?.[key], until: until(CLAIM) }])) } };
  });
  for (const { book, key } of mine)
    try {
      const written = await write(ctx, book);
      await note(docs, key, ({ on }) => ({ on, ...written }));
    } catch (error) {
      console.error(`[helen] book ${book.folder}:`, redact(error instanceof Error ? error.message : 'unknown'));
      const problem = error instanceof ApiError ? error.message : 'No ha salido. Vuelvo a probar en un rato.';
      await note(docs, key, (saved) => ({ ...saved, until: until(REST), problem }));
    }
}

/** From now on this one is always up to date; it goes up at once. */
export async function keepBook(ctx: Context, book: Book): Promise<Kept> {
  const written = await write(ctx, book);
  await note(ctx.docs, keyOf(book), () => ({ on: true, ...written }));
  return written;
}

/** The switch. The file stays where it is, as it was. */
export async function switchBook(docs: Docs, book: Pick<Book, 'folder' | 'name'>, on: boolean): Promise<void> {
  await note(docs, keyOf(book), ({ until: _, problem: __, ...saved }) => ({ ...saved, on }));
}

/** Whether that file is one of the ones she writes whole. */
export const isKept = (docs: Docs, id: string): boolean => Object.values(kept(docs)).some((saved) => saved.id === id);

/** He does not want these any more: if she went on, they would be back the next day. */
export async function letGo(docs: Docs, ids: string[]): Promise<void> {
  await docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, books: Object.fromEntries(Object.entries(doc.books ?? {}).map(([key, saved]) => [key, saved.id && ids.includes(saved.id) ? { ...saved, on: false } : saved])) }));
}

/** How it is right now, in a file of its own that nobody touches again. */
export async function copyBook(ctx: Context, book: Book): Promise<DriveFile> {
  const { id } = await herFolder(ctx.docs, book.folder);
  return put(ctx.docs, { name: `${dayOf(ctx.now, ctx.timeZone)} ${book.name}`, mimeType: SHEET, parents: [id] }, { bytes: await toXlsx(book.sheets), type: XLSX });
}
