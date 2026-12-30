/**
 * Phases 7 (rest) and 8 (home, shopping, pantry), on the server: one hidden
 * document `hogar` with the own-documents index (27), the news profile and
 * radio queue (29), pantry stock (21/61), the product catalogue behind the
 * barcode scanner (23), prices and liked brands (18/20), the route each shop
 * taught her (62), family guests (73) and the Home Assistant settings (31,
 * the token itself only ever in the environment). Monthly savings (75) are
 * worked out from his movements on reading. Everything here can be switched
 * off (see switches.ts) without deleting what she knows; nothing is ever paid
 * by herself, and a shopping change that touches the diet becomes a proposal
 * for la nutricionista, the nutritionist, instead of being applied.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  chunkText,
  cleanBarcode,
  compareOffers,
  daysLeft,
  effectiveExpiry,
  guestCan,
  howMuch,
  kitchenSteps,
  learnRoute,
  monthlySavings,
  orderByRoute,
  pantryAlerts,
  parseTicket,
  plain,
  priceStats,
  radioQueue,
  radioScript,
  runningLow,
  scaleIngredients,
  searchIndex,
  validBarcode,
  type BrandLike,
  type DocHit,
  type Guest,
  type GuestAction,
  type HogarView,
  type IndexedDoc,
  type NewsItem,
  type NewsTopic,
  type Offer,
  type PantryItem,
  type PantryState,
  type PricePoint,
  type Product,
  type RankedOffer,
  type RouteLearn,
} from '../lib/hogar.ts';
import { allergenWarning, watchedIn } from '../lib/alimentos.ts';
import type { RecipeSummary } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { addProposal, readCuerpo } from './cuerpo.ts';
import { newId, seal, unseal } from './crypto.ts';
import { readFood } from './diet.ts';
import { redact } from './env.ts';
import { readMoney } from './money.ts';
import { isOff } from './switches.ts';
import { dayOf } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';

export interface HogarDoc {
  documents?: IndexedDoc[];
  newsProfile?: NewsTopic[];
  news?: NewsItem[];
  pantry?: PantryItem[];
  products?: Product[];
  prices?: PricePoint[];
  likes?: BrandLike[];
  routes?: RouteLearn[];
  guests?: Guest[];
  /** The address and the token of his Home Assistant, sealed together: the token is never sent to another address. */
  homeAssistant?: string;
  /** From when only the address was kept here and the token went in the environment. */
  homeAssistantUrl?: string;
  /** Pantry alerts already told, so the same one is not repeated. */
  told?: string[];
  kitchen?: HogarView['kitchen'];
}
export const NO_HOGAR: HogarDoc = {};
export const readHogar = (docs: Docs): HogarDoc => docs.read('hogar', NO_HOGAR);
const edit = (ctx: Pick<ToolContext, 'docs'>, change: (doc: HogarDoc) => HogarDoc) => ctx.docs.update('hogar', NO_HOGAR, change);
const today = (ctx: Pick<ToolContext, 'now' | 'timeZone'>): string => dayOf(ctx.now, ctx.timeZone);
const clean = (text: string | undefined, max = 120): string => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function need(text: string | undefined, question: string): string {
  const value = clean(text);
  if (!value) throw new ToolError(question);
  return value;
}

// ---------------------------------------------------------------- own documents (27)

export async function indexDocument(
  ctx: ToolContext,
  input: { name: string; text: string; source?: string; url?: string },
): Promise<IndexedDoc> {
  const name = need(input.name, '¿Cómo se llama el documento?');
  const chunks = chunkText(input.text ?? '');
  if (!chunks.length) throw new ToolError(`«${name}» no trae texto que pueda indexar.`);
  const doc: IndexedDoc = { id: newId(), name, source: clean(input.source) || 'pegado', ...(input.url ? { url: input.url } : {}), at: ctx.now.toISOString(), chunks };
  await edit(ctx, (stored) => ({
    ...stored,
    // Indexing the same document again replaces it: no duplicates answering twice.
    documents: [...(stored.documents ?? []).filter((one) => plain(one.name) !== plain(name) || one.source !== doc.source), doc].slice(-40),
  }));
  return doc;
}

