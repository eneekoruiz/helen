/** His Google Drive: what she finds, reads, writes and puts in order there. Nothing here deletes anything for good. */
import { readTable, text as untagged, unzip } from '../../lib/client/ledger.ts';
import type { Attachment } from '../../lib/contract.ts';
import type { Context } from '../context.ts';
import { newId } from '../crypto.ts';
import { redact } from '../env.ts';
import type { Part } from '../gemini.ts';
import { dayOf } from '../time.ts';
import { ToolError, type Docs } from '../tool.ts';
import { fold } from '../when.ts';
import { google, GoogleError, NO_GOOGLE } from './auth.ts';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const FIELDS = 'id,name,mimeType,webViewLink,modifiedTime,parents,size,trashed';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime: string;
  /** Missing in what others have shared with him. */
  parents?: string[];
  /** Bytes. Google's own documents have none. */
  size?: string;
  /** Also when it is its folder that is in the bin. */
  trashed: boolean;
}

const own = (kind: string) => `application/vnd.google-apps.${kind}`;
const office = (kind: string) => `application/vnd.openxmlformats-officedocument.${kind}`;
export const FOLDER = own('folder');
export const DOC = own('document');
export const SHEET = own('spreadsheet');
const SLIDES = own('presentation');
export const XLSX = office('spreadsheetml.sheet');
const DOCX = office('wordprocessingml.document');

/** What he calls each thing and what it can be for Google. One that ends in a slash is a whole family. */
const TYPES = {
  carpeta: [FOLDER],
  hoja: [SHEET, XLSX, 'application/vnd.ms-excel', 'text/csv'],
  presentacion: [SLIDES, office('presentationml.presentation'), 'application/vnd.ms-powerpoint'],
  pdf: ['application/pdf'],
  foto: ['image/'],
  documento: [DOC, DOCX, 'application/msword', 'text/'],
};
export type Kind = keyof typeof TYPES;
export const KINDS = Object.keys(TYPES) as Kind[];
export const kindOf = ({ mimeType }: Pick<DriveFile, 'mimeType'>): Kind | 'archivo' => KINDS.find((kind) => TYPES[kind].some((type) => mimeType.startsWith(type))) ?? 'archivo';

// ---------------------------------------------------------------- finding

/** How a text goes inside a search. */
const quoted = (text: string) => `'${text.replace(/[\\']/g, '\\$&')}'`;
/** Drive looks at how each word starts: "facturas" also has to find "Factura de la luz", and "práctica" what was named without its accent. */
function called(word: string): string {
  const root = word.length > 4 ? word.replace(/s$/, '') : word;
  return `(${[...new Set([root, fold(root)])].map((one) => `name contains ${quoted(one)}`).join(' or ')})`;
}

export interface Wanted {
  words?: string[];
  /** Looks for the words in what is written inside instead of in the name. */
  inside?: boolean;
  kind?: Kind;
  /** Id of the folder it is in. */
  folder?: string;
  max?: number;
}

/** The last ones he has touched, or the ones that talk most about it when it looks inside. */
export async function find(docs: Docs, { words = [], inside = false, kind, folder, max = 50 }: Wanted): Promise<DriveFile[]> {
  return list(
    docs,
    [
      ...(inside ? [`fullText contains ${quoted(words.join(' '))}`] : words.map(called)),
      ...(kind ? [`(${TYPES[kind].map((type) => `mimeType ${type.endsWith('/') ? 'contains' : '='} ${quoted(type)}`).join(' or ')})`] : []),
      ...(folder ? [`${quoted(folder)} in parents`] : []),
    ],
    max,
    // Google refuses to sort what it finds inside: it already comes by how well it matches.
    !inside,
  );
}

async function list(docs: Docs, conditions: string[], max: number, sorted = true): Promise<DriveFile[]> {
  const q = ['trashed = false', `mimeType != ${quoted(own('shortcut'))}`, ...conditions].join(' and ');
  const query = new URLSearchParams({ q, pageSize: String(max), fields: `files(${FIELDS})`, ...(sorted ? { orderBy: 'modifiedTime desc' } : {}) });
  return (await google<{ files?: DriveFile[] }>(docs, `${FILES}?${query}`)).files ?? [];
}

const at = (id: string, query: Record<string, string> = {}) => `${FILES}/${encodeURIComponent(id)}?${new URLSearchParams({ fields: FIELDS, ...query })}`;
export const get = (docs: Docs, id: string): Promise<DriveFile> => google(docs, at(id));

/** One she already knew, or null when he has thrown it away since. */
export async function still(docs: Docs, id: string | undefined): Promise<DriveFile | null> {
  if (!id) return null;
  try {
    const file = await get(docs, id);
    return file.trashed ? null : file;
  } catch (error) {
    if (error instanceof GoogleError && error.google === 404) return null;
    throw error;
  }
}

