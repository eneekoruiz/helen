/**
 * Ideas A (lote 7): forgotten subscriptions, inbox triage and day plan, best
 * version at the best price with reviews, style profile and look book, price
 * drop watching, memory import from another AI, personal panel and printable
 * morning newspaper. Pure sums shared by server and screens: no network, no
 * clock of its own, nothing invented. Where Helen has no connector (a shop, a
 * cancellation page behind his login), the flow ends in a proposal for him or
 * an order in Helen's queue, never in a faked purchase or cancellation.
 * Written from scratch; no AGPL/GPL code copied.
 */
import type { CalendarItem, Fixed, Matter, Movement, TaskItem } from './contract.ts';
import { spoken } from './dates.ts';
import { addDaysTo, daysBetweenDays, plain, unitPriceCents, type NewsItem } from './hogar.ts';
import { euros } from './money.ts';

export { euros };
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

// ---------------------------------------------------------------- subscriptions found in mail and money

export type Period = 'semana' | 'mes' | 'ano' | 'desconocido';
export const PERIOD_DAYS: Record<Exclude<Period, 'desconocido'>, number> = { semana: 7, mes: 30, ano: 365 };
export const annualCents = (cents: number, period: Period): number | null =>
  period === 'desconocido' ? null : Math.round((cents * 365) / PERIOD_DAYS[period]);

export interface Subscription {
  /** Stable key from the service name, so decisions survive a new look. */
  id: string;
  who: string;
  what: string;
  /** Cents per period, when a source actually says it. */
  cents?: number;
  period: Period;
  annualCents?: number;
  /** Next renewal or charge day, when known. */
  nextDue?: string;
  lastSeen: string;
  /** Where it was found: «correo», «fijo en tus cuentas», «cargos repetidos». */
  sources: string[];
  /** Where it is cancelled, only a page his mail already named. */
  link?: string;
  /** Why it may be forgotten. Signals, never a verdict: he decides. */
  signals: string[];
  forgottenScore: number;
  status: 'detectada' | 'queda' | 'cancelar_propuesto' | 'cancelada_por_el' | 'delegada_helen';
  decidedAt?: string;
}

const SERVICE_KINDS: Array<[string, RegExp]> = [
  ['vídeo', /netflix|disney|hbo|max|prime video|movistar|filmin|skyshowtime|apple tv/],
  ['música', /spotify|apple music|youtube music|tidal|deezer|amazon music/],
  ['nube', /icloud|google one|dropbox|onedrive|drive/],
  ['IA', /chatgpt|openai|claude|anthropic|gemini|Muse|cursor/],
  ['juegos', /playstation|xbox|nintendo|steam|game pass/],
  ['gimnasio', /gimnasio|gym|fitness|basic fit|mcfit/],
  ['prensa', /periodico|diario|revista|nytimes|elpais|elmundo/],
];
const kindOfService = (who: string): string | undefined => SERVICE_KINDS.find(([, words]) => words.test(plain(who)))?.[0];
const keyOf = (who: string): string => plain(who).replace(/ /g, '-').slice(0, 60) || 'servicio';

/** Period from the gaps between repeated charges of about the same amount. */
function periodOfGaps(days: number[]): Period {
  const gaps = days.slice(1).map((day, i) => day - days[i]!).filter((gap) => gap > 0).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (median === undefined) return 'desconocido';
  if (median <= 10) return 'semana';
  if (median <= 45) return 'mes';
  if (median >= 300) return 'ano';
  return 'desconocido';
}

interface Found {
  who: string;
  what: string;
  cents?: number;
  period: Period;
  nextDue?: string;
  lastSeen: string;
  sources: Set<string>;
  link?: string;
  trial?: true;
  priceRose?: true;
  inFixed?: true;
}

/**
 * Subscriptions from what she already has: mail matters (renewals, trials,
 * invoices), fixed lines in his accounts and repeated charges of the same
 * amount to the same name. No new mailbox scan and no bank connector is
 * pretended: if Google or his accounts are empty, the list is empty and the
 * view says what is missing.
 */