export const askDocuments = (ctx: ToolContext, question: string): DocHit[] => searchIndex(readHogar(ctx.docs).documents ?? [], question);

export async function forgetDocument(ctx: ToolContext, name: string): Promise<boolean> {
  let gone = false;
  await edit(ctx, (stored) => {
    const kept = (stored.documents ?? []).filter((one) => plain(one.name) !== plain(name));
    gone = kept.length !== (stored.documents ?? []).length;
    return { ...stored, documents: kept };
  });
  return gone;
}

// ---------------------------------------------------------------- news and radio (29)

export async function setNewsTopic(ctx: ToolContext, topic: string, weight: number): Promise<NewsTopic[]> {
  const name = need(topic, '¿De qué tema?');
  const value = Math.max(-1, Math.min(2, Math.round(weight)));
  let profile: NewsTopic[] = [];
  await edit(ctx, (stored) => {
    profile = [...(stored.newsProfile ?? []).filter((one) => plain(one.topic) !== plain(name)), { topic: name, weight: value, at: ctx.now.toISOString() }].slice(-30);
    return { ...stored, newsProfile: profile };
  });
  return profile;
}

/** Fresh pieces the model found, kept for the radio. Duplicated headlines are one. */
export async function addNews(ctx: ToolContext, items: Array<Omit<NewsItem, 'id' | 'at'> & { at?: string }>): Promise<NewsItem[]> {
  const fresh = items
    .filter((item) => clean(item.headline) && clean(item.summary, 600))
    .map((item) => ({ id: newId(), headline: clean(item.headline, 200), summary: clean(item.summary, 600), ...(item.topic ? { topic: clean(item.topic, 60) } : {}), ...(item.source ? { source: clean(item.source, 80) } : {}), ...(item.url?.startsWith('https://') ? { url: item.url } : {}), at: item.at ?? ctx.now.toISOString() }));
  let queue: NewsItem[] = [];
  await edit(ctx, (stored) => {
    const seen = new Set((stored.news ?? []).map((item) => plain(item.headline)));
    const kept = [...fresh.filter((item) => !seen.has(plain(item.headline))), ...(stored.news ?? [])].slice(0, 40);
    queue = radioQueue(kept, stored.newsProfile ?? [], ctx.now);
    return { ...stored, news: kept };
  });
  return queue;
}

export const newsQueue = (ctx: ToolContext): NewsItem[] => {
  const doc = readHogar(ctx.docs);
  return radioQueue(doc.news ?? [], doc.newsProfile ?? [], ctx.now);
};
export const newsScript = (ctx: ToolContext): string[] => radioScript(newsQueue(ctx).filter((item) => !item.heard));

export async function markHeard(ctx: ToolContext, ids: string[]): Promise<void> {
  await edit(ctx, (stored) => ({ ...stored, news: (stored.news ?? []).map((item) => (ids.includes(item.id) ? { ...item, heard: true as const } : item)) }));
}

// ---------------------------------------------------------------- pantry (21, 61)

export interface PantryInput {
  name: string;
  brand?: string;
  barcode?: string;
  qty?: number;
  unit?: string;
  min?: number;
  expires?: string;
  place?: string;
  openDays?: number;
  frozenDays?: number;
}

const dayOrThrow = (value: string | undefined): string | undefined => {
  if (!value) return undefined;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new ToolError(`«${value}» no es una fecha que entienda. Dímela como día, mes y año.`);
  return day;
};

