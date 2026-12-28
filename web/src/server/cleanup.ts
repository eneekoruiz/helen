/**
 * Getting his whole mailbox up to date: thousands of messages in a few piles, one tap each. Counting, grouping and
 * protecting are code, never the model. Deleting is always the bin, every lot carries a label of its own so that it
 * can be taken back whole, and it works in small pieces because a request is cut at a minute.
 */
import type { CleanupDo, CleanupMail, CleanupView } from '../lib/contract.ts';
import { listed } from '../lib/money.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { env } from './env.ts';
import { checkUrl, transport } from './extras/page.ts';
import { accounts, as } from './google/accounts.ts';
import { GMAIL, google, GoogleError, NO_GOOGLE, PEOPLE } from './google/auth.ts';
import { person } from './google/people.ts';
import { dayOf, MINUTE, DAY } from './time.ts';
import { NotConnected, ToolError, type Docs } from './tool.ts';
import { readUni } from './uni.ts';

interface Part {
  key: string;
  title: string;
  /** The search, without what protects. */
  q: string;
  do: CleanupDo;
  /** How old, in days, what is in the pile is. */
  days: number;
  /** Protected mail stays out: every pile that proposes deleting. */
  guard: boolean;
  spam?: true;
  ruled?: true;
}
interface Pile extends Part {
  account: string;
  count: number;
  examples: CleanupMail[];
  senders: Array<{ address: string; name: string; count: number }>;
  good?: Array<CleanupMail & { id: string }>;
  /** How to leave the list, as its mail says it. */
  leave?: { url: string; oneClick?: true; left?: true };
}
/** What one tap does in one account: it shares a label, and is taken back whole. */
interface Lot {
  id: string;
  account: string;
  label: string;
  at: string;
  parts: Part[];
  /** The part and, inside it, the kind of message it is on. */
  i: number;
  c: number;
  done: number;
  total: number;
  did: Record<CleanupDo, number>;
  state: 'doing' | 'done' | 'undoing' | 'undone' | 'failed';
  ids?: Marks;
  fails?: number;
  error?: string;
  told?: true;
  /** From a rule: he has not asked for it today, so its label stays out of his list. */
  quiet?: true;
}
/** The labels of a lot: everything it touched, and how it was before. */
interface Marks {
  all: string;
  unread: string;
  inbox: string;
  spam: string;
}
interface Scan {
  todo: Array<{ account: string; step: string }>;
  done: number;
  /** Where it is in his sent mail. */
  page?: string;
  pages?: number;
  /** Who writes a lot and is never opened, by account. They have their own pile, so the others leave them out. */
  loud: Record<string, string[]>;
}
export interface CleanupDoc {
  at?: string;
  scan?: Scan;
  /** Who he writes to or has in his contacts, by account. */
  people: Record<string, string[]>;
  counts: Record<string, { unread: number; recent: number }>;
  piles: Pile[];
  lots: Lot[];
  rules: Array<Part & { id: string; account: string }>;
  /** The day the rules last ran. */
  ruled?: string;
  /** Whoever is working, until then; and Google asking to go slower, until then. Real clock. */
  busy?: number;
  wait?: number;
  error?: string;
}
export const NO_CLEANUP: CleanupDoc = { people: {}, counts: {}, piles: [], lots: [], rules: [] };

/** Of a heartbeat, where nobody waits more than 25 s for one of them: it starts nothing after this. */
const BUDGET = 13_000;
const LEASE = 90_000;
/** A page of Gmail. At most 1,000 fit in one change. */
const PAGE = 500;
const KEPT_DAYS = 30;
const SENT_PAGES = 20;
const MAX_PEOPLE = 1600;
const PER_QUERY = 50;
const LOUD = 20;

// ---------------------------------------------------------------- what is protected

/** In the subject: what one looks for a year later. Spanish, English and basic Basque. */
const KEEP =
  'factura facturas recibo recibos ticket tickets garantía garantia contrato billete billetes reserva entrada entradas matrícula matricula nómina nomina seguro impuesto impuestos banco médico medico cita certificado ' +
  'confirmación confirmacion confirmado confirmada "tu compra" "su compra" pago devolución devolucion reembolso licencia beca examen entrevista candidatura ' +
  'invoice receipt warranty contract booking reservation payslip insurance tax bank doctor appointment certificate confirmation confirmed "your purchase" payment refund license scholarship exam interview ' +
  'faktura ordainagiri ordainketa berme kontratu txartel erreserba sarrera matrikula aseguru zerga banku mediku hitzordu ziurtagiri berrespen lizentzia beka azterketa';
/** Addresses of these are anybody's: they say nothing about where he studies or works. */
const ANYONE = /^(?:gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|protonmail|proton)\./;

const domains = (docs: Docs): string[] => [
  ...new Set([...readUni({ docs }).domains, ...accounts(docs).flatMap(({ email, aliases = [] }) => [email, ...aliases].map((one) => one.split('@')[1] ?? ''))].filter((domain) => domain && !ANYONE.test(domain))),
];

/** His own labels, not the ones she puts, as a search says them. */
async function labelsOf(docs: Docs): Promise<Array<{ id: string; name: string; type?: string }>> {
  return (await google(docs, `${GMAIL}/labels`)).labels ?? [];
}
const searched = (name: string) => `label:"${name.replace(/["(){}]/g, '').replace(/[\s/]+/g, '-')}"`;