export function detectSubscriptions(
  input: { matters: Matter[]; fixed: Fixed[]; movements: Movement[]; today: string },
  decided: Record<string, Pick<Subscription, 'status' | 'decidedAt'>> = {},
): Subscription[] {
  const found = new Map<string, Found>();
  const take = (who: string, patch: Partial<Found> & { source: string }): Found => {
    const id = keyOf(who);
    const old = found.get(id) ?? { who: clean(who, 60), what: '', period: 'desconocido' as Period, lastSeen: '1970-01-01', sources: new Set<string>() };
    const next: Found = {
      ...old,
      ...Object.fromEntries(Object.entries(patch).filter(([key, value]) => key !== 'source' && value !== undefined)),
      // The freshest amount wins; an older one only fills a gap.
      cents: patch.cents ?? old.cents,
      period: patch.period && patch.period !== 'desconocido' ? patch.period : old.period,
      lastSeen: [old.lastSeen, patch.lastSeen ?? ''].sort().at(-1)!,
      sources: new Set([...old.sources, patch.source]),
    };
    found.set(id, next);
    return next;
  };

  for (const matter of input.matters) {
    if (matter.kind !== 'suscripcion' && matter.kind !== 'factura') continue;
    const said = plain(matter.what);
    take(matter.who, {
      what: matter.what,
      cents: matter.amount,
      period: /anual|al ano|cada ano/.test(said) ? 'ano' : /semanal|cada semana/.test(said) ? 'semana' : /mensual|al mes|cada mes/.test(said) ? 'mes' : 'desconocido',
      nextDue: matter.due,
      lastSeen: matter.at.slice(0, 10),
      link: https(matter.link),
      source: 'correo',
      ...(/prueba|trial|gratis/.test(plain(matter.what)) ? { trial: true as const } : {}),
    });
  }
  const fixedPeriod: Record<Fixed['every'], Period> = { day: 'semana', week: 'semana', month: 'mes', year: 'ano' };
  for (const line of input.fixed) {
    if (line.kind !== 'gasto') continue;
    const who = line.who || line.what || '';
    if (!who) continue;
    take(who, {
      what: line.what ?? '',
      cents: line.kind === 'gasto' && line.every === 'day' ? line.total * 7 : line.total,
      period: fixedPeriod[line.every],
      lastSeen: line.from,
      source: 'fijo en tus cuentas',
      inFixed: true,
    });
  }
  // Repeated charges: same name, same amount, at least twice, in the last 14 months.
  const charges = new Map<string, Movement[]>();
  for (const line of input.movements) {
    if (line.kind !== 'gasto' || !line.total) continue;
    const who = line.who || line.what || '';
    if (!who || daysBetweenDays(line.at.slice(0, 10), input.today) > 425) continue;
    const id = `${keyOf(who)}|${line.total}`;
    charges.set(id, [...(charges.get(id) ?? []), line]);
  }
  for (const lines of charges.values()) {
    if (lines.length < 2) continue;
    const sorted = [...lines].sort((a, b) => a.at.localeCompare(b.at));
    const last = sorted.at(-1)!;
    const days = sorted.map(({ at }) => Math.round(Date.parse(at) / 86_400_000));
    const period = periodOfGaps(days);
    if (period === 'desconocido') continue;
    const who = last.who || last.what || '';
    const before = [...input.movements]
      .filter((line) => line.kind === 'gasto' && keyOf(line.who || line.what || '') === keyOf(who) && line.total < last.total && line.at < sorted[0]!.at)
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    take(who, {
      what: last.what ?? '',
      cents: last.total,
      period,
      lastSeen: last.at.slice(0, 10),
      nextDue: addDaysTo(last.at.slice(0, 10), PERIOD_DAYS[period]),
      source: 'cargos repetidos en tus cuentas',
      ...(before ? { priceRose: true as const } : {}),
    });
  }

  const kinds = new Map<string, string[]>();
  for (const one of found.values()) {
    const kind = kindOfService(one.who);
    if (kind) kinds.set(kind, [...(kinds.get(kind) ?? []), one.who]);
  }
  return [...found.entries()]
    .map(([id, one]): Subscription => {
      const signals: string[] = [];
      if (one.trial) signals.push('parece una prueba que pasa a cobrar');
      if (!one.inFixed && one.sources.has('correo')) signals.push('no está entre tus gastos fijos');
      const kind = kindOfService(one.who);
      const rivals = kind ? (kinds.get(kind) ?? []).filter((who) => who !== one.who) : [];
      if (rivals.length) signals.push(`tienes otro servicio de ${kind}: ${rivals.join(', ')}`);
      if (one.priceRose) signals.push('ha subido de precio');
      if (one.nextDue && daysBetweenDays(input.today, one.nextDue) >= 0 && daysBetweenDays(input.today, one.nextDue) <= 7)
        signals.push(`se renueva ${daysBetweenDays(input.today, one.nextDue) === 0 ? 'hoy' : daysBetweenDays(input.today, one.nextDue) === 1 ? 'mañana' : `en ${daysBetweenDays(input.today, one.nextDue)} días`}`);
      if (one.inFixed && daysBetweenDays(one.lastSeen, input.today) > 120 && !one.sources.has('correo'))
        signals.push('sigue en tus gastos fijos, pero hace tiempo que no escribe');
      const annual = one.cents !== undefined ? annualCents(one.cents, one.period) : null;
      return {
        id,
        who: one.who,
        what: one.what,
        ...(one.cents !== undefined ? { cents: one.cents } : {}),
        period: one.period,
        ...(annual !== null ? { annualCents: annual } : {}),
        ...(one.nextDue ? { nextDue: one.nextDue } : {}),
        lastSeen: one.lastSeen,
        sources: [...one.sources],
        ...(one.link ? { link: one.link } : {}),
        signals,
        forgottenScore: signals.length,
        status: decided[id]?.status ?? 'detectada',
        ...(decided[id]?.decidedAt ? { decidedAt: decided[id]!.decidedAt } : {}),
      };
    })
    .sort((a, b) => b.forgottenScore - a.forgottenScore || (b.annualCents ?? 0) - (a.annualCents ?? 0) || a.who.localeCompare(b.who));
}

