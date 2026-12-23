/** His accounts as a spreadsheet: the whole history and what comes out of it. The first sheet can be read back. */
import type { Money, Movement, MovementKind } from './contract.ts';
import { buyers, euros, handed, people, pots, priceOf, rhythm, stock, sumUp, tell } from './money.ts';
import type { Cell, Sheet } from './xlsx.ts';

/** The first seven columns are those of the MOVIMIENTOS sheet he already used. */
const HEAD = ['Fecha', 'Tipo Operación', 'Persona Asociada', 'Cuenta/Caja', 'Importe (€)', 'Impacto Caja', 'Concepto', 'Tarjetas'];
/** What each kind is called there. Two of them say "Deuda" and cannot be told apart by their amount. */
const NAME: Record<MovementKind, string> = { venta: 'Venta', compra: 'Compra', cobro: 'Cobro', pago: 'Pago', me_deben: 'Me deben', debo: 'Debo', presto: 'Préstamo dado', me_prestan: 'Préstamo recibido', gasto: 'Gasto', ingreso: 'Ingreso', traspaso: 'Traspaso', ajuste: 'Ajuste' };

const money = (cents: number): Cell => ({ value: cents / 100, as: 'euros' });

/** The same accounts always give the same sheets: nothing in them depends on the day they are made. */
export function moneySheets(all: Money, timeZone?: string): Sheet[] {
  const days = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const day = (iso: string) => days.format(new Date(iso));
  const date = (iso: string): Cell => ({ value: day(iso), as: 'date' });
  const lines = [...all.movements].sort((a, b) => a.at.localeCompare(b.at));

  const history = lines.flatMap((m) => {
    const row = (account = '', impact = 0): Cell[] => [
      date(m.at), NAME[m.kind], m.who, account, money(m.total), money(impact), m.what ?? (m.kind === 'gasto' ? m.category : ''),
      (m.cards ?? []).map(({ count, value, brand }) => `${count}x${value / 100}${brand ? ` ${brand}` : ''}`).join(' + '),
    ];
    // Moving money is two lines: what leaves one place and what comes into the other.
    return m.kind === 'traspaso' ? [row(m.account, -m.total), row(m.to, m.total)] : [row(m.account, m.account ? (m.kind === 'ajuste' ? m.total : tell(m).way * handed(m)) : 0)];
  });
  const months = new Map<string, Movement[]>();
  for (const m of lines) months.set(day(m.at).slice(0, 7), [...(months.get(day(m.at).slice(0, 7)) ?? []), m]);
  const sheets: Sheet[] = [
    { name: 'Movimientos', head: HEAD, rows: history },
    { name: 'Deudas', head: ['Persona', 'Te debe', 'Le debes', 'Desde'], rows: people(lines).filter(({ cents }) => cents).map(({ who, cents, since }) => [who, cents > 0 ? money(cents) : null, cents < 0 ? money(-cents) : null, since && date(since)]) },
    { name: 'Por meses', head: ['Mes', 'Vendido', 'Ganado', 'Comprado para vender', 'Gastado'], rows: [...months].map(([month, some]) => { const sums = sumUp(some, all); return [month, money(sums.sold), money(sums.earned), money(sums.bought), money(sums.spent)]; }) },
    { name: 'Gastos', head: ['Mes', 'En qué', 'Cuánto'], rows: [...months].flatMap(([month, some]) => sumUp(some, all).categories.map(([name, cents]): Cell[] => [month, name, money(cents)])) },
    { name: 'Tarjetas', head: ['Tarjeta', 'Quedan', 'Precio de venta'], rows: stock(all).map((card) => [`${euros(card.value)}${card.brand ? ` ${card.brand}` : ''}`, card.counted ? card.left : null, money(priceOf(card, all.prices))]) },
    { name: 'Dinero', head: ['Dónde', 'Hay', 'Meta', 'Para cuándo'], rows: pots(all).map(({ name, counted, cents }) => { const goal = all.goals.find((item) => item.name === name); return [name, counted || cents ? money(cents) : null, goal && money(goal.total), goal?.by && { value: goal.by, as: 'date' }]; }) },
    { name: 'Se repite', head: ['Qué', 'Cuánto', 'Cada cuánto'], rows: all.fixed.map((item) => [tell({ ...item, at: '' }).title, money(item.total), rhythm(item)]) },
    { name: 'Quién compra', head: ['Persona', 'Total'], rows: buyers(all.movements).map(({ who, cents }) => [who, money(cents)]) },
  ];
  return sheets.filter(({ rows }, i) => !i || rows.length);
}
