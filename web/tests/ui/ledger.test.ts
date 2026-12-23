import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { fromCsv, guess, readTable, understand } from '../../src/lib/client/ledger.ts';
import type { Movement } from '../../src/lib/contract.ts';
import { balanceOf, pots } from '../../src/lib/money.ts';
import { moneySheets } from '../../src/lib/moneyBook.ts';
import { toXlsx } from '../../src/lib/xlsx.ts';
import { NO_MONEY } from '../../src/server/money.ts';

const at = (day: number, month = 11) => new Date(2026, month, day, 12).toISOString();
const movements: Movement[] = [
  { id: '1', at: at(1), kind: 'ajuste', total: 12_000, account: 'Efectivo' },
  { id: '2', at: at(2), kind: 'compra', total: 4000, paid: 1000, who: 'Unai', cards: [{ value: 1000, count: 5 }], account: 'Ahorros' },
  { id: '3', at: at(3), kind: 'venta', total: 4500, paid: 2000, who: 'Ane', cards: [{ value: 2000, count: 1 }, { value: 2500, count: 1, brand: 'Steam' }], account: 'Banco' },
  { id: '4', at: at(4), kind: 'cobro', total: 500, who: 'Ane', account: 'Efectivo', what: 'a cuenta; "por Bizum"' },
  { id: '5', at: at(5), kind: 'traspaso', total: 3000, account: 'Ahorros', to: 'Efectivo' },
  { id: '6', at: at(6), kind: 'gasto', total: 1250, category: 'comida', what: '=SUMA(A1)', account: 'Efectivo' },
  { id: '7', at: at(7), kind: 'me_prestan', total: 700, who: 'Jon', account: 'Efectivo' },
];
const file = (content: BlobPart, name: string) => new File([content], name);

/** A workbook like the one he used, with its strings apart and its dates as numbers. */
function workbook(rows: Array<Array<string | number>>): Buffer {
  const strings = [...new Set(rows.flat().filter((value): value is string => typeof value === 'string'))];
  const parts: Record<string, string> = {
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="RESUMEN" sheetId="1" r:id="rId1"/><sheet name="MOVIMIENTOS" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>',
    'xl/sharedStrings.xml': `<sst>${strings.map((value) => `<si><t xml:space="preserve">${value.replaceAll('&', '&amp;')}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet2.xml': `<worksheet><sheetData>${rows
      .map((row, y) => `<row r="${y + 1}">${row.map((value, x) => { const ref = `${'ABCDEFGH'[x]}${y + 1}`; return value === '' ? `<c r="${ref}" s="3"/>` : typeof value === 'number' ? `<c r="${ref}"><v>${value}</v></c>` : `<c r="${ref}" t="s"><v>${strings.indexOf(value)}</v></c>`; }).join('')}</row>`)
      .join('')}</sheetData></worksheet>`,
  };
  const [bodies, index]: [Buffer[], Buffer[]] = [[], []];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const [data, label] = [deflateRawSync(content), Buffer.from(name)];
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(content.length, 24);
    entry.writeUInt16LE(label.length, 28);
    entry.writeUInt32LE(offset, 42);
    bodies.push(local, label, data);
    index.push(entry, label);
    offset += 30 + label.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, ...index, end]);
}

test('what goes out to Excel comes back the same', async () => {
  const sheets = moneySheets({ ...NO_MONEY, movements }, 'Europe/Madrid');
  assert.deepEqual(sheets.map(({ name }) => name).slice(0, 3), ['Movimientos', 'Deudas', 'Por meses']);
  assert.deepEqual(sheets[0]!.rows[2], [{ value: '2026-12-03', as: 'date' }, 'Venta', 'Ane', 'Banco', { value: 45, as: 'euros' }, { value: 20, as: 'euros' }, '', '1x20 + 1x25 Steam']);

  const made = async () => new File([await toXlsx(sheets)], 'cuentas.xlsx');
  const back = await understand(await readTable(await made()));
  assert.deepEqual([back.unknown, back.bad], [[], []]);
  const accounts = ['Efectivo', 'Banco', 'Ahorros'];
  assert.deepEqual(pots({ accounts, movements: back.movements }).map(({ name, cents }) => [name, cents]), pots({ accounts, movements }).map(({ name, cents }) => [name, cents]));
  for (const who of ['Ane', 'Unai', 'Jon']) assert.equal(balanceOf(who, back.movements), balanceOf(who, movements), who);
  assert.deepEqual(back.movements.find(({ kind }) => kind === 'venta')!.cards, movements[2]!.cards);
  const again = await understand(await readTable(await made()));
  assert.deepEqual(again.movements.map(({ id }) => id), back.movements.map(({ id }) => id), 'twice the same file is the same history');
  assert.equal(new Set(back.movements.map(({ id }) => id)).size, back.movements.length);
});

test('his own workbook: the right sheet, dates as numbers, and he says what is not clear', async () => {
  const head = ['Fecha', 'Tipo Operación', 'Persona Asociada', 'Cuenta/Caja', 'Importe (€)', 'Impacto Caja', 'Concepto'];
  const table = await readTable(
    file(
      new Uint8Array(
        workbook([
          head,
          [46330, 'Venta', 'Javi & Jon', 'Caja', 20, 0, 'Camiseta'],
          [46331, 'Compra', '', 'Ahorros', 40.5, -40.5, 'Tarjetas'],
          [46332, 'Deuda', 'Ane', 'Caja', 15, 0, ''],
          ['', 'Venta', '', 'Caja', 10, 10, 'sin fecha'],
          [46332, 'Transferencia', '', 'Ahorros', 30, 30, 'vuelta a ahorros'],
        ]),
      ),
      'finanzas.xlsx',
    ),
  );
  const first = await understand(table);
  assert.deepEqual([first.movements.length, first.unknown, first.bad], [3, [['Deuda', 1]], [5]]);
  assert.deepEqual(first.movements.map(({ kind, total, paid, who, account }) => [kind, total, paid, who, account]), [
    ['venta', 2000, 0, 'Javi & Jon', 'Caja'],
    ['compra', 4050, undefined, undefined, 'Ahorros'],
    ['ajuste', 3000, undefined, undefined, 'Ahorros'],
  ]);
  assert.equal(new Date(first.movements[0]!.at).toDateString(), new Date(2026, 10, 4).toDateString());
  const second = await understand(table, { Deuda: 'me_deben' });
  assert.equal(balanceOf('Ane', second.movements), 1500);
});

test('other files: tabs, commas, old alphabets, and what is not a table', async () => {
  assert.deepEqual(fromCsv('a,b\n"1,5","x\ny"'), [['a', 'b'], ['1,5', 'x\ny']]);
  const latin = new Uint8Array(Buffer.from('Fecha\tOperación\tCantidad\n4/11/26\tVenta\t1.234,50 \x80\n', 'latin1'));
  const { movements: [sale] } = await understand(await readTable(file(latin, 'viejo.txt')));
  assert.deepEqual([sale!.kind, sale!.total, new Date(sale!.at).getMonth()], ['venta', 123_450, 10]);
  await assert.rejects(understand({ rows: [['hola']], mac: false }), /columnas/);
  await assert.rejects(readTable(file(new Uint8Array([0x50, 0x4b, 3, 4, ...Array(30).fill(0)]), 'roto.xlsx')), /Excel/);
  assert.deepEqual(['Me han pagado', 'Préstamo recibido', 'Pago proveedor', 'Le debo a Unai', 'Deuda', 'Saldo inicial'].map(guess), ['cobro', 'me_prestan', 'pago', 'debo', undefined, 'ajuste']);
});