export const subscriptionsYearCents = (list: Subscription[]): number =>
  list.filter(({ status }) => status !== 'cancelada_por_el').reduce((sum, one) => sum + (one.annualCents ?? 0), 0);

// ---------------------------------------------------------------- inbox triage and the day plan

export interface TriageItem {
  matter: Matter;
  score: number;
  why: string;
  bucket: 'importante' | 'puede_esperar';
}

const KIND_WEIGHT: Record<Matter['kind'], number> = { plazo: 50, respuesta: 55, factura: 40, suscripcion: 35, invitacion: 25, entrega: 20 };

/** Only what matters, with the reason on each one. Nothing is archived or deleted here. */
export function triage(matters: Matter[], today: string): { important: TriageItem[]; waiting: TriageItem[] } {
  const scored = matters
    .filter(({ outcome }) => !outcome)
    .map((matter): TriageItem => {
      const reasons: string[] = [];
      let score = KIND_WEIGHT[matter.kind];
      if (matter.kind === 'respuesta') reasons.push('una persona espera respuesta');
      if (matter.kind === 'plazo') reasons.push('tiene fecha límite');
      if (matter.due) {
        const days = daysBetweenDays(today, matter.due);
        if (days < 0) {
          score += 60;
          reasons.push('ya venció');
        } else if (days === 0) {
          score += 55;
          reasons.push('es hoy');
        } else if (days <= 2) {
          score += 40;
          reasons.push(`queda${days === 1 ? '' : 'n'} ${days} día${days === 1 ? '' : 's'}`);
        } else if (days <= 7) {
          score += 20;
          reasons.push('es esta semana');
        } else reasons.push('aún queda tiempo');
      }
      if (matter.amount && matter.amount >= 5000) {
        score += 15;
        reasons.push(`son ${euros(matter.amount)}`);
      }
      return { matter, score, why: reasons.join(', ') || 'sin prisa aparente', bucket: score >= 55 ? 'importante' : 'puede_esperar' };
    })
    .sort((a, b) => b.score - a.score || (a.matter.due ?? '9').localeCompare(b.matter.due ?? '9'));
  return { important: scored.filter(({ bucket }) => bucket === 'importante'), waiting: scored.filter(({ bucket }) => bucket === 'puede_esperar') };
}

export interface DayPlan {
  day: string;
  /** Ordered blocks, ready to read or print. */
  blocks: Array<{ title: string; lines: string[] }>;
  text: string;
}

const hourOf = (iso: string): string => iso.slice(11, 16);

