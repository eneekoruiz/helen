/** His accounts, all in one document: reading them, checking what goes in and writing it down. */
import type { Fixed, Goal, Money, MoneySettings, Movement, MovementKind } from '../lib/contract.ts';
import { balanceOf, categoryOf, handed, movesCash, movesDebt, onCredit } from '../lib/money.ts';
import { moneySheets } from '../lib/moneyBook.ts';
import type { Book } from './books.ts';
import { newId } from './crypto.ts';
import { addMonths, DAY, dayOf, instant, step } from './time.ts';
import { ToolError, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

type Ctx = Pick<ToolContext, 'docs' | 'now' | 'timeZone'>;

export const NO_MONEY: Money = { movements: [], fixed: [], goals: [], usual: 'Efectivo', accounts: ['Efectivo', 'Banco', 'Ahorros'], supplier: 'Proveedor', prices: [] };
const MAX = 10_000;

/** With the lines of what repeats and whose day has come. */
function upToDate(money: Money, { now, timeZone }: Ctx): Money {
  const today = dayOf(now, timeZone);
  const lines: Movement[] = [];
  const fixed = money.fixed.map(({ every, from, times, ...line }) => {
    let done = times;
    for (let day = step(from, every, done); day <= today; day = step(from, every, done)) {
      lines.push({ ...line, id: `${line.id}-${day}`, at: instant(day, 12, 0, timeZone).toISOString() });
      done += 1;
    }
    return { ...line, every, from, times: done };
  });
  // Before the rest: "the last one" is the last he noted himself.
  return lines.length ? { ...money, fixed, movements: [...lines, ...money.movements] } : money;
}

const stored = ({ docs }: Ctx): Money => ({ ...NO_MONEY, ...docs.read<Partial<Money>>('money', {}) });
/** What repeats needs no clock: it is worked out on reading, always the same, and stays written with the next change. */
export const readMoney = (ctx: Ctx): Money => upToDate(stored(ctx), ctx);
async function change(ctx: Ctx, edit: (money: Money) => Money): Promise<void> {
  const write = (next: () => Money, quiet?: boolean) => ctx.docs.update('money', NO_MONEY, next, quiet);
  // On its own, so that taking back what he does now does not take it away.
  if (readMoney(ctx).movements.length > stored(ctx).movements.length) await write(() => readMoney(ctx), true);
  await write(() => edit(readMoney(ctx)));
}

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

/** What goes to his Drive when he asks for it. */
export function moneyBook(ctx: Ctx): Book[] {
  const money = readMoney(ctx);
  return money.movements.length ? [{ folder: 'Finanzas', name: 'Cuentas', sheets: moneySheets(money, ctx.timeZone) }] : [];
}

interface Names {
  person(name: string): string;
  account(name: string): string;
  usual: string;
}
const namesOf = ({ supplier, movements, fixed, accounts, usual }: Money): Names => ({
  person: spelling([supplier, ...[...movements, ...fixed].map(({ who }) => who)]),
  account: spelling([...movements.flatMap(({ account, to }) => [account, to]), ...accounts]),
  usual,
});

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
export async function saveMovements(ctx: Ctx, lines: Line[]): Promise<Movement[]> {
  let saved: Movement[] = [];
  await change(ctx, (money) => {
    const names = namesOf(money);
    saved = lines.map((line) => check(line, names, ctx.now));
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

export const deleteMovements = (ctx: Ctx, ids: string[]): Promise<void> => change(ctx, (money) => ({ ...money, movements: money.movements.filter(({ id }) => !ids.includes(id)) }));

export type FixedLine = Omit<Fixed, 'id' | 'times' | 'kind'> & { id?: string; times?: number; kind: MovementKind };

/** Something that repeats, new or changed. What was already noted stays as it was. */
export async function saveFixed(ctx: Ctx, items: FixedLine[]): Promise<Fixed[]> {
  let saved: Fixed[] = [];
  const today = dayOf(ctx.now, ctx.timeZone);
  await change(ctx, (money) => {
    const names = namesOf(money);
    saved = items.map(({ every, from, times, ...line }) => {
      const { at: _, kind, ...rest } = check(line, names, ctx.now);
      if (kind === 'venta' || kind === 'compra' || kind === 'ajuste') throw new ToolError('Las ventas y las compras no se repiten solas: se apuntan cada vez.');
      const old = money.fixed.find(({ id }) => id === rest.id);
      const same = old?.every === every && old.from === from;
      let done = times ?? (same ? old.times : 0);
      if (!old && times === undefined && from < addMonths(today, -12)) throw new ToolError('Como mucho puede empezar hace un año.');
      // With another day, it counts from now on: what is behind is already in the history.
      if (old && !same) while (step(from, every, done) <= today) done += 1;
      return { ...rest, kind, every, from, times: done };
    });
    const fixed = [...money.fixed.map((item) => saved.find(({ id }) => id === item.id) ?? item), ...saved.filter(({ id }) => !money.fixed.some((item) => item.id === id))];
    if (fixed.length > 60) throw new ToolError('Ya hay 60 cosas fijas, que es lo que cabe.');
    return { ...money, fixed };
  });
  return saved;
}

export const deleteFixed = (ctx: Ctx, id: string): Promise<void> => change(ctx, (money) => ({ ...money, fixed: money.fixed.filter((item) => item.id !== id) }));

/** How much he wants to have in an account. Zero takes it away. */
export async function setGoal(ctx: Ctx, { name, total, by }: Omit<Goal, 'id'>): Promise<Goal> {
  let goal: Goal = { id: newId(), name, total };
  await change(ctx, (money) => {
    const account = namesOf(money).account(name);
    const old = money.goals.find((item) => item.name === account);
    goal = { id: old?.id ?? goal.id, name: account, total, ...(by ? { by } : {}) };
    return { ...money, accounts: [...new Set([...money.accounts, account])], goals: [...money.goals.filter((item) => item !== old), ...(total ? [goal] : [])] };
  });
  return goal;
}

export const setMoney = (ctx: Ctx, { usual, accounts, supplier, prices, cap, aloud }: MoneySettings): Promise<void> =>
  change(ctx, ({ movements, fixed, goals }) => ({
    usual,
    accounts: [...new Set([...accounts, usual])],
    supplier,
    prices,
    ...(cap ? { cap } : {}),
    ...(aloud ? { aloud } : {}),
    movements,
    fixed,
    goals: goals.filter(({ name }) => accounts.includes(name)),
  }));

/** Also joins two people when the new name was already there. */
export async function renamePerson(ctx: Ctx, from: string, to: string): Promise<string> {
  let name = to;
  await change(ctx, (money) => {
    name = known(to, money.movements.map(({ who }) => (who === from ? undefined : who)));
    const rename = <T extends { who?: string }>(item: T): T => (item.who === from ? { ...item, who: name } : item);
    return { ...money, supplier: money.supplier === from ? name : money.supplier, movements: money.movements.map(rename), fixed: money.fixed.map(rename) };
  });
  return name;
}

const REMINDERS = { him: (who: string) => `Cobrar a ${who}`, them: (who: string) => `Pagar a ${who}` };
/** What the reminder of a debt is called, so it can be found again when it is paid. */
export const reminder = (who: string, cents: number): string => (cents > 0 ? REMINDERS.him : REMINDERS.them)(who);

/** What was to be collected or paid and no longer is: its reminder is done. */
export async function closeReminders(ctx: Ctx & Pick<ToolContext, 'tasks'>, saved: Movement[]): Promise<void> {
  const { movements, supplier } = readMoney(ctx);
  const over = [...new Set(saved.flatMap(({ who }) => who ?? []))].flatMap((who) => {
    const cents = balanceOf(who, movements);
    const names = [who, ...(who === supplier ? ['proveedor'] : [])].flatMap((name) => [` a ${fold(name)} `, ` al ${fold(name)} `]);
    /** "Cobrarle a Jon los 20 €", in his own words: only being paid closes that one. */
    const paid = (kind: MovementKind, verb: string) => (title: string) => saved.some((m) => m.who === who && m.kind === kind) && title.startsWith(verb) && names.some((name) => `${title} `.includes(name));
    return [
      ...(cents <= 0 ? [(title: string) => title === fold(REMINDERS.him(who)), paid('cobro', 'cobrar')] : []),
      ...(cents >= 0 ? [(title: string) => title === fold(REMINDERS.them(who)), paid('pago', 'pagar')] : []),
    ];
  });
  const done = ctx.tasks.all().filter((task) => !task.done && over.some((matches) => matches(fold(task.title))));
  if (done.length) await ctx.tasks.setDone(done.map(({ id }) => id), true);
}
