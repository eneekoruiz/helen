/**
 * Ideas B on the server (lote 8). One hidden document `ideasb`. Travel,
 * tariffs and insurance offers come from him, from Helen or from a configured
 * public source; without one the search is delegated to Helen's queue (phase
 * 6), never invented. Booking, switching provider and cancelling never happen
 * here: with his yes they become an order that stops before paying, or a
 * proposal with the link for him to finish, and the state only says
 * «reservada» or «cambiado» when he says it is done. Savings cuts are
 * proposals over his real accounts; accepting one only marks it. Habit
 * warnings go out before the trigger, a relapse is noted without punishment,
 * and dependence or symptoms are sent to a professional.
 */
import { daysBetweenDays, plain } from '../lib/hogar.ts';
import {
  bookingProposalText,
  compareCarInsurance,
  compareTariffs,
  compareTravel,
  euros,
  flightChange,
  flightWatchText,
  habitDayText,
  habitPattern,
  habitReferral,
  habitView,
  habitWarningText,
  isDay,
  itineraryText,
  parseCarCoverage,
  parseInternetBill,
  savingsPlan,
  travelModeNote,
  TRAVEL_KINDS,
  type CarPolicy,
  type CarQuote,
  type CutSuggestion,
  type FlightStatus,
  type FlightUpdate,
  type FlightWatch,
  type HabitDay,
  type HabitPlan,
  type IdeasBView,
  type InternetBill,
  type Itinerary,
  type ItineraryItem,
  type RankedQuote,
  type RankedTariff,
  type RankedTravel,
  type SavingsGoal,
  type TariffOffer,
  type TravelComparison,
  type TravelKind,
  type TravelOffer,
  type TravelSource,
} from '../lib/ideasB.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { lifeMode, pausing } from './equipo.ts';
import { featureGate } from './ideas.ts';
import { readMoney } from './money.ts';
import { delegateToHelen } from './permisos.ts';
import { isOff } from './switches.ts';
import { addDays, dayOf, wall } from './time.ts';
import { ToolError } from './tool.ts';
import { readTrips } from './trips.ts';

export { featureGate };