/** The day from mail, calendar and tasks together. Pure: the server feeds it what exists. */
export function dayPlan(input: { today: string; matters: Matter[]; events: CalendarItem[]; tasks: TaskItem[] }): DayPlan {
  const { today } = input;
  const events = input.events
    .filter(({ start }) => start.slice(0, 10) === today)
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((event) => `${event.allDay ? 'Todo el día' : hourOf(event.start)}: ${event.title}${event.location ? ` (${event.location})` : ''}`);
  const open = input.tasks.filter(({ done }) => !done);
  const overdue = open.filter(({ due }) => due && due.slice(0, 10) < today).sort((a, b) => a.due!.localeCompare(b.due!));
  const dueToday = open.filter(({ due }) => due?.slice(0, 10) === today);
  const { important, waiting } = triage(input.matters, today);
  const deliveries = input.matters.filter(({ kind, outcome, due }) => kind === 'entrega' && !outcome && due && daysBetweenDays(today, due) <= 3);
  const deadlines = input.matters.filter(({ kind, outcome, due }) => (kind === 'plazo' || kind === 'factura' || kind === 'suscripcion') && !outcome && due && daysBetweenDays(today, due) >= 0 && daysBetweenDays(today, due) <= 7);
  const blocks = [
    { title: 'Citas de hoy', lines: events },
    { title: 'Correo importante', lines: important.slice(0, 8).map(({ matter, why }) => `${matter.who}: ${matter.what} (${why})`) },
    {
      title: 'Tareas',
      lines: [
        ...overdue.slice(0, 8).map((task) => `Vencida: ${task.title}`),
        ...dueToday.slice(0, 8).map((task) => `Hoy: ${task.title}`),
      ],
    },
    { title: 'Entregas y plazos próximos', lines: [...deliveries, ...deadlines].slice(0, 8).map((matter) => `${spoken(matter.due!)}, ${matter.who}: ${matter.what}${matter.amount ? `, ${euros(matter.amount)}` : ''}`) },
    { title: 'Puede esperar', lines: waiting.length ? [`${waiting.length} correo${waiting.length === 1 ? '' : 's'} sin prisa: ${waiting.slice(0, 4).map(({ matter }) => matter.who).join(', ')}`] : [] },
  ].filter(({ lines }) => lines.length);
  const text = blocks.length
    ? blocks.map(({ title, lines }) => `${title}:\n${lines.map((line) => `- ${line}`).join('\n')}`).join('\n')
    : 'Hoy no hay citas, correo importante ni tareas con fecha. Día libre de verdad.';
  return { day: today, blocks, text };
}

// ---------------------------------------------------------------- best version at the best price, with reviews

export interface ShopSource {
  id: string;
  name: string;
  /** Public search address template with {q}, when he configures one. No credentials in it. */
  searchUrl?: string;
  note?: string;
  at: string;
}

export interface ReviewSource {
  source: string;
  /** 0–5 as that source gives it. */
  rating: number;
  count: number;
  url?: string;
  pros?: string[];
  cons?: string[];
  at?: string;
}

export interface ProductOffer {
  id: string;
  what: string;
  brand?: string;
  shop: string;
  cents: number;
  shippingCents?: number;
  amount?: number;
  unit?: string;
  url?: string;
  warrantyMonths?: number;
  returnDays?: number;
  /** Keywords for his style profile: «negro», «minimalista»… */
  tags?: string[];
  reviews?: ReviewSource[];
  at: string;
  from: 'dicho' | 'helen' | 'fuente';
}

export interface ReviewSummary {
  /** Weighted by how many reviews each source has; null when nobody reviewed it. */
  rating: number | null;
  count: number;
  pros: string[];
  cons: string[];
  sources: Array<{ source: string; rating: number; count: number; url?: string }>;
  text: string;
}

/** Reviews summed up with their sources named. No review, no rating: never invented. */
export function summarizeReviews(reviews: ReviewSource[] = []): ReviewSummary {
  const usable = reviews.filter(({ rating, count }) => rating >= 0 && rating <= 5 && count > 0);
  const count = usable.reduce((sum, one) => sum + one.count, 0);
  const rating = count ? Math.round((usable.reduce((sum, one) => sum + one.rating * one.count, 0) / count) * 10) / 10 : null;
  const top = (pick: (one: ReviewSource) => string[] | undefined): string[] => {
    const seen = new Map<string, number>();
    for (const one of usable) for (const item of pick(one) ?? []) {
      const key = plain(item);
      if (key) seen.set(clean(item, 90), (seen.get(clean(item, 90)) ?? 0) + 1);
    }
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([item]) => item);
  };
  const pros = top(({ pros }) => pros);
  const cons = top(({ cons }) => cons);
  const sources = usable.map(({ source, rating: value, count: n, url }) => ({ source: clean(source, 60), rating: value, count: n, ...(https(url) ? { url: https(url) } : {}) }));
  const text = rating === null
    ? 'Sin reseñas de ninguna fuente: no invento una nota.'
    : `${String(rating).replace('.', ',')}/5 en ${count} reseñas (${sources.map(({ source, rating: value, count: n }) => `${source} ${String(value).replace('.', ',')}·${n}`).join(', ')}).${pros.length ? ` A favor: ${pros.join('; ')}.` : ''}${cons.length ? ` En contra: ${cons.join('; ')}.` : ''}`;
  return { rating, count, pros, cons, sources, text };
}

