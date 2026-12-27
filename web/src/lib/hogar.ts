/**
 * Phases 7 (rest) and 8 (home, shopping, pantry): the pure sums.
 * Own documents index (27), news profile and radio queue (29), the shopping
 * specialist (18/20), pantry and expiry (21/61), barcodes (23), the route the
 * list learns (62), family guests (73), kitchen mode (74) and monthly savings
 * (75). Deterministic, no model, no network: the server and the screens share it.
 *
 * Written from scratch for Helen. Ideas were taken from the plan only: no code
 * from Grocy (MIT), KitchenOwl or Mealie (AGPL) was copied or translated, and
 * Home Assistant is connected to, never copied. Rules over all of it: nothing
 * is paid by herself, a change that touches the diet is validated by the
 * nutritionist (la nutricionista) as a proposal, watched allergens block, and everything
 * can be switched off without deleting what she knows.
 */
import type { Movement } from './contract.ts';

/** Lowercase without accents, for matching words however they were typed. */
export const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const STOP = new Set(
  'de la el los las un una unos unas que si te me se lo le es en a y o por para con sin del al tu su mi ya no mas esto eso cuando donde quien cual como cuanto hay son esta este estos estas tiene tienen'.split(' '),
);
export const wordsOf = (text: string): string[] => [...new Set(plain(text).split(' ').filter((word) => word.length > 2 && !STOP.has(word)))];

const DAY_MS = 86_400_000;
export const addDaysTo = (day: string, days: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
export const daysBetweenDays = (from: string, to: string): number => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);

// ---------------------------------------------------------------- own documents (27)

/** One of his documents, indexed so she can answer across several at once, with sources. */
export interface IndexedDoc {
  id: string;
  name: string;
  /** Where it came from: «Drive», «adjunto», «pegado». */
  source: string;
  url?: string;
  at: string;
  /** The text in pieces, each one citable on its own. Capped when indexed. */
  chunks: string[];
}

export const MAX_CHUNKS = 60;
export const MAX_CHUNK = 900;

/** Splits a document into citable pieces at paragraph and sentence ends, never mid-word. */
export function chunkText(text: string, max = MAX_CHUNK): string[] {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
  if (!clean) return [];
  const pieces: string[] = [];
  let current = '';
  const push = () => {
    if (current.trim()) pieces.push(current.trim().slice(0, max));
    current = '';
  };
  for (const paragraph of clean.split(/\n{2,}/)) {
    for (const sentence of paragraph.split(/(?<=[.!?…])\s+|\n/)) {
      const piece = sentence.trim();
      if (!piece) continue;
      if (current && current.length + piece.length + 1 > max) push();
      if (piece.length > max) {
        push();
        for (let at = 0; at < piece.length; at += max) pieces.push(piece.slice(at, at + max));
      } else current = current ? `${current} ${piece}` : piece;
    }
    if (current.length > max * 0.6) push();
  }
  push();
  return pieces.slice(0, MAX_CHUNKS);
}

export interface DocHit {
  docId: string;
  name: string;
  source: string;
  url?: string;
  /** Which piece, from 1, so the answer can cite ««Contrato», parte 3». */
  part: number;
  excerpt: string;
  score: number;
}

/**
 * Searches every indexed document at once. A piece scores for each question word
 * it holds (rare words count more) and for holding them together; the name of
 * the document counts too. No hit, no answer: she says so instead of inventing.
 */
