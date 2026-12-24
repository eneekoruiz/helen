/** What she says without being asked about money and people: one switch for each, and what he can spend a day. */
import { addMonths, DAY, step } from '../server/time.ts';
import type { Money } from './contract.ts';
import { cashOf, euros, goalLeft, pots } from './money.ts';

export const NUDGES = {
  repetido: 'Cobros repetidos',
  sube: 'Gastos fijos que cambian de precio',
  categoria: 'Si en algo gastas más de lo normal',
  promesa: 'Lo que has prometido a alguien',
  contar: 'Preguntar por lo que te contaron',
  regalo: 'Ideas de regalo antes de un cumpleaños',
  antes: 'Lo pendiente antes de quedar con alguien',
  descanso: 'Descansos cuando estudias mucho',
} as const;
export type Nudge = keyof typeof NUDGES;

export interface Allowance {
  /** What is left to spend until the month ends. Below zero, what is missing. */
  free: number;
  days: number;
  /** Fixed things still to be paid this month. */
  fixed: number;
  /** Kept aside for his goals with a date. */
  saving: number;
}

/**
 * What has come in this month, less what has gone, what is fixed and still to pay, and what this month has to go to his
 * goals. With nothing noted coming in, what he has counted in his accounts. Null with neither.
 */
export function allowance(money: Pick<Money, 'movements' | 'fixed' | 'goals' | 'accounts'>, today: string, dayOf: (at: string) => string): Allowance | null {
  const month = today.slice(0, 7);
  const end = new Date(Date.parse(`${addMonths(`${month}-01`, 1)}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
  const mine = money.movements.filter(({ at }) => dayOf(at).startsWith(month) && dayOf(at) <= today);
  const cash = mine.filter(({ kind }) => kind !== 'ajuste' && kind !== 'traspaso').map(cashOf);
  const came = cash.reduce((sum, cents) => sum + Math.max(0, cents), 0);
  const all = pots(money);
  const counted = all.filter((pot) => pot.counted && !money.goals.some(({ name }) => name === pot.name));
  if (!came && !counted.length) return null;

  let fixed = 0;
  for (const item of money.fixed) {
    if (item.kind === 'traspaso' || cashOf({ ...item, account: 'x', at: '' }) >= 0) continue;
    for (let done = item.times, day = step(item.from, item.every, done); day <= end; day = step(item.from, item.every, (done += 1))) if (day > today) fixed += item.total;
  }
  let saving = 0;
  for (const goal of money.goals) {
    const left = goalLeft(goal, all.find(({ name }) => name === goal.name));
    if (left === null || !goal.by) continue;
    // What he has already put there this month counts as done.
    const moved = Math.max(0, mine.reduce((sum, m) => (m.kind !== 'traspaso' ? sum : sum + (m.to === goal.name ? m.total : m.account === goal.name ? -m.total : 0)), 0));
    const months = Math.max(1, (Number(goal.by.slice(0, 4)) - Number(month.slice(0, 4))) * 12 + Number(goal.by.slice(5, 7)) - Number(month.slice(5)) + 1);
    const share = left ? Math.ceil((left + moved) / months) : 0;
    // Income stays whole and the transfer is taken from it; a counted balance has already lost it.
    saving += came ? Math.max(share, moved) : Math.max(0, share - moved);
  }
  const base = came ? came + cash.reduce((sum, cents) => sum + Math.min(0, cents), 0) : counted.reduce((sum, pot) => sum + pot.cents, 0);
  return { free: base - fixed - saving, days: Number(end.slice(8)) - Number(today.slice(8)) + 1, fixed, saving };
}

export function allowanceWords({ free, days, fixed, saving }: Allowance): string {
  const counted = [fixed ? `${euros(fixed)} de fijos que faltan` : '', saving ? `${euros(saving)} para ahorrar` : ''].filter(Boolean).join(' y ');
  if (free <= 0) return `Este mes no te queda margen${free < 0 ? `: te faltan ${euros(-free)}` : ''}${counted ? `, contando ${counted}` : ''}.`;
  // Rounded down: better a little left over than short.
  const each = Math.floor(free / days / (free / days >= 1000 ? 100 : 1)) * (free / days >= 1000 ? 100 : 1);
  return `Puedes gastar unos ${euros(each)} al día ${days === 1 ? 'hoy, que acaba el mes' : 'hasta fin de mes'}${counted ? `, ya contando ${counted}` : ''}.`;
}
