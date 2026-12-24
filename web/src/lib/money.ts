/** His accounts: what each line of the history does, and everything that comes from adding the lines up. Always in cents. */
import type { CardPrice, Fixed, GiftCards, Goal, Money, Movement, MovementKind, Repeats } from './contract.ts';

/** Which way a line pushes the money and the debt: 1 is money coming in, or someone owing him more. */
const WAY: Record<MovementKind, [cash: number, debt: number]> = {
  venta: [1, 1],
  compra: [-1, -1],
  cobro: [1, -1],
  pago: [-1, 1],
  me_deben: [0, 1],
  debo: [0, -1],
  presto: [-1, 1],
  me_prestan: [1, -1],
  gasto: [-1, 0],
  ingreso: [1, 0],
  traspaso: [-1, 0],
  ajuste: [1, 1],
};
/** What he sells most. Any other value works the same. */
export const DECK = [500, 1000, 2000, 2500];
export const CATEGORIES = ['comida', 'compra', 'transporte', 'ocio', 'casa', 'estudios', 'salud', 'otros'];
const HINTS: Array<[string, RegExp]> = [
  ['compra', /s[uú]per|mercadona|eroski|lidl|\bbm\b|aldi|carrefour|\bcompra\b/i],
  ['comida', /men[uú]|comida|cena|desayun|almuerzo|caf[eé]|bar\b|restaurante|pizza|kebab|burger|bocadillo|pintxo/i],
  ['transporte', /\bbus|metro\b|tren\b|taxi|gasolin|gasoil|parking|aparcamiento|peaje|billete|vuelo/i],
  ['casa', /alquiler|\bluz\b|\bagua\b|\bgas\b|internet|m[oó]vil|muebles?|limpieza/i],
  ['estudios', /matr[ií]cula|libros?\b|fotocopias|apuntes|curso|universidad/i],
  ['salud', /farmacia|dentista|m[eé]dico|gafas|gimnasio|peluquer/i],
  ['ocio', /cine|concierto|fiesta|copas|cerveza|juego|entrada|spotify|netflix|regalo/i],
];
/** The category of an expense by what it was, when nobody has said it. */
export const categoryOf = (what = ''): string => HINTS.find(([, words]) => words.test(what))?.[0] ?? 'otros';

/** The two that can be left to pay later. */
export const onCredit = ({ kind }: Pick<Movement, 'kind'>): boolean => kind === 'venta' || kind === 'compra';
export const movesCash = (kind: MovementKind): boolean => WAY[kind][0] !== 0;
export const movesDebt = (kind: MovementKind): boolean => WAY[kind][1] !== 0;
/** What changed hands. In a sale or a purchase, the rest is owed. */
export const handed = (m: Pick<Movement, 'kind' | 'total' | 'paid'>): number => (onCredit(m) ? (m.paid ?? m.total) : m.total);
export const cashOf = (m: Movement): number => (m.account ? WAY[m.kind][0] * handed(m) : 0);
const debtOf = (m: Movement): number => (m.who ? WAY[m.kind][1] * (onCredit(m) ? m.total - handed(m) : m.total) : 0);

// ---------------------------------------------------------------- adding up

export interface Person {
  who: string;
  /** What they owe him. Below zero, what he owes them. */
  cents: number;
  /** When this debt began. */
  since: string;
  last: string;
}

/** Everyone in his accounts, the largest debts first. */
export function people(movements: Movement[]): Person[] {
  const all = new Map<string, Person>();
  for (const m of [...movements].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!m.who) continue;
    const before = all.get(m.who);
    const cents = (before?.cents ?? 0) + debtOf(m);
    all.set(m.who, { who: m.who, cents, since: before && Math.sign(before.cents) === Math.sign(cents) ? before.since : m.at, last: m.at });
  }
  return [...all.values()].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents) || b.last.localeCompare(a.last));
}
export const balanceOf = (who: string, movements: Movement[]): number => movements.reduce((sum, m) => (m.who === who ? sum + debtOf(m) : sum), 0);

export interface Pot {
  name: string;
  cents: number;
  /** He has said what there was: this is what there is, and not only what has come in and gone out. */
  counted: boolean;
}

/** Where his money is. */
export function pots({ accounts, movements }: Pick<Money, 'accounts' | 'movements'>): Pot[] {
  const all = new Map(accounts.map((name): [string, Pot] => [name, { name, cents: 0, counted: false }]));
  const add = (name: string | undefined, cents: number, counted = false) => {
    if (!name) return;
    const pot = all.get(name);
    all.set(name, { name, cents: (pot?.cents ?? 0) + cents, counted: counted || Boolean(pot?.counted) });
  };
  for (const m of movements) {
    add(m.account, cashOf(m), m.kind === 'ajuste');
    if (m.kind === 'traspaso') add(m.to, m.total);
  }
  return [...all.values()];
}