export function searchIndex(docs: IndexedDoc[], question: string, cap = 6): DocHit[] {
  const wanted = wordsOf(question);
  if (!wanted.length || !docs.length) return [];
  const total = docs.reduce((sum, doc) => sum + doc.chunks.length, 0) || 1;
  const frequency = new Map(wanted.map((word) => [word, docs.reduce((sum, doc) => sum + doc.chunks.filter((chunk) => plain(chunk).includes(word)).length, 0)]));
  const hits: DocHit[] = [];
  for (const doc of docs) {
    const nameWords = new Set(wordsOf(doc.name));
    doc.chunks.forEach((chunk, index) => {
      const text = plain(chunk);
      let score = 0;
      let held = 0;
      for (const word of wanted) {
        const times = text.split(word).length - 1;
        if (times) {
          held += 1;
          score += (1 + Math.log(total / (1 + (frequency.get(word) ?? 0)))) * Math.min(times, 3);
        }
        if (nameWords.has(word)) score += 0.8;
      }
      if (held) hits.push({ docId: doc.id, name: doc.name, source: doc.source, ...(doc.url ? { url: doc.url } : {}), part: index + 1, excerpt: chunk.slice(0, 600), score: Math.round((score + held * held * 0.5) * 100) / 100 });
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, cap);
}

// ---------------------------------------------------------------- news to measure and radio (29)

export interface NewsTopic {
  topic: string;
  /** 1 follows it, 2 cares a lot, -1 never. */
  weight: number;
  at: string;
}
export interface NewsItem {
  id: string;
  headline: string;
  summary: string;
  topic?: string;
  source?: string;
  url?: string;
  at: string;
  heard?: true;
}

/** How much a piece is for him: his topics first, fresh before old, never what he muted. */
export function newsScore(item: NewsItem, profile: NewsTopic[], now: Date): number {
  const text = plain(`${item.topic ?? ''} ${item.headline} ${item.summary}`);
  let score = 0;
  for (const { topic, weight } of profile) if (wordsOf(topic).some((word) => text.includes(word))) score += weight * 10;
  const ageHours = Math.max(0, (now.getTime() - Date.parse(item.at)) / 3_600_000);
  return score - Math.min(ageHours, 72) / 12;
}

/** The radio queue: his order, muted topics out, what he already heard last. */
export function radioQueue(items: NewsItem[], profile: NewsTopic[], now: Date): NewsItem[] {
  const muted = profile.filter(({ weight }) => weight < 0);
  return items
    .filter((item) => newsScore(item, muted, now) >= 0 || !muted.some(({ topic }) => wordsOf(topic).some((word) => plain(`${item.topic ?? ''} ${item.headline}`).includes(word))))
    .sort((a, b) => Number(Boolean(a.heard)) - Number(Boolean(b.heard)) || newsScore(b, profile, now) - newsScore(a, profile, now));
}

/** What the voice reads, piece after piece without stopping: headline, summary, where it comes from. */
export function radioScript(items: NewsItem[]): string[] {
  if (!items.length) return ['No tengo noticias nuevas para ti. Dime de qué temas quieres que te cuente y te las busco.'];
  return [
    `Tus noticias: ${items.length} ${items.length === 1 ? 'cosa' : 'cosas'}, en tu orden.`,
    ...items.flatMap((item, index) => [
      `${index + 1}. ${item.headline.replace(/[.!?…]+$/, '')}.`,
      item.summary.trim(),
      ...(item.source ? [`Lo cuenta ${item.source}.`] : []),
    ]),
    'Y eso es todo por ahora. Dime «sigue» y te busco más, o «para» y lo dejo.',
  ].filter(Boolean);
}

// ---------------------------------------------------------------- pantry and expiry (21, 61)

export type PantryState = 'cerrado' | 'abierto' | 'congelado';
export interface PantryItem {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  /** How much there is, in `unit`. */
  qty: number;
  unit: string;
  /** At or below this, she warns and it goes to the shopping list if he wants. */
  min?: number;
  /** «2027-01-31», as printed, before opening or freezing changes it. */
  expires?: string;
  state: PantryState;
  openedAt?: string;
  frozenAt?: string;
  /** Days it keeps once opened / frozen, when he or the label says. Defaults below. */
  openDays?: number;
  frozenDays?: number;
  place?: string;
  at: string;
  /** The last tablet tap: «gastado» or «repuesto», with when. */
  lastTap?: { what: 'gastado' | 'repuesto'; at: string };
}

export const OPEN_DAYS = 4;
export const FROZEN_DAYS = 90;

/**
 * When it really runs out (61): opening starts its short clock, freezing gives
 * it the long one, and whichever ends first wins. Without any date, none.
 */
export function effectiveExpiry(item: PantryItem): string | undefined {
  const dates: string[] = [];
  if (item.state === 'abierto' && item.openedAt) dates.push(addDaysTo(item.openedAt.slice(0, 10), item.openDays ?? OPEN_DAYS));
  else if (item.state === 'congelado' && item.frozenAt) dates.push(addDaysTo(item.frozenAt.slice(0, 10), item.frozenDays ?? FROZEN_DAYS));
  else if (item.expires) dates.push(item.expires);
  // Opened and then frozen keeps the earlier of the two clocks.
  if (item.state === 'congelado' && item.openedAt) dates.push(addDaysTo(item.openedAt.slice(0, 10), item.openDays ?? OPEN_DAYS));
  return dates.sort()[0];
}

export const daysLeft = (item: PantryItem, today: string): number | undefined => {
  const expiry = effectiveExpiry(item);
  return expiry ? daysBetweenDays(today, expiry) : undefined;
};

/** Little left: at or below his minimum, or the last one. */
export const runningLow = (item: PantryItem): boolean => item.qty <= (item.min ?? 1);

export interface PantryAlert {
  id: string;
  name: string;
  why: string;
  days?: number;
}

/** What deserves a warning today: runs out soon (or already), or little is left. Once per state, by id. */
export function pantryAlerts(items: PantryItem[], today: string, soonDays = 3): PantryAlert[] {
  return items.flatMap((item) => {
    const left = daysLeft(item, today);
    const out: PantryAlert[] = [];
    if (left !== undefined && left < 0) out.push({ id: `caducado-${item.id}-${effectiveExpiry(item)}`, name: item.name, why: `caducó hace ${-left} ${-left === 1 ? 'día' : 'días'}${item.state === 'abierto' ? ' (abierto)' : item.state === 'congelado' ? ' (congelado)' : ''}`, days: left });
    else if (left !== undefined && left <= soonDays) out.push({ id: `caduca-${item.id}-${effectiveExpiry(item)}`, name: item.name, why: left === 0 ? 'caduca hoy' : `caduca en ${left} ${left === 1 ? 'día' : 'días'}${item.state === 'abierto' ? ' desde que lo abriste' : ''}`, days: left });
    if (runningLow(item)) out.push({ id: `poco-${item.id}-${item.qty}`, name: item.name, why: item.qty <= 0 ? 'se ha gastado' : `queda poco: ${item.qty} ${item.unit}` });
    return out;
  });
}

// ---------------------------------------------------------------- the shopping specialist (18/20)

export interface BrandLike {
  /** What it is: «kétchup». */
  what: string;
  brand: string;
  /** He said it was good («el kétchup de X, ese sí»); a dislike is kept too. */
  liked: boolean;
  at: string;
}

export interface PricePoint {
  id: string;
  what: string;
  brand?: string;
  shop?: string;
  /** Cents for the pack. */
  cents: number;
  amount?: number;
  unit?: string;
  at: string;
  /** Where the price came from: he said it, a ticket photo, an offer she compared. */
  from: 'dicho' | 'ticket' | 'oferta';
}

export interface Offer {
  what: string;
  brand?: string;
  shop?: string;
  cents: number;
  amount: number;
  /** g, kg, ml, l, ud… */
  unit: string;
}

/** Cents per kilo, per litre or per unit, so packs of different sizes compare honestly. */
export function unitPriceCents(cents: number, amount: number, unit: string): { cents: number; per: string } | null {
  if (!(cents >= 0) || !(amount > 0)) return null;
  const clean = plain(unit);
  if (['g', 'gr', 'gramo', 'gramos'].includes(clean)) return { cents: Math.round((cents / amount) * 1000), per: 'kg' };
  if (['kg', 'kilo', 'kilos'].includes(clean)) return { cents: Math.round(cents / amount), per: 'kg' };
  if (['ml', 'mililitro', 'mililitros'].includes(clean)) return { cents: Math.round((cents / amount) * 1000), per: 'l' };
  if (['l', 'litro', 'litros', 'cl'].includes(clean)) return { cents: Math.round(cents / (clean === 'cl' ? amount / 100 : amount)), per: 'l' };
  return { cents: Math.round(cents / amount), per: 'ud' };
}

export interface RankedOffer extends Offer {
  unitCents: number;
  per: string;
  liked?: true;
  disliked?: true;
  /** A watched allergen in it: it is never the proposal. */
  blocked?: string;
  why: string;
}

/**
 * Compares offers spending as little as possible (18/20): cheapest per kilo or
 * litre wins, a brand he liked wins only when it costs at most a tenth more
 * (and she says the difference), a brand he disliked or a watched allergen
 * never wins. The rest stays ranked so he can see what he is giving up.
 */
export function compareOffers(offers: Offer[], likes: BrandLike[], blockedWords: string[] = []): RankedOffer[] {
  const ranked = offers.flatMap((offer): RankedOffer[] => {
    const unit = unitPriceCents(offer.cents, offer.amount, offer.unit);
    if (!unit) return [];
    const like = likes.find((one) => plain(one.what) === plain(offer.what) && offer.brand && plain(one.brand) === plain(offer.brand));
    const blocked = blockedWords.find((word) => plain(`${offer.what} ${offer.brand ?? ''}`).includes(plain(word)));
    return [{ ...offer, unitCents: unit.cents, per: unit.per, ...(like?.liked ? { liked: true as const } : like ? { disliked: true as const } : {}), ...(blocked ? { blocked } : {}), why: '' }];
  });
  const usable = ranked.filter((offer) => !offer.blocked && !offer.disliked).sort((a, b) => a.unitCents - b.unitCents);
  const cheapest = usable[0];
  const likedNear = cheapest && usable.find((offer) => offer.liked && offer.unitCents <= cheapest.unitCents * 1.1);
  const winner = likedNear ?? cheapest;
  for (const offer of ranked) {
    offer.why = offer.blocked
      ? `fuera: lleva ${offer.blocked}, de los que vigilas`
      : offer.disliked
        ? 'fuera: esa marca no te gustó'
        : offer === winner
          ? offer.liked && cheapest && offer !== cheapest
            ? `la marca que te gustó, por un poco más (${offer.unitCents} frente a ${cheapest.unitCents} céntimos/${offer.per})`
            : `la más barata por ${offer.per}`
          : cheapest
            ? `${offer.unitCents - cheapest.unitCents} céntimos/${offer.per} más que la más barata`
            : '';
  }
  return ranked.sort((a, b) => Number(a !== winner) - Number(b !== winner) || Number(Boolean(a.blocked || a.disliked)) - Number(Boolean(b.blocked || b.disliked)) || a.unitCents - b.unitCents);
}

/** How much to buy for so many people, minus what the pantry already has, in whole packs. */
export function howMuch(perPerson: number, people: number, have: number, pack = 1): { need: number; buy: number; packs: number } {
  const need = Math.max(0, Math.ceil(perPerson * Math.max(1, people) * 100) / 100);
  const buy = Math.max(0, Math.ceil((need - Math.max(0, have)) * 100) / 100);
  return { need, buy, packs: buy > 0 && pack > 0 ? Math.ceil(buy / pack) : 0 };
}

export interface PriceStats {
  count: number;
  last?: PricePoint;
  cheapest?: PricePoint;
  dearest?: PricePoint;
  averageCents?: number;
  /** Last against the average, in percent: negative is cheaper than usual. */
  trendPercent?: number;
}

export function priceStats(points: PricePoint[], what?: string): PriceStats {
  const mine = points.filter((point) => !what || plain(point.what) === plain(what)).sort((a, b) => a.at.localeCompare(b.at));
  if (!mine.length) return { count: 0 };
  const average = Math.round(mine.reduce((sum, point) => sum + point.cents, 0) / mine.length);
  const last = mine.at(-1)!;
  return {
    count: mine.length,
    last,
    cheapest: [...mine].sort((a, b) => a.cents - b.cents)[0],
    dearest: [...mine].sort((a, b) => b.cents - a.cents)[0],
    averageCents: average,
    ...(mine.length > 1 && average > 0 ? { trendPercent: Math.round(((last.cents - average) / average) * 100) } : {}),
  };
}

export interface TicketLine {
  what: string;
  /** Of one, also when he bought several. */
  cents: number;
  /** Everything in one of them: six bottles of a litre are 6 l. */
  amount?: number;
  unit?: string;
}

/**
 * The lines of a ticket, from the text the model read in the photo (18/20): «LECHE ENTERA 1L 0,95», «AGUA 6X1,5L 2,10»,
 * «2 x HUEVOS 12UD 1,20 2,40», where the last price is the one of the line. Totals, taxes and the shop's own lines are
 * not products. Nothing here guesses a price that is not written.
 */
export function parseTicket(text: string): TicketLine[] {
  const skip = /^(total|subtotal|iva|base|cuota|cambio|efectivo|tarjeta|visa|mastercard|bizum|gracias|ticket|factura|fecha|hora|caja|articulos|unidades|descuento total)/;
  const PRICE = /\s(\d{1,4})[.,](\d{2})\s*(?:€|eur)?\s*$/i;
  const SIZE = /(?:(\d{1,3})\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|gr?|ml|cl|l|uds?|unidades)\b/i;
  const read = text.split('\n').flatMap((raw) => {
    const line = raw.replace(/\s+/g, ' ').trim();
    const price = PRICE.exec(line);
    return !price || skip.test(plain(line)) ? [] : [{ name: line.slice(0, price.index).trim(), cents: Number(price[1]) * 100 + Number(price[2]) }];
  });
  // In some shops every line begins with how many: «2 LECHE ENTERA». In the others that number is of the name: «7 CEREALES».
  const counted = read.length > 0 && read.filter(({ name }) => /^\d{1,2} \D/.test(name)).length > read.length / 2;
  const lines: TicketLine[] = [];
  for (const { name: said, cents: whole } of read) {
    if (!whole || whole > 100_000) continue;
    let name = said;
    const each = PRICE.exec(name);
    if (each) name = name.slice(0, each.index).trim();
    const times = /^(\d{1,2})\s*[x×]\s*(?=\D)/i.exec(name) ?? (counted || each ? /^(\d{1,2}) (?=\S)/.exec(name) : null);
    if (times) name = name.slice(times[0].length).trim();
    const size = SIZE.exec(name);
    const amount = size ? Number(size[1] ?? 1) * Number(size[2]!.replace(',', '.')) : 0;
    name = name.replace(SIZE, '').replace(/[-–—:]+$/, '').replace(/\s+/g, ' ').trim();
    if (name.length < 2 || !/[a-záéíóúñ]/i.test(name)) continue;
    lines.push({ what: name.charAt(0).toUpperCase() + name.slice(1).toLowerCase(), cents: Math.round(whole / Math.max(1, Number(times?.[1] ?? 1))), ...(amount ? { amount: Math.round(amount * 1000) / 1000, unit: plain(size![3]!).replace(/^uds?$/, 'ud') } : {}) });
  }
  return lines.slice(0, 60);
}

// ---------------------------------------------------------------- barcodes (23)

export interface Product {
  barcode: string;
  name: string;
  brand?: string;
  amount?: number;
  unit?: string;
  allergens?: string[];
  at: string;
}

/** EAN-8, EAN-13 and UPC-A, with their check digit: a misread code is said, not stored. */
export function validBarcode(code: string): boolean {
  const digits = code.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits) || ![8, 12, 13].includes(digits.length)) return false;
  const body = digits.slice(0, -1).split('').map(Number);
  const check = Number(digits.at(-1));
  // From the right, the first one counts three times, the next one once, and so on.
  const sum = body.reduce((total, digit, index) => total + digit * ((body.length - index) % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
export const cleanBarcode = (code: string): string => code.replace(/[\s-]/g, '');

// ---------------------------------------------------------------- the route through the shop (62)

export interface RouteLearn {
  shop: string;
  /** Average place of each thing in the order he ticks it off there. */
  places: Record<string, number>;
  trips: number;
  at: string;
}

/** One more trip ticked off in this order: the places move a little towards it. */
export function learnRoute(route: RouteLearn | undefined, shop: string, tickedInOrder: string[], at: string): RouteLearn {
  const places = { ...(route?.places ?? {}) };
  const trips = (route?.trips ?? 0) + 1;
  tickedInOrder.forEach((name, index) => {
    const key = plain(name);
    places[key] = places[key] === undefined ? index : Math.round(((places[key]! * (trips - 1) + index) / trips) * 100) / 100;
  });
  return { shop, places, trips, at };
}

/** The list in the order he walks that shop; what she has not learnt yet keeps its place at the end. */
export function orderByRoute<T extends { title: string }>(items: T[], route: RouteLearn | undefined): T[] {
  if (!route) return items;
  return items
    .map((item, index) => ({ item, index, place: route.places[plain(item.title)] ?? 1000 + index }))
    .sort((a, b) => a.place - b.place || a.index - b.index)
    .map(({ item }) => item);
}

// ---------------------------------------------------------------- family guests (73)

export type GuestRole = 'familia';
export type GuestAction = 'ver_menu' | 'ver_compra' | 'apuntar_compra' | 'ver_despensa' | 'ver_correo' | 'ver_dinero' | 'ver_salud' | 'hablar' | 'ajustes';
export interface Guest {
  id: string;
  name: string;
  role: GuestRole;
  /** Only the hash of their code is kept; the code itself is shown once, to him. */
  codeHash: string;
  at: string;
  revokedAt?: string;
  lastAt?: string;
}

/** Family sees the menu and adds to the shopping list. Nothing else, ever. */
export const GUEST_CAN: readonly GuestAction[] = ['ver_menu', 'ver_compra', 'apuntar_compra'];
export const guestCan = (guest: Pick<Guest, 'role' | 'revokedAt'> | undefined, action: GuestAction): boolean =>
  Boolean(guest && !guest.revokedAt && guest.role === 'familia' && GUEST_CAN.includes(action));

// ---------------------------------------------------------------- kitchen mode (74)

export interface KitchenStep {
  text: string;
  /** Minutes of waiting in this step, when the recipe says («deja 10 minutos»). */
  timerMinutes?: number;
}

/** «1 hora y media», «10-12 minutos», «tres cuartos de hora»: the first wait there, in minutes. Of a range, the short one: he looks at it before it burns. */
function waitIn(step: string): number | undefined {
  const words = step
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bmedia hora\b/g, '30 minutos')
    .replace(/\btres cuartos de hora\b/g, '45 minutos')
    .replace(/\bcuarto de hora\b/g, '15 minutos')
    .replace(/\bpar de (?=horas|minutos)/g, '2 ')
    .replace(/\bun[ao]? (?=\d|hora\b|minuto\b)/g, (_, at: number, all: string) => (/^una? \d/.test(all.slice(at)) ? '' : '1 '));
  const found = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|a|o)\s*\d+(?:[.,]\d+)?)?\s*(h(?:oras?)?|m(?:in(?:utos?)?)?)(?![a-z])(?:\s*y?\s*(media|cuarto|[0-5]?\d(?=\s*m(?:in(?:utos?)?)?\b)|[0-5]\d(?!\d|\s*(?:grados|[º°%]|k?g|gr|m?l)\b)))?/.exec(words.replace(/(?<!\d\s*)\bhora y (?=media|cuarto)/g, '1 hora y '));
  if (!found) return undefined;
  const hours = found[2]!.startsWith('h');
  const more = !hours ? 0 : found[3] === 'media' ? 30 : found[3] === 'cuarto' ? 15 : Number(found[3] ?? 0);
  return Number(found[1]!.replace(',', '.')) * (hours ? 60 : 1) + more;
}

