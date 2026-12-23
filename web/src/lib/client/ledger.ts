/**
 * His history to and from a spreadsheet. The first seven columns are those of the MOVIMIENTOS sheet he already used, so
 * it goes both ways. Everything happens in the browser: the file is not sent anywhere.
 */
import type { GiftCards, Money, Movement, MovementKind } from '../contract.ts';
import { handed, tell } from '../money.ts';

const HEAD = ['Fecha', 'Tipo Operación', 'Persona Asociada', 'Cuenta/Caja', 'Importe (€)', 'Impacto Caja', 'Concepto', 'Tarjetas'];
/** What each kind is called in the file. Two of them say "Deuda" and cannot be told apart by their amount. */
const NAME: Record<MovementKind, string> = { venta: 'Venta', compra: 'Compra', cobro: 'Cobro', pago: 'Pago', me_deben: 'Me deben', debo: 'Debo', presto: 'Préstamo dado', me_prestan: 'Préstamo recibido', gasto: 'Gasto', ingreso: 'Ingreso', traspaso: 'Traspaso', ajuste: 'Ajuste' };

// ---------------------------------------------------------------- out

const amount = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
/** A cell that starts like a formula is run by the spreadsheet: with the quote it is only text. */
const cell = (text: string) => {
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+,\d\d$/.test(text) ? `'${text}` : text;
  return /[;"\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const dayOf = (iso: string) => {
  const date = new Date(iso);
  return [date.getDate(), date.getMonth() + 1].map((part) => String(part).padStart(2, '0')).join('/') + `/${date.getFullYear()}`;
};

/** Everything, the oldest first, the way Excel in Spanish opens it with a double click. */
export function toCsv({ movements }: Pick<Money, 'movements'>): string {
  const rows = [...movements]
    .sort((a, b) => a.at.localeCompare(b.at))
    .flatMap((m) => {
      const row = (account = '', impact = 0) => [dayOf(m.at), NAME[m.kind], m.who ?? '', account, amount(m.total), amount(impact), m.what ?? (m.kind === 'gasto' ? m.category : '') ?? '', (m.cards ?? []).map(({ count, value, brand }) => `${count}x${value / 100}${brand ? ` ${brand}` : ''}`).join(' + ')];
      // Moving money is two lines: what leaves one place and what comes into the other.
      return m.kind === 'traspaso' ? [row(m.account, -m.total), row(m.to, m.total)] : [row(m.account, m.account ? (m.kind === 'ajuste' ? m.total : tell(m).way * handed(m)) : 0)];
    });
  return `\ufeff${[HEAD, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}

/** On the phone it goes to the share sheet (Files, Excel, WhatsApp…); on a computer, to the downloads. */
export async function save(content: string | Uint8Array<ArrayBuffer>, name: string): Promise<void> {
  const file = new File([content], name, { type: typeof content === 'string' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return void (await navigator.share({ files: [file] }).catch(() => {}));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// ---------------------------------------------------------------- in: the file

const text = (xml: string) => xml.replace(/<[^>]+>/g, '').replace(/&(?:#(\d+)|#x([\da-f]+)|(lt|gt|amp|quot|apos));/gi, (_, dec?: string, hex?: string, name?: string) => (name ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[name.toLowerCase()]! : String.fromCodePoint(dec ? Number(dec) : parseInt(hex!, 16))));
const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const MAX = 40_000_000;

/** The parts of an .xlsx, which is a zip, by their name. */
async function unzip(data: ArrayBuffer): Promise<(name: string) => Promise<string | null>> {
  const view = new DataView(data);
  let end = data.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('No parece un archivo de Excel.');
  const files = new Map<string, { method: number; size: number; start: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0 && view.getUint32(at, true) === 0x02014b50; i -= 1) {
    const [name, extra, comment] = [28, 30, 32].map((offset) => view.getUint16(at + offset, true)) as [number, number, number];
    const local = view.getUint32(at + 42, true);
    if (view.getUint32(at + 24, true) > MAX) throw new Error('Ese archivo es demasiado grande.');
    files.set(new TextDecoder().decode(new Uint8Array(data, at + 46, name)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true) });
    at += 46 + name + extra + comment;
  }
  return async (name) => {
    const file = files.get(name);
    if (!file) return null;
    const bytes = new Blob([data.slice(file.start, file.start + file.size)]);
    return new Response(file.method === 0 ? bytes : bytes.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

const column = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The cells of the MOVIMIENTOS sheet, or of the first one, as text. A date is its number, with the year Excel counts from. */
async function sheet(data: ArrayBuffer): Promise<{ rows: string[][]; mac: boolean }> {
  const part = await unzip(data);
  const book = (await part('xl/workbook.xml')) ?? '';
  const sheets = [...book.matchAll(/<sheet\s[^>]*>/g)].map(([tag]) => ({ name: text(attribute(tag, 'name') ?? ''), id: attribute(tag, 'r:id') }));
  const wanted = sheets.find(({ name }) => /^movimientos$/i.test(name)) ?? sheets[0];
  const link = [...((await part('xl/_rels/workbook.xml.rels')) ?? '').matchAll(/<Relationship\s[^>]*>/g)].map(([tag]) => tag).find((tag) => attribute(tag, 'Id') === wanted?.id);
  const target = link && attribute(link, 'Target');
  const xml = target && (await part(target.startsWith('/') ? target.slice(1) : `xl/${target}`));
  if (!xml) throw new Error('No encuentro ninguna hoja en ese archivo.');
  const strings = [...((await part('xl/sharedStrings.xml')) ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, item]) => text(item!.replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const rows = [...xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, cells = '']) => {
    const row: string[] = [];
    for (const [, tag, inside = ''] of cells.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const value = /<v>([\s\S]*?)<\/v>/.exec(inside)?.[1] ?? '';
      row[column(attribute(tag!, 'r') ?? 'A1')] = attribute(tag!, 't') === 's' ? (strings[Number(value)] ?? '') : attribute(tag!, 't') === 'inlineStr' ? text(inside) : text(value);
    }
    return Array.from(row, (value) => (value ?? '').trim());
  });
  return { rows, mac: /date1904="(?:1|true)"/.test(book) };
}

/** Cells between quotes may have separators and line breaks in them. */
export function fromCsv(content: string): string[][] {
  const clean = content.replace(/^\ufeff/, '');
  const head = clean.slice(0, clean.search(/[\r\n]|$/));
  const by = [';', '\t', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0]!;
  const rows: string[][] = [[]];
  let word = '';
  let quoted = false;
  for (let i = 0; i <= clean.length; i += 1) {
    const char = clean[i];
    if (quoted && char !== undefined) {
      if (char !== '"') word += char;
      else if (clean[i + 1] === '"') word += clean[(i += 1)];
      else quoted = false;
    } else if (char === '"' && !word) quoted = true;
    else if (char === by || char === '\n' || char === undefined) {
      rows.at(-1)!.push(word.trim());
      word = '';
      if (char === '\n') rows.push([]);
    } else if (char !== '\r') word += char;
  }
  return rows;
}

export async function readTable(file: File): Promise<{ rows: string[][]; mac: boolean }> {
  if (file.size > MAX / 4) throw new Error('Ese archivo es demasiado grande.');
  const data = await file.arrayBuffer();
  if (new DataView(data).byteLength > 4 && new DataView(data).getUint32(0, true) === 0x04034b50) return sheet(data);
  let content = new TextDecoder().decode(data);
  // Excel for Windows still saves plain CSV in its old alphabet.
  if (content.includes('\ufffd')) content = new TextDecoder('windows-1252').decode(data);
  return { rows: fromCsv(content), mac: false };
}

// ---------------------------------------------------------------- in: what each row means

const fold = (words: string) => words.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** The impact goes before the account: "Impacto Caja" has the word of both. */
const FIELDS: Array<[string, RegExp]> = [
  ['impact', /impacto/],
  ['date', /fecha|^dia$/],
  ['kind', /tipo|operaci/],
  ['who', /persona|cliente|quien|nombre/],
  ['account', /cuenta|caja/],
  ['amount', /importe|cantidad|total|euros/],
  ['what', /concepto|descripci|detalle|nota/],
  ['cards', /tarjeta/],
];
const GUESS: Array<[RegExp, MovementKind]> = [
  [/vent|vend/, 'venta'],
  [/compr/, 'compra'],
  [/recibid|me (?:ha |han )?(?:dej|prest)/, 'me_prestan'],
  [/prest|dado|dejad/, 'presto'],
  [/cobr|me (?:ha |han )?pag/, 'cobro'],
  [/pag/, 'pago'],
  [/me deb/, 'me_deben'],
  [/\bdeb[eo]/, 'debo'],
  [/gast/, 'gasto'],
  [/ingres/, 'ingreso'],
  [/trasp|transf|ajust|saldo|inicial|apertura|regulariz/, 'ajuste'],
];
export const guess = (operation: string): MovementKind | undefined => GUESS.find(([words]) => words.test(fold(operation)))?.[1];

/** "20", "20.5", "1.234,50 €", "-12,00". */
function cents(value = ''): number | null {
  const clean = value.replace(/[€\s\u00a0']/g, '');
  const plain = /,\d{1,2}$/.test(clean) ? clean.replaceAll('.', '').replace(',', '.') : clean.replaceAll(',', '');
  return /^-?\d+(?:\.\d+)?$/.test(plain) ? Math.round(Number(plain) * 100) : null;
}

/** Midday, so it is the same day in any time zone. */
function dateOf(value = '', mac: boolean): Date | null {
  let parts: number[] | undefined;
  if (/^\d{4,6}(?:\.\d+)?$/.test(value)) {
    const day = new Date(Date.UTC(mac ? 1904 : 1899, mac ? 0 : 11, mac ? 1 : 30) + Math.floor(Number(value)) * 86_400_000);
    parts = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
  } else if (/^\d{4}-\d{2}-\d{2}/.test(value)) parts = value.slice(0, 10).split('-').map(Number);
  else {
    const [, d, m, y] = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value) ?? [];
    if (d) parts = [Number(y) + (y!.length === 2 ? 2000 : 0), Number(m), Number(d)];
  }
  if (!parts) return null;
  const date = new Date(parts[0]!, parts[1]! - 1, parts[2], 12);
  return date.getMonth() === parts[1]! - 1 ? date : null;
}

const cardsIn = (value = ''): GiftCards[] =>
  [...value.matchAll(/(-?\d+)\s*x\s*(\d+(?:[.,]\d{1,2})?)(?: ([^+]+))?/gi)].map(([, count, face, brand]) => ({ count: Number(count), value: Math.round(Number(face!.replace(',', '.')) * 100), ...(brand?.trim() ? { brand: brand.trim() } : {}) }));

export interface Reading {
  movements: Movement[];
  /** Names of operations nobody can tell what they are, and how many rows have them. He says it. */
  unknown: Array<[string, number]>;
  /** Rows that could not be read, by their number in the file. */
  bad: number[];
}

/** `meaning`: what he has said that each unknown operation is. The same file read twice gives the same ids, so nothing is doubled. */
export async function understand({ rows, mac }: { rows: string[][]; mac: boolean }, meaning: Record<string, MovementKind> = {}): Promise<Reading> {
  const top = rows.findIndex((row) => row.some((name) => /fecha/i.test(name)) && row.some((name) => /importe|cantidad|total/i.test(name)));
  if (top < 0) throw new Error('No encuentro las columnas. Hacen falta al menos «Fecha», «Tipo Operación» e «Importe».');
  const where: Record<string, number> = {};
  rows[top]!.forEach((name, i) => {
    const field = FIELDS.find(([key, words]) => !(key in where) && words.test(fold(name)))?.[0];
    if (field) where[field] = i;
  });
  const unknown = new Map<string, number>();
  const bad: number[] = [];
  const movements: Movement[] = [];
  const seen = new Map<string, number>();
  for (const [i, row] of rows.entries()) {
    if (i <= top || !row.some(Boolean)) continue;
    const get = (field: string) => row[where[field] ?? -1] ?? '';
    const [date, sum, impact] = [dateOf(get('date'), mac), cents(get('amount')), cents(get('impact'))];
    const operation = get('kind');
    const kind = meaning[operation] ?? guess(operation);
    if (!date || sum === null) {
      bad.push(i + 1);
      continue;
    }
    if (!kind) {
      unknown.set(operation, (unknown.get(operation) ?? 0) + 1);
      continue;
    }
    const key = row.slice(0, 8).join('|');
    const times = (seen.get(key) ?? 0) + 1;
    seen.set(key, times);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${key}|${times}`)));
    const cards = cardsIn(get('cards'));
    const total = kind === 'ajuste' ? (impact ?? sum) : Math.abs(sum);
    const paid = (kind === 'venta' || kind === 'compra') && impact !== null ? Math.abs(impact) : total;
    const owes = kind === 'cobro' || kind === 'pago' || kind === 'me_deben' || kind === 'debo' || kind === 'presto' || kind === 'me_prestan' || paid !== total;
    if (!total && !cards.length) {
      bad.push(i + 1);
      continue;
    }
    // An adjustment is of one thing: the account when it moved money, the person otherwise.
    const who = get('who') || (owes ? 'Sin nombre' : '');
    const account = get('account');
    movements.push({
      id: `xls-${[...hash.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`,
      at: date.toISOString(),
      kind,
      total,
      ...(paid === total ? {} : { paid }),
      ...(kind === 'ajuste' ? (account ? { account } : who ? { who } : cards.length ? { cards } : { account: 'Efectivo' }) : { ...(who ? { who } : {}), ...(account ? { account } : {}), ...(cards.length ? { cards } : {}) }),
      ...(get('what') ? { what: get('what').slice(0, 120) } : {}),
    });
  }
  return { movements, unknown: [...unknown], bad };
}
