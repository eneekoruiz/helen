import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTable } from '../src/lib/client/ledger.ts';
import { toXlsx } from '../src/lib/xlsx.ts';

test('an Excel written here opens again with what was in it', async () => {
  const bytes = await toXlsx([
    { name: 'Movimientos', head: ['Fecha', 'Quién', 'Importe', 'Nota'], rows: [[{ value: '2026-12-23', as: 'date' }, 'Javi & Ane <3', { value: 12.5, as: 'euros' }, '=1+1'], [null, 'ñandú', -3, undefined]] },
    { name: 'Movimientos', head: Array.from({ length: 28 }, (_, i) => `c${i}`), rows: [] },
  ]);
  const { rows } = await readTable(new File([bytes], 'x.xlsx'));
  assert.deepEqual(rows[0], ['Fecha', 'Quién', 'Importe', 'Nota']);
  // 46379 is how Excel writes 23 December 2026, and what looks like a formula is only text.
  assert.deepEqual(rows[1], ['46379', 'Javi & Ane <3', '12.5', '=1+1']);
  assert.deepEqual(rows[2], ['', 'ñandú', '-3']);
});