/** What the folder of each one is called, or '' when he cannot see it. */
export async function whereabouts(docs: Docs, files: DriveFile[]): Promise<(file: DriveFile) => string> {
  const names = new Map<string, string>();
  const ids = [...new Set(files.flatMap(({ parents }) => parents?.[0] ?? []))];
  await Promise.all(ids.map(async (id) => names.set(id, (await get(docs, id).catch(() => null))?.name ?? '')));
  return ({ parents }) => names.get(parents?.[0] ?? '')?.replace(/^My Drive$/, 'Mi unidad') ?? '';
}

// ---------------------------------------------------------------- writing

export interface Content {
  bytes: Uint8Array;
  type: string;
}

/** A new file, or a new version of `over`, which keeps its link. Google turns what goes in into what `mimeType` says. */
export function put(docs: Docs, meta: { name?: string; mimeType?: string; parents?: string[] }, content?: Content, over?: string): Promise<DriveFile> {
  if (!content) return google(docs, `${FILES}?${new URLSearchParams({ fields: FIELDS })}`, meta);
  const edge = `helen-${newId()}`;
  const body = Buffer.concat([
    Buffer.from(`--${edge}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${edge}\r\ncontent-type: ${content.type}\r\n\r\n`),
    content.bytes,
    Buffer.from(`\r\n--${edge}--`),
  ]);
  const query = new URLSearchParams({ uploadType: 'multipart', fields: FIELDS });
  return google(docs, `${UPLOAD}${over ? `/${encodeURIComponent(over)}` : ''}?${query}`, body, { type: `multipart/related; boundary=${edge}`, ...(over ? { method: 'PATCH' } : {}) });
}

export const rename = (docs: Docs, id: string, name: string): Promise<DriveFile> => google(docs, at(id), { name }, { method: 'PATCH' });
export const bin = (docs: Docs, id: string): Promise<DriveFile> => google(docs, at(id), { trashed: true }, { method: 'PATCH' });
export const move = (docs: Docs, { id, parents = [] }: DriveFile, folder: string): Promise<DriveFile> =>
  google(docs, at(id, { addParents: folder, ...(parents.length ? { removeParents: parents.join(',') } : {}) }), {}, { method: 'PATCH' });
/** With one person and nobody else: there is no way here to open it to whoever has the link. */
export const share = (docs: Docs, id: string, emailAddress: string, edit: boolean): Promise<unknown> =>
  google(docs, `${FILES}/${encodeURIComponent(id)}/permissions?${new URLSearchParams({ sendNotificationEmail: 'true', fields: 'id' })}`, { type: 'user', role: edit ? 'writer' : 'reader', emailAddress });

// ---------------------------------------------------------------- her folders

let last: Promise<unknown> = Promise.resolve();
/** One at a time: two photos that arrive together must not make the folder twice. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = last.then(job, job);
  last = next.catch(() => undefined);
  return next;
}

/** The folder "Helen", or the one with that name inside it. They are made when they are needed, and again if he throws them away; moved or renamed, they are still the same. */
export const herFolder = (docs: Docs, name = ''): Promise<DriveFile> => inTurn(async () => (name ? ((await known(docs, name)) ?? (await made(docs, name, await top(docs)))) : top(docs)));

const top = async (docs: Docs) => (await known(docs, '')) ?? made(docs, '');
const known = (docs: Docs, name: string) => still(docs, docs.read('google', NO_GOOGLE).folders?.[name]);

async function made(docs: Docs, key: string, parent?: DriveFile): Promise<DriveFile> {
  const name = key || 'Helen';
  const [there] = await list(docs, [`name = ${quoted(name)}`, `mimeType = ${quoted(FOLDER)}`, `${quoted(parent?.id ?? 'root')} in parents`], 1);
  const folder = there ?? (await put(docs, { name, mimeType: FOLDER, ...(parent ? { parents: [parent.id] } : {}) }));
  await docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, folders: { ...doc.folders, [key]: folder.id } }));
  return folder;
}

/** The file with that very name in one of her folders. */
export const inFolder = async (docs: Docs, folder: string, name: string, type: string): Promise<DriveFile | undefined> =>
  (await list(docs, [`name = ${quoted(name)}`, `mimeType = ${quoted(type)}`, `${quoted(folder)} in parents`], 1))[0];

// ---------------------------------------------------------------- what he attaches

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
/** "IMG_0423", "WhatsApp Image 2026-12-23 at 10.11": the names that machines give say nothing. */
const MACHINE = new Set('img image imagen foto photo pxl dsc dscn dscf scan escaneo captura pantalla screenshot screen shot whatsapp at de file archivo documento document unnamed'.split(' '));

