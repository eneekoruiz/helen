/**
 * Ideas A on the server (lote 7). One hidden document `ideas`. Detection reads what she already has (mail matters, fixed
 * lines, repeated charges) and the public pages of what he bought. Buying, cancelling and claiming never happen here: he
 * gets the page or the text to do it, and it only counts as done when he says so. Without a price there is no comparison:
 * it is never invented.
 */
import type { CalendarItem } from '../lib/contract.ts';
import {
  buildNewspaper,
  buildPanel,
  compareProducts,
  dayPlan,
  detectSubscriptions,
  dropClaim,
  euros,
  NO_STYLE,
  parseMemoryImport,
  proposeOutfits,
  subscriptionsYearCents,
  triage,
  type Garment,
  type IdeasView,
  type MemoryImport,
  type Outfit,
  type PanelLine,
  type PriceWatch,
  type ProductOffer,
  type RankedProduct,
  type StyleProfile,
  type Subscription,
} from '../lib/ideas.ts';
import { plain } from '../lib/hogar.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { NO_MEMORY } from './docs.ts';
import { readPage } from './extras/page.ts';
import { priceOn } from './extras/watch.ts';
import { cityOf, forecast } from './extras/weather.ts';
import { readHistory } from './history.ts';
import { hogarView, newsQueue } from './hogar.ts';
import { readInbox } from './inbox.ts';
import { NO_INICIATIVA } from './iniciativa.ts';
import { readMoney } from './money.ts';
import { isOff, type FeatureId } from './switches.ts';
import { addDays, dayOf, longDay, startOfDay, wall } from './time.ts';
import { ToolError } from './tool.ts';