/** A recipe in big steps, with the waits found so a timer can be started hands-free. */
export function kitchenSteps(instructions: string): KitchenStep[] {
  const raw = instructions
    .split(/\n+|(?<=[.!])\s+(?=[A-ZÁÉÍÓÚÑ])/)
    .map((step) => step.replace(/^\s*(?:paso\s*)?\d+[.)]\s*/i, '').trim())
    .filter((step) => step.length > 2);
  const steps = raw.length ? raw : [instructions.trim()].filter(Boolean);
  return steps.slice(0, 30).map((text) => {
    const minutes = waitIn(text);
    return { text, ...(minutes && minutes >= 1 && minutes <= 1440 ? { timerMinutes: Math.round(minutes) } : {}) };
  });
}

/** Ingredients scaled to the people at the table. */
export function scaleIngredients(
  ingredients: Array<{ name: string; amount: number; unit: string }>,
  fromServings: number,
  toServings: number,
): Array<{ name: string; amount: number; unit: string }> {
  const factor = fromServings > 0 && toServings > 0 ? toServings / fromServings : 1;
  return ingredients.map((ingredient) => ({ ...ingredient, amount: Math.round(ingredient.amount * factor * 10) / 10 }));
}

/** What hands-free voice can ask for in the kitchen, understood without a model. */
export type KitchenSay = 'siguiente' | 'atras' | 'repite' | 'temporizador' | 'parar' | null;
export function kitchenSay(said: string): KitchenSay {
  const text = plain(said);
  if (/\b(para|parar|salir|termina|acaba)\b/.test(text)) return 'parar';
  if (/\b(siguiente|continua|sigue|vale|hecho|listo|ya esta)\b/.test(text)) return 'siguiente';
  if (/\b(atras|anterior|vuelve|retrocede)\b/.test(text)) return 'atras';
  if (/\b(repite|otra vez|que has dicho|como era)\b/.test(text)) return 'repite';
  if (/\b(temporizador|avisame|cuenta atras|cronometro)\b/.test(text)) return 'temporizador';
  return null;
}