/** Adds stock, or tops up the same thing (same name and brand) that is already there. */
export async function addPantry(ctx: ToolContext, input: PantryInput): Promise<PantryItem> {
  const name = need(input.name, '¿Qué es?');
  const barcode = input.barcode ? cleanBarcode(input.barcode) : undefined;
  if (barcode && !validBarcode(barcode)) throw new ToolError(`El código ${barcode} no cuadra: revísalo o dime el nombre y lo apunto a mano.`);
  const hits = watchedIn(`${name} ${input.brand ?? ''}`, readCuerpo(ctx.docs).allergens ?? []);
  let saved: PantryItem | undefined;
  await edit(ctx, (stored) => {
    const pantry = stored.pantry ?? [];
    const old = pantry.find((one) => plain(one.name) === plain(name) && plain(one.brand ?? '') === plain(input.brand ?? ''));
    saved = old
      ? { ...old, qty: Math.round((old.qty + (input.qty ?? 1)) * 100) / 100, ...(dayOrThrow(input.expires) ? { expires: dayOrThrow(input.expires) } : {}), at: ctx.now.toISOString() }
      : {
          id: newId(),
          name,
          ...(input.brand ? { brand: clean(input.brand, 60) } : {}),
          ...(barcode ? { barcode } : {}),
          qty: input.qty ?? 1,
          unit: clean(input.unit, 20) || 'ud',
          ...(input.min !== undefined ? { min: input.min } : {}),
          ...(dayOrThrow(input.expires) ? { expires: dayOrThrow(input.expires) } : {}),
          state: 'cerrado' as PantryState,
          ...(input.place ? { place: clean(input.place, 60) } : {}),
          ...(input.openDays ? { openDays: input.openDays } : {}),
          ...(input.frozenDays ? { frozenDays: input.frozenDays } : {}),
          at: ctx.now.toISOString(),
        };
    return { ...stored, pantry: [...pantry.filter((one) => one.id !== saved!.id), saved].slice(-300) };
  });
  if (hits.length) (saved as PantryItem & { warning?: string }).warning = allergenWarning(hits);
  return saved!;
}

export const findPantry = (ctx: ToolContext, name: string): PantryItem | undefined => {
  const wanted = plain(name);
  const pantry = readHogar(ctx.docs).pantry ?? [];
  return pantry.find((one) => plain(one.name) === wanted) ?? pantry.find((one) => plain(one.name).includes(wanted) || wanted.includes(plain(one.name)));
};

function pantryOrThrow(ctx: ToolContext, name: string): PantryItem {
  const found = findPantry(ctx, name);
  if (!found) throw new ToolError(`En la despensa no tengo apuntado «${name}». Dime cuánto hay y lo apunto.`);
  return found;
}

/** Opened, frozen or back to closed: the expiry is recalculated from that moment (61). */
export async function setPantryState(ctx: ToolContext, name: string, state: PantryState): Promise<PantryItem> {
  const item = pantryOrThrow(ctx, name);
  const at = ctx.now.toISOString();
  const next: PantryItem = {
    ...item,
    state,
    ...(state === 'abierto' ? { openedAt: at } : {}),
    ...(state === 'congelado' ? { frozenAt: at } : {}),
    ...(state === 'cerrado' ? { openedAt: undefined, frozenAt: undefined } : {}),
  };
  await edit(ctx, (stored) => ({ ...stored, pantry: (stored.pantry ?? []).map((one) => (one.id === item.id ? next : one)) }));
  return next;
}

/**
 * The tablet buttons (21): «gastado» takes one away (and warns / offers the
 * list when little is left), «repuesto» puts one back. Big, one tap, no model.
 */
export async function tapPantry(ctx: Context, id: string, what: 'gastado' | 'repuesto'): Promise<{ item: PantryItem; alert?: string; listed?: boolean }> {
  let item: PantryItem | undefined;
  await edit(ctx, (stored) => {
    const pantry = (stored.pantry ?? []).map((one) => {
      if (one.id !== id) return one;
      item = { ...one, qty: Math.max(0, Math.round((one.qty + (what === 'gastado' ? -1 : 1)) * 100) / 100), lastTap: { what, at: ctx.now.toISOString() } };
      return item;
    });
    return { ...stored, pantry };
  });
  if (!item) throw new ToolError('Eso ya no está en la despensa.');
  const low = what === 'gastado' && runningLow(item);
  let listed = false;
  if (low) {
    const waiting = ctx.tasks.all().filter((task) => !task.done && ctx.tasks.kind(task.listId) === 'shopping');
    if (!waiting.some((task) => plain(task.title) === plain(item!.name))) {
      await ctx.tasks.add([{ title: item.name, list: await ctx.tasks.shoppingList() }]);
      listed = true;
    }
  }
  return { item, ...(low ? { alert: item.qty <= 0 ? `${item.name} se ha gastado` : `Queda poco ${item.name}: ${item.qty} ${item.unit}` } : {}), ...(listed ? { listed } : {}) };
}