export interface IdeasDoc {
  decided?: Record<string, { status: Subscription['status']; decidedAt: string }>;
  comparisons?: Array<{ id: string; what: string; at: string; ranked: RankedProduct[] }>;
  style?: StyleProfile;
  garments?: Garment[];
  outfits?: Outfit[];
  priceWatches?: PriceWatch[];
  imports?: MemoryImport[];
  panelDay?: string;
  panelAt?: string;
  weatherDay?: string;
  weather?: string;
  toldRenewals?: string[];
}
export const NO_IDEAS: IdeasDoc = {};
export const readIdeas = (ctx: Pick<Context, 'docs'>): IdeasDoc => ctx.docs.read('ideas', NO_IDEAS);
const edit = (ctx: Pick<Context, 'docs'>, change: (doc: IdeasDoc) => IdeasDoc) => ctx.docs.update('ideas', NO_IDEAS, change);
const need = (value: unknown, question: string, max = 200): string => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (!text) throw new ToolError(question);
  return text;
};
const list = (value: unknown, max = 30): string[] =>
  (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((one) => String(one).replace(/\s+/g, ' ').trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, max);
const centsOf = (eurosValue: unknown): number | undefined => {
  const value = Number(eurosValue);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : undefined;
};
export function featureGate(ctx: Context, id: FeatureId): void {
  if (isOff(ctx, id)) throw new ToolError(`Eso está apagado en Control, en Funciones (${id}). Puedes encenderlo ahí.`);
}

// ---------------------------------------------------------------- reading what she has

export const subscriptionsOf = (ctx: Context): Subscription[] => {
  const money = readMoney(ctx);
  return detectSubscriptions(
    { matters: readInbox(ctx).matters, fixed: money.fixed, movements: money.movements, today: dayOf(ctx.now, ctx.timeZone) },
    readIdeas(ctx).decided ?? {},
  );
};

async function eventsToday(ctx: Context, given?: CalendarItem[]): Promise<CalendarItem[]> {
  if (given) return given;
  const today = dayOf(ctx.now, ctx.timeZone);
  try {
    return await ctx.calendar.between(startOfDay(today, ctx.timeZone), startOfDay(addDays(today, 1), ctx.timeZone));
  } catch {
    return [];
  }
}

export async function planOf(ctx: Context, given?: CalendarItem[]) {
  return dayPlan({
    today: dayOf(ctx.now, ctx.timeZone),
    matters: readInbox(ctx).matters,
    events: await eventsToday(ctx, given),
    tasks: ctx.tasks.all(),
  });
}

const dropsOf = (ctx: Context) =>
  (readIdeas(ctx).priceWatches ?? []).flatMap((watch) => {
    const claim = dropClaim(watch, dayOf(ctx.now, ctx.timeZone));
    return claim ? [claim] : [];
  });

function panelLines(ctx: Context, subscriptions: Subscription[]): PanelLine[] {
  const today = dayOf(ctx.now, ctx.timeZone);
  const { important, waiting } = triage(readInbox(ctx).matters, today);
  const doc = readIdeas(ctx);
  const queue = ctx.docs.read('iniciativa', NO_INICIATIVA).helenQueue.filter(({ status }) => status === 'pendiente');
  const doneToday = readHistory(ctx).filter(({ at }) => dayOf(at, ctx.timeZone) === today).length;
  const alerts = hogarView(ctx).alerts.length;
  const drops = dropsOf(ctx).filter(({ worth }) => worth);
  const pendingImports = (doc.imports ?? []).filter(({ status }) => status === 'esperando_eleccion');
  const forgotten = subscriptions.filter(({ forgottenScore, status }) => forgottenScore >= 2 && status === 'detectada');
  return [
    { area: 'Correo', text: important.length ? `${important.length} importante${important.length === 1 ? '' : 's'}, ${waiting.length} puede${waiting.length === 1 ? '' : 'n'} esperar` : 'nada importante sin decidir', waiting: important.length },
    {
      area: 'Suscripciones',
      text: subscriptions.length
        ? `${subscriptions.length} detectadas, ${euros(subscriptionsYearCents(subscriptions))} al año${forgotten.length ? `; ${forgotten.length} con señales de olvidadas` : ''}`
        : 'ninguna detectada en el correo ni en tus cuentas',
      waiting: forgotten.length,
    },
    {
      area: 'Compras',
      text: `${(doc.comparisons ?? []).length} comparaciones guardadas, ${(doc.priceWatches ?? []).filter(({ status }) => status === 'vigilando' || status === 'bajada').length} precios vigilados${drops.length ? `, ${drops.length} bajada${drops.length === 1 ? '' : 's'} reclamable${drops.length === 1 ? '' : 's'}` : ''}`,
      waiting: drops.length,
    },
    { area: 'Estilo', text: `${(doc.garments ?? []).length} prendas en el look book, ${(doc.outfits ?? []).filter(({ saved }) => saved).length} conjuntos guardados` },
    { area: 'Memoria', text: pendingImports.length ? `${pendingImports.length} importación${pendingImports.length === 1 ? '' : 'es'} esperando tu elección` : 'sin importaciones esperando', waiting: pendingImports.length },
    { area: 'Casa', text: alerts ? `${alerts} avisos de despensa` : 'despensa sin avisos', waiting: alerts },
    { area: 'Equipo y Muse', text: `${doneToday} cosas hechas hoy, ${queue.length} encargos en la lista de Muse`, waiting: queue.length },
  ];
}

export async function ideasView(ctx: Context, givenEvents?: CalendarItem[]): Promise<IdeasView> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const doc = readIdeas(ctx);
  const subscriptions = subscriptionsOf(ctx);
  const plan = await planOf(ctx, givenEvents);
  const style = doc.style ?? NO_STYLE;
  const garments = doc.garments ?? [];
  const missing: string[] = [];
  if (ctx.google !== 'connected') missing.push('Google sin conectar: el correo no se lee y las fotos del look book no van a Drive; las suscripciones salen solo de tus cuentas.');
  return {
    subscriptions,
    subscriptionsYearCents: subscriptionsYearCents(subscriptions),
    triage: { important: triage(readInbox(ctx).matters, today).important, waitingCount: triage(readInbox(ctx).matters, today).waiting.length },
    plan,
    comparisons: (doc.comparisons ?? []).slice(-10).reverse(),
    style,
    garments,
    outfits: doc.outfits ?? [],
    priceWatches: doc.priceWatches ?? [],
    drops: dropsOf(ctx),
    imports: (doc.imports ?? []).slice(-10).reverse(),
    panel: buildPanel(today, doc.panelAt ?? ctx.now.toISOString(), panelLines(ctx, subscriptions)),
    newspaper: buildNewspaper({
      day: today,
      dayName: longDay(today, today),
      plan,
      ...(doc.weatherDay === today && doc.weather ? { weather: doc.weather } : {}),
      news: newsQueue(ctx),
      subscriptions,
      drops: dropsOf(ctx),
    }),
    missing,
  };
}