export interface RankedProduct extends ProductOffer {
  totalCents: number;
  unitCents?: number;
  per?: string;
  review: ReviewSummary;
  score: number;
  why: string;
  styleMatch: string[];
}

/**
 * Best version at the best price: delivered total first, € per unit when sizes
 * differ, reviews weighted by count (a 5/5 with 3 reviews does not beat a
 * 4,6 with 2.000), warranty and returns as a small plus, his style as a tie
 * breaker. The cheapest and the best value are both named when they differ.
 */
export function compareProducts(offers: ProductOffer[], style: StyleProfile | null = null): RankedProduct[] {
  const liked = new Set([...(style?.colors ?? []), ...(style?.styles ?? []), ...(style?.brands ?? [])].map(plain));
  const disliked = new Set([...(style?.avoid ?? [])].map(plain));
  const ranked = offers
    .filter(({ cents, what, shop }) => cents > 0 && clean(what) && clean(shop))
    .map((offer): RankedProduct => {
      const totalCents = offer.cents + (offer.shippingCents ?? 0);
      const unit = offer.amount && offer.unit ? unitPriceCents(totalCents, offer.amount, offer.unit) : null;
      const review = summarizeReviews(offer.reviews);
      const tags = [...(offer.tags ?? []), offer.brand ?? ''].map(plain).filter(Boolean);
      const styleMatch = tags.filter((tag) => liked.has(tag));
      const styleClash = tags.filter((tag) => disliked.has(tag));
      // Bayesian pull towards 3,5 until there are reviews enough to trust.
      const trusted = review.rating === null ? 3.5 : (review.rating * review.count + 3.5 * 30) / (review.count + 30);
      const score = Math.round((trusted * 20 + Math.min(offer.warrantyMonths ?? 0, 36) / 6 + Math.min(offer.returnDays ?? 0, 60) / 20 + styleMatch.length * 3 - styleClash.length * 8) * 10) / 10;
      return {
        ...offer,
        totalCents,
        ...(unit ? { unitCents: unit.cents, per: unit.per } : {}),
        review,
        score,
        why: '',
        styleMatch,
      };
    });
  const byUnit = ranked.every(({ unitCents }) => unitCents !== undefined) && ranked.length > 1;
  const priceOf = (one: RankedProduct): number => (byUnit ? one.unitCents! : one.totalCents);
  const cheapest = [...ranked].sort((a, b) => priceOf(a) - priceOf(b))[0];
  // Value: score per euro, so a slightly dearer much better one can win, said out loud.
  const value = (one: RankedProduct): number => one.score / Math.max(priceOf(one) / 100, 0.01);
  const best = [...ranked].sort((a, b) => value(b) - value(a) || priceOf(a) - priceOf(b))[0];
  for (const one of ranked) {
    const parts: string[] = [];
    if (one === cheapest) parts.push(byUnit ? `el más barato por ${one.per}` : 'el total más barato con envío');
    if (one === best && best !== cheapest) parts.push('la mejor relación calidad-precio según reseñas y garantía');
    if (one.review.rating !== null) parts.push(one.review.text.split('.')[0]!.toLowerCase());
    else parts.push('sin reseñas');
    if (one.styleMatch.length) parts.push(`encaja con tu estilo (${one.styleMatch.join(', ')})`);
    if (cheapest && one !== cheapest) parts.push(`${euros(priceOf(one) - priceOf(cheapest))}${byUnit ? `/${one.per}` : ''} más que el más barato`);
    one.why = parts.join('; ');
  }
  return ranked.sort((a, b) => Number(a !== best) - Number(b !== best) || value(b) - value(a) || priceOf(a) - priceOf(b));
}

// ---------------------------------------------------------------- style profile and look book

export interface StyleProfile {
  sizes?: Record<string, string>;
  colors: string[];
  styles: string[];
  brands: string[];
  avoid: string[];
  budgetCents?: number;
  note?: string;
  at: string;
}
export const NO_STYLE: StyleProfile = { colors: [], styles: [], brands: [], avoid: [], at: '' };

