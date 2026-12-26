/** His accounts by voice: the gift cards he sells, who owes him, whom he owes, what he spends and what is left. */
import type { Card, Fixed, GiftCards, Money, Movement, MovementKind, Repeats, TaskItem } from '../../lib/contract.ts';
import { monthlySavings } from '../../lib/hogar.ts';
import { balanceOf, buyers, CATEGORIES, euros, few, goalLeft, goalWords, listed, monthly, nextCosts, people, pots, priceOf, rhythm, sameCard, stock, sumUp, tell } from '../../lib/money.ts';
import { allowance, allowanceWords } from '../../lib/nudges.ts';
import { own, type Context } from '../context.ts';
import { newId } from '../crypto.ts';
import { NO_CHAT } from '../docs.ts';
import { mentions } from '../extras/shared.ts';
import { parsePrice } from '../extras/watch.ts';
import { closeReminders, deleteFixed, deleteMovements, known, readMoney, reminder, renamePerson, saveFixed, saveMovements, setGoal, setMoney, type FixedLine, type Line } from '../money.ts';
import { likeness } from '../tasks.ts';
import { addMonths, DAY, dayOf, instant, MINUTE, sayDay, sayWhen, startOfDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { fold, understandSpan, understandWhen } from '../when.ts';
import { card as taskCard, moment } from './tareas.ts';

/** The names the model picks from say by themselves what each one is. */
const KINDS: Record<string, MovementKind> = {
  venta: 'venta',
  compra_para_vender: 'compra',
  me_pagan_deuda: 'cobro',
  pago_deuda: 'pago',
  me_deben: 'me_deben',
  debo: 'debo',
  presto: 'presto',
  me_prestan: 'me_prestan',
  gasto: 'gasto',
  ingreso: 'ingreso',
  traspaso: 'traspaso',
};

interface SaidCards {
  valor: number;
  cuantas?: number;
  marca?: string;
  precio?: number;
  coste?: number;
}
interface Said {
  tipo?: string;
  quien?: string;
  tarjetas?: SaidCards[];
  importe?: number | string;
  pagado?: number;
  a_deber?: number;
  cuenta?: string;
  destino?: string;
  entre?: string[];
  concepto?: string;
  categoria?: string;
  cuando?: string;
  repite?: string;
  paga_el?: string;
  en_total?: boolean;
}
interface Args {
  hacer: 'apuntar' | 'ver' | 'corregir' | 'borrar' | 'precios' | 'tope' | 'meta' | 'renombrar';
  lineas?: Said[];
  que?: 'deudas' | 'ventas' | 'gastos' | 'tarjetas' | 'cuentas' | 'fijos' | 'historial' | 'margen' | 'ahorro';
  quien?: string;
  cuando?: string;
  cual?: string;
  nombre?: string;
  tope?: number;
}

// ---------------------------------------------------------------- understanding what he says

const cents = (value: number | string): number => {
  const amount = typeof value === 'number' ? value : parsePrice(value);
  if (amount === null || !(amount >= 0) || amount > 100_000) throw new ToolError(`«${value}» no es una cantidad. Pregúntale cuánto es.`);
  return Math.round(amount * 100);
};

/** The same person whatever he calls them, and an error when it could be two. */
function person(name: string | undefined, money: Money): string | undefined {
  const clean = name?.trim().replace(/^(?:(?:a|al|de|del|mi|el|la) )+/i, '');
  if (!clean) return undefined;
  if (/proveedor|suministrador/.test(fold(clean))) return money.supplier;
  const names = [...new Set([money.supplier, ...money.movements.flatMap(({ who }) => who ?? [])])];
  const same = known(clean, names);
  if (names.includes(same)) return same;
  const near = names.filter((other) => fold(other).startsWith(`${fold(clean)} `));
  if (near.length > 1) throw new ToolError(`¿Cuál de ellos? Hay: ${near.join(', ')}.`);
  return near[0] ?? same;
}

const ALIAS: Array<[RegExp, string]> = [
  [/bizum|banco|transfer|tarjeta/, 'Banco'],
  [/efectivo|metalico|en mano|cash|billete|monedas|cartera/, 'Efectivo'],
  [/ahorro|hucha/, 'Ahorros'],
];
function accountOf(name: string | undefined, money: Money, create = false): string | undefined {
  if (!name?.trim()) return undefined;
  const all = pots(money).map((pot) => pot.name);
  const found = all.find((other) => likeness(other, name) >= 1) ?? ALIAS.find(([words, account]) => words.test(fold(name)) && all.includes(account))?.[1];
  if (!found && !create) throw new ToolError(`No tiene ninguna cuenta «${name}». Hay: ${all.join(', ')}. Una nueva se crea con tipo saldo, diciendo cuánto hay en ella.`);
  return found ?? known(name, []);
}

/** The day he says it was. Midday, so it is still that day in any time zone he looks from. */
function dayThen(words: string, { now, timeZone }: Context): string {
  const when = understandWhen(words, { now, timeZone, past: true });
  const day = when && dayOf(when.at, timeZone);
  if (!when || !day || day > dayOf(now, timeZone)) throw new ToolError(`No entiendo «${words}» como un día que ya ha pasado.`);
  if (day === dayOf(now, timeZone)) return now.toISOString();
  return (when.allDay ? instant(day, 12, 0, timeZone) : when.at).toISOString();
}

const kindOf = ({ valor, marca }: SaidCards) => ({ value: cents(valor), ...(marca?.trim() ? { brand: known(marca, []).slice(0, 30) } : {}) });
const lots = (cards: SaidCards[]): GiftCards[] => cards.map((card) => ({ ...kindOf(card), count: card.cuantas ?? 1 }));
/** Adds up cards at the price each one has; undefined when one of them has none. */
const addUp = (cards: SaidCards[], price: (card: SaidCards) => number | undefined): number | undefined =>
  cards.reduce<number | undefined>((sum, card) => {
    const unit = price(card);
    return sum === undefined || unit === undefined ? undefined : sum + unit * (card.cuantas ?? 1);
  }, 0);

/** What a sale or a purchase comes to, without him or the model doing the sum. */
function totalOf(kind: MovementKind, said: Said, money: Money): number {
  const cards = said.tarjetas ?? [];
  const costOf = nextCosts(money);
  const unit = (card: SaidCards) => {
    const own = kind === 'compra' ? (card.coste ?? card.precio) : card.precio;
    if (own !== undefined) return cents(own);
    return kind === 'compra' ? costOf(kindOf(card)) : priceOf(kindOf(card), money.prices);
  };
  // "Le he dado 60 y le debo 50": the two together are the price.
  const both = said.pagado && said.a_deber ? cents(said.pagado) + cents(said.a_deber) : undefined;
  const total = said.importe !== undefined ? cents(said.importe) : (both ?? (cards.length ? addUp(cards, unit) : undefined));
  if (!total) throw new ToolError(kind === 'compra' ? 'Falta cuánto le ha costado. Pregúntaselo.' : 'Falta qué ha vendido o por cuánto. Pregúntaselo.');
  return Math.round(total);
}
const paidOf = ({ pagado, a_deber }: Said, total: number): number | undefined => (a_deber !== undefined && !pagado ? total - cents(a_deber) : pagado !== undefined ? cents(pagado) : undefined);

function needed<T>(value: T | undefined, missing: string): T {
  if (value === undefined) throw new ToolError(`Falta ${missing}. Pregúntaselo.`);
  return value;
}

/** What he has said, as lines of the history. */
function build(said: Said, money: Money, ctx: Context): Line[] {
  const { tipo = '' } = said;
  const who = person(said.quien, money);
  const amount = said.importe === undefined ? undefined : cents(said.importe);
  const base = { at: said.cuando && !said.repite ? dayThen(said.cuando, ctx) : ctx.now.toISOString(), ...(said.concepto ? { what: said.concepto.slice(0, 120) } : {}) };

  // "Jon ya está en paz conmigo": whoever owed has paid.
  if (who && amount === undefined && ['perdono', 'saldo', 'me_pagan_deuda', 'pago_deuda'].includes(tipo) && /\ben paz\b/.test(fold(ctx.said))) {
    const cents = balanceOf(who, money.movements);
    if (cents) return [{ ...base, kind: cents > 0 ? 'cobro' : 'pago', who, account: accountOf(said.cuenta, money), total: Math.abs(cents) }];
  }
  if (tipo === 'tarjeta_usada_regalada_o_perdida') {
    const gone = lots(needed(said.tarjetas?.length ? said.tarjetas : undefined, 'de cuánto era la tarjeta'));
    const counted = stock(money).filter((card) => card.counted);
    const blind = gone.filter((card) => !counted.some((other) => sameCard(other, card)));
    if (blind.length) throw new ToolError(`No se sabe cuántas tenía de ${listed(blind.map(({ value }) => euros(value)))}, así que no hay de dónde quitarla. Dile que te diga cuántas le quedan.`);
    return [{ ...base, kind: 'ajuste', total: 0, cards: gone.map((card) => ({ ...card, count: -card.count })) }];
  }

  if (tipo === 'saldo' && !who) {
    if (said.tarjetas?.length) {
      const now = stock(money);
      const cards = lots(said.tarjetas).map((card) => ({ ...card, count: card.count - (now.find((other) => sameCard(other, card))?.left ?? 0) }));
      return [{ ...base, kind: 'ajuste', total: 0, cards }];
    }
    const account = needed(accountOf(said.cuenta, money, true), 'qué cuenta es');
    return [{ ...base, kind: 'ajuste', account, total: needed(amount, 'cuánto hay') - (pots(money).find(({ name }) => name === account)?.cents ?? 0) }];
  }
  if (tipo === 'perdono') {
    const name = needed(who, 'a quién');
    const cents = balanceOf(name, money.movements);
    if (!cents) throw new ToolError(`Con ${name} no hay nada pendiente.`);
    return [{ ...base, kind: 'ajuste', who: name, total: -Math.sign(cents) * Math.min(Math.abs(cents), amount ?? Infinity) }];
  }
  if (tipo === 'saldo' || ((tipo === 'me_deben' || tipo === 'debo') && said.en_total)) {
    const name = needed(who, 'con quién es la deuda');
    const before = balanceOf(name, money.movements);
    const after = needed(amount, 'cuánto es') * (tipo === 'debo' ? -1 : 1);
    if (before) return [{ ...base, kind: 'ajuste', who: name, total: after - before }];
  }

  const kind = KINDS[tipo] ?? (tipo === 'saldo' ? 'me_deben' : undefined);
  if (!kind) throw new ToolError('Falta el tipo de movimiento.');
  const account = accountOf(said.cuenta, money);
  switch (kind) {
    case 'venta':
    case 'compra': {
      const total = totalOf(kind, said, money);
      const paid = paidOf(said, total);
      const cards = said.tarjetas?.length ? lots(said.tarjetas) : undefined;
      const cost = kind === 'venta' && cards ? addUp(said.tarjetas!, ({ coste }) => (coste === undefined ? undefined : cents(coste))) : undefined;
      const from = who ?? (kind === 'compra' && (cards || paid !== undefined) ? money.supplier : undefined);
      if (!from && paid !== undefined && paid !== total) throw new ToolError('Falta quién se lo queda a deber. Pregúntaselo.');
      return [{ ...base, kind, total, paid, cost, who: from, cards, account }];
    }
    case 'cobro':
    case 'pago': {
      const way = kind === 'cobro' ? 1 : -1;
      const open = people(money.movements).filter(({ cents }) => Math.sign(cents) === way);
      const name = who ?? (open.length === 1 ? open[0]!.who : undefined);
      if (!name) throw new ToolError(open.length ? `¿Quién? ${way > 0 ? 'Le deben' : 'Les debe a'}: ${open.map((item) => item.who).join(', ')}.` : way > 0 ? 'Nadie le debe nada apuntado.' : 'No debe nada apuntado.');
      const left = way * balanceOf(name, money.movements);
      if (left <= 0)
        throw new ToolError(
          `${way > 0 ? `No hay apuntado que ${name} le deba nada` : `No hay apuntado que le deba nada a ${name}`}. Si ha dicho cuánto era la deuda, apunta antes una línea ${way > 0 ? 'me_deben' : 'debo'} con esa cantidad y después esta. Si es ${way > 0 ? 'una venta de ahora, usa venta' : 'una compra de ahora, usa compra_para_vender'}. Si no está claro, pregúntale de qué es.`,
        );
      return [{ ...base, kind, who: name, account, total: amount ?? left }];
    }
    case 'gasto': {
      const total = needed(amount, 'cuánto ha sido');
      // "A medias entre Iker, Jon y yo": his part is already counted.
      const others = (said.entre ?? []).filter((name) => !/^(?:yo|mi|conmigo|eneko)$/.test(fold(name.trim()))).flatMap((name) => person(name, money) ?? []);
      const share = Math.floor(total / (others.length + 1));
      return [
        { ...base, kind, account, category: said.categoria, total: total - share * others.length },
        ...others.map((name): Line => ({ ...base, kind: 'presto', who: name, account, total: share })),
      ];
    }
    case 'traspaso':
      return [{ ...base, kind, account, to: accountOf(said.destino, money) ?? money.usual, total: needed(amount, 'cuánto') }];
    default: {
      const total = needed(amount, 'cuánto es');
      const name = kind === 'ingreso' ? who : needed(who, 'quién es');
      // Saying again what is already owed is not another debt.
      const again = (kind === 'me_deben' || kind === 'debo') && !said.concepto && !said.cuando && !said.repite && !/\b(?:mas|otr[oa]s?)\b/.test(fold(ctx.said));
      if (again && balanceOf(name!, money.movements) === (kind === 'debo' ? -total : total)) return [];
      return [{ ...base, kind, account, who: name, total }];
    }
  }
}

const EVERY: Record<string, Repeats> = { diario: 'day', semanal: 'week', mensual: 'month', anual: 'year' };
/** The first day of something that repeats: the one he says, or today. */
function firstDay(words: string | undefined, { now, timeZone }: Context): string {
  const when = words ? understandWhen(words, { now, timeZone }) : null;
  // "Cada mes" is how often, not when.
  if (words && !when && !/\b(?:cada|todos|todas|al|por)\b.*\b(?:dias?|semanas?|mes(?:es)?|anos?)$/.test(fold(words))) throw new ToolError(`No se entiende «${words}» como un día. Pregúntale qué día es.`);
  return dayOf(when?.at ?? now, timeZone);
}
const nameFixed = ({ every: _, from: __, times: ___, ...line }: Fixed): string => tell({ ...line, at: '' }).title;

/** What he means of what repeats. Undefined when he is talking about a line of the history. */
function findFixed({ que, cual, quien, nombre }: Args, { fixed }: Money, ctx: Context): Fixed | undefined {
  const words = cual ?? nombre ?? quien;
  const sure = que === 'fijos';
  if (!sure && !(words && /\b(?:ya no|cada|todos los|todas las|suscri\w*|fij[oa]s?|de baja|a partir de ahora|ahora (?:son|es|cuesta|vale|me cobran))\b/.test(fold(ctx.said)))) return undefined;
  const found = words ? fixed.filter((item) => likeness(`${nameFixed(item)} ${item.what ?? ''} ${item.who ?? ''} ${item.category ?? ''}`, words) >= 1) : fixed;
  if (found.length === 1 || !sure) return found.length === 1 ? found[0] : undefined;
  throw new ToolError(!fixed.length ? 'No hay nada fijo apuntado.' : found.length ? `¿Cuál? Hay: ${listed(found.map(nameFixed))}.` : `No hay nada fijo que se llame «${words}». Hay: ${listed(fixed.map(nameFixed))}.`);
}

/** Saying again what was already so adds nothing to the history. */
const already = ({ kind, total, cards, account }: Line, money: Money): boolean =>
  kind === 'ajuste' && total === 0 && !cards?.some(({ count }) => count) && (!account || pots(money).some(({ name, counted }) => name === account && counted));

/** The line he means: some words of it, its day or its person. Without them, the last one he noted. */
function find({ cual, quien, lineas = [] }: Args, money: Money, ctx: Context): Movement {
  // "No, era a Iker": the name is what changes, not whose line it is.
  const who = quien && fold(quien) === fold(lineas[0]?.quien ?? '') ? undefined : person(quien, money);
  const lines = money.movements.filter((m) => !who || m.who === who).reverse();
  const today = dayOf(ctx.now, ctx.timeZone);
  const about = (m: Movement) => `${tell(m).title} ${tell(m).note} ${m.what ?? ''} ${euros(m.total)} ${sayDay(dayOf(m.at, ctx.timeZone), today)}`;
  const best = cual ? lines.map((m) => ({ m, score: likeness(about(m), cual) })).sort((a, b) => b.score - a.score || b.m.at.localeCompare(a.m.at))[0] : undefined;
  const found = cual ? (best && best.score >= 0.4 ? best.m : undefined) : lines[0];
  if (!found) throw new ToolError(lines.length ? `No veo nada parecido a «${cual}». Lo último es: ${lines.slice(0, 4).map((m) => about(m)).join('; ')}.` : 'No hay nada apuntado.');
  return found;
}

function mend(old: Movement, said: Said, money: Money, ctx: Context): Line {
  const kind = (said.tipo && KINDS[said.tipo]) || old.kind;
  if (old.kind === 'ajuste') {
    if (old.cards) throw new ToolError('Eso fue contar las tarjetas. Apunta con tipo saldo las que le quedan ahora.');
    // What he says is what there is, not the difference.
    const now = old.who ? balanceOf(old.who, money.movements) : (pots(money).find(({ name }) => name === old.account)?.cents ?? 0);
    const there = needed(said.importe === undefined ? undefined : cents(said.importe), 'cuánto es');
    return { ...old, total: (old.who && now < 0 ? -there : there) - (now - old.total) };
  }
  const cards = said.tarjetas?.length ? lots(said.tarjetas) : old.cards;
  const total = said.importe !== undefined ? cents(said.importe) : said.tarjetas?.length ? totalOf(kind, said, money) : old.total;
  return {
    ...old,
    kind,
    cards,
    total,
    // What was left to pay keeps being left to pay when the sum changes.
    paid: paidOf(said, total) ?? old.paid,
    who: person(said.quien, money) ?? old.who,
    account: accountOf(said.cuenta, money) ?? old.account,
    to: accountOf(said.destino, money) ?? old.to,
    ...(said.concepto ? { what: said.concepto.slice(0, 120) } : {}),
    category: said.categoria ?? old.category,
    ...(said.cuando ? { at: dayThen(said.cuando, ctx) } : {}),
  };
}

// ---------------------------------------------------------------- telling him

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const named = (who: string): string => (/^(?:Proveedor|(?:Ma|Pa)dre|Herman[oa]|Abuel[oa]|T[ií][oa]|Prim[oa]|Novi[oa]|Jef[ea])$/.test(who) ? `tu ${who.toLowerCase()}` : who);
const IN: Record<string, string> = { Efectivo: 'en efectivo', Banco: 'en el banco', Ahorros: 'en tus ahorros' };
const OUT: Record<string, string> = { Efectivo: 'en efectivo', Banco: 'del banco', Ahorros: 'de tus ahorros' };
const TO: Record<string, string> = { Efectivo: 'a efectivo', Banco: 'al banco', Ahorros: 'a tus ahorros' };
const into = (account = ''): string => IN[account] ?? `en ${account}`;
const from = (account = ''): string => OUT[account] ?? `de ${account}`;
const move = ({ total, account, to = '' }: Pick<Movement, 'total' | 'account' | 'to'>): string => `${euros(total)} ${account === 'Efectivo' ? 'de efectivo' : from(account)} ${TO[to] ?? `a ${to}`}`;

const monthLines = (money: Money, ctx: Context) => {
  const month = dayOf(ctx.now, ctx.timeZone).slice(0, 7);
  return money.movements.filter((m) => dayOf(m.at, ctx.timeZone).startsWith(month));
};

/** One line, just noted. How things stand with someone is only told once, after the last line about them. */
function story(m: Movement, money: Money, ctx: Context, last: boolean): string {
  const who = named(m.who ?? '');
  const left = m.who ? balanceOf(m.who, money.movements) : 0;
  const thing = m.cards?.length ? few(m.cards) : (m.what ?? '');
  /** How they stand now. It says "en total" when there was something from before. */
  const owes = (fresh = 0) => (left > 0 ? `te debe ${euros(left)}` : left < 0 ? `le debes ${euros(-left)}` : 'no os debéis nada') + (left && left !== fresh ? ' en total' : '');
  switch (m.kind) {
    case 'venta': {
      const face = m.cards?.reduce((sum, { value, count }) => sum + value * count, 0);
      const head = `${thing || 'venta'}${face === m.total ? '' : ` por ${euros(m.total)}`}${who ? ` a ${who}` : ''}`;
      if (m.paid === undefined) return `${head}, ${face === m.total ? `${euros(m.total)} ` : ''}${into(m.account)}.`;
      return `${head}. ${m.paid ? `Te ha dado ${euros(m.paid)} y ${owes(m.total - m.paid)}` : capital(owes(m.total))}.`;
    }
    case 'compra': {
      const head = `${thing || 'compra'} por ${euros(m.total)}`;
      if (m.paid === undefined) return `${head}, ${from(m.account)}.`;
      const then = left < 0 ? `${owes(m.paid - m.total)} a ${who}` : left ? `${who} ${owes()}` : `a ${who} no le debes nada`;
      return `${head}. ${m.paid ? `Has pagado ${euros(m.paid)} y ${then}` : capital(then)}.`;
    }
    case 'cobro':
      if (!last) return `${who} te ha pagado ${euros(m.total)}.`;
      return `${who} te ha pagado ${euros(m.total)}. ${left > 0 ? `Aún te debe ${euros(left)}` : left < 0 ? `Ahora le debes tú ${euros(-left)}` : 'Ya no te debe nada'}.`;
    case 'pago':
      if (!last) return `${euros(m.total)} a ${who}.`;
      return `${euros(m.total)} a ${who}. ${left < 0 ? `Aún le debes ${euros(-left)}` : left > 0 ? `Ahora te debe ${euros(left)}` : 'Ya no le debes nada'}.`;
    case 'me_deben':
      return `${who} te debe ${euros(m.total)}${left === m.total ? '' : ` más; ${owes()}`}.`;
    case 'debo':
      return `le debes ${euros(m.total)}${left === -m.total ? '' : ' más'} a ${who}${left === -m.total ? '' : `; ${owes()}`}.`;
    case 'presto':
      return `le has dejado ${euros(m.total)} a ${who}${left === m.total ? '' : `; ${owes()}`}.`;
    case 'me_prestan':
      return `${who} te ha dejado ${euros(m.total)}${left === -m.total ? '' : `; ${owes()}`}.`;
    case 'gasto': {
      const { spent } = sumUp(monthLines(money, ctx), money);
      return `${euros(m.total)} de ${thing || m.category}.${spent === m.total ? '' : ` Este mes llevas ${euros(spent)}.`}${money.cap && spent > money.cap ? ` Te has pasado del tope de ${euros(money.cap)}.` : ''}`;
    }
    case 'ingreso':
      return `${euros(m.total)}${thing ? ` de ${thing}` : ''}, ${into(m.account)}.`;
    case 'traspaso':
      return `${move(m)}.`;
    case 'ajuste': {
      if (m.who) return `${left > 0 ? `${who} te debe ${euros(left)}` : left < 0 ? `le debes ${euros(-left)} a ${who}` : `con ${who} no hay nada pendiente`}.`;
      if (m.account) return `tienes ${euros(pots(money).find(({ name }) => name === m.account)!.cents)} ${into(m.account)}.`;
      return remaining(money, m.cards);
    }
  }
}

/** "10 € de Spotify el día 1 de cada mes". */
function sayFixed(item: Fixed): string {
  const [amount, who] = [euros(item.total), named(item.who ?? '')];
  const words: Partial<Record<MovementKind, string>> = {
    gasto: `${amount} de ${item.what ?? item.category}`,
    ingreso: `${amount}${item.what ? ` de ${item.what}` : ''} que te entran`,
    me_deben: `${amount} más que te debe ${who}`,
    debo: `${amount} más que le debes a ${who}`,
    presto: `${amount} que le dejas a ${who}`,
    me_prestan: `${amount} que te deja ${who}`,
    cobro: `${amount} que te paga ${who}`,
    pago: `${amount} a ${who}`,
    traspaso: move(item),
  };
  return `${words[item.kind]} ${rhythm(item)}`;
}

/** How far what he saves for is, when this line has put money there. */
function nearer({ kind, account, to }: Movement, money: Money, ctx: Context): string {
  const place = kind === 'traspaso' ? to : kind === 'ingreso' || kind === 'ajuste' ? account : undefined;
  const goal = money.goals.find(({ name }) => name === place);
  const pot = pots(money).find(({ name }) => name === place);
  return goal && goalLeft(goal, pot) !== null ? ` ${capital(goalWords(goal, pot, dayOf(ctx.now, ctx.timeZone)))}.` : '';
}

/** How many cards he has. With `only`, of those kinds. */
function remaining(money: Money, only?: GiftCards[]): string {
  const cards = stock(money).filter((card) => card.counted && (!only || only.some((other) => sameCard(other, card))));
  const there = cards.filter(({ left }) => left > 0);
  const none = cards.filter(({ left }) => left <= 0);
  const lines = [
    there.length ? `${there.length === 1 && there[0]!.left === 1 ? 'te queda' : 'te quedan'} ${few(there.map(({ left, ...card }) => ({ ...card, count: left })))}` : '',
    none.length ? `no te ${only && none.length === 1 ? 'queda ninguna' : 'quedan'} de ${listed(none.map(({ value, brand }) => `${euros(value)}${brand ? ` de ${brand}` : ''}`))}` : '',
  ];
  return `${lines.filter(Boolean).join(', y ')}.`;
}

/** Everything just noted, in the order he said it. */
function report(saved: Movement[], money: Money, ctx: Context, word = 'Apuntado'): string {
  const lines = saved.map((m, i) => `${story(m, money, ctx, !saved.slice(i + 1).some(({ who }) => who && who === m.who))}${nearer(m, money, ctx)}`);
  const sold = saved.filter(({ kind }) => kind === 'venta').flatMap(({ cards }) => cards ?? []);
  const scarce = stock(money).filter((card) => card.counted && card.left <= 1 && sold.some((other) => sameCard(other, card)));
  return `${word}: ${lines.map((line, i) => (i ? capital(line) : line)).join(' ')}${scarce.length ? ` ${capital(remaining(money, scarce.map(({ left: _, counted: __, ...card }) => ({ ...card, count: 0 }))))}` : ''}`;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "¿Quién me compra más?", "¿desde cuándo me debe eso?": the summary is not what he has asked, so the model answers with the details. */
const finer = (said: string): boolean => /\b(?:mas|menos|media|cuando|cual(?:es)?|compara\w*|tiempo|dias?|compran?)\b/.test(fold(said));

function look({ que, quien, cuando, cual }: Args, money: Money, ctx: Context): ToolOutcome {
  if (que === 'margen') {
    const left = allowance(money, dayOf(ctx.now, ctx.timeZone), (at) => dayOf(at, ctx.timeZone));
    const done = left ? allowanceWords(left) : 'Para eso necesito saber lo que te ha entrado este mes o cuánto tienes en la cuenta.';
    return { result: { resumen: done }, done };
  }
  const { now, timeZone } = ctx;
  /** The summary at once, or the details for the model to answer. */
  const answer = (done: string, details: object, cards: Card[]): ToolOutcome => ({ result: { resumen: done, ...details }, cards, ...(finer(ctx.said) ? {} : { done }) });
  const today = dayOf(now, timeZone);
  const day = (iso: string) => sayDay(dayOf(iso, timeZone), today);
  const line = (m: Movement) => `${day(m.at)}: ${tell(m).title}, ${euros(m.total)}${tell(m).note ? ` (${tell(m).note})` : ''}`;
  const who = person(quien, money);
  const all = [...money.movements].sort((a, b) => b.at.localeCompare(a.at));

  if (que === 'historial' || (who && que !== 'deudas')) {
    const span = cuando ? understandSpan(cuando, { now, timeZone, past: true }) : null;
    if (cuando && !span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «esta semana», «noviembre» o «este año».`);
    const lines = all.filter((m) => (!who || m.who === who) && (!span || (new Date(m.at) >= span.from && new Date(m.at) < span.to)) && (!cual || likeness(`${tell(m).title} ${tell(m).note}`, cual) >= 1));
    const shown = lines.slice(0, 30);
    if (!shown.length) return { result: { movimientos: [] }, done: 'No hay nada apuntado de eso.' };
    return {
      result: {
        ...(who ? { saldo: balanceOf(who, money.movements) > 0 ? `le debe ${euros(balanceOf(who, money.movements))}` : balanceOf(who, money.movements) < 0 ? `él debe ${euros(-balanceOf(who, money.movements))}` : 'en paz' } : {}),
        movimientos: shown.map(line),
        ...(lines.length > shown.length ? { hay: lines.length } : {}),
        totales: totals(lines, money),
      },
      cards: [{ kind: 'money', title: who ? `Cuentas con ${who}` : 'Historial', movements: shown }],
    };
  }

  if (que === 'ventas' || que === 'gastos') {
    const period = cuando ?? 'este mes';
    const span = understandSpan(period, { now, timeZone, past: true });
    if (!span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «esta semana», «noviembre» o «este año».`);
    const lines = all.filter((m) => new Date(m.at) >= span.from && new Date(m.at) < span.to);
    const sums = sumUp(lines, money);
    const first = dayOf(span.from, timeZone);
    const month = /^(?:este mes|(?:en )?\p{L}+)$/iu.test(period) && first.endsWith('-01') && dayOf(span.to, timeZone) === addMonths(first, 1);
    const label = month ? `En ${MONTHS[Number(first.slice(5, 7)) - 1]}` : capital(period);
    if (que === 'ventas') {
      const seen = lines.filter(({ kind }) => kind === 'venta');
      const blind = sums.blind ? ` No cuento ${sums.blind === 1 ? 'una venta' : `${sums.blind} ventas`} porque no sé lo que te ${sums.blind === 1 ? 'costó' : 'costaron'}.` : '';
      const done = seen.length
        ? `${label} has vendido ${sums.cards ? `${sums.cards === 1 ? 'una tarjeta' : `${sums.cards} tarjetas`} por ` : ''}${euros(sums.sold)}${seen.length > sums.blind ? ` y has ganado ${euros(sums.earned)}` : ''}.${blind}`
        : `${label} no has apuntado ninguna venta.`;
      const days = new Map<string, number>();
      for (const m of seen) days.set(day(m.at), (days.get(day(m.at)) ?? 0) + m.total);
      const sold = stock({ movements: seen }).map(({ left, ...card }) => few([{ ...card, count: -left }]));
      const details = { ...totals(lines, money), por_persona: amounts(buyers(seen).map(({ who: name, cents }) => [name, cents])), por_tarjeta: sold, por_dia: amounts([...days]) };
      return answer(done, seen.length ? details : {}, seen.length ? [{ kind: 'money', title: `Ventas: ${euros(sums.sold)}`, movements: seen.slice(0, 30) }] : []);
    }
    const asked = fold(`${ctx.said} ${cual ?? ''}`);
    // What he buys to sell is not an expense, but it is what he is asking about.
    if (/\btarjetas?\b/.test(asked) && !/\bcon (?:la |mi )?tarjeta\b/.test(asked)) {
      const bought = lines.filter(({ kind }) => kind === 'compra');
      const cards = stock({ movements: bought }).map(({ left, counted: _, ...card }) => ({ ...card, count: left }));
      const done = bought.length ? `${label} has comprado ${cards.length ? `${few(cards)} ` : ''}por ${euros(sums.bought)}.` : `${label} no has apuntado ninguna compra de tarjetas.`;
      return answer(done, {}, bought.length ? [{ kind: 'money', title: `Compras: ${euros(sums.bought)}`, movements: bought.slice(0, 30) }] : []);
    }
    const about = CATEGORIES.find((name) => name !== 'otros' && new RegExp(`\\b${name}\\b`).test(asked));
    if (about || cual) {
      const some = lines.filter((m) => m.kind === 'gasto' && (about ? m.category === about : likeness(tell(m).title, cual!) >= 1));
      const spent = some.reduce((sum, m) => sum + m.total, 0);
      const done = some.length ? `${label} has gastado ${euros(spent)} en ${about ?? cual}${spent === sums.spent ? '' : `, de ${euros(sums.spent)} en total`}.` : `${label} no has apuntado ningún gasto de ${about ?? cual}.`;
      return answer(done, { veces: some.length }, some.length ? [{ kind: 'money', title: `${capital(about ?? cual!)}: ${euros(spent)}`, movements: some.slice(0, 30) }] : []);
    }
    const seen = lines.filter(({ kind }) => kind === 'gasto');
    const cap = money.cap && first.slice(0, 7) === today.slice(0, 7) ? ` Tu tope son ${euros(money.cap)}.` : '';
    const done = seen.length ? `${label} has gastado ${euros(sums.spent)}${sums.categories.length > 1 ? `: ${listed(sums.categories.slice(0, 4).map(([name, amount]) => `${euros(amount)} en ${name}`))}` : ''}.${cap}` : `${label} no has apuntado ningún gasto.`;
    return answer(done, { ...totals(lines, money), mayores: seen.sort((a, b) => b.total - a.total).slice(0, 5).map((m) => `${tell(m).title}, ${euros(m.total)}, ${day(m.at)}`) }, seen.length ? [{ kind: 'money', title: `Gastos: ${euros(sums.spent)}`, movements: seen.slice(0, 30) }] : []);
  }

  if (que === 'ahorro') {
    // Point 75: month by month, what was left, from his own movements.
    const months = monthlySavings(money.movements);
    if (!months.length) return { result: { ahorro: [] }, done: 'Todavía no tengo movimientos para decir cuánto ahorras cada mes.' };
    const name = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;
    const last = months.at(-1)!;
    const best = [...months].sort((a, b) => b.savedCents - a.savedCents)[0]!;
    const total = months.reduce((sum, row) => sum + row.savedCents, 0);
    const done = `En ${name(last.month)} te ${last.savedCents >= 0 ? `quedaron ${euros(last.savedCents)}` : `faltaron ${euros(-last.savedCents)}`} (entraron ${euros(last.inCents)} y salieron ${euros(last.outCents)}${last.setAsideCents ? `; apartaste ${euros(last.setAsideCents)} a ahorros` : ''}). Tu mejor mes fue ${name(best.month)}, con ${euros(best.savedCents)}. En total, ${total >= 0 ? `has ahorrado ${euros(total)}` : `vas ${euros(-total)} por debajo`} en ${months.length} ${months.length === 1 ? 'mes' : 'meses'} apuntados.`;
    return answer(done, { ahorro_por_mes: months.map((row) => ({ mes: row.month, entraron: euros(row.inCents), salieron: euros(row.outCents), ahorrado: euros(row.savedCents), apartado: euros(row.setAsideCents) })) }, [
      { kind: 'money', title: 'Cuánto ahorras cada mes', lines: [...months].reverse().slice(0, 12).map((row) => ({ name: name(row.month), amount: row.savedCents, note: `entraron ${euros(row.inCents)}, salieron ${euros(row.outCents)}${row.setAsideCents ? `, apartados ${euros(row.setAsideCents)}` : ''}` })) },
    ]);
  }

  if (que === 'tarjetas') {
    const cards = stock(money).filter(({ counted }) => counted);
    const done = cards.length ? capital(remaining(money)) : 'Todavía no sé cuántas tarjetas te quedan. Dime cuántas tienes de cada una y desde ahí las cuento yo.';
    return { result: { resumen: done }, cards: cards.length ? [{ kind: 'money', title: 'Tarjetas que te quedan', lines: cards.map(({ value, brand, left }) => ({ name: `${euros(value)}${brand ? ` de ${brand}` : ''}`, note: String(left) })) }] : [], done };
  }

  if (que === 'fijos') {
    const { fixed } = money;
    const exact = fixed.every(({ every }) => every === 'month');
    const side = (way: number, words: string) => {
      const some = fixed.filter((item) => Math.sign(monthly(item)) === way);
      const total = Math.abs(some.reduce((sum, item) => sum + monthly(item), 0));
      return some.length ? `${words} ${exact ? euros(total) : `unos ${euros(Math.round(total / 100) * 100)}`}: ${listed(some.map((item) => `${euros(item.total)} de ${nameFixed(item)}`))}.` : '';
    };
    const rest = fixed.filter((item) => !monthly(item)).map(sayFixed);
    const done = [side(-1, 'Al mes se te van'), side(1, 'Te entran'), rest.length ? `${capital(listed(rest))}.` : ''].filter(Boolean).join(' ') || 'No tienes nada fijo apuntado. Dime algo como «cada día 1 pago 10 euros de Spotify» y lo voy apuntando yo.';
    return { result: { resumen: done }, cards: fixed.length ? [fixedCard(fixed)] : [], done };
  }

  if (que === 'cuentas') {
    const goals = money.goals.map((goal) => ({ goal, pot: pots(money).find(({ name }) => name === goal.name) }));
    const one = goals.find(({ goal }) => likeness(`${ctx.said} ${cual ?? ''}`, goal.name) >= 1);
    if (one) {
      const done = `${goalLeft(one.goal, one.pot) === null ? `Para ${one.goal.name} ` : `Tienes ${euros(one.pot!.cents)} ${into(one.goal.name)}: `}${goalWords(one.goal, one.pot, today)}.`;
      return { result: { resumen: done }, done };
    }
    const seen = pots(money).filter(({ cents, counted }) => cents || counted);
    const sure = seen.filter(({ counted }) => counted);
    const parts = [
      sure.length ? `Tienes ${listed(sure.map(({ name, cents }) => `${euros(cents)} ${into(name)}`))}.` : '',
      ...seen.filter(({ counted }) => !counted).map(({ name, cents }) => (cents < 0 ? `Has sacado ${euros(-cents)} ${name === 'Efectivo' ? 'en efectivo' : from(name)}.` : `Han entrado ${euros(cents)} ${into(name)}.`)),
      ...goals.filter(({ goal, pot }) => goalLeft(goal, pot)).map(({ goal, pot }) => `Para ${goal.name === 'Ahorros' ? 'tu meta' : goal.name} ${goalWords(goal, pot, today)}.`),
    ];
    const done = parts.filter(Boolean).join(' ') || 'Todavía no hay nada. Dime cuánto tienes en efectivo, en el banco o en ahorros y desde ahí llevo yo la cuenta.';
    return { result: { resumen: done }, cards: seen.length ? [{ kind: 'money', title: 'Dónde está tu dinero', lines: seen.map(({ name, cents, counted }) => ({ name, amount: cents, ...(counted ? {} : { note: 'desde que apuntas' }) })) }] : [], done };
  }

  const open = people(money.movements).filter(({ cents }) => cents !== 0 || who);
  if (who) {
    const one = open.find((item) => item.who === who);
    const done = !one || !one.cents ? `Con ${named(who)} no hay nada pendiente.` : one.cents > 0 ? `${capital(named(who))} te debe ${euros(one.cents)}, desde ${day(one.since)}.` : `Le debes ${euros(-one.cents)} a ${named(who)}, desde ${day(one.since)}.`;
    const lines = all.filter((m) => m.who === who).slice(0, 10);
    return answer(done, { movimientos: lines.map(line) }, lines.length ? [{ kind: 'money', title: `Cuentas con ${who}`, movements: lines }] : []);
  }
  const [mine, theirs] = [open.filter(({ cents }) => cents > 0), open.filter(({ cents }) => cents < 0)];
  const total = (list: typeof open) => euros(Math.abs(list.reduce((sum, { cents }) => sum + cents, 0)));
  const some = (list: typeof open) => (list.length === 1 ? '' : `: ${listed(list.slice(0, 6).map(({ who: name, cents }) => `${named(name)} ${euros(Math.abs(cents))}`))}${list.length > 6 ? ' y más' : ''}`);
  const parts = [
    mine.length === 1 ? `${capital(named(mine[0]!.who))} te debe ${total(mine)}, desde ${day(mine[0]!.since)}.` : mine.length ? `Te deben ${total(mine)}${some(mine)}.` : 'Nadie te debe nada.',
    theirs.length === 1 ? `Tú le debes ${total(theirs)} a ${named(theirs[0]!.who)}.` : theirs.length ? `Tú debes ${total(theirs)}${some(theirs)}.` : 'Tú no debes nada.',
  ];
  const done = open.length ? parts.join(' ') : 'Nadie te debe nada, y tú tampoco debes nada.';
  const both = [...mine, ...theirs].map(({ who: name, cents, since }) => ({ name, amount: Math.abs(cents), note: `${cents > 0 ? 'te debe' : 'le debes'} desde ${day(since)}` }));
  return answer(done, { detalle: both.map(({ name, amount, note }) => `${name}: ${euros(amount)}, ${note}`) }, open.length ? [{ kind: 'money', title: 'Cuentas pendientes', lines: both }] : []);
}

const fixedCard = (items: Fixed[]): Card => ({ kind: 'money', title: 'Se repite', lines: items.map((item) => ({ name: nameFixed(item), amount: item.total, note: rhythm(item) })) });
const amounts = (list: Array<[string, number]>) => Object.fromEntries(list.slice(0, 12).map(([name, cents]) => [name, euros(cents)]));

/** The sums the model may be asked for, so it does none. */
function totals(lines: Movement[], money: Money) {
  const { sold, cards, earned, blind, bought, spent, categories } = sumUp(lines, money);
  const came = lines.filter(({ kind }) => kind === 'cobro').reduce((sum, m) => sum + m.total, 0);
  return {
    ...(sold ? { vendido: euros(sold), tarjetas: cards, ganado: !blind ? euros(earned) : earned ? `${euros(earned)}, sin contar ${blind} de las ventas: falta lo que le costaron` : 'no se sabe: falta lo que le costaron' } : {}),
    ...(bought ? { comprado_para_vender: euros(bought) } : {}),
    ...(spent ? { gastado: euros(spent), por_categoria: amounts(categories) } : {}),
    ...(came ? { cobrado_de_deudas: euros(came) } : {}),
  };
}

// ---------------------------------------------------------------- the tool

async function work(args: Args, ctx: Context): Promise<ToolOutcome & { done: string }> {
  const { docs, tasks, now, timeZone } = ctx;
  const { hacer, lineas = [] } = args;
  const money = readMoney(ctx);
  const today = dayOf(now, timeZone);
  const show = (title: string, movements: Movement[]): Card[] => [{ kind: 'money', title, movements }];

  if (hacer === 'borrar') {
    const repeats = findFixed(args, money, ctx);
    if (repeats) {
      await deleteFixed(ctx, repeats.id);
      const done = `Quitado: ${sayFixed(repeats)}. Lo anterior sigue en el historial.`;
      return { result: { resumen: done, se_puede_deshacer: true }, done };
    }
    const old = find(args, money, ctx);
    await deleteMovements(ctx, [old.id]);
    const done = `Borrado: ${tell(old).title}, ${euros(old.total)}.`;
    return { result: { resumen: done, se_puede_deshacer: true }, cards: [{ kind: 'money', title: 'Borrado', movements: [old], gone: [old.id] }], done };
  }
  if (hacer === 'corregir') {
    if (!lineas[0]) throw new ToolError('Falta qué hay que cambiar.');
    const repeats = findFixed(args, money, ctx);
    if (repeats) {
      const [{ cuando, repite = '', ...said }] = lineas as [Said];
      const { every, from: first, times: _, ...line } = repeats;
      const saved = await saveFixed(ctx, [{ ...mend({ ...line, at: now.toISOString() }, said, money, ctx), every: EVERY[repite] ?? every, from: cuando ? firstDay(cuando, ctx) : first }]);
      const done = `Cambiado: ${sayFixed(saved[0]!)}. Lo anterior sigue como estaba.`;
      return { result: { resumen: done }, cards: [fixedCard(saved)], done };
    }
    const old = find(args, money, ctx);
    const saved = await saveMovements(ctx, [mend(old, lineas[0], money, ctx)]);
    await closeReminders(ctx, saved);
    const done = report(saved, readMoney(ctx), ctx, 'Cambiado');
    return { result: { resumen: done }, cards: show('Cambiado', saved), done };
  }
  if (hacer === 'renombrar') {
    const old = person(args.quien, money);
    if (!old || !args.nombre?.trim()) throw new ToolError('Falta a quién y cómo se llama.');
    if (old !== money.supplier && !money.movements.some(({ who }) => who === old)) throw new ToolError(`No hay cuentas con ${old}.`);
    const name = await renamePerson(ctx, old, args.nombre.slice(0, 60));
    const done = `Hecho: ahora ${named(old)} es ${name}.`;
    return { result: { resumen: done }, done };
  }
  if (hacer === 'tope') {
    const cap = cents(needed(args.tope, 'cuánto es el tope'));
    await setMoney(ctx, { ...money, cap });
    const done = cap ? `Vale: te aviso si pasas de ${euros(cap)} al mes.` : 'Quitado el tope.';
    return { result: { resumen: done }, done };
  }
  if (hacer === 'meta') {
    const total = cents(needed(args.tope, 'cuánto quiere juntar'));
    const name = accountOf(args.nombre?.replace(/^(?:para |el |la |los |las |una? |mis? )+/i, '') || 'ahorros', money, true)!;
    const by = args.cuando && total ? dayOf(moment(args.cuando, ctx).at, timeZone) : undefined;
    const goal = await setGoal(ctx, { name, total, ...(by ? { by } : {}) });
    const pot = pots(readMoney(ctx)).find((item) => item.name === goal.name);
    const done = total ? `Vale: ${goal.name === 'Ahorros' ? '' : `para ${goal.name} `}${goalWords(goal, pot, today)}.` : `Quitada la meta de ${goal.name}.`;
    return { result: { resumen: done }, done };
  }
  if (hacer === 'precios') {
    const said = lineas.flatMap(({ tarjetas = [] }) => tarjetas).filter(({ precio, coste }) => precio !== undefined || coste !== undefined);
    if (!said.length) throw new ToolError('Falta de qué tarjeta y a cuánto la vende o cuánto le cuesta.');
    let prices = money.prices;
    for (const card of said) {
      const kind = kindOf(card);
      const old = prices.find((price) => sameCard(price, kind));
      prices = [...prices.filter((price) => price !== old), { ...old, ...kind, ...(card.precio === undefined ? {} : { price: cents(card.precio) }), ...(card.coste === undefined ? {} : { cost: cents(card.coste) }) }];
    }
    await setMoney(ctx, { ...money, prices });
    const done = `Guardado: ${listed(said.map(({ valor, precio, coste }) => `las de ${euros(cents(valor))} ${[precio === undefined ? '' : `las vendes a ${euros(cents(precio))}`, coste === undefined ? '' : `te cuestan ${euros(cents(coste))}`].filter(Boolean).join(' y ')}`))}.`;
    return { result: { resumen: done }, done };
  }

  if (!lineas.length) throw new ToolError('Falta qué hay que apuntar.');
  // The connection drops, he sends it again: the same words right after are the same sale.
  const before = docs.read('chat', NO_CHAT).turns.findLast(({ role }) => role === 'user');
  if (ctx.said && before && before.text === ctx.said && now.getTime() - Date.parse(before.at) < 3 * MINUTE && money.movements.some(({ at }) => at === before.at))
    return { result: { repetido: 'Lo acaba de decir con las mismas palabras y ya está apuntado.' }, done: 'Eso ya está apuntado. Si es otra igual, dime «otra más».' };
  // Before writing anything: a day that makes no sense must not leave things half done.
  const days = lineas.map(({ paga_el }) => (paga_el ? moment(paga_el, ctx) : null));
  // Each line counts on the ones before: "me ha pagado lo que debía y se lleva otra de 20".
  const lines: Line[] = [];
  const repeated: FixedLine[] = [];
  let so = money;
  for (const said of lineas) {
    const made = build(said, so, ctx).filter((line) => !already(line, so));
    const every = said.repite && EVERY[said.repite];
    if (every) {
      for (const line of made) {
        // Said again, it changes: there are not two Spotify.
        const twin = (line.what || line.who) && money.fixed.find((item) => item.kind === line.kind && fold(item.what ?? '') === fold(line.what ?? '') && fold(item.who ?? '') === fold(line.who ?? ''));
        repeated.push({ ...line, ...(twin ? { id: twin.id } : {}), every, from: twin && !said.cuando ? twin.from : firstDay(said.cuando, ctx) });
      }
      continue;
    }
    lines.push(...made);
    so = { ...so, movements: [...so.movements, ...made.map((line) => ({ ...line, id: newId(), at: line.at! }))] };
  }
  if (!lines.length && !repeated.length) {
    const who = person(lineas[0]!.quien, money);
    const left = who ? balanceOf(who, money.movements) : 0;
    const done = left ? `Ya lo tenías apuntado: ${left > 0 ? `${named(who!)} te debe ${euros(left)}` : `le debes ${euros(-left)} a ${named(who!)}`}. Si es otra deuda igual, dime «${euros(Math.abs(left))} más».` : 'Ya lo tenías así.';
    return { result: { resumen: done }, done };
  }
  const kept = repeated.length ? await saveFixed(ctx, repeated) : [];
  const saved = lines.length ? await saveMovements(ctx, lines) : [];
  await closeReminders(ctx, saved);
  const after = readMoney(ctx);
  const promised: TaskItem[] = [];
  for (const [i, { quien }] of lineas.entries()) {
    const who = person(quien, after) ?? saved[i]?.who;
    const left = who ? balanceOf(who, after.movements) : 0;
    const day = days[i];
    if (day && who && left) promised.push(...(await tasks.add([{ title: reminder(who, left), due: day.at.toISOString(), allDay: day.allDay, notes: euros(Math.abs(left)) }])));
  }
  const { spent } = sumUp(monthLines(after, ctx), after);
  if (after.cap && spent > after.cap && saved.some(({ kind }) => kind === 'gasto'))
    await ctx.notify({ id: `tope-${today.slice(0, 7)}`, title: 'Te has pasado del tope', text: `Llevas ${euros(spent)} este mes; tu tope son ${euros(after.cap)}.`, sensitive: true });
  const fresh = (item: Fixed) => !money.fixed.some(({ id }) => id === item.id);
  const done = [
    saved.length ? report(saved, after, ctx) : '',
    kept.length ? `${saved.length ? 'Y yo sola' : 'Lo apunto yo sola'}: ${listed(kept.map((item) => `${sayFixed(item)}${fresh(item) ? `, desde ${sayDay(item.from, today)}` : ''}`))}.` : '',
    promised.length ? `Te lo recuerdo ${sayWhen(promised[0]!.due!, promised[0]!.allDay, now, timeZone)}.` : '',
  ].filter(Boolean).join(' ');
  return { result: { resumen: done }, cards: [...(saved.length ? show('Apuntado', saved) : []), ...(kept.length ? [fixedCard(kept)] : []), ...(promised.length ? [taskCard('created', promised)] : [])], done };
}

const SPOKEN = /vend|\bventas?\b|compr[oe]|comprad|compran|me (?:ha |han )?compr|deb[eo]|debia|deud|pag(?:o|a|ue|ar)|cobr|prest|dejad|euro|€|tarjet|proveedor|ahorr|efectivo|bizum|cuenta|saldo|gast|ingres|gan(?:o|ado|e)|benefici|finanz|dinero|caja|tique|ticket|recibo|factura|tope|cost(?:o|ado)|fiad|a medias|movimientos|stock|en paz|pavos|\bpasta\b|(?:me|le) (?:ha |han |he )?(?:dado|dio|di)\b|se (?:ha )?llev|de (?:5|10|15|20|25|50|100|cinco|diez|quince|veinte|veinticinco|cincuenta|cien)\b|suscri|puedo gastar|me puedo permitir/;

/** "Borra lo de Javi", "ya no tengo Spotify": something of his accounts is enough. */
function names(ctx: ToolContext): boolean {
  const words = new Set(fold(ctx.said).split(/[^a-z0-9ñ]+/));
  const { movements, fixed, goals } = readMoney(ctx);
  return [...movements.map(({ who }) => who), ...fixed.map(({ what }) => what), ...goals.map(({ name }) => name)].some((name) => name && words.has(fold(name).split(' ')[0]!));
}

export const finanzasTools: HelenTool[] = [
  {
    name: 'finanzas',
    description:
      'Sus cuentas: las tarjetas regalo que vende y compra, quién le debe, a quién debe, préstamos, gastos («me he gastado 47 con 30 en gasolina»), ingresos, lo que se repite cada mes, ahorros, metas y el historial con fechas. También el total de un tique en foto. Lo que hará otro día va en apuntar; lo del súper, en compra. Nunca hagas sumas ni inventes importes.',
    status: 'Con tus cuentas',
    // A photo of a receipt comes without words, or with "apunta esto".
    when: (ctx) => Boolean(ctx.files) || !ctx.said || mentions(ctx, SPOKEN) || names(ctx),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['apuntar', 'ver', 'corregir', 'borrar', 'precios', 'tope', 'meta', 'renombrar'], description: 'corregir arregla lo ya apuntado: «no, eran 15», «no me ha pagado, me lo debe». meta: lo que quiere llegar a ahorrar' },
        lineas: {
          type: 'array',
          maxItems: 12,
          description: 'Al apuntar, todo lo que haya dicho, en orden. Al corregir, una sola con lo que cambia. Al poner precios, las tarjetas',
          items: {
            type: 'object',
            properties: {
              tipo: { type: 'string', enum: [...Object.keys(KINDS), 'perdono', 'saldo', 'tarjeta_usada_regalada_o_perdida'], description: 'saldo: lo que hay ahora en una cuenta o las tarjetas que le quedan. «Estamos en paz» es me_pagan_deuda o pago_deuda' },
              quien: { type: 'string', description: 'Solo el nombre; «proveedor» si es quien le vende las tarjetas' },
              tarjetas: {
                type: 'array',
                maxItems: 12,
                items: {
                  type: 'object',
                  properties: { valor: { type: 'number' }, cuantas: { type: 'integer', minimum: 0, maximum: 999 }, marca: { type: 'string' }, precio: { type: 'number', description: 'A cuánto vende cada una, solo si lo dice' }, coste: { type: 'number', description: 'Cuánto le cuesta cada una, solo si lo dice' } },
                  required: ['valor'],
                },
              },
              importe: { type: ['number', 'string'], description: 'Euros en total, solo si lo dice: «12 con 50» es 12.5. En una deuda que se paga entera, déjalo fuera' },
              pagado: { type: 'number', minimum: 0, description: 'En venta o compra, lo que ya se ha pagado: 0 si queda todo a deber' },
              a_deber: { type: 'number', minimum: 0, description: 'En venta o compra, lo que queda por pagar («y me debe 10»). No hace falta otra línea para esa deuda' },
              cuenta: { type: 'string', description: 'De dónde sale o dónde entra, si lo dice: efectivo, banco (también Bizum), ahorros…' },
              destino: { type: 'string', description: 'En un traspaso, la otra cuenta' },
              entre: { type: 'array', maxItems: 12, items: { type: 'string' }, description: 'Gasto que ha pagado él y va a medias: con quién' },
              concepto: { type: 'string', maxLength: 120 },
              categoria: { type: 'string', enum: CATEGORIES },
              cuando: { type: 'string', description: 'Sus palabras, si no es de ahora' },
              repite: { type: 'string', enum: Object.keys(EVERY), description: 'Solo si es fijo (Spotify, alquiler, paga): lo apuntas tú sola cada vez. El día va en cuando' },
              paga_el: { type: 'string', description: 'Sus palabras: cuándo ha quedado en pagarse' },
              en_total: { type: 'boolean', description: 'En me_deben o debo: es todo lo que se debe, no algo más' },
            },
          },
        },
        que: { type: 'string', enum: ['deudas', 'ventas', 'gastos', 'tarjetas', 'cuentas', 'fijos', 'historial', 'margen', 'ahorro'], description: 'Al ver. ahorro: cuánto ahorró cada mes. margen: cuánto puede gastar al día. ventas: también lo que ha ganado. cuentas: lo que hay en cada una y cuánto falta para una meta. fijos: lo que se repite; también al borrarlo o corregirlo' },
        quien: { type: 'string', description: 'Al ver, borrar, corregir o renombrar: de quién' },
        cuando: { type: 'string', description: 'Al ver: «este mes», «noviembre», «este año». En una meta, para cuándo: «el verano», «Navidad»' },
        cual: { type: 'string', description: 'Al corregir o borrar: palabras de ese movimiento. Sin él, el último. Al ver gastos: solo de eso, «cafés»' },
        nombre: { type: 'string', description: 'Al renombrar, el nombre bueno. En una meta, para qué es: «viaje»' },
        tope: { type: 'number', minimum: 0, description: 'Lo que no quiere pasar al mes. En una meta, lo que quiere juntar. 0 lo quita' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      // The Echo is in a room with more people: it does not say his accounts unless he has said it can.
      const quiet = ctx.channel === 'alexa' && !readMoney(ctx).aloud;
      try {
        const outcome = args.hacer === 'ver' ? look(args, readMoney(ctx), ctx) : await work(args, ctx);
        if (!quiet || (outcome.result && typeof outcome.result === 'object' && 'repetido' in outcome.result)) return outcome;
        if (args.hacer !== 'ver') return { result: { hecho: true }, done: 'Apuntado en tus cuentas.' };
        const text = outcome.done ?? (outcome.result as { movimientos: string[] }).movimientos.slice(0, 10).join('\n');
        const sent = await ctx.notify({ id: `cuentas-${newId()}`, title: 'Tus cuentas', text, sensitive: true, loud: true });
        return { result: { hecho: true }, done: sent ? 'Te lo he mandado al móvil: por el altavoz no digo tus cuentas.' : 'Por el altavoz no digo tus cuentas. Las tienes en Helen, en Finanzas.' };
      } catch (error) {
        if (quiet && error instanceof ToolError) throw new ToolError('Falta algún dato. Dile que te lo cuente desde el móvil: por el altavoz no se dicen nombres ni cantidades.');
        throw error;
      }
    },
  },
];

// ---------------------------------------------------------------- the good morning

/** What has been noted by itself today; the first day of the month, how the last one went; on Mondays, what has been owed for too long. '' when there is nothing to say. */
export function moneyMorning(ctx: Context): string {
  const { now, timeZone } = ctx;
  const money = readMoney(ctx);
  const today = dayOf(now, timeZone);
  const parts: string[] = [];
  const mine = money.movements.filter(({ id }) => money.fixed.some((item) => id === `${item.id}-${today}`));
  if (mine.length) parts.push(`Hoy he apuntado ${listed(mine.map((m) => `${tell(m).title}, ${euros(m.total)}`))}.`);
  if (today.endsWith('-01')) {
    const from = startOfDay(addMonths(today, -1), timeZone).toISOString();
    const to = startOfDay(today, timeZone).toISOString();
    const { sold, earned, spent } = sumUp(money.movements.filter(({ at }) => at >= from && at < to), money);
    const said = [sold ? `vendiste ${euros(sold)}` : '', earned ? `ganaste ${euros(earned)}` : '', spent ? `gastaste ${euros(spent)}` : ''].filter(Boolean);
    if (said.length) parts.push(`En ${MONTHS[Number(addMonths(today, -1).slice(5, 7)) - 1]} ${listed(said)}.`);
  }
  if (new Date(`${today}T12:00:00Z`).getUTCDay() === 1) {
    const old = people(money.movements).filter(({ cents, since }) => cents > 0 && now.getTime() - Date.parse(since) > 14 * DAY);
    if (old.length) parts.push(`${listed(old.slice(0, 3).map(({ who, cents }) => `${who} te debe ${euros(cents)}`))} desde hace más de dos semanas.`);
  }
  return parts.join(' ');
}