// ---------------------------------------------------------------- subscriptions: decide, never cancel alone

const findSubscription = (ctx: Context, idOrWho: string): Subscription => {
  const wanted = plain(idOrWho);
  const found = subscriptionsOf(ctx).find((one) => one.id === idOrWho || plain(one.who) === wanted || plain(one.who).includes(wanted));
  if (!found) throw new ToolError(`No encuentro la suscripción «${idOrWho}» entre las detectadas. Míralas con «suscripciones ver».`);
  return found;
};

async function decideSubscription(ctx: Context, id: string, status: Subscription['status']): Promise<Subscription> {
  await edit(ctx, (doc) => ({ ...doc, decided: { ...doc.decided, [id]: { status, decidedAt: ctx.now.toISOString() } } }));
  return findSubscription(ctx, id);
}

export const keepSubscription = (ctx: Context, idOrWho: string) => decideSubscription(ctx, findSubscription(ctx, idOrWho).id, 'queda');
export const markCancelled = (ctx: Context, idOrWho: string) => decideSubscription(ctx, findSubscription(ctx, idOrWho).id, 'cancelada_por_el');

/** Where he cancels it with his own account. She never logs in as him, and it is not cancelled until he says so. */
export async function cancelSubscription(ctx: Context, idOrWho: string): Promise<{ subscription: Subscription; done: string }> {
  const one = findSubscription(ctx, idOrWho);
  if (one.status === 'cancelada_por_el') throw new ToolError(`${one.who} ya consta cancelada por ti.`);
  const subscription = await decideSubscription(ctx, one.id, 'cancelar_propuesto');
  const after = `Cuando lo hagas dime «ya cancelé ${one.who}» y lo apunto. Si prefieres que lo tramite alguien, eso lo hace Muse.`;
  return {
    subscription,
    done: one.link ? `${one.who} se cancela en su página, con tu cuenta. ${after}` : `El correo de ${one.who} no traía la página para cancelar: entra en tu cuenta y busca «suscripción» o «facturación». ${after}`,
  };
}

// ---------------------------------------------------------------- comparator

export interface OfferInput {
  what: string;
  brand?: string;
  shop: string;
  euros: number;
  shippingEuros?: number;
  amount?: number;
  unit?: string;
  url?: string;
  warrantyMonths?: number;
  returnDays?: number;
  tags?: string[];
  reviews?: ProductOffer['reviews'];
}

export async function compareAndSave(ctx: Context, what: string, offers: OfferInput[]): Promise<{ id: string; ranked: RankedProduct[] }> {
  if (offers.length < 2) throw new ToolError('Para comparar hacen falta al menos dos ofertas con tienda y precio. Búscalas antes en internet: los precios no se inventan.');
  const cleanOffers: ProductOffer[] = offers.slice(0, 20).map((offer) => {
    const cents = centsOf(offer.euros);
    if (!cents) throw new ToolError(`La oferta de ${offer.shop || 'una tienda'} no trae precio válido.`);
    return {
      id: newId(),
      what: need(offer.what || what, '¿Qué producto es?', 160),
      ...(offer.brand ? { brand: need(offer.brand, '', 60) } : {}),
      shop: need(offer.shop, '¿En qué tienda?', 80),
      cents,
      ...(centsOf(offer.shippingEuros) ? { shippingCents: centsOf(offer.shippingEuros) } : {}),
      ...(offer.amount && offer.amount > 0 ? { amount: offer.amount } : {}),
      ...(offer.unit ? { unit: need(offer.unit, '', 20) } : {}),
      ...(offer.url?.startsWith('https://') ? { url: offer.url.slice(0, 1000) } : {}),
      ...(offer.warrantyMonths ? { warrantyMonths: Math.min(120, Math.round(offer.warrantyMonths)) } : {}),
      ...(offer.returnDays ? { returnDays: Math.min(365, Math.round(offer.returnDays)) } : {}),
      ...(offer.tags?.length ? { tags: list(offer.tags, 12) } : {}),
      ...(offer.reviews?.length ? { reviews: offer.reviews.slice(0, 10) } : {}),
      at: ctx.now.toISOString(),
    };
  });
  const ranked = compareProducts(cleanOffers, readIdeas(ctx).style ?? NO_STYLE);
  const comparison = { id: newId(), what: need(what, '¿Qué quieres comprar?', 160), at: ctx.now.toISOString(), ranked };
  await edit(ctx, (doc) => ({ ...doc, comparisons: [...(doc.comparisons ?? []), comparison].slice(-30) }));
  return { id: comparison.id, ranked };
}