export type GarmentKind = 'arriba' | 'abajo' | 'calzado' | 'abrigo' | 'accesorio' | 'vestido';
export interface Garment {
  id: string;
  name: string;
  kind: GarmentKind;
  color?: string;
  style?: string;
  season?: 'verano' | 'invierno' | 'entretiempo' | 'todo';
  /** Photo in his Drive, when Google is connected; the link, never a copy here. */
  photoUrl?: string;
  at: string;
}
export interface Outfit {
  id: string;
  name: string;
  garmentIds: string[];
  occasion?: string;
  why: string;
  at: string;
  saved?: true;
}

const NEUTRAL = new Set(['negro', 'blanco', 'gris', 'beige', 'marron', 'azul marino', 'crudo']);
const colorsFit = (a?: string, b?: string): boolean => !a || !b || plain(a) === plain(b) || NEUTRAL.has(plain(a)) || NEUTRAL.has(plain(b));

/** Outfits from what he has: one of each part, colours that do not fight, his taste first. */
export function proposeOutfits(garments: Garment[], profile: StyleProfile, options: { occasion?: string; season?: Garment['season']; max?: number } = {}): Outfit[] {
  const usable = garments.filter((one) => !options.season || !one.season || one.season === 'todo' || one.season === options.season);
  const of = (kind: GarmentKind): Garment[] => usable.filter((one) => one.kind === kind);
  const score = (one: Garment): number =>
    (one.color && profile.colors.map(plain).includes(plain(one.color)) ? 2 : 0) +
    (one.style && profile.styles.map(plain).includes(plain(one.style)) ? 2 : 0) -
    (one.color && profile.avoid.map(plain).includes(plain(one.color)) ? 5 : 0) -
    (one.style && profile.avoid.map(plain).includes(plain(one.style)) ? 5 : 0);
  const best = (kind: GarmentKind): Garment[] => of(kind).sort((a, b) => score(b) - score(a)).slice(0, 3);
  const outfits: Outfit[] = [];
  const tops = [...best('arriba'), ...best('vestido')];
  for (const top of tops) {
    const bottoms = top.kind === 'vestido' ? [undefined] : best('abajo').filter((one) => colorsFit(top.color, one.color));
    for (const bottom of bottoms.slice(0, 2)) {
      const shoes = best('calzado').find((one) => colorsFit(top.color, one.color) && colorsFit(bottom?.color, one.color));
      const coat = options.season === 'invierno' || options.season === 'entretiempo' ? best('abrigo').find((one) => colorsFit(top.color, one.color)) : undefined;
      const pieces = [top, bottom, shoes, coat].filter((one): one is Garment => Boolean(one));
      if (pieces.length < 2) continue;
      const liked = pieces.flatMap((one) => [one.color, one.style].filter((tag): tag is string => Boolean(tag && [...profile.colors, ...profile.styles].map(plain).includes(plain(tag)))));
      outfits.push({
        id: `conjunto-${pieces.map(({ id }) => id).join('-')}`.slice(0, 120),
        name: pieces.map(({ name }) => name).join(' + '),
        garmentIds: pieces.map(({ id }) => id),
        ...(options.occasion ? { occasion: options.occasion } : {}),
        why: liked.length ? `con lo que te gusta: ${[...new Set(liked)].join(', ')}` : 'colores que no se pelean, de lo que tienes',
        at: '',
      });
      if (outfits.length >= (options.max ?? 4)) return outfits;
    }
  }
  return outfits;
}

// ---------------------------------------------------------------- price drop watching on what he bought

export interface PriceWatch {
  id: string;
  what: string;
  shop: string;
  paidCents: number;
  boughtDay: string;
  url?: string;
  /** Days the shop gives to claim a drop, when he or the shop says. Default 30, said as such. */
  claimDays?: number;
  currentCents?: number;
  checkedAt?: string;
  status: 'vigilando' | 'bajada' | 'reclamacion_propuesta' | 'reclamada_por_el' | 'delegada_helen' | 'cerrada';
  at: string;
}

export interface DropClaim {
  watch: PriceWatch;
  dropCents: number;
  daysLeft: number;
  worth: boolean;
  why: string;
  /** The claim text, ready for him to send or for Helen with his yes. Never sent alone. */
  draft: string;
}

