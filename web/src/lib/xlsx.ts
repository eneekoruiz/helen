/** A real .xlsx without any library: small XML files in a zip. For the browser and for the server. */

type Style = 'euros' | 'date' | 'percent' | 'strong' | 'time';
/** A number, a text, or a value with its look. A date is its day, "2026-12-23"; a time, the part of a day it takes. */
export type Cell = string | number | null | undefined | { value: string | number; as: Style };

export interface Sheet {
  name: string;
  head: string[];
  rows: Cell[][];
}

const STYLES: Style[] = ['euros', 'date', 'percent', 'strong', 'time'];
const HEAD = STYLES.length + 1;
const escape = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** "A", "Z", "AA"… */
const column = (index: number): string => (index < 26 ? '' : column(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
/** Excel counts days from the last one of 1899. */
const serial = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000 + 25_569;

function cellXml(cell: Cell, ref: string): string {
  if (cell === null || cell === undefined || cell === '') return '';
  const { value, as } = typeof cell === 'object' ? cell : { value: cell, as: undefined };
  const style = as ? ` s="${STYLES.indexOf(as) + 1}"` : '';
  const number = as === 'date' && typeof value === 'string' ? serial(value) : value;
  if (typeof number === 'number') return Number.isFinite(number) ? `<c r="${ref}"${style}><v>${number}</v></c>` : '';
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escape(number)}</t></is></c>`;
}

const shown = (cell: Cell): string => {
  if (cell === null || cell === undefined) return '';
  const value = typeof cell === 'object' ? cell.value : cell;
  return typeof cell === 'object' && cell.as === 'euros' ? `${Number(value).toFixed(2)} €  ` : typeof cell === 'object' && cell.as === 'time' ? '00:00' : String(value);
};

function sheetXml({ head, rows }: Sheet): string {
  const widths = head.map((title, i) => Math.min(60, Math.max(8, title.length + 4, ...rows.slice(0, 500).map((row) => shown(row[i]).length + 2))));
  const line = (cells: string[], n: number) => `<row r="${n}">${cells.join('')}</row>`;
  const body = [
    line(head.map((title, i) => `<c r="${column(i)}1" s="${HEAD}" t="inlineStr"><is><t>${escape(title)}</t></is></c>`), 1),
    ...rows.map((row, r) => line(row.map((cell, i) => cellXml(cell, `${column(i)}${r + 2}`)), r + 2)),
  ];
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${body.join('')}</sheetData>${rows.length ? `<autoFilter ref="A1:${column(head.length - 1)}${rows.length + 1}"/>` : ''}</worksheet>`;
}

const FORMATS = `<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="[h]:mm"/></numFmts>`;
const STYLES_XML = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${FORMATS}<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2340C7"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/><xf fontId="1" applyFont="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf fontId="2" fillId="2" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** The names Excel accepts: up to 31 letters, without some signs and never twice. */
function sheetNames(sheets: Sheet[]): string[] {
  const names: string[] = [];
  for (const { name } of sheets) {
    const clean = name.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Hoja';
    let next = clean;
    for (let n = 2; names.some((other) => other.toLowerCase() === next.toLowerCase()); n += 1) next = `${clean.slice(0, 27)} ${n}`;
    names.push(next);
  }
  return names;
}

export async function toXlsx(sheets: Sheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const names = sheetNames(sheets);
  const each = (write: (n: number, name: string) => string) => names.map((name, i) => write(i + 1, name)).join('');
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const files: Array<[string, string]> = [
    ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`)}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${each((n, name) => `<sheet name="${escape(name)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}<Relationship Id="rId0" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES_XML],
    ...sheets.map((sheet, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet)]),
  ];
  return zip(files.map(([name, xml]) => [name, new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${xml}`)]));
}

// ---------------------------------------------------------------- the zip

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};
const deflate = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

async function zip(files: Array<[string, Uint8Array<ArrayBuffer>]>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const index: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [name, content] of files) {
    const title = new TextEncoder().encode(name);
    const packed = await deflate(content);
    // Version, names in UTF-8, deflate, 1 January 1980, checksum, sizes, length of the name.
    const common = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 8, 0, 0x21].forEach((value, i) => common.setUint16(i * 2, value, true));
    [crc32(content), packed.length, content.length].forEach((value, i) => common.setUint32(10 + i * 4, value, true));
    common.setUint16(22, title.length, true);
    const local = new Uint8Array(30 + title.length);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    local.set(new Uint8Array(common.buffer), 4);
    local.set(title, 30);
    const entry = new Uint8Array(46 + title.length);
    const view = new DataView(entry.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    entry.set(new Uint8Array(common.buffer), 6);
    view.setUint32(42, at, true);
    entry.set(title, 46);
    parts.push(local, packed);
    index.push(entry);
    at += local.length + packed.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, index.reduce((sum, entry) => sum + entry.length, 0), true);
  end.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...parts, ...index, end]).arrayBuffer());
}