/** Expiry and low stock, told once per state, in the daytime, respecting quiet hours via notify. */
export async function tickPantry(ctx: Context): Promise<boolean> {
  if (isOff(ctx, 'despensa')) return false;
  const doc = readHogar(ctx.docs);
  const alerts = pantryAlerts(doc.pantry ?? [], today(ctx)).filter((alert) => !(doc.told ?? []).includes(alert.id));
  if (!alerts.length) return false;
  const hour = Number(new Intl.DateTimeFormat('es-ES', { hour: 'numeric', hour12: false, timeZone: ctx.timeZone }).format(ctx.now));
  if (hour < 9 || hour >= 21) return false;
  await edit(ctx, (stored) => ({ ...stored, told: [...(stored.told ?? []), ...alerts.map(({ id }) => id)].slice(-200) }));
  await ctx.notify({
    id: `despensa-${alerts.map(({ id }) => id).join('-').slice(0, 80)}`,
    title: 'La despensa',
    text: alerts.slice(0, 4).map((alert) => `${alert.name}: ${alert.why}`).join('. ') + (alerts.length > 4 ? `. Y ${alerts.length - 4} más.` : '.'),
    buttons: [{ label: 'Apúntalo en la compra', say: `Apunta en la compra ${alerts.slice(0, 4).map(({ name }) => name).join(', ')}` }, { label: 'Déjalo' }],
  });
  return true;
}

// ---------------------------------------------------------------- barcodes and catalogue (23)

export async function saveProduct(ctx: ToolContext, product: Omit<Product, 'at'>): Promise<Product> {
  const barcode = cleanBarcode(product.barcode);
  if (!validBarcode(barcode)) throw new ToolError(`El código ${barcode} no cuadra: revísalo dígito a dígito.`);
  const saved: Product = { ...product, barcode, name: need(product.name, '¿Qué producto es?'), at: ctx.now.toISOString() };
  await edit(ctx, (stored) => ({ ...stored, products: [...(stored.products ?? []).filter((one) => one.barcode !== barcode), saved].slice(-500) }));
  return saved;
}

export const productOf = (ctx: ToolContext, barcode: string): Product | undefined =>
  (readHogar(ctx.docs).products ?? []).find((one) => one.barcode === cleanBarcode(barcode));

// ---------------------------------------------------------------- shopping specialist (18/20)

export async function likeBrand(ctx: ToolContext, what: string, brand: string, liked: boolean): Promise<BrandLike> {
  const entry: BrandLike = { what: need(what, '¿De qué?'), brand: need(brand, '¿Qué marca?'), liked, at: ctx.now.toISOString() };
  await edit(ctx, (stored) => ({ ...stored, likes: [...(stored.likes ?? []).filter((one) => !(plain(one.what) === plain(entry.what) && plain(one.brand) === plain(entry.brand))), entry].slice(-200) }));
  return entry;
}

export async function notePrice(ctx: ToolContext, point: Omit<PricePoint, 'id' | 'at'> & { at?: string }): Promise<PricePoint> {
  if (!(point.cents > 0) || point.cents > 1_000_000) throw new ToolError('Ese precio no me cuadra. Dímelo en euros, como «0,95».');
  const saved: PricePoint = { ...point, what: need(point.what, '¿De qué es el precio?'), id: newId(), at: point.at ?? ctx.now.toISOString() };
  await edit(ctx, (stored) => ({ ...stored, prices: [...(stored.prices ?? []), saved].slice(-1000) }));
  return saved;
}

/** A ticket photo, already read by the model into text: its lines join the price history. */
export async function noteTicket(ctx: ToolContext, text: string, shop?: string): Promise<PricePoint[]> {
  const lines = parseTicket(text);
  if (!lines.length) throw new ToolError('En ese ticket no leo líneas con precio. Hazle otra foto, derecha y con luz, o dime los precios.');
  const saved: PricePoint[] = [];
  for (const line of lines) saved.push(await notePrice(ctx, { what: line.what, cents: line.cents, ...(line.amount ? { amount: line.amount, unit: line.unit } : {}), ...(shop ? { shop: clean(shop, 60) } : {}), from: 'ticket' }));
  return saved;
}