// ---------------------------------------------------------------- style and look book

export async function saveStyle(ctx: Context, input: Partial<StyleProfile>): Promise<StyleProfile> {
  const before = readIdeas(ctx).style ?? NO_STYLE;
  const style: StyleProfile = {
    ...before,
    ...(input.sizes ? { sizes: Object.fromEntries(Object.entries(input.sizes).slice(0, 12).map(([key, value]) => [need(key, '', 40), need(value, '', 20)])) } : {}),
    ...(input.colors ? { colors: list(input.colors) } : {}),
    ...(input.styles ? { styles: list(input.styles) } : {}),
    ...(input.brands ? { brands: list(input.brands) } : {}),
    ...(input.avoid ? { avoid: list(input.avoid) } : {}),
    ...(input.budgetCents !== undefined ? { budgetCents: Math.max(0, Math.round(input.budgetCents)) } : {}),
    ...(input.note !== undefined ? { note: need(input.note, '', 300) } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, style }));
  return style;
}

export async function addGarment(ctx: Context, input: Omit<Garment, 'id' | 'at'>): Promise<Garment> {
  const garment: Garment = {
    id: newId(),
    name: need(input.name, '¿Qué prenda es?', 120),
    kind: input.kind,
    ...(input.color ? { color: need(input.color, '', 40) } : {}),
    ...(input.style ? { style: need(input.style, '', 40) } : {}),
    ...(input.season ? { season: input.season } : {}),
    ...(input.photoUrl?.startsWith('https://') ? { photoUrl: input.photoUrl.slice(0, 1000) } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, garments: [...(doc.garments ?? []), garment].slice(-200) }));
  return garment;
}

export async function outfitsOf(ctx: Context, options: { occasion?: string; season?: Garment['season'] } = {}): Promise<Outfit[]> {
  const doc = readIdeas(ctx);
  const proposed = proposeOutfits(doc.garments ?? [], doc.style ?? NO_STYLE, options).map((one) => ({ ...one, at: ctx.now.toISOString() }));
  if (proposed.length)
    await edit(ctx, (stored) => {
      const saved = (stored.outfits ?? []).filter(({ saved }) => saved);
      const fresh = proposed.filter((one) => !saved.some(({ id }) => id === one.id));
      return { ...stored, outfits: [...saved, ...fresh].slice(-60) };
    });
  return proposed;
}

export async function saveOutfit(ctx: Context, id: string, saved: boolean): Promise<Outfit> {
  let found: Outfit | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    outfits: (doc.outfits ?? []).map((one) => {
      if (one.id !== id) return one;
      found = { ...one, ...(saved ? { saved: true as const } : { saved: undefined }) };
      return found;
    }),
  }));
  if (!found) throw new ToolError('Ese conjunto ya no está. Pídeme conjuntos otra vez.');
  return found;
}

// ---------------------------------------------------------------- price drop watching