interface Guard {
  /** Goes in the search itself. */
  not: string;
  /** Asked again on its own before touching anything: what these find stays. */
  also: string[];
}
/** Built once per account and run. `days`: how old the pile already is. */
async function guardOf(docs: Docs, people: string[]): Promise<(days: number, spam?: boolean) => Guard> {
  const his = (await labelsOf(docs)).filter(({ type, name }) => type === 'user' && !/^helen(\/|$)/i.test(name)).slice(0, 60).map(({ name }) => searched(name));
  const sites = domains(docs);
  const groups: string[] = [];
  for (let i = 0; i < people.length; i += PER_QUERY) groups.push(`from:{${people.slice(i, i + PER_QUERY).join(' ')}}`);
  return (days, spam = false) => {
    // In the spam folder a subject that says "factura" is the oldest trick: only who and what he has marked count.
    const any = ['is:starred', ...his, ...(spam ? [] : ['from:me', '(is:important category:primary)', `subject:{${KEEP}}`, 'filename:pdf', ...(sites.length ? [`from:{${sites.join(' ')}}`] : []), `newer_than:${Math.max(1, Math.min(days || 30, 30))}d`])];
    return { not: [...any, ...groups.slice(0, 1)].map((one) => `-${one}`).join(' '), also: [`{${any.join(' ')}}`, ...groups] };
  };
}

// ---------------------------------------------------------------- Gmail

const slowDown = (error: unknown): boolean => error instanceof GoogleError && (error.google === 429 || /despacio/.test(error.message));

async function list(docs: Docs, q: string, { page, label, max = PAGE }: { page?: string; label?: string; max?: number } = {}): Promise<{ ids: string[]; next?: string }> {
  const query = new URLSearchParams({ maxResults: String(max), ...(q ? { q } : {}), ...(page ? { pageToken: page } : {}), ...(label ? { labelIds: label } : {}) });
  if (label || /\bin:spam\b/.test(q)) query.set('includeSpamTrash', 'true');
  const found = await google(docs, `${GMAIL}/messages?${query}`);
  return { ids: ((found.messages ?? []) as Array<{ id: string }>).map(({ id }) => id), next: found.nextPageToken };
}

/** All that a search finds. */
async function every(docs: Docs, q: string): Promise<string[]> {
  const ids: string[] = [];
  let page: string | undefined;
  for (let i = 0; i < 60; i += 1) {
    const found = await list(docs, q, { page });
    ids.push(...found.ids);
    if (!(page = found.next)) break;
  }
  return ids;
}

/** A handful at a time: Gmail limits how much can be asked at once. */
async function some<T, R>(all: T[], ask: (one: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < all.length; i += 5) out.push(...(await Promise.all(all.slice(i, i + 5).map(ask))));
  return out;
}

/** What is protected among what a search finds. */
const held = async (docs: Docs, q: string, guard: Guard): Promise<Set<string>> => new Set((await some(guard.also, (also) => every(docs, `${q} ${also}`))).flat());

const modify = (docs: Docs, ids: string[], add: string[], remove: string[]) => google(docs, `${GMAIL}/messages/batchModify`, { ids, addLabelIds: add, removeLabelIds: remove });

async function headers(docs: Docs, ids: string[], names: string[]): Promise<Array<Record<string, string> & { id: string }>> {
  const query = new URLSearchParams({ format: 'metadata' });
  for (const name of names) query.append('metadataHeaders', name);
  return some(ids, async (id) => {
    const raw = await google(docs, `${GMAIL}/messages/${id}?${query}`);
    return Object.assign(Object.fromEntries(((raw.payload?.headers ?? []) as Array<{ name: string; value: string }>).map(({ name, value }) => [name.toLowerCase(), value])), { id });
  });
}