/** A drop worth claiming: inside the shop window and big enough to bother. Proposal only. */
export function dropClaim(watch: PriceWatch, today: string): DropClaim | null {
  if (watch.currentCents === undefined || watch.currentCents >= watch.paidCents) return null;
  const dropCents = watch.paidCents - watch.currentCents;
  const window = watch.claimDays ?? 30;
  const daysLeft = window - daysBetweenDays(watch.boughtDay, today);
  const worth = daysLeft >= 0 && (dropCents >= 500 || dropCents >= watch.paidCents * 0.05);
  const why = daysLeft < 0
    ? `fuera del plazo de ${window} días${watch.claimDays ? '' : ' (el que supongo si la tienda no dice otro)'}`
    : worth
      ? `bajó ${euros(dropCents)} y quedan ${daysLeft} días para reclamar`
      : `bajó solo ${euros(dropCents)}: no compensa reclamar`;
  return {
    watch,
    dropCents,
    daysLeft,
    worth,
    why,
    draft: `Hola: compré «${watch.what}» el ${spoken(watch.boughtDay)} por ${euros(watch.paidCents)} y ahora está a ${euros(watch.currentCents)}. ¿Podéis devolverme la diferencia de ${euros(dropCents)} según vuestra política de ajuste de precio? Gracias.`,
  };
}

// ---------------------------------------------------------------- importing memory from another AI

export type MemoryKind = 'gustos' | 'estudios_trabajo' | 'familia_gente' | 'rutinas' | 'salud' | 'dinero' | 'preferencias' | 'otros';
export interface MemoryCandidate {
  id: string;
  text: string;
  kind: MemoryKind;
  /** Chosen by default; sensitive or duplicated ones start unchosen, he ticks them. */
  selected: boolean;
  why?: string;
}
export interface MemoryImport {
  id: string;
  /** Which AI it came from, as he names it: «ChatGPT», «Claude»… */
  source: string;
  at: string;
  candidates: MemoryCandidate[];
  /** Lines left out because they look like secrets; counted, never kept. */
  secretsLeftOut: number;
  status: 'esperando_eleccion' | 'guardada' | 'deshecha';
  /** Fact ids it created, so undo removes exactly those. */
  factIds?: string[];
}

const SECRET_LINE = /contrasena|password|clave|pin\b|codigo de (?:acceso|verificacion)|tarjeta|\b\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}\b|iban|dni\b|pasaporte/i;
const KIND_WORDS: Array<[MemoryKind, RegExp]> = [
  ['salud', /alerg|medic|enferm|dieta|peso|gimnasio|entren|dormir|sueno|doctor|medico/],
  ['dinero', /sueldo|salario|cuenta banc|ahorr|deuda|presupuesto|inversion/],
  ['familia_gente', /madre|padre|hermana|hermano|familia|novia|novio|amiga|amigo|pareja/],
  ['estudios_trabajo', /universidad|estudia|trabaja|trabajo|curso|asignatura|empresa|profesion/],
  ['rutinas', /cada dia|rutina|se levanta|desayuna|horario|los lunes|por la manana|por la noche/],
  ['gustos', /le gusta|le encanta|favorit|odia|no le gusta|musica|cine|libro|juego|comida/],
  ['preferencias', /prefiere|siempre|nunca|le molesta|quiere que|formato|idioma/],
];
const kindOfMemory = (text: string): MemoryKind => KIND_WORDS.find(([, words]) => words.test(plain(text)))?.[0] ?? 'otros';

/**
 * Parses what another AI answered about him into candidates he can tick.
 * Bullets, numbers and headings become lines; secrets are left out and only
 * counted; what he already has starts unchosen. Nothing is remembered until
 * he chooses.
 */