export const pricesOf = (ctx: ToolContext, what?: string) => priceStats(readHogar(ctx.docs).prices ?? [], what);

/**
 * Compares offers and, when the winner changes what he eats (a different brand
 * or product than the one he usually has, or anything touching the diet), the
 * change is proposed to la nutricionista instead of applied (18/20). Watched allergens
 * never win. Nothing is bought or paid here: at most, with his yes elsewhere,
 * the list or the cart.
 */
export async function compareShopping(
  ctx: ToolContext,
  offers: Offer[],
  options: { usual?: string; touchesDiet?: boolean } = {},
): Promise<{ ranked: RankedOffer[]; winner?: RankedOffer; proposal?: string; warning?: string }> {
  const doc = readHogar(ctx.docs);
  const watched = readCuerpo(ctx.docs).allergens ?? [];
  // What only usually has it goes with its warning: it depends on the brand, and the label says so.
  const blocked = offers.flatMap((offer) => watchedIn(`${offer.what} ${offer.brand ?? ''}`, watched).filter(({ sure }) => sure).map(({ word }) => word));
  const ranked = compareOffers(offers, doc.likes ?? [], blocked);
  const winner = ranked.find((offer) => !offer.blocked && !offer.disliked);
  if (!winner) return { ranked, warning: 'Todas llevan algo de lo que vigilas o una marca que no te gustó: no te propongo ninguna.' };
  const changes = options.touchesDiet || (options.usual !== undefined && plain(options.usual) !== plain(`${winner.what} ${winner.brand ?? ''}`));
  let proposal: string | undefined;
  if (changes && !isOff(ctx, 'nutricion')) {
    const made = await addProposal(ctx, {
      kind: 'compra',
      who: 'la nutricionista',
      text: `Cambiar ${options.usual ?? winner.what} por ${winner.what}${winner.brand ? ` de ${winner.brand}` : ''} (${winner.unitCents} céntimos/${winner.per}${winner.shop ? ` en ${winner.shop}` : ''}): ${winner.why}.`,
      detail: 'La compra propone gastar menos; la nutricionista valida que no rompa tu dieta ni tus alérgenos antes de aplicarlo.',
    });
    proposal = made.id;
  }
  const warning = allergenWarning(watchedIn(`${winner.what} ${winner.brand ?? ''}`, watched));
  return { ranked, winner, ...(proposal ? { proposal } : {}), ...(warning ? { warning } : {}) };
}

/** Quantities for the people at the table, with the pantry already subtracted. */
export function shoppingPlan(
  ctx: ToolContext,
  items: Array<{ name: string; perPerson: number; unit?: string; pack?: number }>,
  people: number,
): Array<{ name: string; need: number; have: number; buy: number; packs: number; unit: string }> {
  return items.map((item) => {
    const stock = findPantry(ctx, item.name);
    const have = stock && plain(stock.unit) === plain(item.unit ?? stock.unit) ? stock.qty : 0;
    const sums = howMuch(item.perPerson, people, have, item.pack ?? 1);
    return { name: item.name, need: sums.need, have, buy: sums.buy, packs: sums.packs, unit: item.unit ?? stock?.unit ?? 'ud' };
  });
}

// ---------------------------------------------------------------- route through the shop (62)

export async function learnShopRoute(ctx: ToolContext, shop: string, tickedInOrder: string[]): Promise<RouteLearn> {
  const name = need(shop, '¿De qué súper?');
  let route: RouteLearn | undefined;
  await edit(ctx, (stored) => {
    route = learnRoute((stored.routes ?? []).find((one) => plain(one.shop) === plain(name)), name, tickedInOrder, ctx.now.toISOString());
    return { ...stored, routes: [...(stored.routes ?? []).filter((one) => plain(one.shop) !== plain(name)), route] };
  });
  return route!;
}