// ---------------------------------------------------------------- how much was saved (75)

export interface SavingsMonth {
  /** «2026-12». */
  month: string;
  inCents: number;
  outCents: number;
  /** What was left: in minus out. Negative is a month he spent more than came in. */
  savedCents: number;
  /** Moved to the savings pot that month, apart from the balance above. */
  setAsideCents: number;
}

/**
 * Month by month, from his own movements: what came in (income, sales and debts
 * paid to him, what was actually handed over) minus what went out (expenses,
 * purchases for selling, debts he paid). Transfers between his own accounts are
 * not saving twice: the ones to «Ahorros» are shown apart. Adjustments and
 * debts without money changing hands do not count.
 */
export function monthlySavings(movements: Movement[]): SavingsMonth[] {
  const months = new Map<string, SavingsMonth>();
  const of = (month: string): SavingsMonth => {
    let found = months.get(month);
    if (!found) months.set(month, (found = { month, inCents: 0, outCents: 0, savedCents: 0, setAsideCents: 0 }));
    return found;
  };
  for (const movement of movements) {
    const month = movement.at.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const paid = movement.paid ?? movement.total;
    const row = of(month);
    switch (movement.kind) {
      case 'ingreso':
      case 'cobro':
        row.inCents += movement.total;
        break;
      case 'venta':
        row.inCents += paid;
        break;
      case 'gasto':
      case 'pago':
        row.outCents += movement.total;
        break;
      case 'compra':
        row.outCents += paid;
        break;
      case 'traspaso':
        if (/ahorro|hucha/i.test(movement.to ?? '')) row.setAsideCents += movement.total;
        break;
      default:
        break;
    }
  }
  return [...months.values()]
    .map((row) => ({ ...row, savedCents: row.inCents - row.outCents }))
    .filter((row) => row.inCents || row.outCents || row.setAsideCents)
    .sort((a, b) => a.month.localeCompare(b.month));
}