export async function watchPrice(
  ctx: Context,
  input: { what: string; shop: string; paidEuros: number; boughtDay?: string; url?: string; claimDays?: number },
): Promise<PriceWatch> {
  const paidCents = centsOf(input.paidEuros);
  if (!paidCents) throw new ToolError('Falta cuánto pagaste por ello.');
  const boughtDay = input.boughtDay?.slice(0, 10) || dayOf(ctx.now, ctx.timeZone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(boughtDay)) throw new ToolError('El día de compra tiene que ser AAAA-MM-DD.');
  const watch: PriceWatch = {
    id: newId(),
    what: need(input.what, '¿Qué compraste?', 160),
    shop: need(input.shop, '¿Dónde lo compraste?', 80),
    paidCents,
    boughtDay,
    ...(input.url?.startsWith('https://') ? { url: input.url.slice(0, 1000) } : {}),
    ...(input.claimDays ? { claimDays: Math.min(365, Math.max(1, Math.round(input.claimDays))) } : {}),
    status: 'vigilando',
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, priceWatches: [...(doc.priceWatches ?? []), watch].slice(-60) }));
  return watch;
}

const findWatch = (ctx: Context, idOrWhat: string): PriceWatch => {
  const wanted = plain(idOrWhat);
  const found = (readIdeas(ctx).priceWatches ?? []).find((one) => one.id === idOrWhat || plain(one.what).includes(wanted));
  if (!found) throw new ToolError(`No vigilo ningún precio de «${idOrWhat}».`);
  return found;
};

async function patchWatch(ctx: Context, id: string, patch: Partial<PriceWatch>): Promise<PriceWatch> {
  let found: PriceWatch | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    priceWatches: (doc.priceWatches ?? []).map((one) => (one.id === id ? (found = { ...one, ...patch }) : one)),
  }));
  if (!found) throw new ToolError('Esa vigilancia ya no está.');
  return found;
}

/** The price it has now: he says it, or it is on the page of the shop. */
export async function recordPrice(ctx: Context, idOrWhat: string, currentEuros: number): Promise<{ watch: PriceWatch; claim: ReturnType<typeof dropClaim> }> {
  const watch = findWatch(ctx, idOrWhat);
  const currentCents = centsOf(currentEuros);
  if (!currentCents) throw new ToolError('Falta el precio de ahora.');
  const next = await patchWatch(ctx, watch.id, {
    currentCents,
    checkedAt: ctx.now.toISOString(),
    problem: undefined,
    status: currentCents < watch.paidCents ? 'bajada' : 'vigilando',
  });
  return { watch: next, claim: dropClaim(next, dayOf(ctx.now, ctx.timeZone)) };
}

const following = ({ status }: PriceWatch): boolean => status === 'vigilando' || status === 'bajada';

/** Reads the page of each thing he bought, when it has one. A page without a price says so in the watch and is tried again. */
export async function checkPrices(ctx: Context, which: (watch: PriceWatch) => boolean = () => true): Promise<{ seen: PriceWatch[]; lost: PriceWatch[]; noPage: PriceWatch[] }> {
  const all = (readIdeas(ctx).priceWatches ?? []).filter(following);
  const out = { seen: [] as PriceWatch[], lost: [] as PriceWatch[], noPage: all.filter(({ url }) => !url) };
  for (const watch of all.filter((one) => one.url && which(one)).slice(0, 5)) {
    try {
      const price = priceOn(await readPage(watch.url!), watch.what);
      if (price === null) throw new ToolError('No encuentro el precio en esa página.');
      out.seen.push((await recordPrice(ctx, watch.id, price)).watch);
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      out.lost.push(await patchWatch(ctx, watch.id, { checkedAt: ctx.now.toISOString(), problem: error.message.slice(0, 160) }));
    }
  }
  return out;
}

/** The text of the claim, for him to send to the shop. */
export async function claimDrop(ctx: Context, idOrWhat: string): Promise<{ watch: PriceWatch; done: string; draft: string }> {
  const watch = findWatch(ctx, idOrWhat);
  const claim = dropClaim(watch, dayOf(ctx.now, ctx.timeZone));
  if (!claim) throw new ToolError(`${watch.what} no ha bajado de los ${euros(watch.paidCents)} que pagaste, según el último precio.`);
  if (!claim.worth) throw new ToolError(`No compensa reclamar: ${claim.why}.`);
  const next = await patchWatch(ctx, watch.id, { status: 'reclamacion_propuesta' });
  return { watch: next, draft: claim.draft, done: `${claim.why.charAt(0).toUpperCase()}${claim.why.slice(1)}. Mándale esto a ${watch.shop} y dime «ya reclamé»: «${claim.draft}»` };
}