export const routeOf = (ctx: ToolContext, shop: string): RouteLearn | undefined =>
  (readHogar(ctx.docs).routes ?? []).find((one) => plain(one.shop) === plain(shop));

export const orderedShopping = <T extends { title: string }>(ctx: ToolContext, items: T[], shop: string): T[] => orderByRoute(items, routeOf(ctx, shop));

// ---------------------------------------------------------------- family guests (73)

const hashCode = (code: string): string => createHash('sha256').update(`ellen-invitado:${code}`).digest('hex');

/** Creates a family guest. The code is returned once, to him; only its hash is kept. */
export async function addGuest(ctx: ToolContext, name: string): Promise<{ guest: Omit<Guest, 'codeHash'>; code: string }> {
  const code = randomBytes(4).toString('hex').toUpperCase().replace(/(.{4})(.{4})/, '$1-$2');
  const guest: Guest = { id: newId(), name: need(name, '¿Quién es?'), role: 'familia', codeHash: hashCode(code), at: ctx.now.toISOString() };
  await edit(ctx, (stored) => ({ ...stored, guests: [...(stored.guests ?? []), guest].slice(-20) }));
  const { codeHash: _, ...shown } = guest;
  return { guest: shown, code };
}

export async function revokeGuest(ctx: ToolContext, id: string): Promise<void> {
  await edit(ctx, (stored) => ({ ...stored, guests: (stored.guests ?? []).map((one) => (one.id === id ? { ...one, revokedAt: ctx.now.toISOString() } : one)) }));
}

/** Who a code belongs to, if anyone: constant-time against every live guest. */
export function guestOf(ctx: ToolContext, code: string): Guest | undefined {
  const wanted = Buffer.from(hashCode(code.trim().toUpperCase()));
  return (readHogar(ctx.docs).guests ?? []).find((guest) => {
    const kept = Buffer.from(guest.codeHash);
    return !guest.revokedAt && kept.length === wanted.length && timingSafeEqual(kept, wanted);
  });
}

export function requireGuest(ctx: ToolContext, code: string, action: GuestAction): Guest {
  const guest = guestOf(ctx, code);
  if (!guestCan(guest, action)) throw new ToolError('Ese acceso es solo para ver el menú y apuntar en la compra. Lo demás es de Eneko.');
  return guest!;
}

/** What a guest may see: this week's menu and the shopping list. Nothing else leaves. */
export function guestView(ctx: Context): { menu: Array<{ day: string; meals: string[] }>; shopping: string[] } {
  const food = readFood(ctx.docs);
  const diet = food.diets.find((one) => one.active) ?? food.diets.at(-1);
  const names = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const menu = names.map((day, index) => ({ day, meals: (diet?.meals ?? []).filter((meal) => !meal.days.length || meal.days.includes(index + 1)).map((meal) => meal.text) })).filter(({ meals }) => meals.length);
  const shopping = ctx.tasks.all().filter((task) => !task.done && ctx.tasks.kind(task.listId) === 'shopping').map((task) => task.title);
  return { menu, shopping };
}

export async function guestAddShopping(ctx: Context, code: string, name: string): Promise<string> {
  const guest = requireGuest(ctx, code, 'apuntar_compra');
  const title = need(name, '¿Qué apunto?');
  await ctx.tasks.add([{ title: `${title} (lo apunta ${guest.name})`, list: await ctx.tasks.shoppingList() }]);
  await edit(ctx, (stored) => ({ ...stored, guests: (stored.guests ?? []).map((one) => (one.id === guest.id ? { ...one, lastAt: ctx.now.toISOString() } : one)) }));
  return title;
}

// ---------------------------------------------------------------- Home Assistant (31)

/**
 * Optional connector, his instance only, and with it every device that Home Assistant speaks to, whoever makes it.
 * He connects it from Helen (Ajustes → Conexiones) with its address and a long-lived token: she checks them with one
 * question and keeps them sealed. HELEN_HOME_ASSISTANT_URL and HELEN_HOME_ASSISTANT_TOKEN stay as a fallback for
 * whoever installs her. Without both, it says so plainly and does nothing. Connecting, not copying: plain REST calls.
 */