/** "2026-12-23 Menú del comedor.pdf": the day first, so they are in order, and then what it is. */
export function fileName({ name, mime }: Attachment, label: string, day: string): string {
  const said = name.replace(/\.\w{2,5}$/, '').replace(/^\d{4}-\d{2}-\d{2}[\s_-]*/, '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const clear = (said.match(/\p{L}+/gu) ?? []).some((word) => !MACHINE.has(word.toLowerCase()));
  return `${day} ${clear ? said : label}${extension(mime)}`;
}
export const extension = (mime: string): string => (EXTENSIONS[mime] ? `.${EXTENSIONS[mime]}` : '');
export const contentOf = ({ data, mime }: Attachment): Content => ({ bytes: Buffer.from(data, 'base64'), type: mime });

/** Puts a file away in the folder "Helen/<folder>" and says where it is. Null when Drive is not connected or does not answer: whoever calls goes on without it. */
export async function keepFile(ctx: Context, folder: string, file: Attachment): Promise<{ id: string; url: string } | null> {
  if (ctx.demo || ctx.google !== 'connected') return null;
  try {
    const { id } = await herFolder(ctx.docs, folder);
    const saved = await put(ctx.docs, { name: fileName(file, folder, dayOf(ctx.now, ctx.timeZone)), parents: [id] }, contentOf(file));
    return { id: saved.id, url: saved.webViewLink };
  } catch (error) {
    console.error('[helen] keepFile:', redact(error instanceof Error ? error.message : 'unknown'));
    return null;
  }
}

// ---------------------------------------------------------------- reading

const MAX_BYTES = 10_000_000;
const AS_TEXT: Record<string, string> = { [DOC]: 'text/plain', [SLIDES]: 'text/plain', [SHEET]: 'text/csv' };
/** What the model can look at by itself. */
const SEEN = /^(?:application\/pdf|image\/(?:jpeg|png|webp|heic|heif))$/;
const WRITTEN = /^(?:text\/|application\/json$)/;

/** What it says, as text; or the file itself when only the model can read it. */
export async function open(docs: Docs, { id, name, mimeType, size }: DriveFile): Promise<Part> {
  const fetched = (path: string) => google<Buffer>(docs, `${FILES}/${encodeURIComponent(id)}${path}`, undefined, { file: true });
  const clean = (text: string) => text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
  if (AS_TEXT[mimeType]) return { text: clean(String(await fetched(`/export?${new URLSearchParams({ mimeType: AS_TEXT[mimeType] })}`))) };
  if (![SEEN, WRITTEN].some((types) => types.test(mimeType)) && mimeType !== XLSX && mimeType !== DOCX) throw new ToolError(`«${name}» es de un tipo que no sabes leer por dentro. Dile que lo abra él.`);
  if (Number(size) > MAX_BYTES) throw new ToolError(`«${name}» pesa demasiado para leerlo: hasta 10 MB.`);
  const bytes = await fetched('?alt=media');
  if (SEEN.test(mimeType)) return { inlineData: { mimeType, data: bytes.toString('base64') } };
  if (WRITTEN.test(mimeType)) return { text: clean(bytes.toString('utf8')) };
  try {
    const file = new File([new Uint8Array(bytes)], name);
    if (mimeType === XLSX) return { text: (await readTable(file)).rows.map((row) => row.join(' | ')).join('\n') };
    const xml = (await (await unzip(await file.arrayBuffer()))('word/document.xml')) ?? '';
    return { text: clean(untagged(xml.replace(/<\/w:p>|<w:br\/>/g, '\n'))) };
  } catch {
    throw new ToolError(`No se puede abrir «${name}»: está protegido o dañado.`);
  }
}

// ---------------------------------------------------------------- rows

/** The first rows of the first tab and what that tab is called in a range: "'Hoja 1'". */
export async function firstRows(docs: Docs, id: string): Promise<{ tab: string; rows: string[][] }> {
  const read = (cells: string) => google<{ range: string; values?: string[][] }>(docs, `${SHEETS}/${encodeURIComponent(id)}/values/${encodeURIComponent(cells)}`);
  const { range, values = [] } = await read('A1:Z30').catch(async (error) => {
    // A sheet smaller than that: then the whole of it.
    if (!(error instanceof GoogleError) || error.google !== 400) throw error;
    const { sheets } = await google<{ sheets: Array<{ properties: { title: string } }> }>(docs, `${SHEETS}/${encodeURIComponent(id)}?fields=sheets.properties.title`);
    return read(`'${sheets[0]!.properties.title.replaceAll("'", "''")}'`);
  });
  return { tab: range.slice(0, range.lastIndexOf('!')), rows: values.slice(0, 30) };
}

/** Right after the table that has `cell` in it. `under`: there is only the header, and a row put in there would look like another one. */
export const append = (docs: Docs, id: string, cell: string, values: Array<Array<string | number | null>>, under: boolean): Promise<unknown> =>
  google(docs, `${SHEETS}/${encodeURIComponent(id)}/values/${encodeURIComponent(cell)}:append?${new URLSearchParams({ valueInputOption: 'USER_ENTERED', insertDataOption: under ? 'OVERWRITE' : 'INSERT_ROWS' })}`, { majorDimension: 'ROWS', values });