export const markClaimed = (ctx: Context, idOrWhat: string) => patchWatch(ctx, findWatch(ctx, idOrWhat).id, { status: 'reclamada_por_el' });
export const closeWatch = (ctx: Context, idOrWhat: string) => patchWatch(ctx, findWatch(ctx, idOrWhat).id, { status: 'cerrada' });

// ---------------------------------------------------------------- importing memory from another AI

export async function startMemoryImport(ctx: Context, source: string, text: string): Promise<MemoryImport> {
  if (!text?.trim()) throw new ToolError('Pega primero la respuesta de la otra IA con lo que sabe de ti.');
  if (text.length > 60_000) throw new ToolError('Eso es demasiado largo: pega solo la parte con lo que sabe de ti, hasta 60.000 caracteres.');
  const existing = ctx.docs.read('memory', NO_MEMORY).facts.map(({ text: fact }) => fact);
  const { candidates, secretsLeftOut } = parseMemoryImport(text, source, existing);
  if (!candidates.length) throw new ToolError('De ese texto no sale nada que recordar línea a línea. Pega la respuesta tal cual, con sus puntos o guiones.');
  const imported: MemoryImport = {
    id: newId(),
    source: need(source || 'otra IA', '¿De qué IA viene?', 60),
    at: ctx.now.toISOString(),
    candidates,
    secretsLeftOut,
    status: 'esperando_eleccion',
  };
  await edit(ctx, (doc) => ({ ...doc, imports: [...(doc.imports ?? []), imported].slice(-20) }));
  return imported;
}

const findImport = (ctx: Context, id?: string): MemoryImport => {
  const imports = readIdeas(ctx).imports ?? [];
  const found = id ? imports.find((one) => one.id === id) : [...imports].reverse().find(({ status }) => status === 'esperando_eleccion');
  if (!found) throw new ToolError('No hay ninguna importación de memoria esperando tu elección.');
  return found;
};

/** He ticks what to remember. Facts keep author and date; undo removes exactly those. */
export async function chooseMemoryImport(ctx: Context, id: string | undefined, selectedIds: string[]): Promise<MemoryImport> {
  const imported = findImport(ctx, id);
  if (imported.status !== 'esperando_eleccion') throw new ToolError('Esa importación ya se guardó o se deshizo.');
  const chosen = imported.candidates.filter((one) => selectedIds.includes(one.id));
  if (!chosen.length) throw new ToolError('No has marcado nada que recordar.');
  const facts = chosen.map((one) => ({
    id: newId(),
    text: one.text,
    at: ctx.now.toISOString(),
    by: `importado de ${imported.source}, elegido por Eneko`,
  }));
  await ctx.docs.update('memory', NO_MEMORY, (doc) => ({ facts: [...doc.facts, ...facts].slice(-500) }));
  let saved: MemoryImport | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    imports: (doc.imports ?? []).map((one) =>
      one.id === imported.id
        ? (saved = {
            ...one,
            status: 'guardada' as const,
            factIds: facts.map(({ id: factId }) => factId),
            candidates: one.candidates.map((candidate) => ({ ...candidate, selected: selectedIds.includes(candidate.id) })),
          })
        : one,
    ),
  }));
  return saved!;
}

export async function undoMemoryImport(ctx: Context, id?: string): Promise<MemoryImport> {
  const imports = readIdeas(ctx).imports ?? [];
  const imported = id ? imports.find((one) => one.id === id) : [...imports].reverse().find(({ status }) => status === 'guardada');
  if (!imported || imported.status !== 'guardada') throw new ToolError('No hay ninguna importación guardada que deshacer.');
  const drop = new Set(imported.factIds ?? []);
  await ctx.docs.update('memory', NO_MEMORY, (doc) => ({ facts: doc.facts.filter((fact) => !drop.has(fact.id)) }));
  let undone: MemoryImport | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    imports: (doc.imports ?? []).map((one) => (one.id === imported.id ? (undone = { ...one, status: 'deshecha' as const }) : one)),
  }));
  return undone!;
}