type Kind = Pick<GiftCards, 'value' | 'brand'>;
export const sameCard = (a: Kind, b: Kind): boolean => a.value === b.value && (a.brand ?? '').toLowerCase() === (b.brand ?? '').toLowerCase();
const said = (card: Kind, prices: CardPrice[]) => prices.find((price) => sameCard(price, card));
/** The cards of each purchase and what each one cost: by its value when there were several kinds. */
const bought = (movements: Movement[]) =>
  movements.flatMap(({ kind, cards = [], total }) => {
    const face = kind === 'compra' ? cards.reduce((sum, { value, count }) => sum + value * count, 0) : 0;
    return face ? cards.map((card) => ({ card, unit: (total * card.value) / face })) : [];
  });

/** What each card costs him on average; what he has said it costs when there is no purchase noted. */
export function costs({ movements, prices }: Pick<Money, 'movements' | 'prices'>): (card: Kind) => number | undefined {
  const all: Array<{ card: Kind; count: number; cents: number }> = [];
  for (const { card, unit } of bought(movements)) {
    let lot = all.find((other) => sameCard(other.card, card));
    if (!lot) all.push((lot = { card, count: 0, cents: 0 }));
    lot.count += card.count;
    lot.cents += card.count * unit;
  }
  return (card) => {
    const lot = all.find((other) => sameCard(other.card, card));
    return lot ? lot.cents / lot.count : said(card, prices)?.cost;
  };
}
/** What the next ones will cost him, as far as is known: what he has said, or what the last ones did. */
export function nextCosts({ movements, prices }: Pick<Money, 'movements' | 'prices'>): (card: Kind) => number | undefined {
  const all = bought(movements);
  return (card) => said(card, prices)?.cost ?? all.findLast((lot) => sameCard(lot.card, card))?.unit;
}
export const priceOf = (card: Kind, prices: CardPrice[]): number => said(card, prices)?.price ?? card.value;
/** What some cards are sold for, unless he says something else. */
export const worth = (cards: GiftCards[], prices: CardPrice[]): number => cards.reduce((sum, card) => sum + card.count * priceOf(card, prices), 0);

export interface Stock extends Kind {
  left: number;
  /** He has noted buying or counting them. Otherwise nobody knows how many there are. */
  counted: boolean;
}

/** The cards he has left. */
export function stock({ movements }: Pick<Money, 'movements'>): Stock[] {
  const all: Stock[] = [];
  for (const m of movements)
    for (const { value, brand, count } of m.cards ?? []) {
      let card = all.find((other) => sameCard(other, { value, brand }));
      if (!card) all.push((card = { value, ...(brand ? { brand } : {}), left: 0, counted: false }));
      card.left += m.kind === 'venta' ? -count : count;
      card.counted ||= m.kind !== 'venta';
    }
  return all.sort((a, b) => a.value - b.value || (a.brand ?? '').localeCompare(b.brand ?? ''));
}

export interface Sums {
  sold: number;
  /** Cards sold. */
  cards: number;
  earned: number;
  /** Sales out of `earned`, because what they cost him is not known. */
  blind: number;
  /** What he has bought to sell. */
  bought: number;
  spent: number;
  /** Largest first. */
  categories: Array<[string, number]>;
}

/** What some of the lines come to. */
export function sumUp(lines: Movement[], money: Pick<Money, 'movements' | 'prices'>): Sums {
  const sums: Sums = { sold: 0, cards: 0, earned: 0, blind: 0, bought: 0, spent: 0, categories: [] };
  const spent = new Map<string, number>();
  const costOf = costs(money);
  for (const m of lines) {
    if (m.kind === 'gasto') {
      sums.spent += m.total;
      spent.set(m.category ?? 'otros', (spent.get(m.category ?? 'otros') ?? 0) + m.total);
    }
    if (m.kind === 'compra') sums.bought += m.total;
    if (m.kind !== 'venta') continue;
    sums.sold += m.total;
    let cost = m.cost ?? (m.cards?.length ? 0 : undefined);
    for (const card of m.cards ?? []) {
      sums.cards += card.count;
      const unit = m.cost === undefined ? costOf(card) : 0;
      cost = cost === undefined || unit === undefined ? undefined : cost + unit * card.count;
    }
    if (cost === undefined) sums.blind += 1;
    else sums.earned += m.total - cost;
  }
  return { ...sums, earned: Math.round(sums.earned), categories: [...spent].sort((a, b) => b[1] - a[1]) };
}

/** Who buys most from him, the best first. */
export function buyers(movements: Movement[]): Array<{ who: string; cents: number }> {
  const all = new Map<string, number>();
  for (const m of movements) if (m.kind === 'venta' && m.who) all.set(m.who, (all.get(m.who) ?? 0) + m.total);
  return [...all].map(([who, cents]) => ({ who, cents })).sort((a, b) => b.cents - a.cents);
}

// ---------------------------------------------------------------- what repeats, and what he saves for