interface HomeAssistant {
  url: string;
  token: string;
}
const YEARS = 100 * 365 * 24 * 3600;

function homeAssistant(docs?: Docs): HomeAssistant {
  const { homeAssistant: kept, homeAssistantUrl = '' } = docs ? readHogar(docs) : NO_HOGAR;
  return (
    unseal<HomeAssistant>('home-assistant', kept) ?? {
      url: (process.env.HELEN_HOME_ASSISTANT_URL?.trim() || homeAssistantUrl).replace(/\/+$/, ''),
      token: process.env.HELEN_HOME_ASSISTANT_TOKEN?.trim() ?? '',
    }
  );
}

export function homeAssistantReady({ docs }: Partial<Pick<ToolContext, 'docs'>> = {}): { ready: boolean; url?: string; missing?: string } {
  const { url, token } = homeAssistant(docs);
  if (!url || !token) return { ready: false, missing: 'Home Assistant no está conectado. Se conecta en Ajustes, en Conexiones, con su dirección y un token de larga duración.' };
  if (!/^https?:\/\//.test(url)) return { ready: false, missing: 'La dirección de Home Assistant tiene que empezar por http:// o https://.' };
  return { ready: true, url };
}

/** Whether he connected it here, and not whoever installed her. */
export const homeAssistantIsHis = (docs: Docs): boolean => Boolean(unseal('home-assistant', readHogar(docs).homeAssistant));

/** The transport, so tests answer with a fake instance and no real one is touched. */
export const haTransport = {
  fetch: (url: string, init: RequestInit): Promise<Response> => fetch(url, init),
};

export interface HaEntity {
  entity_id: string;
  state: string;
  attributes?: { friendly_name?: string; [key: string]: unknown };
}

/** What only exists inside his house or his own private network. */
const AT_HOME = /^(?:[a-z0-9-]+|.+\.(?:local|lan|home|internal|home\.arpa)|127\..+|10\..+|192\.168\..+|172\.(?:1[6-9]|2\d|3[01])\..+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\..+|\[(?:::1|f[cd].+|fe80.+)\])$/i;

async function haCall({ url, token }: HomeAssistant, path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await haTransport.fetch(`${url}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
      // Its answers never send elsewhere: whoever does is not it.
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ToolError(
      `No llego a tu Home Assistant (${redact(error instanceof Error ? error.message : 'sin respuesta')}). ${
        AT_HOME.test(new URL(url).hostname) ? 'Esa dirección solo existe dentro de tu casa y yo estoy fuera, en Internet: conéctalo con la de fuera, la de Nabu Casa o la de tu dominio.' : '¿Está encendido y con Internet?'
      }`,
    );
  }
  if (response.status === 401) throw new ToolError('Home Assistant rechaza el token: crea uno nuevo de larga duración en tu perfil, en Seguridad, y conéctalo otra vez en Ajustes.');
  if (!response.ok) throw new ToolError(`Home Assistant ha contestado ${response.status}. No he tocado nada.`);
  return response.json().catch(() => null);
}

function connected({ docs }: Pick<ToolContext, 'docs'>): HomeAssistant {
  const ready = homeAssistantReady({ docs });
  if (!ready.ready) throw new ToolError(ready.missing!);
  return homeAssistant(docs);
}

const statesOf = async (instance: HomeAssistant): Promise<HaEntity[]> => {
  const all = await haCall(instance, '/api/states');
  if (!Array.isArray(all)) throw new ToolError('Esa dirección contesta, pero no es un Home Assistant.');
  return all as HaEntity[];
};
export const haStates = async (ctx: ToolContext): Promise<HaEntity[]> => statesOf(connected(ctx));

/** Checks it by reading what there is, and only then keeps it. */
export async function connectHomeAssistant(ctx: ToolContext, address: string, token: string): Promise<{ url: string }> {
  const said = address.trim();
  const parsed = URL.parse(/^https?:\/\//i.test(said) ? said : `https://${said}`);
  if (!parsed || parsed.username || parsed.password) throw new ToolError('Esa dirección no me cuadra: tiene que ser como https://casa.tudominio.es o https://….ui.nabu.casa.');
  if (parsed.protocol !== 'https:' && !AT_HOME.test(parsed.hostname)) throw new ToolError('Fuera de casa la dirección tiene que ser https: con http, cualquiera por el camino podría leer tu token.');
  const instance = { url: parsed.origin, token: token.trim() };
  await statesOf(instance);
  await edit(ctx, ({ homeAssistantUrl: _, ...stored }) => ({ ...stored, homeAssistant: seal('home-assistant', instance, YEARS) }));
  return { url: instance.url };
}

export const disconnectHomeAssistant = (ctx: Pick<ToolContext, 'docs'>): Promise<HogarDoc> => edit(ctx, ({ homeAssistant: _, homeAssistantUrl: __, ...stored }) => stored);

export const haState = async (ctx: ToolContext, entityId: string): Promise<HaEntity> => (await haCall(connected(ctx), `/api/states/${encodeURIComponent(entityId)}`)) as HaEntity;

/** Only `runHome` and `tickHome` (`homeDevices.ts`) call it: that is where the limits and the going off are. */
export async function haService(ctx: ToolContext, domain: string, service: string, entityId: string, data: object = {}): Promise<HaEntity[]> {
  if (!/^[a-z_]+$/.test(domain) || !/^[a-z_]+$/.test(service) || !/^[a-z_]+\.[a-z0-9_]+$/.test(entityId))
    throw new ToolError('Eso no parece una entidad de Home Assistant («light.salon», «switch.enchufe»).');
  const changed = (await haCall(connected(ctx), `/api/services/${domain}/${service}`, { method: 'POST', body: JSON.stringify({ entity_id: entityId, ...data }) })) as HaEntity[];
  return Array.isArray(changed) ? changed : [];
}

// ---------------------------------------------------------------- kitchen mode (74)

export async function startKitchen(ctx: ToolContext, recipe: RecipeSummary, servings: number): Promise<NonNullable<HogarView['kitchen']>> {
  const hits = watchedIn(`${recipe.name} ${recipe.ingredients.map(({ name }) => name).join(' ')}`, readCuerpo(ctx.docs).allergens ?? []);
  const kitchen: NonNullable<HogarView['kitchen']> = {
    recipe: recipe.name,
    servings: Math.max(1, Math.min(20, Math.round(servings) || recipe.servings || 1)),
    steps: kitchenSteps(recipe.instructions),
    ingredients: scaleIngredients(recipe.ingredients, recipe.servings ?? 1, Math.max(1, Math.round(servings) || recipe.servings || 1)),
    ...(hits.length ? { allergens: hits.map(({ name }) => name) } : {}),
  };
  await edit(ctx, (stored) => ({ ...stored, kitchen }));
  return kitchen;
}

// ---------------------------------------------------------------- the view (Control, tablet, kitchen)

export function hogarView(ctx: Context): HogarView {
  const doc = readHogar(ctx.docs);
  const day = today(ctx);
  return {
    documents: (doc.documents ?? []).map(({ chunks, ...rest }) => ({ ...rest, parts: chunks.length })),
    news: { profile: doc.newsProfile ?? [], queue: newsQueue(ctx), script: newsScript(ctx) },
    pantry: (doc.pantry ?? [])
      .map((item) => ({ ...item, ...(effectiveExpiry(item) ? { expiry: effectiveExpiry(item) } : {}), ...(daysLeft(item, day) !== undefined ? { days: daysLeft(item, day) } : {}), ...(runningLow(item) ? { low: true as const } : {}) }))
      .sort((a, b) => (a.days ?? 999) - (b.days ?? 999) || a.name.localeCompare(b.name)),
    alerts: pantryAlerts(doc.pantry ?? [], day),
    products: doc.products ?? [],
    prices: (doc.prices ?? []).slice(-60).reverse(),
    likes: doc.likes ?? [],
    routes: doc.routes ?? [],
    guests: (doc.guests ?? []).map(({ codeHash: _, ...guest }) => guest),
    savings: monthlySavings(readMoney(ctx).movements),
    ...(doc.kitchen ? { kitchen: doc.kitchen } : {}),
  };
}