// ---------------------------------------------------------------- mail, classified with its why (28)

export type MailKind = 'urge' | 'contestar' | 'hacer' | 'esperando' | 'referencia' | 'ruido';
export interface MailVerdict {
  kind: MailKind;
  why: string;
  /** What she suggests doing with it, for him to say yes or no. Never done alone. */
  suggest: string;
  /** A draft reply is worth preparing (he retouches and sends it). */
  draft?: true;
}

const MAIL_URGENT = /\b(urgente|hoy|manana|plazo|fecha limite|ultimo dia|vence|caduca|cuanto antes|ultimo aviso|deadline|today|tomorrow)\b/;
const MAIL_ASKS = /\?|\b(puedes|podrias|confirma|me dices|dime|contesta|responde|quedamos|te viene bien|rsvp)\b/;
const MAIL_TODO = /\b(adjunta|envia|paga|pago pendiente|factura|firma|entrega|rellena|inscri|matricula|renueva|reserva|pendiente de|tienes que|debes|completa)\b/;
const MAIL_ROBOT = /no-?reply|noreply|newsletter|marketing|notificac|notification|mailer|boletin|promo/;

/** The same piles as always, now with the reason and a suggested next step for each. */
export function classifyMail(input: { subject: string; text: string; from: string; mine?: boolean; list?: boolean; labels?: string[] }): MailVerdict {
  const words = plain(`${input.subject} ${input.text}`.slice(0, 1500));
  if (input.labels?.some((label) => ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'SPAM'].includes(label)))
    return { kind: 'ruido', why: 'Gmail ya lo marca como promoción, social o spam', suggest: 'archivarlo sin leerlo' };
  if (input.mine) return MAIL_ASKS.test(words) ? { kind: 'esperando', why: 'le preguntaste algo y aún no ha contestado', suggest: 'esperar; si pasa una semana, te lo recuerdo' } : { kind: 'referencia', why: 'es tuyo y no espera nada', suggest: 'nada' };
  const robot = Boolean(input.list) || MAIL_ROBOT.test(plain(input.from));
  if (MAIL_URGENT.test(words) && (!robot || MAIL_TODO.test(words)))
    return { kind: 'urge', why: 'habla de un plazo o de hoy/mañana', suggest: 'mirarlo ahora y, si hay que hacer algo, te lo apunto como tarea', ...(robot ? {} : { draft: true as const }) };
  if (!robot && MAIL_ASKS.test(words)) return { kind: 'contestar', why: 'te pregunta algo', suggest: 'te preparo un borrador con tu estilo y lo envías tú', draft: true };
  if (MAIL_TODO.test(words)) return { kind: 'hacer', why: 'pide hacer algo: pagar, firmar, enviar…', suggest: 'apuntártelo como tarea con su fecha si la dice' };
  return robot
    ? { kind: 'ruido', why: 'es un envío automático', suggest: 'archivarlo; si se repite, te propongo una regla' }
    : { kind: 'referencia', why: 'no pide nada: es para guardar', suggest: 'nada, queda para cuando lo busques' };
}

// ---------------------------------------------------------------- the view the screens show

export interface HogarView {
  documents: Array<{ id: string; name: string; source: string; url?: string; at: string; parts: number }>;
  news: { profile: NewsTopic[]; queue: NewsItem[]; script: string[] };
  pantry: Array<PantryItem & { expiry?: string; days?: number; low?: true }>;
  alerts: PantryAlert[];
  products: Product[];
  prices: PricePoint[];
  likes: BrandLike[];
  routes: RouteLearn[];
  guests: Array<Omit<Guest, 'codeHash'>>;
  savings: SavingsMonth[];
  homeAssistant: { configured: boolean; url?: string; missing?: string };
  kitchen?: { recipe: string; servings: number; steps: KitchenStep[]; ingredients: Array<{ name: string; amount: number; unit: string }>; allergens?: string[] };
}