const A_MONTH: Record<Repeats, number> = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 };
/** What it comes to in a month: below zero, what goes out. Moving money from one place to another is neither. */
export const monthly = ({ kind, total, every }: Fixed): number => (kind === 'traspaso' ? 0 : WAY[kind][0] * total * A_MONTH[every]);

const dayWords = (day: string, options: Intl.DateTimeFormatOptions): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', ...options });
/** "el día 1 de cada mes", "cada lunes", "el 3 de marzo de cada año". */
export function rhythm({ every, from }: Pick<Fixed, 'every' | 'from'>): string {
  if (every === 'day') return 'cada día';
  if (every === 'week') return `cada ${dayWords(from, { weekday: 'long' })}`;
  return every === 'month' ? `el día ${Number(from.slice(8))} de cada mes` : `el ${dayWords(from, { day: 'numeric', month: 'long' })} de cada año`;
}

/** How far an account is from what he wants to have there. Null while nobody knows how much there is. */
export function goalLeft(goal: Goal, pot: Pot | undefined): number | null {
  return pot && (pot.counted || pot.cents > 0) ? Math.max(0, goal.total - pot.cents) : null;
}
/** "te faltan 380 € para los 500 €, unos 55 € al mes hasta julio". */
export function goalWords(goal: Goal, pot: Pot | undefined, today: string): string {
  const left = goalLeft(goal, pot);
  if (left === null) return `quieres llegar a ${euros(goal.total)}; dime cuánto llevas y voy contando`;
  if (left === 0) return `ya tienes los ${euros(goal.total)} que querías`;
  const days = goal.by ? (Date.parse(goal.by) - Date.parse(today)) / 86_400_000 : 0;
  const until = goal.by && dayWords(goal.by, { ...(goal.by.endsWith('-01') ? {} : { day: 'numeric' }), month: 'long', ...(days > 330 ? { year: 'numeric' } : {}) });
  // Less than two months away, what is missing says it all.
  const each = days > 45 ? `, unos ${euros(Math.ceil(left / (days / 30.4) / 100) * 100)} al mes hasta ${/^\d/.test(until!) ? 'el ' : ''}${until}` : '';
  return `${left === 100 ? 'te falta' : 'te faltan'} ${euros(left)} para los ${euros(goal.total)}${each}`;
}

// ---------------------------------------------------------------- saying it

/** What he writes in a field: "12", "12,5", "12.50 €". Null when it is not an amount. */
export function centsOf(text: string): number | null {
  const found = /^\s*(\d{1,6})(?:[.,](\d{1,2}))?\s*€?\s*$/.exec(text);
  return found && Number(found[1]) * 100 + Number((found[2] ?? '').padEnd(2, '0'));
}
/** "40 €", "12,50 €". */
export const euros = (cents: number): string =>
  (cents / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: Math.round(cents) % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** The same amount to put in a field: "40", "12,50". */
export const written = (cents: number | undefined): string => (cents ? euros(cents).replace(/[^\d,-]/g, '') : '');

export const listed = (items: string[]): string => new Intl.ListFormat('es').format(items);
const COUNT = ['ninguna', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'];
/** "dos de 20 € y una de 25 € de Steam". */
export const few = (cards: GiftCards[]): string => listed(cards.map(({ value, count, brand }) => `${COUNT[count] ?? count} de ${euros(value)}${brand ? ` de ${brand}` : ''}`));

/** A line the way it reads in the history: what it was, the small print and which way the money went. */
export function tell(m: Movement): { title: string; note: string; way: number } {
  const who = m.who ?? 'alguien';
  const owed = onCredit(m) ? m.total - handed(m) : 0;
  const titles: Record<MovementKind, string> = {
    venta: m.who ? `Venta a ${who}` : 'Venta',
    compra: m.who ? `Compra a ${who}` : 'Compra',
    cobro: `${who} te ha pagado`,
    pago: `Has pagado a ${who}`,
    me_deben: `${who} te debe`,
    debo: `Le debes a ${who}`,
    presto: `Le has dejado a ${who}`,
    me_prestan: `${who} te ha dejado`,
    gasto: m.what ?? 'Gasto',
    ingreso: m.what ?? 'Ingreso',
    traspaso: `De ${m.account} a ${m.to}`,
    ajuste: `${m.account ?? m.who ?? 'Tarjetas'}, al día`,
  };
  const note = [
    !m.cards?.length ? '' : m.kind === 'ajuste' ? m.cards.map(({ value, count }) => `${count < 0 ? '−' : '+'}${Math.abs(count)} de ${euros(value)}`).join(', ') : few(m.cards),
    m.kind === 'gasto' ? m.category : m.kind === 'ingreso' ? '' : m.what,
    owed > 0 ? `quedó a deber ${euros(owed)}` : owed < 0 ? `pagó ${euros(-owed)} de más` : '',
  ];
  return { title: titles[m.kind], note: note.filter(Boolean).join(', '), way: m.kind === 'traspaso' ? 0 : m.kind === 'ajuste' ? Math.sign(m.total) : WAY[m.kind][0] };
}