export function parseMemoryImport(text: string, source: string, existing: string[] = []): { candidates: MemoryCandidate[]; secretsLeftOut: number } {
  const known = new Set(existing.map((one) => plain(one)));
  const seen = new Set<string>();
  const candidates: MemoryCandidate[] = [];
  let secretsLeftOut = 0;
  const lines = String(text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ])/))
    .map((line) =>
      clean(
        line
          .replace(/^\s*(?:#{1,6}\s*|[-*•·]\s+|\d{1,3}[.)]\s+)/, '')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/^(?:nombre|edad|ciudad|ocupacion|trabajo|estudios|gustos|preferencias|familia|rutina|salud)\s*:\s*/i, (head) => `${head.replace(/\s*:\s*$/, '')}: `),
        300,
      ),
    )
    .filter((line) => line.length >= 8 && !/^(claro|por supuesto|aqui tienes|esto es lo que|segun (?:nuestras|mis) conversaciones|no tengo|no se)\b/i.test(plain(line)));
  for (const line of lines) {
    if (SECRET_LINE.test(plain(line)) || SECRET_LINE.test(line)) {
      secretsLeftOut += 1;
      continue;
    }
    const key = plain(line);
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = kindOfMemory(line);
    const duplicate = known.has(key) || [...known].some((one) => one.length > 20 && (key.includes(one) || one.includes(key)));
    const sensitive = kind === 'salud' || kind === 'dinero';
    candidates.push({
      id: `c${candidates.length + 1}`,
      text: line.replace(/[.;]+$/, ''),
      kind,
      selected: !duplicate && !sensitive,
      ...(duplicate ? { why: 'ya lo tengo guardado' } : sensitive ? { why: 'es de salud o dinero: lo marcas tú si quieres que lo recuerde' } : {}),
    });
    if (candidates.length >= 200) break;
  }
  void source;
  return { candidates, secretsLeftOut };
}

// ---------------------------------------------------------------- panel and morning newspaper

/** Paid for and, by the look of it, not used: what he should decide about. */
export const forgotten = ({ forgottenScore, status }: Subscription): boolean => forgottenScore >= 2 && status === 'detectada';

export interface PanelLine {
  area: string;
  text: string;
  waiting?: number;
}
export interface Panel {
  day: string;
  refreshedAt: string;
  lines: PanelLine[];
  waitingTotal: number;
  text: string;
}

export function buildPanel(day: string, refreshedAt: string, lines: PanelLine[]): Panel {
  const waitingTotal = lines.reduce((sum, one) => sum + (one.waiting ?? 0), 0);
  const text = lines.map(({ area, text: line, waiting }) => `${area}: ${line}${waiting ? ` (${waiting} esperando tu sí)` : ''}`).join('\n');
  return { day, refreshedAt, lines, waitingTotal, text };
}

export interface Newspaper {
  day: string;
  title: string;
  sections: Array<{ title: string; lines: string[] }>;
  /** Plain text of the whole paper, for printing or reading aloud. */
  text: string;
  missing: string[];
}

export function buildNewspaper(input: {
  day: string;
  dayName: string;
  plan: DayPlan;
  weather?: string;
  news: NewsItem[];
  subscriptions?: Subscription[];
  drops?: DropClaim[];
}): Newspaper {
  const sections: Newspaper['sections'] = [];
  const missing: string[] = [];
  if (input.weather) sections.push({ title: 'El tiempo', lines: [input.weather] });
  else missing.push('el tiempo (sin ciudad guardada o sin respuesta del servicio)');
  for (const block of input.plan.blocks) sections.push(block);
  const renewals = (input.subscriptions ?? []).filter(({ nextDue, status }) => nextDue && status !== 'cancelada_por_el' && daysBetweenDays(input.day, nextDue) >= 0 && daysBetweenDays(input.day, nextDue) <= 7);
  if (renewals.length)
    sections.push({ title: 'Suscripciones que se renuevan', lines: renewals.map((one) => `${spoken(one.nextDue!)}, ${one.who}${one.cents !== undefined ? `, ${euros(one.cents)}${one.period !== 'desconocido' ? `/${one.period}` : ''}` : ''}${one.annualCents ? ` (${euros(one.annualCents)} al año)` : ''}`) });
  const drops = (input.drops ?? []).filter(({ worth }) => worth);
  if (drops.length) sections.push({ title: 'Bajadas de precio', lines: drops.map(({ watch, why }) => `${watch.what} en ${watch.shop}: ${why}`) });
  if (input.news.length)
    sections.push({ title: 'Noticias de tu perfil', lines: input.news.slice(0, 6).map((item) => `${item.headline}${item.source ? ` (${item.source})` : ''}`) });
  else missing.push('noticias (tu cola está vacía: pídeme que busque de tus temas)');
  const title = `Tu periódico del ${input.dayName}`;
  const text = [title, ...sections.flatMap(({ title: head, lines }) => ['', head.toUpperCase(), ...lines.map((line) => `- ${line}`)]), ...(missing.length ? ['', `Sin datos hoy: ${missing.join('; ')}.`] : [])].join('\n');
  return { day: input.day, title, sections, text, missing };
}

// ---------------------------------------------------------------- the view

export interface IdeasView {
  subscriptions: Subscription[];
  subscriptionsYearCents: number;
  triage: { important: TriageItem[]; waitingCount: number };
  plan: DayPlan;
  sources: ShopSource[];
  comparisons: Array<{ id: string; what: string; at: string; ranked: RankedProduct[] }>;
  style: StyleProfile;
  garments: Garment[];
  outfits: Outfit[];
  priceWatches: PriceWatch[];
  drops: DropClaim[];
  imports: MemoryImport[];
  panel: Panel;
  newspaper: Newspaper;
  /** What is missing for the parts she cannot execute herself, said plainly. */
  missing: string[];
}