export interface IdeasBDoc {
  sources?: TravelSource[];
  comparisons?: TravelComparison[];
  itineraries?: Itinerary[];
  flightWatches?: FlightWatch[];
  savingsGoals?: SavingsGoal[];
  decidedCuts?: Record<string, CutSuggestion['status']>;
  internetBill?: InternetBill;
  tariffOffers?: TariffOffer[];
  internetStatus?: string;
  carPolicy?: CarPolicy;
  carQuotes?: CarQuote[];
  carStatus?: string;
  habits?: HabitPlan[];
  habitMoments?: Record<string, Array<{ at: string; context?: string }>>;
  told?: string[];
}
export const NO_IDEASB: IdeasBDoc = {};
export const readIdeasB = (ctx: Pick<Context, 'docs'>): IdeasBDoc => ctx.docs.read('ideasb', NO_IDEASB);
const edit = (ctx: Pick<Context, 'docs'>, change: (doc: IdeasBDoc) => IdeasBDoc) => ctx.docs.update('ideasb', NO_IDEASB, change);
const need = (value: unknown, question: string, max = 200): string => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (!text) throw new ToolError(question);
  return text;
};
const list = (value: unknown, max = 20): string[] =>
  (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((one) => String(one).replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, max);
const centsOf = (eurosValue: unknown): number | undefined => {
  const value = Number(eurosValue);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : undefined;
};
const day = (value: unknown, question: string): string => {
  const text = String(value ?? '').slice(0, 10);
  if (!isDay(text)) throw new ToolError(question);
  return text;
};
const https = (url: unknown): string | undefined => {
  const text = String(url ?? '').trim().slice(0, 1000);
  return /^https:\/\/[^\s]+$/.test(text) ? text : undefined;
};
const timeOf = (ctx: Context): string => {
  const now = wall(ctx.now, ctx.timeZone);
  return `${String(now.hh).padStart(2, '0')}:${String(now.mm).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- the view

export function ideasBView(ctx: Context): IdeasBView {
  const today = dayOf(ctx.now, ctx.timeZone);
  const doc = readIdeasB(ctx);
  const money = readMoney(ctx);
  const itineraries = [...(doc.itineraries ?? [])].sort((a, b) => a.fromDay.localeCompare(b.fromDay));
  const nearest = itineraries.find(({ toDay }) => toDay >= today) ?? itineraries.at(-1);
  const missing: string[] = [];
  if (!(doc.sources ?? []).length)
    missing.push('Viajes sin fuentes configuradas: las ofertas las traes tú o se las encargo a Helen por su cola; Ellen no inventa precios ni disponibilidad.');
  missing.push('Reservar, pagar, cambiar de compañía o de seguro: Ellen compara y propone; con tu sí lo prepara Helen parando antes de pagar, o lo terminas tú. Nunca sola.');
  if (!doc.internetBill) missing.push('Internet: sin tu factura o tus datos actuales no comparo tarifas a ciegas.');
  if (!doc.carPolicy) missing.push('Seguro de coche: sin tu póliza actual (coberturas campo a campo) no digo «misma cobertura por menos».');
  return {
    sources: doc.sources ?? [],
    comparisons: [...(doc.comparisons ?? [])].slice(-10).reverse(),
    itineraries: itineraries.map((itinerary) => ({ itinerary, ...itineraryText(itinerary) })),
    modeNote: travelModeNote(nearest, lifeMode(ctx), today),
    flightWatches: [...(doc.flightWatches ?? [])].sort((a, b) => a.day.localeCompare(b.day)),
    savings: (doc.savingsGoals ?? [])
      .filter(({ status }) => status !== 'pausada')
      .map((goal) => savingsPlan(goal, { movements: money.movements, fixed: money.fixed, today }, doc.decidedCuts ?? {})),
    internet: {
      ...(doc.internetBill ? { bill: doc.internetBill } : {}),
      ranked: doc.internetBill ? compareTariffs(doc.internetBill, doc.tariffOffers ?? [], today) : [],
      ...(doc.internetStatus ? { status: doc.internetStatus } : {}),
    },
    car: {
      ...(doc.carPolicy ? { policy: doc.carPolicy } : {}),
      ranked: doc.carPolicy ? compareCarInsurance(doc.carPolicy, doc.carQuotes ?? []) : [],
      ...(doc.carStatus ? { status: doc.carStatus } : {}),
    },
    habits: (doc.habits ?? []).map((plan) => habitView(plan, today, timeOf(ctx))),
    missing,
  };
}

// ---------------------------------------------------------------- travel sources and search

export async function addTravelSource(
  ctx: Context,
  input: { name: string; kind?: TravelKind | 'todo'; searchUrl?: string; note?: string },
): Promise<TravelSource> {
  const name = need(input.name, '¿Qué fuente es?', 80);
  let searchUrl: string | undefined;
  if (input.searchUrl?.trim()) {
    const url = URL.parse(input.searchUrl.trim().replace('{q}', 'prueba'));
    if (!url || url.protocol !== 'https:' || url.username || url.password)
      throw new ToolError('La dirección de búsqueda tiene que ser https, sin usuario ni contraseña dentro. Usa {q} donde va lo que se busca.');
    if (!input.searchUrl.includes('{q}')) throw new ToolError('Pon {q} en la dirección donde va el texto a buscar.');
    searchUrl = input.searchUrl.trim().slice(0, 600);
  }
  const source: TravelSource = {
    id: newId(),
    name,
    kind: input.kind ?? 'todo',
    ...(searchUrl ? { searchUrl } : {}),
    ...(input.note ? { note: need(input.note, '', 200) } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, sources: [...(doc.sources ?? []).filter((one) => plain(one.name) !== plain(name)), source].slice(-30) }));
  return source;
}

export interface TravelSearchInput {
  kind: TravelKind;
  from?: string;
  to: string;
  checkIn: string;
  checkOut?: string;
  guests?: number;
  budgetEuros?: number;
  needs?: string[];
}

const searchOf = (ctx: Context, input: TravelSearchInput): TravelComparison => {
  const checkIn = day(input.checkIn, '¿Qué día? La fecha va como AAAA-MM-DD.');
  const checkOut = input.checkOut ? day(input.checkOut, 'La vuelta va como AAAA-MM-DD.') : undefined;
  if (checkOut && checkOut < checkIn) throw new ToolError('La vuelta es antes que la ida: revisa las fechas.');
  if (input.kind === 'hotel' && !checkOut) throw new ToolError('Para un hotel faltan las noches: dime entrada y salida.');
  return {
    id: newId(),
    kind: input.kind,
    ...(input.from ? { from: need(input.from, '', 80) } : {}),
    to: need(input.to, input.kind === 'vuelo' ? '¿Adónde vuelas?' : '¿Dónde?', 80),
    checkIn,
    ...(checkOut ? { checkOut } : {}),
    ...(input.guests ? { guests: Math.min(20, Math.max(1, Math.round(input.guests))) } : {}),
    ...(centsOf(input.budgetEuros) ? { budgetCents: centsOf(input.budgetEuros) } : {}),
    ...(input.needs?.length ? { needs: list(input.needs, 12) } : {}),
    ranked: [],
    status: 'buscando_helen',
    at: ctx.now.toISOString(),
  };
};

/** No offers yet: Helen searches with her connectors. Nothing is booked or held. */
export async function delegateTravelSearch(ctx: Context, input: TravelSearchInput): Promise<{ comparison: TravelComparison; done: string }> {
  const search = searchOf(ctx, input);
  const sources = (readIdeasB(ctx).sources ?? []).filter(({ kind }) => kind === 'todo' || kind === search.kind);
  await delegateToHelen(
    ctx,
    [
      `Busca ${TRAVEL_KINDS[search.kind]} para Eneko: ${search.from ? `${search.from} → ` : ''}${search.to}, ${search.checkOut ? `del ${search.checkIn} al ${search.checkOut}` : `el ${search.checkIn}`}${search.guests ? `, ${search.guests} personas` : ''}${search.budgetCents ? `, hasta ${euros(search.budgetCents)} en total` : ''}${search.needs?.length ? `. Necesita: ${search.needs.join(', ')}` : ''}.`,
      sources.length
        ? `Fuentes que Eneko configuró: ${sources.map(({ name, searchUrl }) => `${name}${searchUrl ? ` (${searchUrl})` : ''}`).join('; ')}.`
        : 'Sin fuentes configuradas en Ellen: usa tus conectores de viajes.',
      'Trae al menos tres ofertas con el TOTAL con tasas y cargos (di si el precio ya es final), política de cancelación con fecha, qué incluye, reseñas con su fuente si es hotel, escalas y duración si es vuelo, y depósito y km si es coche. Di de cada una si había disponibilidad al mirarla. No reserves ni pagues nada: la comparación vuelve a Ellen y Eneko decide.',
    ].join('\n'),
  );
  await edit(ctx, (doc) => ({ ...doc, comparisons: [...(doc.comparisons ?? []), search].slice(-30) }));
  return {
    comparison: search,
    done: `Búsqueda de ${TRAVEL_KINDS[search.kind]} en ${search.to} en la cola de Helen. Traerá ofertas con el total con tasas y la cancelación; no reserva nada sin tu sí.`,
  };
}

export interface TravelOfferInput {
  name: string;
  provider: string;
  euros: number;
  taxesEuros?: number;
  feesEuros?: number;
  totalIsFinal?: boolean;
  cancellation?: TravelOffer['cancellation'];
  cancelUntil?: string;
  refundNote?: string;
  perks?: string[];
  reviews?: TravelOffer['reviews'];
  stops?: number;
  durationMin?: number;
  departAt?: string;
  arriveAt?: string;
  depositEuros?: number;
  mileageKm?: number | 'ilimitado';
  url?: string;
  available?: boolean;
  note?: string;
  from?: TravelOffer['from'];
}

export async function compareTravelAndSave(
  ctx: Context,
  input: TravelSearchInput,
  offers: TravelOfferInput[],
): Promise<TravelComparison> {
  if (offers.length < 2) throw new ToolError('Para comparar hacen falta al menos dos ofertas con proveedor y precio. Sin ofertas, encárgaselo a Helen: no invento precios ni disponibilidad.');
  const search = searchOf(ctx, input);
  const nights = search.checkOut ? Math.max(1, daysBetweenDays(search.checkIn, search.checkOut)) : undefined;
  const cleanOffers: TravelOffer[] = offers.slice(0, 20).map((offer) => {
    const cents = centsOf(offer.euros);
    if (!cents) throw new ToolError(`La oferta de ${offer.provider || 'un proveedor'} no trae precio válido.`);
    return {
      id: newId(),
      kind: search.kind,
      name: need(offer.name, '¿Qué oferta es?', 160),
      provider: need(offer.provider, '¿Con qué proveedor?', 80),
      cents,
      ...(centsOf(offer.taxesEuros) ? { taxesCents: centsOf(offer.taxesEuros) } : {}),
      ...(centsOf(offer.feesEuros) ? { feesCents: centsOf(offer.feesEuros) } : {}),
      ...(offer.totalIsFinal ? { totalIsFinal: true as const } : {}),
      ...(nights ? { nights } : {}),
      cancellation: offer.cancellation ?? 'desconocida',
      ...(offer.cancelUntil && isDay(offer.cancelUntil) ? { cancelUntil: offer.cancelUntil } : {}),
      ...(offer.refundNote ? { refundNote: need(offer.refundNote, '', 160) } : {}),
      ...(offer.perks?.length ? { perks: list(offer.perks, 12) } : {}),
      ...(offer.reviews?.length ? { reviews: offer.reviews.slice(0, 10) } : {}),
      ...(offer.stops !== undefined ? { stops: Math.min(5, Math.max(0, Math.round(offer.stops))) } : {}),
      ...(offer.durationMin ? { durationMin: Math.min(3000, Math.round(offer.durationMin)) } : {}),
      ...(offer.departAt ? { departAt: need(offer.departAt, '', 40) } : {}),
      ...(offer.arriveAt ? { arriveAt: need(offer.arriveAt, '', 40) } : {}),
      ...(centsOf(offer.depositEuros) ? { depositCents: centsOf(offer.depositEuros) } : {}),
      ...(offer.mileageKm !== undefined ? { mileageKm: offer.mileageKm } : {}),
      ...(https(offer.url) ? { url: https(offer.url) } : {}),
      ...(offer.available !== undefined ? { available: offer.available } : {}),
      ...(offer.note ? { note: need(offer.note, '', 200) } : {}),
      at: ctx.now.toISOString(),
      from: offer.from ?? 'dicho',
    };
  });
  const comparison: TravelComparison = {
    ...search,
    ranked: compareTravel(cleanOffers, { nights, budgetCents: search.budgetCents, needs: search.needs }),
    status: 'comparada',
  };
  await edit(ctx, (doc) => ({
    ...doc,
    comparisons: [
      ...(doc.comparisons ?? []).filter(
        (one) => !(one.status === 'buscando_helen' && one.kind === comparison.kind && plain(one.to) === plain(comparison.to) && one.checkIn === comparison.checkIn),
      ),
      comparison,
    ].slice(-30),
  }));
  return comparison;
}

const findComparison = (ctx: Context, id?: string): TravelComparison => {
  const comparisons = (readIdeasB(ctx).comparisons ?? []).filter(({ ranked }) => ranked.length);
  const found = id ? comparisons.find((one) => one.id === id) : comparisons.at(-1);
  if (!found) throw new ToolError('No hay ninguna comparación de viaje guardada. Primero busca o compara ofertas.');
  return found;
};
export const travelProposal = (ctx: Context, comparisonId?: string, offerId?: string): { comparison: TravelComparison; offer: RankedTravel; text: string } => {
  const comparison = findComparison(ctx, comparisonId);
  const offer = comparison.ranked.find(({ id }) => id === offerId) ?? comparison.ranked[0]!;
  return { comparison, offer, text: bookingProposalText(comparison, offer) };
};

async function patchComparison(ctx: Context, id: string, patch: Partial<TravelComparison>): Promise<TravelComparison> {
  let found: TravelComparison | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    comparisons: (doc.comparisons ?? []).map((one) => (one.id === id ? (found = { ...one, ...patch }) : one)),
  }));
  if (!found) throw new ToolError('Esa comparación ya no está.');
  return found;
}

/**
 * With his yes already checked by the caller: Helen prepares the booking and
 * stops before paying with the exact total, or it stays proposed with the
 * link for him. She never pays and never says it is booked.
 */
export async function delegateBooking(
  ctx: Context,
  comparisonId: string | undefined,
  offerId: string | undefined,
  via: 'helen' | 'yo',
): Promise<{ comparison: TravelComparison; done: string }> {
  const { comparison, offer, text } = travelProposal(ctx, comparisonId, offerId);
  if (comparison.status === 'reservada_por_el') throw new ToolError('Eso ya consta reservado por ti.');
  if (via === 'yo') {
    const next = await patchComparison(ctx, comparison.id, { status: 'propuesta', chosenOfferId: offer.id });
    return {
      comparison: next,
      done: `${text}${offer.url ? ` Se reserva en ${offer.url} con tu cuenta.` : ' La oferta no traía enlace: entra en la página del proveedor.'} Cuando lo hagas dime «ya reservé» y lo apunto en el itinerario.`,
    };
  }
  await delegateToHelen(
    ctx,
    [
      `Prepara esta reserva para Eneko, que ya dijo que sí: ${text}`,
      offer.url ? `Enlace de la oferta: ${offer.url}` : 'La oferta no traía enlace: búscala en el proveedor.',
      'Reglas: para ANTES de pagar, con el total exacto en pantalla, y pídele el sí final. Si el total cambia, si no hay disponibilidad o si pide datos que no tienes, para y pregúntale. Nunca pagues tú ni aceptes extras sin su sí. Deja el resultado en la cola para que Ellen lo apunte en el itinerario.',
    ].join('\n'),
  );
  const next = await patchComparison(ctx, comparison.id, { status: 'delegada_helen', chosenOfferId: offer.id });
  return {
    comparison: next,
    done: `Reserva de ${offer.name} (${euros(offer.totalCents)} con tasas) en la cola de Helen, con tu sí. Parará antes de pagar con el total exacto; no consta reservada hasta confirmarlo.`,
  };
}

export const markBooked = (ctx: Context, comparisonId?: string) =>
  patchComparison(ctx, findComparison(ctx, comparisonId).id, { status: 'reservada_por_el' });
export const discardComparison = (ctx: Context, comparisonId?: string) =>
  patchComparison(ctx, findComparison(ctx, comparisonId).id, { status: 'descartada' });

// ---------------------------------------------------------------- itinerary

export async function saveItinerary(
  ctx: Context,
  input: { name: string; fromDay: string; toDay: string; tripId?: string },
): Promise<Itinerary> {
  const fromDay = day(input.fromDay, 'El primer día va como AAAA-MM-DD.');
  const toDay = day(input.toDay, 'El último día va como AAAA-MM-DD.');
  if (toDay < fromDay) throw new ToolError('El itinerario termina antes de empezar.');
  const name = need(input.name, '¿Cómo se llama el viaje?', 80);
  const trip = input.tripId
    ? readTrips(ctx).find(({ id }) => id === input.tripId)
    : readTrips(ctx).find((one) => plain(one.name) === plain(name) || (one.from <= toDay && one.to >= fromDay));
  const existing = (readIdeasB(ctx).itineraries ?? []).find((one) => plain(one.name) === plain(name) && one.fromDay === fromDay);
  const itinerary: Itinerary = {
    id: existing?.id ?? newId(),
    name,
    fromDay,
    toDay,
    ...(trip ? { tripId: trip.id } : {}),
    items: existing?.items ?? [],
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({
    ...doc,
    itineraries: [...(doc.itineraries ?? []).filter(({ id }) => id !== itinerary.id), itinerary].slice(-20),
  }));
  return itinerary;
}

const findItinerary = (ctx: Context, idOrName?: string): Itinerary => {
  const all = readIdeasB(ctx).itineraries ?? [];
  const today = dayOf(ctx.now, ctx.timeZone);
  const found = idOrName
    ? all.find((one) => one.id === idOrName || plain(one.name).includes(plain(idOrName)))
    : (all.find(({ toDay }) => toDay >= today) ?? all.at(-1));
  if (!found) throw new ToolError(idOrName ? `No tengo itinerario de «${idOrName}».` : 'No hay ningún itinerario guardado todavía.');
  return found;
};

export async function addItineraryItem(
  ctx: Context,
  itineraryIdOrName: string | undefined,
  input: Omit<ItineraryItem, 'id' | 'status'> & { status?: ItineraryItem['status'] },
): Promise<{ itinerary: Itinerary; item: ItineraryItem }> {
  const itinerary = findItinerary(ctx, itineraryIdOrName);
  const item: ItineraryItem = {
    id: newId(),
    day: day(input.day, 'El día va como AAAA-MM-DD.'),
    ...(input.time && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time) ? { time: input.time } : {}),
    kind: input.kind,
    title: need(input.title, '¿Qué apunto en el itinerario?', 160),
    ...(input.detail ? { detail: need(input.detail, '', 240) } : {}),
    ...(input.place ? { place: need(input.place, '', 120) } : {}),
    ...(input.ref ? { ref: need(input.ref, '', 60) } : {}),
    ...(https(input.url) ? { url: https(input.url) } : {}),
    status: input.status ?? 'propuesto',
  };
  let next: Itinerary | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    itineraries: (doc.itineraries ?? []).map((one) =>
      one.id === itinerary.id ? (next = { ...one, items: [...one.items, item].slice(-120) }) : one,
    ),
  }));
  return { itinerary: next!, item };
}

export async function setItineraryItem(
  ctx: Context,
  itineraryIdOrName: string | undefined,
  itemIdOrTitle: string,
  status: ItineraryItem['status'] | 'borrar',
): Promise<Itinerary> {
  const itinerary = findItinerary(ctx, itineraryIdOrName);
  const item = itinerary.items.find((one) => one.id === itemIdOrTitle || plain(one.title).includes(plain(itemIdOrTitle)));
  if (!item) throw new ToolError(`En el itinerario de ${itinerary.name} no está «${itemIdOrTitle}».`);
  let next: Itinerary | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    itineraries: (doc.itineraries ?? []).map((one) =>
      one.id === itinerary.id
        ? (next = {
            ...one,
            items: status === 'borrar' ? one.items.filter(({ id }) => id !== item.id) : one.items.map((entry) => (entry.id === item.id ? { ...entry, status } : entry)),
          })
        : one,
    ),
  }));
  return next!;
}

// ---------------------------------------------------------------- flight tracking

export async function watchFlight(
  ctx: Context,
  input: { code: string; day: string; from?: string; to?: string; scheduledDepart?: string; scheduledArrive?: string },
): Promise<FlightWatch> {
  const watch: FlightWatch = {
    id: newId(),
    code: need(input.code, '¿Qué vuelo es? El código, como IB3456.', 20).toUpperCase().replace(/\s+/g, ''),
    day: day(input.day, 'El día del vuelo va como AAAA-MM-DD.'),
    ...(input.from ? { from: need(input.from, '', 40) } : {}),
    ...(input.to ? { to: need(input.to, '', 40) } : {}),
    ...(input.scheduledDepart ? { scheduledDepart: need(input.scheduledDepart, '', 40) } : {}),
    ...(input.scheduledArrive ? { scheduledArrive: need(input.scheduledArrive, '', 40) } : {}),
    status: 'programado',
    history: [],
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({
    ...doc,
    flightWatches: [...(doc.flightWatches ?? []).filter((one) => !(one.code === watch.code && one.day === watch.day)), watch].slice(-30),
  }));
  return watch;
}

const findFlight = (ctx: Context, idOrCode?: string): FlightWatch => {
  const all = (readIdeasB(ctx).flightWatches ?? []).filter(({ done }) => !done);
  const found = idOrCode
    ? all.find((one) => one.id === idOrCode || one.code === idOrCode.toUpperCase().replace(/\s+/g, ''))
    : all.filter(({ day: flightDay }) => flightDay >= dayOf(ctx.now, ctx.timeZone)).sort((a, b) => a.day.localeCompare(b.day))[0] ?? all.at(-1);
  if (!found) throw new ToolError(idOrCode ? `No vigilo el vuelo «${idOrCode}».` : 'No vigilo ningún vuelo todavía.');
  return found;
};

/** A reading from him, from Helen or from a configured source. Important changes are told once. */
export async function recordFlightUpdate(
  ctx: Context,
  idOrCode: string | undefined,
  input: Omit<FlightUpdate, 'at'>,
): Promise<{ watch: FlightWatch; change: ReturnType<typeof flightChange> }> {
  const watch = findFlight(ctx, idOrCode);
  const update: FlightUpdate = {
    at: ctx.now.toISOString(),
    status: input.status,
    ...(input.depart ? { depart: need(input.depart, '', 40) } : {}),
    ...(input.arrive ? { arrive: need(input.arrive, '', 40) } : {}),
    ...(input.gate ? { gate: need(input.gate, '', 20) } : {}),
    ...(input.terminal ? { terminal: need(input.terminal, '', 20) } : {}),
    ...(input.note ? { note: need(input.note, '', 240) } : {}),
    source: need(input.source || 'tú', '', 60),
  };
  const change = flightChange(watch, update);
  let next: FlightWatch | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    flightWatches: (doc.flightWatches ?? []).map((one) =>
      one.id === watch.id
        ? (next = {
            ...one,
            status: update.status === 'desconocido' ? one.status : update.status,
            ...(update.depart ? { depart: update.depart } : {}),
            ...(update.arrive ? { arrive: update.arrive } : {}),
            ...(update.gate ? { gate: update.gate } : {}),
            ...(update.terminal ? { terminal: update.terminal } : {}),
            lastCheckedAt: update.at,
            history: [...one.history, update].slice(-40),
            ...(['aterrizado', 'cancelado'].includes(update.status) && update.at.slice(0, 10) > one.day ? { done: true as const } : {}),
          })
        : one,
    ),
  }));
  if (change.important && update.source !== 'tú')
    await ctx.notify({ id: `vuelo-${watch.id}-${update.at}`, title: `Vuelo ${watch.code}`, text: change.text, sensitive: true });
  return { watch: next!, change };
}

/** Ask Helen to check the flights with her connectors. One order for all of them. */
export async function delegateFlightCheck(ctx: Context, idOrCode?: string): Promise<string> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const watches = idOrCode
    ? [findFlight(ctx, idOrCode)]
    : (readIdeasB(ctx).flightWatches ?? []).filter(({ done, day: flightDay }) => !done && flightDay >= today && flightDay <= addDays(today, 2));
  if (!watches.length) throw new ToolError('No hay vuelos vigilados que revisar.');
  const sources = (readIdeasB(ctx).sources ?? []).filter(({ kind }) => kind === 'todo' || kind === 'vuelo');
  await delegateToHelen(
    ctx,
    [
      'Revisa el estado de estos vuelos de Eneko y deja el resultado en la cola para que Ellen lo apunte y le avise si cambia algo:',
      ...watches.map((one) => `- ${flightWatchText(one)}`),
      sources.length ? `Fuentes que Eneko configuró: ${sources.map(({ name, searchUrl }) => `${name}${searchUrl ? ` (${searchUrl})` : ''}`).join('; ')}.` : 'Sin fuente configurada en Ellen: usa tus conectores de vuelos.',
      'Di estado, hora de salida y llegada, terminal y puerta si constan, y de dónde sale cada dato. Si no encuentras un vuelo, dilo: no inventes su estado.',
    ].join('\n'),
  );
  const asked = new Set(watches.map(({ id }) => id));
  await edit(ctx, (doc) => ({
    ...doc,
    flightWatches: (doc.flightWatches ?? []).map((one) => (asked.has(one.id) ? { ...one, checkAskedAt: ctx.now.toISOString() } : one)),
  }));
  return `Revisión de ${watches.length} vuelo${watches.length === 1 ? '' : 's'} en la cola de Helen. Si cambia la hora, la puerta o se cancela, te aviso.`;
}

export const closeFlightWatch = async (ctx: Context, idOrCode?: string): Promise<FlightWatch> => {
  const watch = findFlight(ctx, idOrCode);
  let next: FlightWatch | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    flightWatches: (doc.flightWatches ?? []).map((one) => (one.id === watch.id ? (next = { ...one, done: true as const }) : one)),
  }));
  return next!;
};

// ---------------------------------------------------------------- savings

export async function addSavingsGoal(
  ctx: Context,
  input: { name: string; targetEuros: number; savedEuros?: number; byDay?: string },
): Promise<SavingsGoal> {
  const targetCents = centsOf(input.targetEuros);
  if (!targetCents) throw new ToolError('¿Cuánto quieres ahorrar en total?');
  const goal: SavingsGoal = {
    id: newId(),
    name: need(input.name, '¿Para qué ahorras?', 80),
    targetCents,
    savedCents: centsOf(input.savedEuros) ?? 0,
    ...(input.byDay ? { byDay: day(input.byDay, 'La fecha va como AAAA-MM-DD.') } : {}),
    status: 'activa',
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, savingsGoals: [...(doc.savingsGoals ?? []), goal].slice(-20) }));
  return goal;
}

const findGoal = (ctx: Context, idOrName?: string): SavingsGoal => {
  const all = readIdeasB(ctx).savingsGoals ?? [];
  const found = idOrName ? all.find((one) => one.id === idOrName || plain(one.name).includes(plain(idOrName))) : all.filter(({ status }) => status === 'activa').at(-1);
  if (!found) throw new ToolError(idOrName ? `No tengo el objetivo «${idOrName}».` : 'No hay ningún objetivo de ahorro activo.');
  return found;
};

async function patchGoal(ctx: Context, id: string, patch: Partial<SavingsGoal>): Promise<SavingsGoal> {
  let found: SavingsGoal | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    savingsGoals: (doc.savingsGoals ?? []).map((one) => (one.id === id ? (found = { ...one, ...patch }) : one)),
  }));
  if (!found) throw new ToolError('Ese objetivo ya no está.');
  return found;
}

/** He notes what he has put aside. Ellen does not move money: there is no bank connector to move it with. */
export async function addSaved(ctx: Context, idOrName: string | undefined, eurosValue: number): Promise<SavingsGoal> {
  const goal = findGoal(ctx, idOrName);
  const cents = centsOf(eurosValue);
  if (!cents) throw new ToolError('¿Cuánto has apartado?');
  const savedCents = goal.savedCents + cents;
  return patchGoal(ctx, goal.id, { savedCents, status: savedCents >= goal.targetCents ? 'lograda' : 'activa' });
}
export const setGoalStatus = (ctx: Context, idOrName: string | undefined, status: SavingsGoal['status']) =>
  patchGoal(ctx, findGoal(ctx, idOrName).id, { status });

/** Accepting a cut only marks the proposal. Cancelling or lowering anything is his, or Helen's with his yes. */
export async function decideCut(ctx: Context, cutId: string, status: CutSuggestion['status']): Promise<void> {
  const plans = ideasBView(ctx).savings;
  if (!plans.some(({ cuts }) => cuts.some(({ id }) => id === cutId))) throw new ToolError(`No hay ningún recorte propuesto «${cutId}».`);
  await edit(ctx, (doc) => ({ ...doc, decidedCuts: { ...doc.decidedCuts, [cutId]: status } }));
}

// ---------------------------------------------------------------- internet bill and tariff

export async function saveInternetBill(
  ctx: Context,
  input: Partial<Omit<InternetBill, 'id' | 'at'>> & { text?: string; monthlyEuros?: number },
): Promise<{ bill: InternetBill; missing: string[] }> {
  const parsed = input.text ? parseInternetBill(input.text) : { bill: {}, missing: [] as string[] };
  const before = readIdeasB(ctx).internetBill;
  const monthlyCents = centsOf(input.monthlyEuros) ?? input.monthlyCents ?? parsed.bill.monthlyCents ?? before?.monthlyCents;
  if (!monthlyCents) throw new ToolError('Falta cuánto pagas al mes de internet. Pega la factura o dímelo.');
  const bill: InternetBill = {
    id: before?.id ?? newId(),
    provider: need(input.provider ?? parsed.bill.provider ?? before?.provider ?? '', '¿Con qué compañía estás?', 60),
    monthlyCents,
    ...(input.speedMbps ?? parsed.bill.speedMbps ?? before?.speedMbps ? { speedMbps: input.speedMbps ?? parsed.bill.speedMbps ?? before?.speedMbps } : {}),
    ...(input.uploadMbps ?? parsed.bill.uploadMbps ?? before?.uploadMbps ? { uploadMbps: input.uploadMbps ?? parsed.bill.uploadMbps ?? before?.uploadMbps } : {}),
    ...(input.includesMobile ?? parsed.bill.includesMobile ?? before?.includesMobile ? { includesMobile: true } : {}),
    ...(input.mobileGb ?? parsed.bill.mobileGb ?? before?.mobileGb ? { mobileGb: input.mobileGb ?? parsed.bill.mobileGb ?? before?.mobileGb } : {}),
    ...(input.permanenceUntil ?? parsed.bill.permanenceUntil ?? before?.permanenceUntil
      ? { permanenceUntil: input.permanenceUntil ?? parsed.bill.permanenceUntil ?? before?.permanenceUntil }
      : {}),
    ...(input.promoUntil ?? parsed.bill.promoUntil ? { promoUntil: input.promoUntil ?? parsed.bill.promoUntil } : {}),
    ...(input.promoMonthlyCents ?? parsed.bill.promoMonthlyCents ? { promoMonthlyCents: input.promoMonthlyCents ?? parsed.bill.promoMonthlyCents } : {}),
    ...(input.extras?.length ? { extras: list(input.extras, 10) } : before?.extras ? { extras: before.extras } : {}),
    at: ctx.now.toISOString(),
    source: input.text ? 'factura' : (input.source ?? 'dicho'),
  };
  await edit(ctx, (doc) => ({ ...doc, internetBill: bill }));
  const missing = [
    ...(bill.speedMbps ? [] : ['la velocidad de la fibra']),
    ...(bill.permanenceUntil ? [] : ['si tienes permanencia y hasta cuándo']),
  ];
  return { bill, missing };
}

export interface TariffInput {
  provider: string;
  monthlyEuros: number;
  speedMbps?: number;
  uploadMbps?: number;
  includesMobile?: boolean;
  mobileGb?: number;
  permanenceMonths?: number;
  installEuros?: number;
  promoMonths?: number;
  promoMonthlyEuros?: number;
  url?: string;
  from?: TariffOffer['from'];
}

export async function compareTariffsAndSave(ctx: Context, offers: TariffInput[]): Promise<RankedTariff[]> {
  const bill = readIdeasB(ctx).internetBill;
  if (!bill) throw new ToolError('Primero tu factura o tus datos actuales: sin eso no comparo a ciegas.');
  if (!offers.length) throw new ToolError('Sin ofertas no hay comparación. Encárgaselo a Helen: no invento tarifas.');
  const cleanOffers: TariffOffer[] = offers.slice(0, 20).map((offer) => {
    const monthlyCents = centsOf(offer.monthlyEuros);
    if (!monthlyCents) throw new ToolError(`La tarifa de ${offer.provider || 'una compañía'} no trae precio válido.`);
    return {
      id: newId(),
      provider: need(offer.provider, '¿Qué compañía?', 60),
      monthlyCents,
      ...(offer.speedMbps ? { speedMbps: Math.round(offer.speedMbps) } : {}),
      ...(offer.uploadMbps ? { uploadMbps: Math.round(offer.uploadMbps) } : {}),
      ...(offer.includesMobile ? { includesMobile: true } : {}),
      ...(offer.mobileGb ? { mobileGb: Math.round(offer.mobileGb) } : {}),
      ...(offer.permanenceMonths !== undefined ? { permanenceMonths: Math.min(36, Math.max(0, Math.round(offer.permanenceMonths))) } : {}),
      ...(centsOf(offer.installEuros) ? { installCents: centsOf(offer.installEuros) } : {}),
      ...(offer.promoMonths ? { promoMonths: Math.min(24, Math.round(offer.promoMonths)) } : {}),
      ...(centsOf(offer.promoMonthlyEuros) ? { promoMonthlyCents: centsOf(offer.promoMonthlyEuros) } : {}),
      ...(https(offer.url) ? { url: https(offer.url) } : {}),
      at: ctx.now.toISOString(),
      from: offer.from ?? 'dicho',
    };
  });
  await edit(ctx, (doc) => ({ ...doc, tariffOffers: cleanOffers }));
  return compareTariffs(bill, cleanOffers, dayOf(ctx.now, ctx.timeZone));
}

/** No offers yet: Helen looks for tariffs. Nothing is switched. */
export async function delegateTariffSearch(ctx: Context): Promise<string> {
  const bill = readIdeasB(ctx).internetBill;
  if (!bill) throw new ToolError('Primero tu factura o tus datos actuales: sin eso Helen buscaría a ciegas.');
  await delegateToHelen(
    ctx,
    [
      `Busca una tarifa de internet mejor para Eneko. Ahora paga ${euros(bill.monthlyCents)}/mes con ${bill.provider}${bill.speedMbps ? `, fibra ${bill.speedMbps} Mb` : ''}${bill.includesMobile ? `, con móvil${bill.mobileGb ? ` de ${bill.mobileGb} GB` : ''}` : ', sin móvil'}${bill.permanenceUntil ? `, permanencia hasta el ${bill.permanenceUntil}` : ''}.`,
      'Trae al menos tres ofertas con precio mensual, velocidad, móvil y GB, permanencia, instalación y promo con su duración, y el enlace de cada una. Igual o mejor que lo que tiene, o di en qué es peor. No contrates ni cambies nada: la propuesta vuelve a Ellen y Eneko decide.',
    ].join('\n'),
  );
  await edit(ctx, (doc) => ({ ...doc, internetStatus: 'buscando_helen' }));
  return 'Búsqueda de tarifa en la cola de Helen, con tu factura como referencia. No cambia nada sin tu sí.';
}

/** With his yes: the switch goes to Helen stopping before signing, or stays proposed for him. */
export async function proposeTariffSwitch(
  ctx: Context,
  offerId: string | undefined,
  via: 'helen' | 'yo',
): Promise<{ offer: RankedTariff; done: string }> {
  const view = ideasBView(ctx);
  const offer = view.internet.ranked.find(({ id }) => id === offerId) ?? view.internet.ranked[0];
  if (!offer || !view.internet.bill) throw new ToolError('No hay ninguna tarifa comparada que proponer. Primero compara ofertas.');
  const bill = view.internet.bill;
  if (via === 'yo') {
    await edit(ctx, (doc) => ({ ...doc, internetStatus: `propuesta:${offer.id}` }));
    return {
      offer,
      done: `Cambio a ${offer.provider} propuesto: ${offer.why}.${offer.warnings.length ? ` Ojo: ${offer.warnings.join('; ')}.` : ''}${offer.url ? ` Se contrata en ${offer.url}.` : ''} Cuando lo hagas dime «ya cambié de internet» y actualizo tu factura.`,
    };
  }
  await delegateToHelen(
    ctx,
    [
      `Prepara el cambio de internet de Eneko, que ya dijo que sí: de ${bill.provider} (${euros(bill.monthlyCents)}/mes) a ${offer.provider} (${euros(offer.monthlyCents)}/mes${offer.speedMbps ? `, ${offer.speedMbps} Mb` : ''}${offer.includesMobile ? `, con móvil${offer.mobileGb ? ` ${offer.mobileGb} GB` : ''}` : ''}). Primer año ${euros(offer.firstYearCents)}.`,
      offer.url ? `Enlace de la oferta: ${offer.url}` : 'La oferta no traía enlace: búscala en la compañía.',
      ...(offer.warnings.length ? [`Avisos ya dichos a Eneko: ${offer.warnings.join('; ')}.`] : []),
      'Reglas: para ANTES de contratar o firmar, con el precio final y la permanencia en pantalla, y pídele el sí final. Si el precio cambia, si hay penalización por su permanencia actual o si pide datos que no tienes, para y pregúntale. Nunca contrates sola. Deja el resultado en la cola.',
    ].join('\n'),
  );
  await edit(ctx, (doc) => ({ ...doc, internetStatus: `delegada_helen:${offer.id}` }));
  return { offer, done: `Cambio a ${offer.provider} en la cola de Helen, con tu sí. Parará antes de contratar; no consta cambiado hasta confirmarlo.` };
}

/** Only his word marks the switch done; the new tariff becomes his bill. */
export async function markTariffSwitched(ctx: Context, offerId?: string): Promise<InternetBill> {
  const view = ideasBView(ctx);
  const offer = view.internet.ranked.find(({ id }) => id === offerId) ?? view.internet.ranked[0];
  if (!offer) throw new ToolError('No hay ninguna tarifa comparada que dar por contratada.');
  const bill: InternetBill = {
    id: newId(),
    provider: offer.provider,
    monthlyCents: offer.monthlyCents,
    ...(offer.speedMbps ? { speedMbps: offer.speedMbps } : {}),
    ...(offer.uploadMbps ? { uploadMbps: offer.uploadMbps } : {}),
    ...(offer.includesMobile ? { includesMobile: true } : {}),
    ...(offer.mobileGb ? { mobileGb: offer.mobileGb } : {}),
    at: ctx.now.toISOString(),
    source: 'dicho',
  };
  await edit(ctx, (doc) => ({ ...doc, internetBill: bill, internetStatus: 'cambiado_por_el' }));
  return bill;
}

// ---------------------------------------------------------------- car insurance

export async function saveCarPolicy(
  ctx: Context,
  input: Partial<Omit<CarPolicy, 'id' | 'at'>> & { text?: string; annualEuros?: number },
): Promise<{ policy: CarPolicy; missing: string[] }> {
  const parsed = input.text ? parseCarCoverage(input.text) : undefined;
  const before = readIdeasB(ctx).carPolicy;
  const annualCents = centsOf(input.annualEuros) ?? input.annualCents ?? parsed?.annualCents ?? before?.annualCents;
  if (!annualCents) throw new ToolError('Falta la prima anual de tu seguro. Pega la póliza o dímela.');
  const policy: CarPolicy = {
    id: before?.id ?? newId(),
    insurer: need(input.insurer ?? parsed?.insurer ?? before?.insurer ?? '', '¿Con qué aseguradora estás?', 60),
    annualCents,
    ...(input.renewalDay ?? parsed?.renewalDay ?? before?.renewalDay ? { renewalDay: input.renewalDay ?? parsed?.renewalDay ?? before?.renewalDay } : {}),
    ...(input.car ?? before?.car ? { car: need(input.car ?? before?.car ?? '', '', 80) } : {}),
    coverage: input.coverage ?? parsed?.coverage ?? before?.coverage ?? { tipo: 'desconocido' },
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, carPolicy: policy }));
  return { policy, missing: parsed?.missing ?? [] };
}

export interface CarQuoteInput {
  insurer: string;
  annualEuros: number;
  coverage: CarQuote['coverage'];
  url?: string;
  note?: string;
  from?: CarQuote['from'];
}

export async function compareCarQuotesAndSave(ctx: Context, quotes: CarQuoteInput[]): Promise<RankedQuote[]> {
  const policy = readIdeasB(ctx).carPolicy;
  if (!policy) throw new ToolError('Primero tu póliza actual: sin sus coberturas no digo «misma cobertura por menos».');
  if (!quotes.length) throw new ToolError('Sin presupuestos no hay comparación. Encárgaselo a Helen: no invento primas.');
  const cleanQuotes: CarQuote[] = quotes.slice(0, 20).map((quote) => {
    const annualCents = centsOf(quote.annualEuros);
    if (!annualCents) throw new ToolError(`El presupuesto de ${quote.insurer || 'una aseguradora'} no trae prima válida.`);
    return {
      id: newId(),
      insurer: need(quote.insurer, '¿Qué aseguradora?', 60),
      annualCents,
      coverage: quote.coverage ?? { tipo: 'desconocido' },
      ...(https(quote.url) ? { url: https(quote.url) } : {}),
      ...(quote.note ? { note: need(quote.note, '', 200) } : {}),
      at: ctx.now.toISOString(),
      from: quote.from ?? 'dicho',
    };
  });
  await edit(ctx, (doc) => ({ ...doc, carQuotes: cleanQuotes }));
  return compareCarInsurance(policy, cleanQuotes);
}

/** No quotes yet: Helen asks for them with the same cover. Nothing is switched or cancelled. */
export async function delegateCarQuotes(ctx: Context): Promise<string> {
  const policy = readIdeasB(ctx).carPolicy;
  if (!policy) throw new ToolError('Primero tu póliza actual: sin sus coberturas Helen pediría presupuestos a ciegas.');
  await delegateToHelen(
    ctx,
    [
      `Busca un seguro de coche con la MISMA cobertura por menos para Eneko. Ahora paga ${euros(policy.annualCents)}/año con ${policy.insurer}${policy.car ? ` (${policy.car})` : ''}${policy.renewalDay ? `, renueva el ${policy.renewalDay}` : ''}.`,
      `Cobertura actual, campo a campo: ${JSON.stringify(policy.coverage)}.`,
      'Trae al menos tres presupuestos con prima anual y las mismas coberturas campo a campo (tipo, franquicia, asistencia y km, sustitución, lunas, robo, incendio, daños propios, defensa jurídica, ocupantes). Si una cobertura no consta, dilo como «sin dato», no la des por igual. No contrates ni canceles nada: la propuesta vuelve a Ellen y Eneko decide. Si piden datos personales que no tienes (matrícula, DNI, fecha de carné), para y pregúntale.',
    ].join('\n'),
  );
  await edit(ctx, (doc) => ({ ...doc, carStatus: 'buscando_helen' }));
  return 'Presupuestos de seguro en la cola de Helen, con tu cobertura campo a campo. No contrata ni cancela nada sin tu sí.';
}

/** With his yes: the switch goes to Helen stopping before signing, or stays proposed for him. */
export async function proposeCarSwitch(
  ctx: Context,
  quoteId: string | undefined,
  via: 'helen' | 'yo',
): Promise<{ quote: RankedQuote; done: string }> {
  const view = ideasBView(ctx);
  const quote = view.car.ranked.find(({ id }) => id === quoteId) ?? view.car.ranked[0];
  if (!quote || !view.car.policy) throw new ToolError('No hay ningún presupuesto comparado que proponer. Primero compara presupuestos.');
  const policy = view.car.policy;
  if (via === 'yo') {
    await edit(ctx, (doc) => ({ ...doc, carStatus: `propuesta:${quote.id}` }));
    return {
      quote,
      done: `Cambio a ${quote.insurer} propuesto: ${quote.why}.${quote.url ? ` Se contrata en ${quote.url}.` : ''} Ojo con no quedarte sin seguro entre uno y otro, y con avisar a ${policy.insurer} antes de la renovación${policy.renewalDay ? ` (${policy.renewalDay})` : ''}. Cuando lo hagas dime «ya cambié de seguro».`,
    };
  }
  await delegateToHelen(
    ctx,
    [
      `Prepara el cambio de seguro de coche de Eneko, que ya dijo que sí: de ${policy.insurer} (${euros(policy.annualCents)}/año) a ${quote.insurer} (${euros(quote.annualCents)}/año). ${quote.why}.`,
      quote.url ? `Enlace del presupuesto: ${quote.url}` : 'El presupuesto no traía enlace: búscalo en la aseguradora.',
      'Reglas: para ANTES de contratar, firmar o cancelar el actual, con la prima final y las coberturas en pantalla, y pídele el sí final. Que no se quede ni un día sin seguro. Si la prima cambia o piden datos que no tienes, para y pregúntale. Nunca contrates ni canceles sola. Deja el resultado en la cola.',
    ].join('\n'),
  );
  await edit(ctx, (doc) => ({ ...doc, carStatus: `delegada_helen:${quote.id}` }));
  return { quote, done: `Cambio de seguro a ${quote.insurer} en la cola de Helen, con tu sí. Parará antes de contratar o cancelar; no consta cambiado hasta confirmarlo.` };
}

export async function markCarSwitched(ctx: Context, quoteId?: string): Promise<CarPolicy> {
  const view = ideasBView(ctx);
  const quote = view.car.ranked.find(({ id }) => id === quoteId) ?? view.car.ranked[0];
  if (!quote) throw new ToolError('No hay ningún presupuesto comparado que dar por contratado.');
  const policy: CarPolicy = {
    id: newId(),
    insurer: quote.insurer,
    annualCents: quote.annualCents,
    ...(view.car.policy?.car ? { car: view.car.policy.car } : {}),
    coverage: quote.coverage,
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, carPolicy: policy, carStatus: 'cambiado_por_el' }));
  return policy;
}

// ---------------------------------------------------------------- breaking a habit

export async function addHabitPlan(
  ctx: Context,
  input: {
    habit: string;
    triggerTimes?: string[];
    triggerContexts?: string[];
    ifThen?: string;
    replacement?: string;
    leadMinutes?: number;
  },
): Promise<{ plan: HabitPlan; referral?: string }> {
  const habit = need(input.habit, '¿Qué hábito quieres romper?', 120);
  const triggerTimes = list(input.triggerTimes, 8).filter((time) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time));
  const triggerContexts = list(input.triggerContexts, 8);
  const replacement = input.replacement ? need(input.replacement, '', 160) : undefined;
  const ifThen = input.ifThen
    ? need(input.ifThen, '', 300)
    : `Si ${triggerContexts.length ? triggerContexts.join(' o ') : triggerTimes.length ? `llegan las ${triggerTimes.join(' o las ')}` : 'pica'}, entonces ${replacement ?? 'espero diez minutos y me lo pienso'}.`;
  const plan: HabitPlan = {
    id: newId(),
    habit,
    triggerTimes,
    triggerContexts,
    ifThen,
    ...(replacement ? { replacement } : {}),
    leadMinutes: Math.min(180, Math.max(1, Math.round(input.leadMinutes ?? 15))),
    startedDay: dayOf(ctx.now, ctx.timeZone),
    days: {},
    status: 'activo',
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({
    ...doc,
    habits: [...(doc.habits ?? []).filter((one) => plain(one.habit) !== plain(habit) || one.status === 'cerrado'), plan].slice(-20),
  }));
  const referral = habitReferral(habit, ifThen);
  return { plan, ...(referral ? { referral } : {}) };
}

const findHabit = (ctx: Context, idOrHabit?: string): HabitPlan => {
  const all = readIdeasB(ctx).habits ?? [];
  const found = idOrHabit
    ? all.find((one) => one.id === idOrHabit || plain(one.habit).includes(plain(idOrHabit)))
    : all.filter(({ status }) => status === 'activo').at(-1);
  if (!found) throw new ToolError(idOrHabit ? `No tengo el hábito «${idOrHabit}».` : 'No hay ningún hábito activo que romper.');
  return found;
};

async function patchHabit(ctx: Context, id: string, patch: Partial<HabitPlan>): Promise<HabitPlan> {
  let found: HabitPlan | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    habits: (doc.habits ?? []).map((one) => (one.id === id ? (found = { ...one, ...patch }) : one)),
  }));
  if (!found) throw new ToolError('Ese hábito ya no está.');
  return found;
}

export async function markHabitDay(
  ctx: Context,
  idOrHabit: string | undefined,
  value: HabitDay,
  forDay?: string,
): Promise<{ plan: HabitPlan; done: string }> {
  const plan = findHabit(ctx, idOrHabit);
  const today = dayOf(ctx.now, ctx.timeZone);
  const markedDay = forDay ? day(forDay, 'El día va como AAAA-MM-DD.') : today;
  if (markedDay > today) throw new ToolError('Ese día aún no ha llegado.');
  const next = await patchHabit(ctx, plan.id, { days: { ...plan.days, [markedDay]: value } });
  return { plan: next, done: habitDayText(next, value, today) };
}

export const setHabitStatus = (ctx: Context, idOrHabit: string | undefined, status: HabitPlan['status']) =>
  patchHabit(ctx, findHabit(ctx, idOrHabit).id, { status });

/** He notes a moment it bit; the pattern (hours, contexts) comes out of counting them. */
export async function noteHabitMoment(
  ctx: Context,
  idOrHabit: string | undefined,
  context?: string,
): Promise<{ plan: HabitPlan; pattern: ReturnType<typeof habitPattern> }> {
  const plan = findHabit(ctx, idOrHabit);
  const moment = { at: ctx.now.toISOString(), ...(context ? { context: need(context, '', 80) } : {}) };
  let moments: Array<{ at: string; context?: string }> = [];
  await edit(ctx, (doc) => {
    moments = [...(doc.habitMoments?.[plan.id] ?? []), moment].slice(-200);
    return { ...doc, habitMoments: { ...doc.habitMoments, [plan.id]: moments } };
  });
  return { plan, pattern: habitPattern(moments) };
}

export const habitPatternOf = (ctx: Context, idOrHabit?: string) => {
  const plan = findHabit(ctx, idOrHabit);
  return { plan, pattern: habitPattern(readIdeasB(ctx).habitMoments?.[plan.id] ?? []) };
};

// ---------------------------------------------------------------- heartbeat

/**
 * Heartbeat beat: flight checks for today and tomorrow go to Helen at most
 * every 3 hours; habit warnings go out in the minutes before the trigger,
 * once per trigger and day, and pause with the life modes (nobody insists in
 * a bad day); internet permanence, car renewal and a savings deadline are
 * told once, 30 or 7 days ahead. Each feature switch gates its part, and the
 * gentle stop already pauses the beat in tick.ts.
 */
export async function tickIdeasB(ctx: Context): Promise<boolean> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const doc = readIdeasB(ctx);
  let did = false;
  const told = new Set(doc.told ?? []);
  const markTold = async (keys: string[]) => {
    await edit(ctx, (stored) => ({ ...stored, told: [...(stored.told ?? []), ...keys].slice(-200) }));
    for (const key of keys) told.add(key);
  };

  if (!isOff(ctx, 'seguimiento_vuelos')) {
    const stale = (doc.flightWatches ?? []).filter(
      ({ done, day: flightDay, checkAskedAt, lastCheckedAt }) =>
        !done &&
        flightDay >= today &&
        flightDay <= addDays(today, 1) &&
        (!checkAskedAt || ctx.now.getTime() - Date.parse(checkAskedAt) > 3 * 3_600_000) &&
        (!lastCheckedAt || ctx.now.getTime() - Date.parse(lastCheckedAt) > 3 * 3_600_000),
    );
    if (stale.length && wall(ctx.now, ctx.timeZone).hh >= 6) {
      await delegateFlightCheck(ctx, stale[0]!.id);
      if (stale.length > 1) await delegateFlightCheck(ctx);
      did = true;
    }
  }

  if (!isOff(ctx, 'habitos') && !pausing(ctx)) {
    const nowTime = timeOf(ctx);
    for (const plan of doc.habits ?? []) {
      if (plan.status !== 'activo') continue;
      const view = habitView(plan, today, nowTime);
      const next = view.nextTrigger;
      if (!next || next.day !== today) continue;
      const key = `habito|${plan.id}|${today}|${next.time}`;
      // In the warning window: from warnAt until the trigger itself.
      if (nowTime >= next.warnAt && nowTime < next.time && !told.has(key)) {
        await markTold([key]);
        await ctx.notify({ id: key, title: `Antes de que pique: ${plan.habit}`, text: habitWarningText(plan, next.time), sensitive: true });
        did = true;
      }
    }
  }

  const notices: Array<{ key: string; title: string; text: string }> = [];
  if (!isOff(ctx, 'factura_internet') && doc.internetBill?.permanenceUntil) {
    const days = daysBetweenDays(today, doc.internetBill.permanenceUntil);
    if (days >= 0 && days <= 30)
      notices.push({
        key: `internet|${doc.internetBill.permanenceUntil}`,
        title: 'Tu permanencia de internet termina',
        text: `La permanencia con ${doc.internetBill.provider} termina el ${doc.internetBill.permanenceUntil}. Si quieres, te comparo tarifas con tu factura (${euros(doc.internetBill.monthlyCents)}/mes) antes de que renueve sola.`,
      });
  }
  if (!isOff(ctx, 'seguro_coche') && doc.carPolicy?.renewalDay) {
    const days = daysBetweenDays(today, doc.carPolicy.renewalDay);
    if (days >= 0 && days <= 30)
      notices.push({
        key: `seguro|${doc.carPolicy.renewalDay}`,
        title: 'Tu seguro de coche renueva',
        text: `El seguro con ${doc.carPolicy.insurer} (${euros(doc.carPolicy.annualCents)}/año) renueva el ${doc.carPolicy.renewalDay}. Si quieres, busco la misma cobertura por menos antes de que renueve solo; avisar a la aseguradora suele tener plazo, míralo en la póliza.`,
      });
  }
  if (!isOff(ctx, 'ahorro')) {
    for (const goal of doc.savingsGoals ?? []) {
      if (goal.status !== 'activa' || !goal.byDay) continue;
      const days = daysBetweenDays(today, goal.byDay);
      if (days >= 0 && days <= 7 && goal.savedCents < goal.targetCents)
        notices.push({
          key: `ahorro|${goal.id}|${goal.byDay}`,
          title: `Objetivo de ahorro: ${goal.name}`,
          text: `Quedan ${days} días para «${goal.name}» y te faltan ${euros(goal.targetCents - goal.savedCents)} de ${euros(goal.targetCents)}. Sin sermón: dime si apartas algo o movemos la fecha.`,
        });
    }
  }
  const fresh = notices.filter(({ key }) => !told.has(key));
  if (fresh.length) {
    await markTold(fresh.map(({ key }) => key));
    for (const notice of fresh) await ctx.notify({ id: notice.key, title: notice.title, text: notice.text, sensitive: true });
    did = true;
  }
  return did;
}