// ---------------------------------------------------------------- morning refresh and heartbeat

/** Weather for the newspaper, cached for the day. Without a city, said plainly. */
export async function refreshWeather(ctx: Context): Promise<string | null> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const doc = readIdeas(ctx);
  if (doc.weatherDay === today && doc.weather) return doc.weather;
  const city = cityOf(ctx);
  if (!city) return null;
  try {
    const found = await forecast(city, ctx);
    const day = found.days.find(({ date }) => date === today) ?? found.days[0];
    if (!day) return null;
    const sky = { sol: 'sol', nubes: 'nubes', lluvia: 'lluvia', nieve: 'nieve', tormenta: 'tormenta', niebla: 'niebla' }[day.sky];
    const weather = `${found.place}: ${sky}, entre ${day.min}° y ${day.max}°, probabilidad de lluvia ${day.rain}%.`;
    await edit(ctx, (stored) => ({ ...stored, weatherDay: today, weather }));
    return weather;
  } catch {
    return null;
  }
}

export async function refreshMorning(ctx: Context): Promise<void> {
  await refreshWeather(ctx);
  await edit(ctx, (doc) => ({ ...doc, panelDay: dayOf(ctx.now, ctx.timeZone), panelAt: ctx.now.toISOString() }));
}

/**
 * Heartbeat beat: from 7:00 the panel and newspaper refresh once a day;
 * renewals within 3 days are told once; the pages of what he bought are read
 * once a day. Each feature switch gates its part, and the
 * gentle stop already pauses the beat in tick.ts.
 */
export async function tickIdeas(ctx: Context): Promise<boolean> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const doc = readIdeas(ctx);
  let did = false;
  if (!isOff(ctx, 'panel') && wall(ctx.now, ctx.timeZone).hh >= 7 && doc.panelDay !== today) {
    await refreshMorning(ctx);
    did = true;
  }
  if (!isOff(ctx, 'suscripciones')) {
    const told = new Set(readIdeas(ctx).toldRenewals ?? []);
    const soon = subscriptionsOf(ctx).filter(
      ({ id, nextDue, status }) => nextDue && status === 'detectada' && !told.has(`${id}|${nextDue}`) && (nextDue === today || nextDue === addDays(today, 3)),
    );
    if (soon.length) {
      await edit(ctx, (stored) => ({ ...stored, toldRenewals: [...(stored.toldRenewals ?? []), ...soon.map(({ id, nextDue }) => `${id}|${nextDue}`)].slice(-60) }));
      await ctx.notify({
        id: `renovaciones-${today}`,
        title: 'Suscripciones que se renuevan',
        text: soon.map((one) => `${one.who} se renueva el ${one.nextDue}${one.cents !== undefined ? ` por ${euros(one.cents)}` : ''}${one.annualCents ? ` (${euros(one.annualCents)} al año)` : ''}. Si no la quieres, dime «cancela ${one.who}» y te pido el sí antes de nada.`).join('\n'),
        sensitive: true,
      });
      did = true;
    }
  }
  if (!isOff(ctx, 'vigilancia_precios') && wall(ctx.now, ctx.timeZone).hh >= 9) {
    // Once a day, and only while the shop still lets him claim.
    const { seen } = await checkPrices(ctx, ({ checkedAt, boughtDay, claimDays }) => (!checkedAt || dayOf(checkedAt, ctx.timeZone) < today) && today <= addDays(boughtDay, claimDays ?? 30));
    did ||= seen.length > 0;
    for (const watch of seen) {
      const claim = dropClaim(watch, today);
      if (claim?.worth)
        await ctx.notify({
          id: `bajada-${watch.id}-${watch.currentCents}`,
          title: `${watch.what} ha bajado`,
          text: `Pagaste ${euros(watch.paidCents)} en ${watch.shop} y ahora está a ${euros(watch.currentCents!)}: ${claim.why}.`,
          buttons: [{ label: 'Prepárame la reclamación', say: `Prepárame la reclamación de ${watch.what}` }],
        });
    }
  }
  return did;
}
