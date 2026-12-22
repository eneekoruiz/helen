/** His accounts, all in one document: reading them, checking what goes in and writing it down. */
import type { Money, MoneySettings, Movement } from '../lib/contract.ts';
import { balanceOf, categoryOf, handed, movesCash, movesDebt, onCredit } from '../lib/money.ts';
import { newId } from './crypto.ts';
import { DAY } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

export const NO_MONEY: Money = { movements: [], usual: 'Efectivo', accounts: ['Efectivo', 'Banco', 'Ahorros'], supplier: 'Proveedor', prices: [] };
const MAX = 10_000;

export const readMoney = (docs: Docs): Money => ({ ...NO_MONEY, ...docs.read<Partial<Money>>('money', {}) });
const change = (docs: Docs, edit: (money: Money) => Money) => docs.update<Money>('money', NO_MONEY, () => edit(readMoney(docs)));

/** The way he already writes each name, so "javi" and "Javi" are not two people. It learns the new ones. */
export function spelling(names: Iterable<string | undefined>): (name: string) => string {
  const all = new Map<string, string>();
  for (const name of names) if (name) all.set(fold(name), name);
  return (name) => {
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 60);
    const key = fold(clean);
    if (!all.has(key)) all.set(key, clean.charAt(0).toUpperCase() + clean.slice(1));
    return all.get(key)!;
  };
}
export const known = (name: string, names: Iterable<string | undefined>): string => spelling(names)(name);

export type Line = Omit<Movement, 'id' | 'at'> & { id?: string; at?: string };

interface Names {
  person(name: string): string;
  account(name: string): string;
  usual: string;
}

/** What goes into the history has to add up, whoever writes it: Helen, a form or a file of his. */
function check(line: Line, names: Names, now: Date): Movement {
  const { kind, total } = line;
  const at = line.at ? new Date(line.at) : now;
  if (Number.isNaN(at.getTime()) || at.getTime() > now.getTime() + DAY) throw new ToolError('Esa fecha no puede ser: tiene que ser de hoy o de antes.');
  const cards = line.cards?.filter(({ count }) => count !== 0);
  if (!Number.isInteger(total) || (kind !== 'ajuste' && total <= 0)) throw new ToolError('Falta cuánto es.');
  if (kind !== 'ajuste' && cards?.some(({ count }) => count < 0)) throw new ToolError('No puede haber menos de una tarjeta.');
  const who = line.who?.trim() ? names.person(line.who) : undefined;
  const moved = { id: line.id ?? newId(), at: at.toISOString(), kind, total, ...(line.what?.trim() ? { what: line.what.trim().slice(0, 120) } : {}) };
  if (kind === 'ajuste') {
    if ([line.account, who, cards?.length].filter(Boolean).length !== 1) throw new ToolError('Un ajuste es de una cuenta, de una persona o de las tarjetas.');
    return { ...moved, ...(who ? { who } : {}), ...(line.account ? { account: names.account(line.account) } : {}), ...(cards?.length ? { cards } : {}) };
  }
  const paid = onCredit(line) && line.paid !== undefined && line.paid !== total ? line.paid : undefined;
  if (paid !== undefined && paid < 0) throw new ToolError('Lo pagado no puede ser menos que nada.');
  if (!who && (paid !== undefined || (movesDebt(kind) && !onCredit(line)))) throw new ToolError('Falta de quién es la deuda.');
  const from = movesCash(kind) && handed({ kind, total, paid }) > 0 ? names.account(line.account?.trim() || names.usual) : undefined;
  const to = kind === 'traspaso' && line.to?.trim() ? names.account(line.to) : undefined;
  if (kind === 'traspaso' && (!to || to === from)) throw new ToolError('Falta de qué cuenta a cuál.');
  return {
    ...moved,
    ...(paid === undefined ? {} : { paid }),
    ...(kind === 'venta' && line.cost !== undefined ? { cost: line.cost } : {}),
    ...(who ? { who } : {}),
    ...(onCredit(line) && cards?.length ? { cards } : {}),
    ...(from ? { account: from } : {}),
    ...(to ? { to } : {}),
    ...(kind === 'gasto' ? { category: line.category ?? categoryOf(line.what) } : {}),
  };
}

/** Writes new lines, and changes the ones that come with the id of another. */
export async function saveMovements(docs: Docs, lines: Line[], now: Date): Promise<Movement[]> {
  let saved: Movement[] = [];
  await change(docs, (money) => {
    const names = { person: spelling([money.supplier, ...money.movements.map(({ who }) => who)]), account: spelling([...money.movements.flatMap(({ account, to }) => [account, to]), ...money.accounts]), usual: money.usual };
    saved = lines.map((line) => check(line, names, now));
    const fresh = new Map(saved.map((m) => [m.id, m]));
    const kept = money.movements.map((m) => {
      const next = fresh.get(m.id) ?? m;
      fresh.delete(m.id);
      return next;
    });
    const movements = [...kept, ...fresh.values()];
    if (movements.length > MAX) throw new ToolError(`Ya hay ${MAX} movimientos, que es lo que cabe. Descárgate el historial en Finanzas y borra los más viejos.`);
    return { ...money, movements };
  });
  return saved;
}

export async function deleteMovements(docs: Docs, ids: string[]): Promise<void> {
  await change(docs, (money) => ({ ...money, movements: money.movements.filter(({ id }) => !ids.includes(id)) }));
}

export async function setMoney(docs: Docs, { cap, aloud, ...settings }: MoneySettings): Promise<void> {
  await change(docs, ({ movements }) => ({ ...settings, accounts: settings.accounts.includes(settings.usual) ? settings.accounts : [...settings.accounts, settings.usual], ...(cap ? { cap } : {}), ...(aloud ? { aloud } : {}), movements }));
}

/** Also joins two people when the new name was already there. */
export async function renamePerson(docs: Docs, from: string, to: string): Promise<string> {
  let name = to;
  await change(docs, (money) => {
    name = known(to, money.movements.map(({ who }) => (who === from ? undefined : who)));
    return { ...money, supplier: money.supplier === from ? name : money.supplier, movements: money.movements.map((m) => (m.who === from ? { ...m, who: name } : m)) };
  });
  return name;
}

const REMINDERS = { him: (who: string) => `Cobrar a ${who}`, them: (who: string) => `Pagar a ${who}` };
/** What the reminder of a debt is called, so it can be found again when it is paid. */
export const reminder = (who: string, cents: number): string => (cents > 0 ? REMINDERS.him : REMINDERS.them)(who);

/** What was to be collected or paid and no longer is: its reminder is done. */
export async function closeReminders({ docs, tasks }: Pick<ToolContext, 'docs' | 'tasks'>, saved: Movement[]): Promise<void> {
  const { movements } = readMoney(docs);
  const over = [...new Set(saved.flatMap(({ who }) => who ?? []))].flatMap((who) => {
    const cents = balanceOf(who, movements);
    return [...(cents <= 0 ? [REMINDERS.him(who)] : []), ...(cents >= 0 ? [REMINDERS.them(who)] : [])];
  });
  const done = tasks.all().filter((task) => !task.done && over.includes(task.title));
  if (done.length) await tasks.setDone(done.map(({ id }) => id), true);
}