const line = (text = '') => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 120);
const shown = (found: Record<string, string>): CleanupMail => ({ from: line(person(found.from ?? '').name), subject: line(found.subject) || '(sin asunto)' });
const isSender = (address: string) => /^[\w.+'=-]{1,64}@[\w-]+(\.[\w-]+)+$/.test(address);

/** Who sends what, the heaviest first. */
function senders(found: Array<Record<string, string>>): Pile['senders'] {
  const all = new Map<string, Pile['senders'][number]>();
  for (const one of found) {
    const { name, address } = person(one.from ?? '');
    if (!isSender(address)) continue;
    const old = all.get(address);
    all.set(address, { address, name: old?.name ?? line(name), count: (old?.count ?? 0) + 1 });
  }
  return [...all.values()].sort((a, b) => b.count - a.count);
}

function leaveOf(found: Record<string, string> | undefined): Pile['leave'] {
  const url = /<(https:\/\/[^<>\s]{1,1500})>/i.exec(found?.['list-unsubscribe'] ?? '')?.[1];
  if (!url) return undefined;
  return { url, ...(/^\s*List-Unsubscribe=One-Click\s*$/i.test(found!['list-unsubscribe-post'] ?? '') ? { oneClick: true as const } : {}) };
}

// ---------------------------------------------------------------- the piles

const OFFERS = '-category:promotions -category:social';
const CODES = 'subject:{"código de verificación" "codigo de verificacion" "verification code" "código de acceso" "codigo de acceso" "código de seguridad" "codigo de seguridad" "security code" "one-time" "login code"}';
const PARCELS = 'subject:{"en reparto" "en camino" "ha sido entregado" "ha sido enviado" "hemos enviado" "tu envío" "tu envio" "tu paquete" "out for delivery" "has shipped" "has been delivered" "your package" "your shipment"}';
/** What he bought, and when, is a proof: it is never in a pile to delete. */
const ORDERS = 'subject:{pedido pedidos order eskaera}';

const PILES: Array<{ key: string; title: string; q: string; do: CleanupDo; days: number }> = [
  { key: 'promos', title: 'Promociones de hace más de un mes', q: 'category:promotions older_than:30d', do: 'trash', days: 30 },
  { key: 'social', title: 'Redes sociales de hace más de dos semanas', q: 'category:social older_than:14d', do: 'trash', days: 14 },
  { key: 'codes', title: 'Códigos de verificación caducados', q: `${CODES} older_than:2d ${OFFERS}`, do: 'trash', days: 2 },
  { key: 'parcels', title: 'Envíos y repartos de hace más de un mes', q: `${PARCELS} older_than:30d ${OFFERS} -${CODES}`, do: 'trash', days: 30 },
  { key: 'forums', title: 'Foros y listas de hace más de un mes', q: 'category:forums older_than:30d', do: 'archive', days: 30 },
  { key: 'updates', title: 'Avisos automáticos de hace más de tres meses', q: `category:updates older_than:90d -${CODES} -${PARCELS} -${ORDERS}`, do: 'trash', days: 90 },
  { key: 'invites', title: 'Invitaciones de calendario antiguas', q: `filename:ics older_than:30d ${OFFERS} -category:forums -category:updates`, do: 'archive', days: 30 },
  { key: 'old', title: 'Lo demás sin leer de hace más de un año', q: `is:unread older_than:365d ${OFFERS} -category:forums -category:updates -${CODES} -${PARCELS} -filename:ics`, do: 'archive', days: 365 },
];
/** What the others leave, the protected too: only read, so that the number of unread means something again. */
export const REST: Part = { key: 'rest', title: 'Lo que queda sin leer de hace más de un mes', q: 'is:unread older_than:30d', do: 'read', days: 30, guard: false };
const RECENT = `is:unread newer_than:30d ${OFFERS} -category:forums`;
const STEPS = ['unread', 'people', 'loud', ...PILES.map(({ key }) => key), REST.key, 'spam'];

const without = (addresses: string[] = []) => addresses.map((address) => ` -from:${address}`).join('');

/** The messages of a pile, without the protected ones. */
async function members(docs: Docs, part: Pick<Part, 'q' | 'days' | 'guard' | 'spam'>, guard: (days: number, spam?: boolean) => Guard): Promise<string[]> {
  if (!part.guard) return every(docs, part.q);
  const its = guard(part.days, part.spam);
  const found = await every(docs, `${part.q} ${its.not}`);
  if (!found.length) return [];
  const stay = await held(docs, part.q, its);
  return found.filter((id) => !stay.has(id));
}

async function measure(docs: Docs, account: string, part: Part, guard: (days: number, spam?: boolean) => Guard): Promise<Pile | null> {
  const ids = await members(docs, part, guard);
  if (!ids.length) return null;
  const sample = await headers(docs, ids.slice(0, 60), ['From', 'Subject', 'List-Unsubscribe', 'List-Unsubscribe-Post']);
  const leave = part.key.startsWith('from:') ? leaveOf(sample.find((one) => one['list-unsubscribe'])) : undefined;
  return { ...part, account, count: ids.length, examples: sample.slice(0, 3).map(shown), senders: senders(sample).slice(0, 5), ...(leave ? { leave } : {}) };
}

/** Who he writes to, a page of his sent mail at a time, and whoever is in his contacts. */
async function meet(docs: Docs, known: string[], page?: string): Promise<{ people: string[]; next?: string }> {
  const found = new Set(known);
  if (!page) {
    for (const [path, wants] of [['people/me/connections', 'personFields'], ['otherContacts', 'readMask']] as const) {
      // He may not have given that permission: then only what he has sent counts.
      const answer: any = await google(docs, `${PEOPLE}/${path}?${new URLSearchParams({ [wants]: 'emailAddresses', pageSize: '1000' })}`).catch((error) => {
        if (slowDown(error)) throw error;
        return {};
      });
      for (const one of answer.connections ?? answer.otherContacts ?? []) for (const { value } of one.emailAddresses ?? []) found.add(String(value).toLowerCase());
    }
  }
  const sent = await list(docs, 'in:sent', { page, max: 100 });
  for (const mail of await headers(docs, sent.ids, ['To', 'Cc'])) for (const one of `${mail.to ?? ''},${mail.cc ?? ''}`.split(',')) found.add(person(one).address);
  return { people: [...found].filter(isSender).slice(0, MAX_PEOPLE), next: sent.next };
}

/** Who writes him a lot and he never opens: at least twenty, not one read, never written to. */
async function loudest(docs: Docs, people: string[]): Promise<string[]> {
  const sample = await headers(docs, (await list(docs, 'is:unread older_than:30d', { max: 200 })).ids, ['From']);
  const mine = new Set([...people, ...domains(docs)]);
  const likely = senders(sample).filter(({ address, count }) => count >= 3 && !mine.has(address) && !mine.has(address.split('@')[1]!));
  const any = async (q: string, max = 1) => (await list(docs, q, { max })).ids.length >= max;
  const loud = await some(likely.slice(0, 20), async ({ address }) => (await any(`from:${address} is:unread`, LOUD)) && !(await any(`from:${address} is:read`)) && !(await any(`in:sent to:${address}`)));
  return likely.filter((_, i) => loud[i]).map(({ address }) => address);
}

const read = (docs: Docs) => docs.read('cleanup', NO_CLEANUP);
const write = (docs: Docs, change: (doc: CleanupDoc) => CleanupDoc) => docs.update('cleanup', NO_CLEANUP, change, true);
const tidies = (docs: Docs, account: string): boolean => Boolean(as(docs, account).read('google', NO_GOOGLE).tidies);

/** The rest is only offered when there is nothing else to decide: until then its number would count the others too. */
const othersLeft = (doc: CleanupDoc, account: string) => doc.piles.some((pile) => pile.account === account && pile.count > 0 && !pile.spam && pile.key !== REST.key);

/** Looks at all of it again. What he has already asked for goes on. */
export async function startScan(ctx: Context): Promise<void> {
  if (ctx.demo) return;
  const his = accounts(ctx.docs);
  if (!his.length) throw new NotConnected('google', 'Google no está conectado.');
  await write(ctx.docs, ({ error: _, wait: __, ...doc }) => (doc.scan ? doc : { ...doc, piles: [], scan: { todo: his.flatMap(({ email }) => STEPS.map((step) => ({ account: email, step }))), done: 0, loud: {} } }));
}

async function scanStep(ctx: Context, scan: Scan): Promise<void> {
  const [{ account, step }] = scan.todo as [Scan['todo'][number]];
  const docs = as(ctx.docs, account);
  const known = read(ctx.docs).people[account] ?? [];
  let change: (doc: CleanupDoc) => CleanupDoc = (doc) => doc;
  let next: Partial<Scan> = {};
  /** Steps that come out of this one. */
  let more: Scan['todo'] = [];
  let again = false;
  const add = (pile: Pile | null) => (pile ? (doc: CleanupDoc) => ({ ...doc, piles: [...doc.piles.filter((old) => old.account !== account || old.key !== pile.key), pile] }) : (doc: CleanupDoc) => doc);
  if (step === 'unread') {
    const counts = { unread: (await every(docs, 'is:unread')).length, recent: (await every(docs, RECENT)).length };
    change = (doc) => ({ ...doc, counts: { ...doc.counts, [account]: counts } });
  } else if (step === 'people') {
    const { people, next: page } = await meet(docs, known, scan.page);
    const pages = (scan.pages ?? 0) + 1;
    again = Boolean(page) && pages < SENT_PAGES;
    next = again ? { page, pages } : { page: undefined, pages: undefined };
    change = (doc) => ({ ...doc, people: { ...doc.people, [account]: people } });
  } else if (step === 'loud') {
    const loud = await loudest(docs, known);
    next = { loud: { ...scan.loud, [account]: loud } };
    more = loud.map((address) => ({ account, step: `from:${address}` }));
  } else {
    const guard = await guardOf(docs, known);
    if (step === 'spam') {
      const all = await every(docs, 'in:spam');
      const stay = all.length ? await held(docs, 'in:spam', guard(0, true)) : new Set<string>();
      const good = (await headers(docs, [...stay].slice(0, 20), ['From', 'Subject'])).map((one) => ({ id: one.id, ...shown(one) }));
      const rest = all.filter((id) => !stay.has(id));
      const sample = await headers(docs, rest.slice(0, 3), ['From', 'Subject']);
      change = add(all.length ? { key: 'spam', title: 'Spam', account, q: 'in:spam', do: 'trash', days: 0, guard: true, spam: true, count: rest.length, examples: sample.map(shown), senders: [], ...(good.length ? { good } : {}) } : null);
    } else if (step === REST.key) {
      change = add(othersLeft(read(ctx.docs), account) ? null : await measure(docs, account, REST, guard));
    } else if (step.startsWith('from:')) {
      const address = step.slice(5);
      const pile = await measure(docs, account, { key: step, title: address, q: `${step} older_than:30d`, do: 'trash', days: 30, guard: true }, guard);
      change = add(pile && { ...pile, title: pile.senders[0]?.name ?? address });
    } else {
      const { key, title, q, do: what, days } = PILES.find((one) => one.key === step)!;
      // The ones with a pile of their own are not counted twice.
      change = add(await measure(docs, account, { key, title, q: q + without(scan.loud[account]), do: what, days, guard: what === 'trash' }, guard));
    }
  }
  await write(ctx.docs, (doc) => {
    const changed = change(doc);
    if (!changed.scan) return changed;
    const [first, ...rest] = changed.scan.todo;
    const todo = again ? changed.scan.todo : [...more, ...rest];
    // The senders go before the other piles, right after finding them.
    if (!todo.length && first) return { ...changed, scan: undefined, at: ctx.now.toISOString() };
    return { ...changed, scan: { ...changed.scan, ...next, todo, done: changed.scan.done + (again ? 0 : 1) } };
  });
}

// ---------------------------------------------------------------- doing it

/** The kinds of message a change goes through one after another, to remember how each was. */
const KINDS: Record<CleanupDo, Array<{ q: string; unread?: true; inbox?: true }>> = {
  trash: [{ q: 'is:unread in:inbox', unread: true, inbox: true }, { q: 'is:unread -in:inbox', unread: true }, { q: 'is:read in:inbox', inbox: true }, { q: 'is:read -in:inbox' }],
  archive: [{ q: 'is:unread in:inbox', unread: true, inbox: true }, { q: 'is:unread -in:inbox', unread: true }, { q: 'is:read in:inbox', inbox: true }],
  // Only that: they stay where they are.
  read: [{ q: 'is:unread', unread: true }],
};
const kindsOf = (part: Part) => (part.spam ? [{ q: 'is:unread', unread: true as const }, { q: 'is:read' }] : KINDS[part.do]);

async function marks(docs: Docs, { label: name, quiet }: Lot): Promise<Marks> {
  const have = await labelsOf(docs);
  const make = async (full: string, hidden = true): Promise<string> =>
    have.find((label) => label.name === full)?.id ?? (await google(docs, `${GMAIL}/labels`, { name: full, ...(hidden ? { labelListVisibility: 'labelHide', messageListVisibility: 'hide' } : {}) })).id;
  return { all: await make(name, Boolean(quiet)), unread: await make(`${name}/sin leer`), inbox: await make(`${name}/entrada`), spam: await make(`${name}/spam`) };
}

const save = (docs: Docs, id: string, change: (lot: Lot) => Lot) => write(docs, (doc) => ({ ...doc, lots: doc.lots.map((lot) => (lot.id === id ? change(lot) : lot)) }));

/** One change of at most a page. What it touches stops matching, so the next one starts from the top again. */
async function lotStep(ctx: Context, lot: Lot, cache: Map<string, Set<string>>): Promise<void> {
  const docs = as(ctx.docs, lot.account);
  if (ctx.demo) {
    const n = Math.min(2000, lot.state === 'undoing' ? lot.done : lot.total - lot.done);
    const done = lot.state === 'undoing' ? lot.done - n : lot.done + n;
    const over = lot.state === 'undoing' ? done === 0 : done === lot.total;
    const what = lot.parts[0]!.do;
    return void (await save(ctx.docs, lot.id, (old) => ({ ...old, done, did: { ...old.did, [what]: done }, ...(over ? { state: old.state === 'undoing' ? 'undone' : 'done' } : {}) })));
  }
  if (lot.state === 'undoing') {
    const { ids } = lot;
    // Without labels it never touched anything.
    const back: Array<[string, string[], string[]]> = ids ? [[ids.unread, ['UNREAD'], []], [ids.inbox, ['INBOX'], []], [ids.spam, ['SPAM'], []], [ids.all, [], ['TRASH']]] : [];
    for (const [label, add, remove] of back) {
      const found = await list(docs, '', { label });
      if (!found.ids.length) continue;
      await modify(docs, found.ids, add, [...remove, label]);
      return void (await save(ctx.docs, lot.id, (old) => ({ ...old, fails: 0, ...(label === ids!.all ? { done: Math.max(0, old.done - found.ids.length) } : {}) })));
    }
    return void (await save(ctx.docs, lot.id, (old) => ({ ...old, state: 'undone', done: 0 })));
  }
  const part = lot.parts[lot.i];
  if (!part) return void (await save(ctx.docs, lot.id, (old) => ({ ...old, state: 'done', total: old.done })));
  const kind = kindsOf(part)[lot.c];
  if (!kind) return void (await save(ctx.docs, lot.id, (old) => ({ ...old, i: old.i + 1, c: 0 })));
  const q = `${part.q} ${kind.q}`;
  const its = part.guard ? (await guardOf(docs, read(ctx.docs).people[lot.account] ?? []))(part.days, part.spam) : null;
  // Gmail's search takes a moment to notice what has just changed.
  const touched = cache.get(lot.id) ?? new Set<string>();
  cache.set(lot.id, touched);
  let page: string | undefined;
  let chosen: string[] = [];
  for (let i = 0; i < 60 && !chosen.length; i += 1) {
    const found = await list(docs, its ? `${q} ${its.not}` : q, { page });
    if (!found.ids.length) break;
    // Asked again, on its own, right before touching them.
    const key = `${lot.id} ${lot.i} ${lot.c}`;
    if (its && !cache.has(key)) cache.set(key, await held(docs, q, its));
    chosen = found.ids.filter((id) => !touched.has(id) && !cache.get(key)?.has(id));
    if (!(page = found.next)) break;
  }
  if (!chosen.length) return void (await save(ctx.docs, lot.id, (old) => ({ ...old, c: old.c + 1 })));
  // Its labels, only when there is something to put them on.
  const ids = lot.ids ?? (await marks(docs, lot));
  if (!lot.ids) await save(ctx.docs, lot.id, (old) => ({ ...old, ids }));
  const add = [ids.all, ...(kind.unread ? [ids.unread] : []), ...(kind.inbox ? [ids.inbox] : []), ...(part.spam ? [ids.spam] : []), ...(part.do === 'trash' ? ['TRASH'] : [])];
  const remove = part.spam ? ['SPAM'] : part.do === 'archive' ? ['INBOX', 'UNREAD'] : part.do === 'read' ? ['UNREAD'] : [];
  await modify(docs, chosen, add, remove);
  for (const id of chosen) touched.add(id);
  await save(ctx.docs, lot.id, (old) => ({ ...old, fails: 0, done: old.done + chosen.length, total: Math.max(old.total, old.done + chosen.length), did: { ...old.did, [part.do]: old.did[part.do] + chosen.length } }));
}

const running = ({ state }: Lot) => state === 'doing' || state === 'undoing';
export const pending = (ctx: Pick<Context, 'docs'>): boolean => Boolean(read(ctx.docs).scan) || read(ctx.docs).lots.some(running);

/** As much as fits in the time, one piece after another, saving where it is. Two at once do not do the same piece. */
export async function work(ctx: Context, budget = BUDGET): Promise<void> {
  const start = Date.now();
  let mine = false;
  await write(ctx.docs, (doc) => {
    mine = (doc.busy ?? 0) <= start && (doc.wait ?? 0) <= start && Boolean(doc.scan || doc.lots.some(running));
    return mine ? { ...doc, busy: start + LEASE, wait: undefined } : doc;
  });
  if (!mine) return;
  const cache = new Map<string, Set<string>>();
  try {
    do {
      const doc = read(ctx.docs);
      const lot = doc.lots.find(running);
      if (!lot && !doc.scan) break;
      try {
        if (lot) await lotStep(ctx, lot, cache);
        else await scanStep(ctx, doc.scan!);
      } catch (error) {
        if (!(error instanceof GoogleError)) throw error;
        if (slowDown(error)) {
          await write(ctx.docs, (old) => ({ ...old, wait: Date.now() + MINUTE }));
        } else if (lot) {
          await save(ctx.docs, lot.id, (old) => ({ ...old, fails: (old.fails ?? 0) + 1, ...((old.fails ?? 0) >= 4 ? { state: 'failed' as const, error: error.message } : {}) }));
        } else await write(ctx.docs, (old) => ({ ...old, scan: undefined, error: error.message }));
        break;
      }
    } while (Date.now() - start < budget);
    await finished(ctx);
  } finally {
    await write(ctx.docs, (doc) => ({ ...doc, busy: undefined }));
  }
}

// ---------------------------------------------------------------- what he decides

const number = (n: number) => n.toLocaleString('es-ES', { useGrouping: 'always' });
export function sayDid(did: Record<CleanupDo, number>): string {
  return listed([did.trash ? `${number(did.trash)} a la papelera` : '', did.archive ? `${number(did.archive)} archivados` : '', did.read ? `${number(did.read)} marcados como leídos` : ''].filter(Boolean));
}

/** When the last lot he asked for is over: how it went, and how much is left that matters. */
async function finished(ctx: Context): Promise<void> {
  const doc = read(ctx.docs);
  const over = doc.lots.filter((lot) => lot.state === 'done' && !lot.told);
  if (!over.length || doc.lots.some(running)) return;
  if (!ctx.demo)
    for (const account of new Set(over.map((lot) => lot.account))) {
      const its = as(ctx.docs, account);
      // Only the big number: if Google does not answer now, the old one stays.
      const counts = await Promise.all([every(its, 'is:unread'), every(its, RECENT)]).catch(() => null);
      const rest = othersLeft(doc, account) ? null : await measure(its, account, REST, () => ({ not: '', also: [] })).catch(() => null);
      await write(ctx.docs, (old) => ({
        ...old,
        ...(counts ? { counts: { ...old.counts, [account]: { unread: counts[0].length, recent: counts[1].length } } } : {}),
        piles: [...old.piles.filter((pile) => pile.account !== account || pile.key !== REST.key), ...(rest ? [rest] : [])],
      }));
    }
  await write(ctx.docs, (old) => ({ ...old, lots: old.lots.map((lot) => (over.some(({ id }) => id === lot.id) ? { ...lot, told: true } : lot)) }));
  const did = { trash: 0, archive: 0, read: 0 };
  for (const lot of over) for (const key of Object.keys(did) as CleanupDo[]) did[key] += lot.did[key];
  if (!did.trash && !did.archive && !did.read) return;
  const left = Object.values(read(ctx.docs).counts).reduce((sum, { recent }) => sum + recent, 0);
  await ctx.notify({
    id: `cleanup-${over.at(-1)!.id}`,
    title: 'El correo',
    text: `Tu Gmail está al día: ${sayDid(did)}.${left ? ` Quedan ${number(left)} sin leer que sí importan.` : ''}`,
    buttons: [
      { label: 'Deshacer', act: { action: 'cleanup', do: 'undo', id: over.at(-1)!.id } },
      ...(env.address ? [{ label: 'Verlo en Control', url: `${env.address}/control#correo` }] : []),
    ],
  });
}

export const pileId = ({ account, key }: { account: string; key: string }) => `${account}|${key}`;

function allowed(ctx: Context, account: string): void {
  if (!ctx.demo && !tidies(ctx.docs, account)) throw new ToolError(`No tengo permiso para ordenar ${account}. Vuelve a conectar la cuenta en Ajustes y marca todas las casillas.`);
}

function newLot(doc: CleanupDoc, ctx: Context, account: string, parts: Part[], total: number): Lot {
  const day = `Helen/${dayOf(ctx.now, ctx.timeZone)}`;
  const n = doc.lots.filter((lot) => lot.account === account && (lot.label === day || lot.label.startsWith(`${day} `))).length;
  return { id: newId(), account, label: n ? `${day} ${n + 1}` : day, at: ctx.now.toISOString(), parts, i: 0, c: 0, done: 0, total, did: { trash: 0, archive: 0, read: 0 }, state: 'doing' };
}

const recentLots = (lots: Lot[], now: Date) => lots.filter((lot) => running(lot) || now.getTime() - Date.parse(lot.at) < KEPT_DAYS * DAY);

/** Does with these piles what is said, or what she proposes. One lot per account. `out`: senders he has taken out. `all`: and what is left, read. */
export async function resolve(ctx: Context, ids: string[], how?: CleanupDo | 'keep', { out = [], all = false }: { out?: string[]; all?: boolean } = {}): Promise<number> {
  const chosen = read(ctx.docs).piles.filter((pile) => ids.includes(pileId(pile)) && (pile.count > 0 || how === 'keep'));
  if (!chosen.length) throw new ToolError('Ese montón ya no está. Pulsa «Ponme al día» para mirar otra vez.');
  if (how !== 'keep') for (const pile of chosen) allowed(ctx, pile.account);
  const away = out.filter(isSender);
  let total = 0;
  await write(ctx.docs, (doc) => {
    const mine = doc.piles.filter((pile) => ids.includes(pileId(pile)) && (pile.count > 0 || how === 'keep'));
    const piles = doc.piles.filter((pile) => !mine.includes(pile));
    if (how === 'keep' || !mine.length) return { ...doc, piles };
    total = mine.reduce((sum, { count }) => sum + count, 0);
    const lots = [...new Set(mine.map(({ account }) => account))].map((account) => {
      const own = mine.filter((pile) => pile.account === account);
      const parts = own.map(({ key, title, q, days, guard, spam, do: proposed }): Part => {
        const what = spam ? 'trash' : (how ?? proposed);
        return { key, title, q: q + without(away), do: what, days, guard: guard || what === 'trash', ...(spam ? { spam } : {}) };
      });
      if (all && !parts.some(({ key }) => key === REST.key)) parts.push(REST);
      return newLot(doc, ctx, account, parts, own.reduce((sum, { count }) => sum + count, 0));
    });
    return { ...doc, piles, lots: [...doc.lots, ...lots] };
  });
  return total;
}

/** Everything from somebody, as a pile of its own: it is counted and shown before touching anything. */
export async function fromSender(ctx: Context, words: string): Promise<Pile[]> {
  const who = words.replace(/["(){}<>:\\]/g, ' ').trim().slice(0, 80);
  if (who.length < 3) throw new ToolError('Falta de quién. Pregúntaselo.');
  const found: Pile[] = [];
  for (const { email } of accounts(ctx.docs)) {
    const docs = as(ctx.docs, email);
    let people = read(ctx.docs).people[email];
    // Without knowing who he writes to, nothing is deleted.
    if (!people) people = (await meet(docs, [])).people;
    const known = [...people];
    const part: Part = { key: `from:${who}`, title: who, q: `from:(${who})`, do: 'trash', days: 30, guard: true };
    let pile = await measure(docs, email, part, await guardOf(docs, known));
    // His sent mail may not have been read that far back: asked about these ones by name.
    const written: string[] = [];
    for (const { address } of pile?.senders ?? []) if (!known.includes(address) && (await list(docs, `in:sent to:${address}`, { max: 1 })).ids.length) written.push(address);
    if (written.length) {
      known.unshift(...written);
      pile = await measure(docs, email, part, await guardOf(docs, known));
    }
    await write(ctx.docs, (doc) => ({ ...doc, people: { ...doc.people, [email]: known } }));
    if (pile) found.push(pile);
  }
  await write(ctx.docs, (doc) => ({ ...doc, piles: [...doc.piles.filter((old) => !found.some((pile) => pileId(pile) === pileId(old))), ...found] }));
  return found;
}

/** What looked good in the spam goes back to his inbox. */
export async function rescue(ctx: Context, id: string): Promise<number> {
  const pile = read(ctx.docs).piles.find((one) => pileId(one) === id);
  if (!pile?.good?.length) throw new ToolError('En el spam no veo nada que rescatar.');
  allowed(ctx, pile.account);
  if (!ctx.demo) await modify(as(ctx.docs, pile.account), pile.good.map((one) => one.id), ['INBOX'], ['SPAM']);
  await write(ctx.docs, (doc) => ({ ...doc, piles: doc.piles.map((one) => (pileId(one) === id ? { ...one, good: undefined } : one)) }));
  return pile.good.length;
}

export async function undo(ctx: Context, id: string): Promise<void> {
  const lot = recentLots(read(ctx.docs).lots, ctx.now).find((one) => one.id === id);
  if (!lot || lot.state === 'undone') throw new ToolError('Eso ya no se puede deshacer.');
  await save(ctx.docs, id, (old) => ({ ...old, state: 'undoing', fails: 0, error: undefined }));
}

/** From now on, what that search finds is dealt with once a day. */
export async function always(ctx: Context, id: string, key: string): Promise<void> {
  const lot = read(ctx.docs).lots.find((one) => one.id === id);
  const part = lot?.parts.find((one) => one.key === key && !one.spam);
  if (!lot || !part) throw new ToolError('Eso ya no está.');
  await write(ctx.docs, (doc) => ({
    ...doc,
    rules: [...doc.rules.filter((rule) => rule.account !== lot.account || rule.key !== key), { ...part, ruled: undefined, id: newId(), account: lot.account }],
    lots: doc.lots.map((one) => (one.id === id ? { ...one, parts: one.parts.map((old) => (old.key === key ? { ...old, ruled: true as const } : old)) } : one)),
  }));
}
export const forget = async (ctx: Context, id: string): Promise<void> => void (await write(ctx.docs, (doc) => ({ ...doc, rules: doc.rules.filter((rule) => rule.id !== id) })));

/** Leaves a list, only the way RFC 8058 says: one POST to its https address, without following it anywhere. */
export async function unsubscribe(ctx: Context, id: string): Promise<{ left: boolean; url: string }> {
  const leave = read(ctx.docs).piles.find((one) => pileId(one) === id)?.leave;
  if (!leave) throw new ToolError('Ese remitente no dice cómo darse de baja. Ábrelo en Gmail.');
  if (!leave.oneClick) return { left: false, url: leave.url };
  if (!ctx.demo) {
    const url = checkUrl(leave.url);
    let status = 0;
    try {
      ({ status } = await transport.post(url, 'List-Unsubscribe=One-Click', AbortSignal.timeout(10_000)));
    } catch {
      status = 0;
    }
    // A redirection is not followed: he opens it himself.
    if (status < 200 || status >= 300) return { left: false, url: leave.url };
  }
  await write(ctx.docs, (doc) => ({ ...doc, piles: doc.piles.map((one) => (pileId(one) === id && one.leave ? { ...one, leave: { ...one.leave, left: true } } : one)) }));
  return { left: true, url: leave.url };
}

// ---------------------------------------------------------------- by itself

/** Once a day, what he said «siempre así» about. */
async function follow(ctx: Context): Promise<void> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const { rules, ruled } = read(ctx.docs);
  if (!rules.length || ruled === today) return;
  await write(ctx.docs, (doc) => {
    if (doc.ruled === today) return doc;
    const lots = [...new Set(doc.rules.map(({ account }) => account))]
      .filter((account) => tidies(ctx.docs, account))
      .map((account) => newLot(doc, ctx, account, doc.rules.filter((rule) => rule.account === account).map(({ id: _, account: __, ...part }) => ({ ...part, ruled: true as const })), 0))
      // Silently: he already said so.
      .map((lot) => ({ ...lot, told: true as const, quiet: true as const }));
    return { ...doc, ruled: today, lots: [...doc.lots, ...lots] };
  });
}

/** After a month it can no longer be taken back: its labels go, and the messages stay as they are. */
async function expire(ctx: Context): Promise<void> {
  const { lots } = read(ctx.docs);
  const old = lots.filter((lot) => !recentLots([lot], ctx.now).length);
  if (!old.length) return;
  for (const { account, ids } of old)
    for (const id of Object.values(ids ?? {}))
      await google(as(ctx.docs, account), `${GMAIL}/labels/${id}`, undefined, { method: 'DELETE' }).catch((error) => {
        // He has deleted it himself, or that account is no longer here.
        if (!(error instanceof GoogleError) || slowDown(error)) throw error;
      });
  await write(ctx.docs, (doc) => ({ ...doc, lots: doc.lots.filter(({ id }) => !old.some((lot) => lot.id === id)) }));
}

/** Part of the heartbeat. */
export async function tickCleanup(ctx: Context): Promise<boolean> {
  if (ctx.google !== 'connected') return false;
  await expire(ctx);
  await follow(ctx);
  if (!pending(ctx)) return false;
  const counting = Boolean(read(ctx.docs).scan);
  await work(ctx);
  const { scan, piles, counts, at } = read(ctx.docs);
  if (!counting || scan || !at) return true;
  // He had gone, so he is told that it is his turn.
  const total = piles.reduce((sum, { count }) => sum + count, 0);
  const unread = Object.values(counts).reduce((sum, one) => sum + one.unread, 0);
  await ctx.notify({
    id: `cleanup-counted-${at}`,
    title: 'El correo',
    text: total ? `Ya he contado tu Gmail: ${number(unread)} sin leer. Te lo tengo en montones, ${number(total)} correos, para que digas qué hago.` : `Ya he mirado tu Gmail: ${number(unread)} sin leer y nada que limpiar.`,
    buttons: total && env.address ? [{ label: 'Verlo en Control', url: `${env.address}/control#correo` }] : [],
  });
  return true;
}

// ---------------------------------------------------------------- what is on screen

export function readCleanup(ctx: Pick<Context, 'docs' | 'now' | 'demo'>): CleanupView {
  const { at, scan, piles, lots, rules, counts, wait, error } = read(ctx.docs);
  const his = ctx.demo ? Object.keys(counts).map((email) => ({ email, name: 'personal' })) : accounts(ctx.docs);
  const order = [...STEPS.slice(3, -1), 'spam'];
  const rank = ({ key }: Pile) => (key.startsWith('from:') ? order.indexOf('invites') + 0.5 : order.indexOf(key));
  const sum = (field: 'unread' | 'recent') => his.reduce((all, { email }) => all + (counts[email]?.[field] ?? 0), 0);
  return {
    accounts: his.map(({ email, name }) => ({ email, name, tidies: ctx.demo || tidies(ctx.docs, email) })),
    ...(at ? { at } : {}),
    ...(scan ? { scanning: { done: scan.done, total: scan.done + scan.todo.length } } : {}),
    ...(wait && wait > Date.now() ? { slow: true as const } : {}),
    ...(error ? { error } : {}),
    unread: sum('unread'),
    recent: sum('recent'),
    piles: [...piles]
      .sort((a, b) => rank(a) - rank(b) || b.count - a.count)
      .map((pile) => ({ id: pileId(pile), account: pile.account, key: pile.key, title: pile.title, count: pile.count, do: pile.do, examples: pile.examples, senders: pile.senders, ...(pile.good ? { good: pile.good.map(({ from, subject }) => ({ from, subject })) } : {}), ...(pile.leave ? { leave: pile.leave } : {}) })),
    lots: recentLots(lots, ctx.now)
      // A rule that found nothing is not news.
      .filter((lot) => lot.state !== 'done' || lot.done > 0)
      .reverse()
      .map(({ id, account, at: when, state, done, total, did, parts, error: why }) => ({ id, account, at: when, state, done, total, did, parts: parts.map(({ key, title, spam, ruled }) => ({ key, title, ...(ruled || spam ? { ruled: true as const } : {}) })), ...(why ? { error: why } : {}) })),
    rules: rules.map(({ id, title, do: what, account }) => ({ id, title, do: what, account })),
  };
}
