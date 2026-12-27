/**
 * Ideas B (lote 8): travel search and comparison (hotels with offers, flights,
 * car hire), booking only as a proposal that stops before paying, saved
 * itineraries, flight tracking with change notices, a savings goal with cuts
 * suggested from real spending, the internet bill and a better tariff, car
 * insurance with the same cover for less, and breaking a habit with a warning
 * before the trigger. Pure sums shared by server and screens: no network, no
 * clock of its own, nothing invented. Where Helen has no connector (a hotel
 * site, an airline, an insurer), offers come from him, from Helen or from a
 * configured public source, and the flow ends in a proposal for him or an
 * order in Helen's queue: never a faked price, availability or booking, and
 * never paying, booking, switching or cancelling alone. Written from scratch;
 * no AGPL/GPL code copied.
 */
import type { Fixed, Movement } from './contract.ts';
import { spoken } from './dates.ts';
import { addDaysTo, daysBetweenDays, plain } from './hogar.ts';
import { summarizeReviews, type ReviewSource, type ReviewSummary } from './ideas.ts';
import { euros, monthly } from './money.ts';
import { habitStrength, habitWord } from './profesor.ts';

export { euros, habitStrength, habitWord };
const clean = (text: unknown, max = 200): string =>
  String(text ?? '')
    .replace(/[\p{Cc}\p{Cf}<>]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const https = (url: unknown): string | undefined => {
  const text = clean(url, 1000);
  return /^https:\/\/[^\s]+$/.test(text) ? text : undefined;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (text: unknown): text is string => typeof text === 'string' && DAY.test(text) && !Number.isNaN(Date.parse(text));

// ---------------------------------------------------------------- travel: sources, offers, comparison

export type TravelKind = 'hotel' | 'vuelo' | 'coche';
export const TRAVEL_KINDS: Record<TravelKind, string> = { hotel: 'hotel', vuelo: 'vuelo', coche: 'coche de alquiler' };

export interface TravelSource {
  id: string;
  name: string;
  /** What it is for; «todo» covers the three. */
  kind: TravelKind | 'todo';
  /** Public search address template with {q}, when he configures one. No credentials in it. */
  searchUrl?: string;
  note?: string;
  at: string;
}

export type Cancellation = 'gratis' | 'parcial' | 'sin' | 'desconocida';
export const CANCELLATION_WORDS: Record<Cancellation, string> = {
  gratis: 'cancelación gratis',
  parcial: 'cancelación con parte de reembolso',
  sin: 'sin cancelación',
  desconocida: 'cancelación sin decir',
};

export interface TravelOffer {
  id: string;
  kind: TravelKind;
  /** Hotel, airline + route, or car + company, as the source names it. */
  name: string;
  provider: string;
  /** Base price in cents, as the source gives it. Taxes and fees apart, so the total is honest. */
  cents: number;
  taxesCents?: number;
  feesCents?: number;
  /** True when the source already gave the final total: then taxes/fees are not added again. */
  totalIsFinal?: true;
  nights?: number;
  cancellation: Cancellation;
  cancelUntil?: string;
  refundNote?: string;
  /** What it includes, in his words: «desayuno», «maleta facturada», «km ilimitados»… */
  perks?: string[];
  reviews?: ReviewSource[];
  /** Flight: stops and minutes in the air + waiting, when the source says. */
  stops?: number;
  durationMin?: number;
  departAt?: string;
  arriveAt?: string;
  /** Car hire: the deposit is held on his card, it is not part of the price. */
  depositCents?: number;
  mileageKm?: number | 'ilimitado';
  url?: string;
  /** Only when a source actually said so; absent means nobody checked. */
  available?: boolean;
  note?: string;
  at: string;
  from: 'dicho' | 'helen' | 'fuente';
}

export interface RankedTravel extends TravelOffer {
  /** What he would really pay: base + taxes + fees, unless the source gave the final total. */
  totalCents: number;
  perNightCents?: number;
  review: ReviewSummary;
  score: number;
  why: string;
  warnings: string[];
  needsMet: string[];
  needsMissing: string[];
}

export interface TravelComparison {
  id: string;
  kind: TravelKind;
  from?: string;
  to: string;
  checkIn: string;
  checkOut?: string;
  guests?: number;
  budgetCents?: number;
  needs?: string[];
  ranked: RankedTravel[];
  status: 'buscando_helen' | 'comparada' | 'propuesta' | 'delegada_helen' | 'reservada_por_el' | 'descartada';
  chosenOfferId?: string;
  at: string;
}

export const travelTotalCents = (offer: Pick<TravelOffer, 'cents' | 'taxesCents' | 'feesCents' | 'totalIsFinal'>): number =>
  offer.totalIsFinal ? offer.cents : offer.cents + (offer.taxesCents ?? 0) + (offer.feesCents ?? 0);

/**
 * Hotels, flights and cars compared on the total with taxes, never the base
 * price alone. Cancellation, reviews weighted by count, stops, duration,
 * mileage and what he asked for (needs) count; the cheapest total and the
 * best value are both named when they differ. A deposit is warned about, not
 * hidden in the price. No offer, no ranking: nothing is invented here.
 */
export function compareTravel(
  offers: TravelOffer[],
  options: { nights?: number; budgetCents?: number; needs?: string[] } = {},
): RankedTravel[] {
  const needs = (options.needs ?? []).map((one) => clean(one, 60)).filter(Boolean);
  const ranked = offers
    .filter(({ cents, name, provider }) => cents > 0 && clean(name) && clean(provider))
    .map((offer): RankedTravel => {
      const totalCents = travelTotalCents(offer);
      const nights = offer.nights ?? options.nights;
      const review = summarizeReviews(offer.reviews);
      const perks = (offer.perks ?? []).map(plain);
      const needsMet = needs.filter((need) => perks.some((perk) => perk.includes(plain(need)) || plain(need).includes(perk)));
      const needsMissing = needs.filter((need) => !needsMet.includes(need));
      // Bayesian pull towards 3,5 until there are reviews enough to trust, as in the comparator.
      const trusted = review.rating === null ? 3.5 : (review.rating * review.count + 3.5 * 30) / (review.count + 30);
      const cancelPoints = { gratis: 15, parcial: 7, desconocida: 0, sin: -10 }[offer.cancellation];
      const stopsPoints = offer.kind === 'vuelo' ? -Math.min(offer.stops ?? 0, 3) * 6 : 0;
      const mileagePoints = offer.kind === 'coche' && offer.mileageKm === 'ilimitado' ? 5 : 0;
      const score = Math.round((trusted * 8 + cancelPoints + stopsPoints + mileagePoints + needsMet.length * 4 - needsMissing.length * 4) * 10) / 10;
      const warnings: string[] = [];
      if (offer.cancellation === 'desconocida') warnings.push('la fuente no dice la cancelación: mírala antes de reservar');
      if (offer.cancellation === 'sin') warnings.push('sin cancelación: si no vas, se pierde');
      if (offer.depositCents) warnings.push(`depósito de ${euros(offer.depositCents)} aparte, retenido en tu tarjeta, no incluido en el total`);
      if (offer.available === false) warnings.push('la fuente lo daba por agotado cuando se miró');
      if (options.budgetCents && totalCents > options.budgetCents) warnings.push(`${euros(totalCents - options.budgetCents)} por encima de tu presupuesto`);
      if (needsMissing.length) warnings.push(`no consta: ${needsMissing.join(', ')}`);
      return {
        ...offer,
        totalCents,
        ...(nights && nights > 0 ? { perNightCents: Math.round(totalCents / nights) } : {}),
        review,
        score,
        why: '',
        warnings,
        needsMet,
        needsMissing,
      };
    });
  const cheapest = [...ranked].sort((a, b) => a.totalCents - b.totalCents)[0];
  // Value: quality points per euro of the real total, so a slightly dearer
  // much better one (free cancellation, real reviews) can win, said out loud.
  const value = (one: RankedTravel): number => (50 + one.score) / Math.max(one.totalCents / 100, 0.01);
  const best = [...ranked].sort((a, b) => value(b) - value(a) || a.totalCents - b.totalCents)[0];
  for (const one of ranked) {
    const parts: string[] = [`${euros(one.totalCents)} en total con tasas${one.perNightCents ? ` (${euros(one.perNightCents)}/noche)` : ''}`];
    if (one === cheapest) parts.push('el total más barato');
    if (one === best && best !== cheapest) parts.push('la mejor relación calidad-precio contando cancelación y reseñas');
    if (cheapest && one !== cheapest) parts.push(`${euros(one.totalCents - cheapest.totalCents)} más que el más barato`);
    parts.push(`${CANCELLATION_WORDS[one.cancellation]}${one.cancelUntil ? ` hasta el ${spoken(one.cancelUntil)}` : ''}${one.refundNote ? ` (${clean(one.refundNote, 90)})` : ''}`);
    if (one.kind === 'vuelo' && one.stops !== undefined) parts.push(one.stops === 0 ? 'directo' : `${one.stops} escala${one.stops === 1 ? '' : 's'}`);
    if (one.kind === 'vuelo' && one.durationMin) parts.push(`${Math.floor(one.durationMin / 60)} h ${String(one.durationMin % 60).padStart(2, '0')} de viaje`);
    if (one.kind === 'coche' && one.mileageKm !== undefined) parts.push(one.mileageKm === 'ilimitado' ? 'km ilimitados' : `${one.mileageKm} km incluidos`);
    if (one.review.rating !== null) parts.push(one.review.text.split('.')[0]!.toLowerCase());
    else if (one.kind === 'hotel') parts.push('sin reseñas');
    if (one.needsMet.length) parts.push(`tiene lo que pediste: ${one.needsMet.join(', ')}`);
    one.why = parts.join('; ');
  }
  return ranked.sort((a, b) => Number(a !== best) - Number(b !== best) || value(b) - value(a) || a.totalCents - b.totalCents);
}

/** The booking proposal in words: everything he needs to say yes, and where it stops. */
export function bookingProposalText(comparison: TravelComparison, offer: RankedTravel): string {
  const when = comparison.checkOut ? `del ${spoken(comparison.checkIn)} al ${spoken(comparison.checkOut)}` : `el ${spoken(comparison.checkIn)}`;
  const route = comparison.from ? `${comparison.from} → ${comparison.to}` : comparison.to;
  return [
    `${TRAVEL_KINDS[comparison.kind]}: ${offer.name} con ${offer.provider}, ${route}, ${when}${comparison.guests ? `, ${comparison.guests} persona${comparison.guests === 1 ? '' : 's'}` : ''}.`,
    `Total con tasas: ${euros(offer.totalCents)}${offer.perNightCents ? ` (${euros(offer.perNightCents)}/noche)` : ''}. ${CANCELLATION_WORDS[offer.cancellation]}${offer.cancelUntil ? ` hasta el ${spoken(offer.cancelUntil)}` : ''}.`,
    ...(offer.warnings.length ? [`Ojo: ${offer.warnings.join('; ')}.`] : []),
    'Con tu sí se lo dejo a Helen y para antes de pagar, con el total exacto en pantalla, para que el último paso sea tuyo. Helen nunca paga ni reserva sola.',
  ].join(' ');
}

// ---------------------------------------------------------------- saved itinerary and travel modes

export type ItineraryKind = 'vuelo' | 'hotel' | 'coche' | 'actividad' | 'traslado' | 'otro';
export interface ItineraryItem {
  id: string;
  day: string;
  /** "07:30", when it has an hour. */
  time?: string;
  kind: ItineraryKind;
  title: string;
  detail?: string;
  place?: string;
  /** Booking reference he gave her; kept for him, never sent out in delegations. */
  ref?: string;
  url?: string;
  status: 'propuesto' | 'reservado_por_el' | 'delegado_helen' | 'cancelado';
}
export interface Itinerary {
  id: string;
  name: string;
  fromDay: string;
  toDay: string;
  /** The trip of «viaje» it belongs to, when he linked it. */
  tripId?: string;
  items: ItineraryItem[];
  at: string;
}

export const sortedItems = (itinerary: Itinerary): ItineraryItem[] =>
  [...itinerary.items].sort((a, b) => `${a.day} ${a.time ?? '99:99'}`.localeCompare(`${b.day} ${b.time ?? '99:99'}`));

/** What is still missing in something of the trip. A plan that is only his says nothing. */
export const ITEM_STATUS: Partial<Record<ItineraryItem['status'], string>> = { propuesto: 'sin reservar', delegado_helen: 'lo está reservando Helen' };

export function itineraryText(itinerary: Itinerary): { text: string; warnings: string[] } {
  const items = sortedItems(itinerary).filter(({ status }) => status !== 'cancelado');
  const warnings: string[] = [];
  for (const item of items) {
    if (item.day < itinerary.fromDay || item.day > itinerary.toDay)
      warnings.push(`«${item.title}» cae el ${spoken(item.day)}, fuera del viaje`);
  }
  const lines = items.map(
    (item) =>
      `${spoken(item.day)}${item.time ? `, ${item.time}` : ''}: ${item.title}${item.place ? ` (${item.place})` : ''}${item.detail ? `. ${item.detail}` : ''}${ITEM_STATUS[item.status] ? ` (${ITEM_STATUS[item.status]})` : ''}`,
  );
  const text = lines.length
    ? [`Itinerario de ${itinerary.name}, del ${spoken(itinerary.fromDay)} al ${spoken(itinerary.toDay)}:`, ...lines.map((line) => `- ${line}`)].join('\n')
    : `Itinerario de ${itinerary.name}, del ${spoken(itinerary.fromDay)} al ${spoken(itinerary.toDay)}, todavía sin planes. Dime vuelos, hotel, coche o planes y los ordeno.`;
  return { text, warnings };
}

/**
 * The life modes he already has (viaje, vacaciones, exámenes, enfermo, día
 * malo) read against the itinerary: inside the trip the mode is named, just
 * before it she proposes turning «viaje» on, and a pausing mode is respected.
 * A proposal only: the mode is his to change.
 */
export function travelModeNote(
  itinerary: Itinerary | undefined,
  mode: { kind: string; until?: string } | null,
  today: string,
): string {
  if (!itinerary) return mode ? `Modo ${mode.kind} puesto${mode.until ? ` hasta el ${mode.until.slice(0, 10)}` : ''}.` : 'Ponle nombre y fechas y vamos añadiendo planes.';
  const inside = today >= itinerary.fromDay && today <= itinerary.toDay;
  if (inside && (mode?.kind === 'viaje' || mode?.kind === 'vacaciones'))
    return `Estás de viaje (${itinerary.name}) y el modo ${mode.kind} está puesto: te aviso solo de lo importante.`;
  if (inside && mode) return `Estás en las fechas de ${itinerary.name} pero tienes puesto el modo ${mode.kind}. No lo cambio.`;
  if (inside) return `Estás en las fechas de ${itinerary.name} sin modo viaje. Dime «pon modo viaje» y paro rachas y objetivos.`;
  const days = daysBetweenDays(today, itinerary.fromDay);
  if (days >= 0 && days <= 2 && mode?.kind !== 'viaje' && mode?.kind !== 'vacaciones')
    return `${itinerary.name} empieza ${days === 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días`}. ¿Pongo el modo viaje cuando salgas?`;
  if (days < 0) return `${itinerary.name} ya pasó. El itinerario se queda guardado.`;
  return `${itinerary.name}, en ${days} días.`;
}

// ---------------------------------------------------------------- flight tracking

export type FlightStatus = 'programado' | 'retrasado' | 'embarcando' | 'en_vuelo' | 'aterrizado' | 'cancelado' | 'desviado' | 'desconocido';
export const FLIGHT_WORDS: Record<FlightStatus, string> = {
  programado: 'programado',
  retrasado: 'retrasado',
  embarcando: 'embarcando',
  en_vuelo: 'en vuelo',
  aterrizado: 'aterrizado',
  cancelado: 'cancelado',
  desviado: 'desviado',
  desconocido: 'sin datos',
};
export interface FlightUpdate {
  at: string;
  status: FlightStatus;
  depart?: string;
  arrive?: string;
  gate?: string;
  terminal?: string;
  note?: string;
  /** Who said it: «tú», «Helen», or the configured source's name. Never invented. */
  source: string;
}
export interface FlightWatch {
  id: string;
  /** Flight code as he or the booking gives it, e.g. «IB3456». */
  code: string;
  day: string;
  from?: string;
  to?: string;
  scheduledDepart?: string;
  scheduledArrive?: string;
  status: FlightStatus;
  gate?: string;
  terminal?: string;
  depart?: string;
  arrive?: string;
  lastCheckedAt?: string;
  /** When Helen was last asked to check it, so the heartbeat does not ask every beat. */
  checkAskedAt?: string;
  history: FlightUpdate[];
  at: string;
  done?: true;
}

const minutesOf = (time?: string): number | null => {
  if (!time) return null;
  const clock = /(\d{1,2}):(\d{2})/.exec(time);
  if (clock && time.length <= 5) return Number(clock[1]) * 60 + Number(clock[2]);
  const parsed = Date.parse(time);
  return Number.isNaN(parsed) ? null : Math.round(parsed / 60_000);
};

/** What changed between what she had and a new reading, and whether it is worth telling him. */
export function flightChange(
  watch: FlightWatch,
  update: FlightUpdate,
): { changed: boolean; important: boolean; text: string } {
  const parts: string[] = [];
  let important = false;
  if (update.status !== watch.status && update.status !== 'desconocido') {
    parts.push(`pasa a ${FLIGHT_WORDS[update.status]}`);
    important = ['retrasado', 'cancelado', 'desviado', 'embarcando'].includes(update.status);
  }
  const beforeDepart = minutesOf(watch.depart ?? watch.scheduledDepart);
  const afterDepart = minutesOf(update.depart);
  if (beforeDepart !== null && afterDepart !== null && afterDepart !== beforeDepart) {
    const diff = afterDepart - beforeDepart;
    parts.push(`salida ${update.depart} (${diff > 0 ? `${diff} min más tarde` : `${-diff} min antes`})`);
    if (Math.abs(diff) >= 15) important = true;
  } else if (update.depart && update.depart !== watch.depart) parts.push(`salida ${update.depart}`);
  if (update.arrive && update.arrive !== watch.arrive) parts.push(`llegada ${update.arrive}`);
  if (update.gate && update.gate !== watch.gate) {
    parts.push(`puerta ${update.gate}`);
    important = true;
  }
  if (update.terminal && update.terminal !== watch.terminal) {
    parts.push(`terminal ${update.terminal}`);
    important = true;
  }
  if (update.note) parts.push(clean(update.note, 160));
  const route = watch.from && watch.to ? ` ${watch.from} → ${watch.to}` : '';
  return {
    changed: parts.length > 0,
    important,
    text: parts.length
      ? `Tu vuelo ${watch.code}${route} del ${spoken(watch.day)}: ${parts.join(', ')} (según ${update.source}).`
      : `Tu vuelo ${watch.code}${route} del ${spoken(watch.day)} sigue ${FLIGHT_WORDS[watch.status]}, sin cambios según ${update.source}.`,
  };
}

export const flightWatchText = (watch: FlightWatch): string =>
  `${watch.code}${watch.from && watch.to ? ` ${watch.from} → ${watch.to}` : ''}, ${spoken(watch.day)}: ${FLIGHT_WORDS[watch.status]}${watch.depart || watch.scheduledDepart ? `, salida ${watch.depart ?? watch.scheduledDepart}` : ''}${watch.arrive || watch.scheduledArrive ? `, llegada ${watch.arrive ?? watch.scheduledArrive}` : ''}${watch.terminal ? `, terminal ${watch.terminal}` : ''}${watch.gate ? `, puerta ${watch.gate}` : ''}${watch.lastCheckedAt ? ` (mirado el ${watch.lastCheckedAt.slice(0, 16).replace('T', ' ')})` : ' (aún sin mirar: encárgaselo a Helen o dime lo que ponga la aerolínea)'}`;

// ---------------------------------------------------------------- savings goal with suggested cuts

export interface SavingsGoal {
  id: string;
  name: string;
  targetCents: number;
  savedCents: number;
  byDay?: string;
  status: 'activa' | 'lograda' | 'pausada';
  at: string;
}
export interface CutSuggestion {
  id: string;
  kind: 'categoria' | 'fijo';
  label: string;
  /** What it costs him a month now, from his real lines. */
  monthlyCents: number;
  /** What cutting it as proposed would free a month. A proposal: never applied alone. */
  cutCents: number;
  why: string;
  status: 'propuesta' | 'aceptada' | 'descartada';
}
export interface SavingsPlan {
  goal: SavingsGoal;
  leftCents: number;
  monthsLeft: number;
  neededMonthlyCents: number;
  /** Real averages of the last 90 days in his accounts. */
  incomeMonthlyCents: number;
  spendMonthlyCents: number;
  freeMonthlyCents: number;
  cuts: CutSuggestion[];
  cutsMonthlyCents: number;
  verdict: string;
  missing: string[];
}

const ESSENTIAL = new Set(['casa', 'salud', 'estudios', 'transporte']);
/**
 * A savings goal against his real spending: income and spending averaged over
 * the last 90 days of his accounts, and cuts suggested from the categories
 * and fixed lines that actually cost him money. Essential categories are
 * only ever «revisar», never «recorta». Accepting a cut is his word and only
 * marks the proposal; Helen never cancels or lowers anything alone.
 */
export function savingsPlan(
  goal: SavingsGoal,
  input: { movements: Movement[]; fixed: Fixed[]; today: string },
  decided: Record<string, CutSuggestion['status']> = {},
): SavingsPlan {
  const leftCents = Math.max(0, goal.targetCents - goal.savedCents);
  const monthsLeft = goal.byDay
    ? Math.max(1, Math.ceil(Math.max(0, daysBetweenDays(input.today, goal.byDay)) / 30.4))
    : 12;
  const neededMonthlyCents = leftCents ? Math.ceil(leftCents / monthsLeft) : 0;
  const since = addDaysTo(input.today, -90);
  const recent = input.movements.filter(({ at }) => at.slice(0, 10) >= since && at.slice(0, 10) <= input.today);
  const incomeMonthlyCents = Math.round(recent.filter(({ kind }) => kind === 'ingreso').reduce((sum, one) => sum + one.total, 0) / 3);
  const fixedNames = new Set(input.fixed.filter(({ kind }) => kind === 'gasto').map(({ who, what }) => plain(who || what || '')));
  const spend = recent.filter(({ kind }) => kind === 'gasto');
  const spendMonthlyCents = Math.round(spend.reduce((sum, one) => sum + one.total, 0) / 3);
  const freeMonthlyCents = incomeMonthlyCents - spendMonthlyCents;
  const missing: string[] = [];
  if (!recent.length) missing.push('sin movimientos de los últimos 90 días en tus cuentas: los recortes saldrían inventados, así que no propongo ninguno');
  if (recent.length && !incomeMonthlyCents) missing.push('sin ingresos apuntados en 90 días: el «te sobra al mes» no se puede calcular');

  const cuts: CutSuggestion[] = [];
  if (recent.length && leftCents > 0) {
    const byCategory = new Map<string, number>();
    for (const one of spend) {
      // Fixed lines get their own suggestion; counting them in the category too would double the saving.
      if (fixedNames.has(plain(one.who || one.what || ''))) continue;
      const category = one.category ?? 'otros';
      byCategory.set(category, (byCategory.get(category) ?? 0) + one.total);
    }
    for (const [category, total] of byCategory) {
      const monthlyCents = Math.round(total / 3);
      if (monthlyCents < 3000) continue;
      const essential = ESSENTIAL.has(category);
      const share = essential ? 0.1 : 0.2;
      cuts.push({
        id: `cat-${category}`,
        kind: 'categoria',
        label: category,
        monthlyCents,
        cutCents: Math.round(monthlyCents * share),
        why: essential
          ? `en ${category} gastas unos ${euros(monthlyCents)}/mes de media (90 días): es de lo necesario, así que solo propongo revisarlo, un ${share * 100}% serían ${euros(Math.round(monthlyCents * share))}/mes`
          : `en ${category} gastas unos ${euros(monthlyCents)}/mes de media (90 días): recortar un ${share * 100}% liberaría ${euros(Math.round(monthlyCents * share))}/mes`,
        status: decided[`cat-${category}`] ?? 'propuesta',
      });
    }
    for (const line of input.fixed) {
      if (line.kind !== 'gasto') continue;
      const monthlyCents = Math.round(Math.abs(monthly(line)));
      if (monthlyCents < 1000) continue;
      const label = clean(line.who || line.what || 'gasto fijo', 60);
      const id = `fijo-${plain(label).replace(/ /g, '-')}`;
      cuts.push({
        id,
        kind: 'fijo',
        label,
        monthlyCents,
        cutCents: monthlyCents,
        why: `${label} te cuesta ${euros(monthlyCents)}/mes en tus fijos: si lo cancelas o lo bajas, eso es lo que se libera. Propuesta, no lo toco sola`,
        status: decided[id] ?? 'propuesta',
      });
    }
  }
  cuts.sort((a, b) => b.cutCents - a.cutCents);
  // Enough proposals to cover the goal with a little margin, not a sermon of twenty.
  const kept: CutSuggestion[] = [];
  let covered = 0;
  for (const cut of cuts) {
    if (kept.length >= 6 || (covered >= neededMonthlyCents * 1.2 && kept.length >= 2)) break;
    kept.push(cut);
    if (cut.status !== 'descartada') covered += cut.cutCents;
  }
  const cutsMonthlyCents = kept.filter(({ status }) => status !== 'descartada').reduce((sum, one) => sum + one.cutCents, 0);
  const verdict =
    leftCents === 0
      ? `Objetivo logrado: ya tienes los ${euros(goal.targetCents)} de «${goal.name}».`
      : !recent.length
        ? `Te faltan ${euros(leftCents)} para «${goal.name}»: unos ${euros(neededMonthlyCents)}/mes ${goal.byDay ? `hasta el ${spoken(goal.byDay)}` : 'en un año'}. Sin gasto real apuntado no propongo recortes.`
        : freeMonthlyCents >= neededMonthlyCents
          ? `Te faltan ${euros(leftCents)} para «${goal.name}»: unos ${euros(neededMonthlyCents)}/mes ${goal.byDay ? `hasta el ${spoken(goal.byDay)}` : 'en un año'}, y con tu ritmo de los últimos 90 días te sobran unos ${euros(freeMonthlyCents)}/mes. Llegas sin recortar; los recortes de abajo serían solo para ir más rápido.`
          : `Te faltan ${euros(leftCents)} para «${goal.name}»: unos ${euros(neededMonthlyCents)}/mes ${goal.byDay ? `hasta el ${spoken(goal.byDay)}` : 'en un año'}. Con tu ritmo te ${freeMonthlyCents >= 0 ? `sobran unos ${euros(freeMonthlyCents)}/mes` : `faltan unos ${euros(-freeMonthlyCents)}/mes`}; los recortes propuestos liberarían hasta ${euros(cutsMonthlyCents)}/mes si los aceptas todos. Nada se aplica solo.`;
  return { goal, leftCents, monthsLeft, neededMonthlyCents, incomeMonthlyCents, spendMonthlyCents, freeMonthlyCents, cuts: kept, cutsMonthlyCents, verdict, missing };
}

// ---------------------------------------------------------------- internet bill and tariff

export interface InternetBill {
  id: string;
  provider: string;
  monthlyCents: number;
  speedMbps?: number;
  uploadMbps?: number;
  includesMobile?: boolean;
  mobileGb?: number;
  permanenceUntil?: string;
  promoUntil?: string;
  promoMonthlyCents?: number;
  extras?: string[];
  at: string;
  source: 'dicho' | 'factura' | 'helen';
}
export interface TariffOffer {
  id: string;
  provider: string;
  monthlyCents: number;
  speedMbps?: number;
  uploadMbps?: number;
  includesMobile?: boolean;
  mobileGb?: number;
  permanenceMonths?: number;
  installCents?: number;
  promoMonths?: number;
  promoMonthlyCents?: number;
  url?: string;
  at: string;
  from: 'dicho' | 'helen' | 'fuente';
}
export interface RankedTariff extends TariffOffer {
  firstYearCents: number;
  secondYearCents: number;
  /** Against what he pays now, first year; negative means dearer. */
  savingFirstYearCents: number;
  /** Same or better speed and mobile as his bill, as far as the data says. */
  sameOrBetter: boolean;
  why: string;
  warnings: string[];
}

const amountOf = (text: string): number | undefined => {
  const found = /(\d{1,4})(?:[.,](\d{1,2}))?\s*(?:€|eur)/i.exec(text);
  return found ? Number(found[1]) * 100 + Number((found[2] ?? '').padEnd(2, '0')) : undefined;
};
const dayOfText = (text: string): string | undefined => {
  const found = /(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(text) ?? /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!found) return undefined;
  const [day, month, year] = found[3]!.length === 4 && found[1]!.length <= 2
    ? [found[1]!, found[2]!, found[3]!]
    : [found[3]!, found[2]!, found[1]!];
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isDay(iso) ? iso : undefined;
};

/**
 * Reads an internet bill he pastes (or Helen brings): provider, monthly total,
 * speed, mobile, permanence and promo, only what the text actually says.
 * What is not there comes back in `missing`, never guessed.
 */
export function parseInternetBill(text: string): { bill: Partial<InternetBill>; missing: string[] } {
  const raw = String(text ?? '').slice(0, 20_000);
  const flat = plain(raw);
  const bill: Partial<InternetBill> = {};
  const provider = /(movistar|vodafone|orange|masmovil|yoigo|pepephone|o2|digi|jazztel|euskaltel|finetwork|simyo|lowi)/i.exec(raw);
  if (provider) bill.provider = clean(provider[1], 40);
  const totalLine = raw.split('\n').find((line) => /total|importe|a pagar|cuota/i.test(plain(line)) && amountOf(line) !== undefined);
  bill.monthlyCents = (totalLine ? amountOf(totalLine) : undefined) ?? amountOf(raw);
  const speed = /(\d{2,4})\s*(?:mbps|mb\/s|megas?)\b/i.exec(raw) ?? /fibra\s*(?:de\s*)?(\d{2,4})\s*(?:mb|gb)?/i.exec(raw);
  if (speed) bill.speedMbps = Number(speed[1]) * (/gb/i.test(speed[0]) && Number(speed[1]) <= 10 ? 1000 : 1);
  const upload = /subida\s*(?:de\s*)?(\d{2,4})\s*(?:mbps|mb)/i.exec(raw);
  if (upload) bill.uploadMbps = Number(upload[1]);
  if (/movil|móvil|linea movil|línea móvil/i.test(raw) || /movil/.test(flat)) bill.includesMobile = true;
  const gb = /(\d{1,3})\s*gb\b/i.exec(raw);
  if (gb && bill.includesMobile) bill.mobileGb = Number(gb[1]);
  const permanence = raw.split('\n').find((line) => /permanencia|compromiso/i.test(plain(line)));
  if (permanence) bill.permanenceUntil = dayOfText(permanence);
  const promo = raw.split('\n').find((line) => /promocion|descuento|oferta/i.test(plain(line)));
  if (promo) {
    bill.promoUntil = dayOfText(promo);
    bill.promoMonthlyCents = amountOf(promo);
  }
  const missing = [
    ...(bill.provider ? [] : ['la compañía']),
    ...(bill.monthlyCents ? [] : ['cuánto pagas al mes']),
    ...(bill.speedMbps ? [] : ['la velocidad de la fibra']),
    ...(bill.permanenceUntil ? [] : ['si tienes permanencia y hasta cuándo']),
  ];
  return { bill, missing };
}

/**
 * Tariffs against his bill: first year with promo and installation, second
 * year at full price, and whether it is really the same or better (speed,
 * mobile, GB). A cheaper tariff that drops his mobile or halves his speed
 * is named as such, never sold as «the same for less».
 */
export function compareTariffs(bill: InternetBill, offers: TariffOffer[], today: string): RankedTariff[] {
  const currentYear = bill.monthlyCents * 12;
  const ranked = offers
    .filter(({ monthlyCents, provider }) => monthlyCents > 0 && clean(provider))
    .map((offer): RankedTariff => {
      const promoMonths = Math.min(offer.promoMonths ?? 0, 12);
      const firstYearCents =
        (offer.promoMonthlyCents !== undefined && promoMonths ? offer.promoMonthlyCents * promoMonths + offer.monthlyCents * (12 - promoMonths) : offer.monthlyCents * 12) +
        (offer.installCents ?? 0);
      const warnings: string[] = [];
      let sameOrBetter = true;
      if (bill.speedMbps && offer.speedMbps && offer.speedMbps < bill.speedMbps) {
        sameOrBetter = false;
        warnings.push(`fibra más lenta: ${offer.speedMbps} Mb frente a tus ${bill.speedMbps} Mb`);
      }
      if (bill.speedMbps && !offer.speedMbps) warnings.push('la oferta no dice la velocidad');
      if (bill.includesMobile && !offer.includesMobile) {
        sameOrBetter = false;
        warnings.push('no incluye el móvil que tienes ahora');
      }
      if (bill.mobileGb && offer.mobileGb && offer.mobileGb < bill.mobileGb) {
        sameOrBetter = false;
        warnings.push(`menos GB de móvil: ${offer.mobileGb} frente a tus ${bill.mobileGb}`);
      }
      if (offer.permanenceMonths) warnings.push(`permanencia nueva de ${offer.permanenceMonths} meses`);
      if (offer.promoMonthlyCents !== undefined && promoMonths && promoMonths < 12)
        warnings.push(`la promo dura ${promoMonths} meses; luego ${euros(offer.monthlyCents)}/mes`);
      if (bill.permanenceUntil && bill.permanenceUntil > today)
        warnings.push(`tu permanencia actual dura hasta el ${spoken(bill.permanenceUntil)}: cambiar antes puede costar penalización, míralo en tu factura`);
      const savingFirstYearCents = currentYear - firstYearCents;
      const why = [
        `${euros(firstYearCents)} el primer año${offer.installCents ? ` con ${euros(offer.installCents)} de instalación` : ''}, ${euros(offer.monthlyCents * 12)} el segundo`,
        savingFirstYearCents > 0 ? `${euros(savingFirstYearCents)} menos que ahora el primer año` : `${euros(-savingFirstYearCents)} más que ahora el primer año`,
        sameOrBetter ? 'igual o mejor en lo que consta' : 'no es lo mismo que tienes: mira los avisos',
      ].join('; ');
      return { ...offer, firstYearCents, secondYearCents: offer.monthlyCents * 12, savingFirstYearCents, sameOrBetter, why, warnings };
    });
  return ranked.sort((a, b) => Number(b.sameOrBetter) - Number(a.sameOrBetter) || a.firstYearCents - b.firstYearCents);
}

// ---------------------------------------------------------------- car insurance, same cover for less

export type CoverKind = 'terceros' | 'terceros_ampliado' | 'todo_riesgo' | 'desconocido';
export const COVER_WORDS: Record<CoverKind, string> = {
  terceros: 'terceros',
  terceros_ampliado: 'terceros ampliado',
  todo_riesgo: 'todo riesgo',
  desconocido: 'sin decir',
};
const COVER_RANK: Record<CoverKind, number> = { desconocido: 0, terceros: 1, terceros_ampliado: 2, todo_riesgo: 3 };

export interface CarCoverage {
  tipo: CoverKind;
  franquiciaCents?: number;
  asistenciaViaje?: boolean;
  kmAsistencia?: number | 'ilimitado';
  vehiculoSustitucion?: boolean;
  lunas?: boolean;
  robo?: boolean;
  incendio?: boolean;
  danosPropios?: boolean;
  defensaJuridica?: boolean;
  ocupantesCents?: number;
}
export interface CarPolicy {
  id: string;
  insurer: string;
  annualCents: number;
  renewalDay?: string;
  car?: string;
  coverage: CarCoverage;
  at: string;
}
export interface CarQuote {
  id: string;
  insurer: string;
  annualCents: number;
  coverage: CarCoverage;
  url?: string;
  note?: string;
  at: string;
  from: 'dicho' | 'helen' | 'fuente';
}
export interface CoverRow {
  field: string;
  label: string;
  current: string;
  offer: string;
  verdict: 'igual' | 'mejor' | 'peor' | 'sin_dato';
}
export interface RankedQuote extends CarQuote {
  savingCents: number;
  /** Every field he has now is there or better, with data. «Sin dato» is not «igual». */
  sameCover: boolean;
  rows: CoverRow[];
  why: string;
}

const yesNo = (value?: boolean): string => (value === undefined ? 'sin dato' : value ? 'sí' : 'no');
const boolRow = (field: string, label: string, current?: boolean, offer?: boolean): CoverRow => ({
  field,
  label,
  current: yesNo(current),
  offer: yesNo(offer),
  verdict: current === undefined || offer === undefined ? 'sin_dato' : offer === current ? 'igual' : offer ? 'mejor' : 'peor',
});

/** Field by field: what his policy has against what the quote has. Nothing is assumed equal. */
export function coverageRows(current: CarCoverage, offer: CarCoverage): CoverRow[] {
  const rows: CoverRow[] = [
    {
      field: 'tipo',
      label: 'Tipo de seguro',
      current: COVER_WORDS[current.tipo],
      offer: COVER_WORDS[offer.tipo],
      verdict:
        current.tipo === 'desconocido' || offer.tipo === 'desconocido'
          ? 'sin_dato'
          : COVER_RANK[offer.tipo] === COVER_RANK[current.tipo]
            ? 'igual'
            : COVER_RANK[offer.tipo] > COVER_RANK[current.tipo]
              ? 'mejor'
              : 'peor',
    },
    {
      field: 'franquicia',
      label: 'Franquicia',
      current: current.franquiciaCents === undefined ? 'sin dato' : euros(current.franquiciaCents),
      offer: offer.franquiciaCents === undefined ? 'sin dato' : euros(offer.franquiciaCents),
      verdict:
        current.franquiciaCents === undefined || offer.franquiciaCents === undefined
          ? 'sin_dato'
          : offer.franquiciaCents === current.franquiciaCents
            ? 'igual'
            : offer.franquiciaCents < current.franquiciaCents
              ? 'mejor'
              : 'peor',
    },
    boolRow('asistencia', 'Asistencia en viaje', current.asistenciaViaje, offer.asistenciaViaje),
    {
      field: 'km',
      label: 'Km de asistencia',
      current: current.kmAsistencia === undefined ? 'sin dato' : current.kmAsistencia === 'ilimitado' ? 'ilimitados' : `${current.kmAsistencia} km`,
      offer: offer.kmAsistencia === undefined ? 'sin dato' : offer.kmAsistencia === 'ilimitado' ? 'ilimitados' : `${offer.kmAsistencia} km`,
      verdict:
        current.kmAsistencia === undefined || offer.kmAsistencia === undefined
          ? 'sin_dato'
          : current.kmAsistencia === offer.kmAsistencia
            ? 'igual'
            : offer.kmAsistencia === 'ilimitado' || (current.kmAsistencia !== 'ilimitado' && Number(offer.kmAsistencia) > Number(current.kmAsistencia))
              ? 'mejor'
              : 'peor',
    },
    boolRow('sustitucion', 'Vehículo de sustitución', current.vehiculoSustitucion, offer.vehiculoSustitucion),
    boolRow('lunas', 'Lunas', current.lunas, offer.lunas),
    boolRow('robo', 'Robo', current.robo, offer.robo),
    boolRow('incendio', 'Incendio', current.incendio, offer.incendio),
    boolRow('danos', 'Daños propios', current.danosPropios, offer.danosPropios),
    boolRow('defensa', 'Defensa jurídica', current.defensaJuridica, offer.defensaJuridica),
    {
      field: 'ocupantes',
      label: 'Accidentes de ocupantes',
      current: current.ocupantesCents === undefined ? 'sin dato' : euros(current.ocupantesCents),
      offer: offer.ocupantesCents === undefined ? 'sin dato' : euros(offer.ocupantesCents),
      verdict:
        current.ocupantesCents === undefined || offer.ocupantesCents === undefined
          ? 'sin_dato'
          : offer.ocupantesCents === current.ocupantesCents
            ? 'igual'
            : offer.ocupantesCents > current.ocupantesCents
              ? 'mejor'
              : 'peor',
    },
  ];
  return rows;
}

/**
 * Quotes against his policy. «Same cover for less» only when every field he
 * has is equal or better with data; a missing field is «sin dato» and keeps
 * it out of that claim. Cheaper but worse is named field by field.
 */
export function compareCarInsurance(policy: CarPolicy, quotes: CarQuote[]): RankedQuote[] {
  const ranked = quotes
    .filter(({ annualCents, insurer }) => annualCents > 0 && clean(insurer))
    .map((quote): RankedQuote => {
      const rows = coverageRows(policy.coverage, quote.coverage);
      const relevant = rows.filter(({ current }) => current !== 'sin dato');
      const sameCover = relevant.length > 0 && relevant.every(({ verdict }) => verdict === 'igual' || verdict === 'mejor');
      const worse = rows.filter(({ verdict }) => verdict === 'peor');
      const unknown = relevant.filter(({ verdict }) => verdict === 'sin_dato');
      const savingCents = policy.annualCents - quote.annualCents;
      const why = [
        `${euros(quote.annualCents)}/año, ${savingCents > 0 ? `${euros(savingCents)} menos que ahora` : savingCents < 0 ? `${euros(-savingCents)} más que ahora` : 'lo mismo que ahora'}`,
        sameCover
          ? 'misma cobertura o mejor en todo lo que consta'
          : [
              ...(worse.length ? [`peor en: ${worse.map(({ label }) => label.toLowerCase()).join(', ')}`] : []),
              ...(unknown.length ? [`sin dato en: ${unknown.map(({ label }) => label.toLowerCase()).join(', ')}`] : []),
            ].join('; ') || 'cobertura sin comparar: faltan datos de tu póliza',
      ].join('; ');
      return { ...quote, savingCents, sameCover, rows, why };
    });
  return ranked.sort((a, b) => Number(b.sameCover) - Number(a.sameCover) || a.annualCents - b.annualCents);
}

/** Reads a policy or quote he pastes: only what the text says, the rest «sin dato». */
export function parseCarCoverage(text: string): { coverage: CarCoverage; annualCents?: number; insurer?: string; renewalDay?: string; missing: string[] } {
  const raw = String(text ?? '').slice(0, 20_000);
  const flat = plain(raw);
  const coverage: CarCoverage = {
    tipo: /todo riesgo/.test(flat) ? 'todo_riesgo' : /terceros ampliado/.test(flat) ? 'terceros_ampliado' : /terceros/.test(flat) ? 'terceros' : 'desconocido',
  };
  const franquicia = /franquicia[^0-9]{0,20}(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:€|eur)/i.exec(raw);
  if (franquicia) coverage.franquiciaCents = Math.round(Number(franquicia[1]!.replace(',', '.')) * 100);
  else if (/sin franquicia/.test(flat)) coverage.franquiciaCents = 0;
  const has = (words: RegExp): boolean | undefined => (words.test(flat) ? true : undefined);
  coverage.asistenciaViaje = has(/asistencia en viaje|asistencia en carretera/);
  if (/asistencia[^.]{0,40}ilimitad/.test(flat)) coverage.kmAsistencia = 'ilimitado';
  coverage.vehiculoSustitucion = has(/vehiculo de sustitucion|coche de sustitucion/);
  coverage.lunas = has(/\blunas\b/);
  coverage.robo = has(/\brobo\b/);
  coverage.incendio = has(/\bincendio\b/);
  coverage.danosPropios = has(/danos propios/);
  coverage.defensaJuridica = has(/defensa juridica/);
  const ocupantes = /ocupantes[^0-9]{0,30}([\d.]{4,})(?:[.,]\d{1,2})?\s*(?:€|eur)/i.exec(raw);
  if (ocupantes) coverage.ocupantesCents = Number(ocupantes[1]!.replace(/\./g, '')) * 100;
  const premiumLine = raw.split('\n').find((line) => /prima|total|importe|anual/i.test(plain(line)) && amountOf(line) !== undefined);
  const annualCents = (premiumLine ? amountOf(premiumLine) : undefined) ?? amountOf(raw);
  const insurer = /(mapfre|mutua|linea directa|allianz|axa|generali|pelayo|reale|zurich|verti|qualitas|ocaso|santalucia|el corte ingles seguros)/i.exec(raw);
  const renewal = raw.split('\n').find((line) => /renovacion|vencimiento|renueva/.test(plain(line)));
  const missing = [
    ...(insurer ? [] : ['la aseguradora']),
    ...(annualCents ? [] : ['la prima anual']),
    ...(coverage.tipo !== 'desconocido' ? [] : ['el tipo (terceros, ampliado o todo riesgo)']),
    ...(coverage.franquiciaCents !== undefined ? [] : ['la franquicia']),
  ];
  return {
    coverage,
    ...(annualCents ? { annualCents } : {}),
    ...(insurer ? { insurer: clean(insurer[1], 40) } : {}),
    ...(renewal && dayOfText(renewal) ? { renewalDay: dayOfText(renewal) } : {}),
    missing,
  };
}

// ---------------------------------------------------------------- breaking a habit, without judgement

export type HabitDay = 'resistio' | 'recaida';
export interface HabitPlan {
  id: string;
  habit: string;
  /** Hours it usually bites, "22:30". She warns leadMinutes before. */
  triggerTimes: string[];
  triggerContexts: string[];
  /** The if-then plan in his words: «si…, entonces…». */
  ifThen: string;
  replacement?: string;
  leadMinutes: number;
  startedDay: string;
  days: Record<string, HabitDay>;
  status: 'activo' | 'pausado' | 'cerrado';
  at: string;
}
export interface HabitView {
  plan: HabitPlan;
  /** The habit strength of phase 5 (lote 3), over resisted days; missing days do not count. */
  strength: number;
  strengthWord: string;
  streak: number;
  bestStreak: number;
  resistedDays: number;
  relapseDays: number;
  today?: HabitDay;
  nextTrigger?: { day: string; time: string; warnAt: string };
  text: string;
  /** Professional help, when dependence or symptoms show. Said plainly, without judgement. */
  referral?: string;
}

const STRONG_SIGNALS = /abstinencia|mono\b|temblor|convulsion|sudor frio|no puedo (?:dejarlo|parar)|dependencia|adiccion|autolesion|suicid|hacerme dano|vomit|desmay/;
const SUBSTANCES = /alcohol|tabaco|fumar|cigarr|vape|porro|cannabis|cocaina|droga|apuesta|juego patologico|tragaperras/;

/**
 * Health limit: a habit is worked on without judgement, but dependence or
 * symptoms go to a professional. Strong signals say so clearly; a substance
 * alone gets the option named, not a lecture.
 */
export function habitReferral(habit: string, note = ''): string | undefined {
  const said = plain(`${habit} ${note}`);
  if (STRONG_SIGNALS.test(said))
    return 'Esto suena a dependencia o a síntomas, y eso lo tiene que ver un profesional: tu médico de cabecera o el servicio de adicciones de tu zona. Yo te acompaño con los avisos y el plan, pero no sustituyo esa ayuda. Si te encuentras muy mal, llama al 112.';
  if (SUBSTANCES.test(said))
    return 'Sin juicio: si en algún momento ves que solo no puedes o que hay síntomas al dejarlo, tu médico o un servicio de adicciones ayudan de verdad. Aquí seguimos con avisos y plan si-entonces.';
  return undefined;
}

/** The pattern of when it bites, from the moments he notes: hours and contexts, counted. */
export function habitPattern(moments: Array<{ at: string; context?: string }>): {
  total: number;
  peakHours: string[];
  contexts: Array<{ context: string; count: number }>;
  text: string;
} {
  const byHour = new Map<number, number>();
  const byContext = new Map<string, number>();
  for (const moment of moments) {
    const hour = Number(moment.at.slice(11, 13));
    if (Number.isFinite(hour)) byHour.set(hour, (byHour.get(hour) ?? 0) + 1);
    if (moment.context) byContext.set(clean(moment.context, 60), (byContext.get(clean(moment.context, 60)) ?? 0) + 1);
  }
  const peakHours = [...byHour.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([hour]) => `${String(hour).padStart(2, '0')}:00`);
  const contexts = [...byContext.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([context, count]) => ({ context, count }));
  const text = moments.length
    ? `De ${moments.length} momentos apuntados, pica sobre todo a las ${peakHours.join(', ')}${contexts.length ? ` y en: ${contexts.map(({ context }) => context).join(', ')}` : ''}.`
    : 'Aún no hay momentos apuntados: cuando pique, dímelo y el patrón sale solo.';
  return { total: moments.length, peakHours, contexts, text };
}

const warnTime = (time: string, leadMinutes: number): string => {
  const [hh, mm] = time.split(':').map(Number);
  const total = ((hh! * 60 + mm! - leadMinutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Streak, strength and the next warning, from the days he has marked. A relapse is data, not a punishment. */
export function habitView(plan: HabitPlan, today: string, nowTime = '00:00'): HabitView {
  const marked = Object.entries(plan.days).filter(([day]) => day <= today).sort(([a], [b]) => a.localeCompare(b));
  const strength = habitStrength(marked.map(([, value]) => value === 'resistio'));
  let streak = 0;
  let bestStreak = 0;
  let run = 0;
  let previousDay = '';
  for (const [day, value] of marked) {
    run = value === 'resistio' ? (previousDay && daysBetweenDays(previousDay, day) === 1 ? run + 1 : 1) : 0;
    bestStreak = Math.max(bestStreak, run);
    previousDay = day;
  }
  streak = marked.at(-1)?.[1] === 'resistio' && daysBetweenDays(marked.at(-1)![0], today) <= 1 ? run : 0;
  const resistedDays = marked.filter(([, value]) => value === 'resistio').length;
  const relapseDays = marked.filter(([, value]) => value === 'recaida').length;
  const times = [...plan.triggerTimes].sort();
  const upcoming = times.find((time) => time > nowTime);
  const nextTrigger = plan.status === 'activo' && times.length
    ? upcoming
      ? { day: today, time: upcoming, warnAt: warnTime(upcoming, plan.leadMinutes) }
      : { day: addDaysTo(today, 1), time: times[0]!, warnAt: warnTime(times[0]!, plan.leadMinutes) }
    : undefined;
  const referral = habitReferral(plan.habit, plan.ifThen);
  const text = [
    `Dejar «${plan.habit}»: fuerza del hábito nuevo ${habitWord(strength)} (${String(strength).replace('.', ',')}), racha de ${streak} día${streak === 1 ? '' : 's'} (mejor: ${bestStreak}), ${resistedDays} días resistidos y ${relapseDays} recaída${relapseDays === 1 ? '' : 's'}.`,
    `Plan: ${plan.ifThen}`,
    ...(nextTrigger ? [`Te aviso a las ${nextTrigger.warnAt}, ${plan.leadMinutes} min antes de las ${nextTrigger.time}${plan.triggerContexts.length ? ` (${plan.triggerContexts.join(', ')})` : ''}.`] : []),
    ...(plan.status !== 'activo' ? [`Está ${plan.status}: no aviso ni cuento días.`] : []),
  ].join(' ');
  return {
    plan,
    strength,
    strengthWord: habitWord(strength),
    streak,
    bestStreak,
    resistedDays,
    relapseDays,
    ...(plan.days[today] ? { today: plan.days[today] } : {}),
    ...(nextTrigger ? { nextTrigger } : {}),
    text,
    ...(referral ? { referral } : {}),
  };
}

/** What she says when he marks the day. A relapse never resets him to zero in words, and never punishes. */
export function habitDayText(plan: HabitPlan, day: HabitDay, today: string): string {
  const view = habitView(plan, today);
  if (day === 'resistio')
    return `Día resistido de «${plan.habit}». Racha de ${view.streak} y fuerza ${view.strengthWord}. ${plan.replacement ? `Lo de «${plan.replacement}» está funcionando.` : 'Sigue así, sin prisa.'}`;
  return `Recaída apuntada de «${plan.habit}», sin castigo y sin borrar lo ganado: llevas ${view.resistedDays} días resistidos y la fuerza sigue ${view.strengthWord}. ¿Qué desencadenó hoy${plan.triggerContexts.length ? ` (suele ser: ${plan.triggerContexts.join(', ')})` : ''}? Lo apuntamos y ajustamos el plan si-entonces si hace falta.`;
}

/** The warning before the trigger: his plan, in his words, at the right moment. */
export const habitWarningText = (plan: HabitPlan, time: string): string =>
  `En ${plan.leadMinutes} min suele picar lo de «${plan.habit}» (a las ${time}${plan.triggerContexts.length ? `, ${plan.triggerContexts.join(', ')}` : ''}). Tu plan: ${plan.ifThen}${plan.replacement ? ` En vez de eso: ${plan.replacement}.` : ''} Tú decides; yo solo aviso.`;

// ---------------------------------------------------------------- the view

export interface IdeasBView {
  sources: TravelSource[];
  comparisons: TravelComparison[];
  itineraries: Array<{ itinerary: Itinerary; text: string; warnings: string[] }>;
  modeNote: string;
  flightWatches: FlightWatch[];
  savings: SavingsPlan[];
  internet: { bill?: InternetBill; ranked: RankedTariff[]; status?: string };
  car: { policy?: CarPolicy; ranked: RankedQuote[]; status?: string };
  habits: HabitView[];
  /** What is missing for the parts she cannot execute herself, said plainly. */
  missing: string[];
}

export { https as httpsUrl, clean as cleanText };
