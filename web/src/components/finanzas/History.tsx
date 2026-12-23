'use client';

import { useState } from 'react';

import { Download } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { save } from '@/lib/client/ledger';
import type { Money, Movement, MovementKind } from '@/lib/contract';
import { dayKey, dayMonth, monthName, monthOf } from '@/lib/dates';
import { euros, sumUp, tell } from '@/lib/money';
import { moneySheets } from '@/lib/moneyBook';
import { toXlsx } from '@/lib/xlsx';

import Lines from './Lines';

const KINDS: Array<{ label: string; of?: MovementKind[] }> = [
  { label: 'Todo' },
  { label: 'Ventas', of: ['venta'] },
  { label: 'Compras', of: ['compra'] },
  { label: 'Deudas y pagos', of: ['cobro', 'pago', 'me_deben', 'debo', 'presto', 'me_prestan'] },
  { label: 'Gastos', of: ['gasto'] },
  { label: 'Ingresos', of: ['ingreso'] },
  { label: 'Cambios de cuenta', of: ['traspaso', 'ajuste'] },
];
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const about = (m: Movement) => fold([tell(m).title, tell(m).note, m.who, m.what, m.account, m.to, euros(m.total), dayMonth(m.at)].join(' '));

export default function History({ money, first }: { money: Money; first: string }) {
  const now = useNow();
  const download = async () => save(await toXlsx(moneySheets(money)), `Cuentas ${dayKey()}.xlsx`);
  const [words, setWords] = useState(first);
  const [kind, setKind] = useState(KINDS[0]!);
  const wanted = fold(words).split(/\s+/).filter(Boolean);
  const lines = money.movements
    .filter((m) => !kind.of || kind.of.includes(m.kind))
    .filter((m) => wanted.length === 0 || wanted.every((word) => about(m).includes(word)))
    .sort((a, b) => b.at.localeCompare(a.at));
  const months: Array<{ month: number; items: Movement[] }> = [];
  for (const m of lines) {
    const month = monthOf(m.at);
    if (months.at(-1)?.month === month) months.at(-1)!.items.push(m);
    else months.push({ month, items: [m] });
  }

  if (money.movements.length === 0) return <p className="empty">Todavía no hay nada apuntado. Cada venta, cada pago y cada deuda se queda aquí con su día.</p>;
  return (
    <>
      <div className="filters">
        <input type="search" className="search" aria-label="Buscar en el historial" placeholder="Buscar" value={words} onChange={(event) => setWords(event.target.value)} />
        <label className="field">
          <span className="sr">Qué ver</span>
          <select value={kind.label} onChange={(event) => setKind(KINDS.find(({ label }) => label === event.target.value)!)}>
            {KINDS.map(({ label }) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
      </div>
      {lines.length === 0 && <p className="empty">No hay nada con eso.</p>}
      {months.map(({ month, items }) => {
        const { sold, spent } = sumUp(items, money);
        const year = Math.floor(month / 12);
        return (
          <section key={month}>
            <div className="headed">
              <h2>
                {monthName(month % 12)} {year === now.getFullYear() ? '' : year}
              </h2>
              <p>{[sold ? `vendido ${euros(sold)}` : '', spent ? `gastado ${euros(spent)}` : ''].filter(Boolean).join(', ')}</p>
            </div>
            <Lines movements={items} max={25} label={`Movimientos de ${monthName(month % 12)}`} />
          </section>
        );
      })}
      <button type="button" className="button" onClick={() => void download()}>
        <Download aria-hidden="true" /> Descargar en Excel
      </button>
    </>
  );
}
