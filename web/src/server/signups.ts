/**
 * Accounts he has opened, seen in his mail and kept in his password manager. It is all code, never the model: what a
 * mail says is only read to tell which of three things it is and who sends it. Nothing of it is followed.
 */
import { createHmac } from 'node:crypto';
import { accountKeys } from '../lib/accounts.ts';
import { VAULT_APP, type SignupKind, type SignupsView } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { env } from './env.ts';
import { accounts, as } from './google/accounts.ts';
import { GMAIL, google, GoogleError } from './google/auth.ts';
import { DAY, MINUTE } from './time.ts';
import { NotConnected, ToolError, type Docs, type Notice } from './tool.ts';
import { NO_VAULT } from './vault.ts';
import { isVerifiedCard, settleVerified, verifiedAccounts, verifiedItems } from './verifiedAccounts.ts';
import { join, some } from './words.ts';
import { fold } from './when.ts';

type MailKind = Exclude<SignupKind, 'verified'>;
interface Signup {
  key: string;
  site: string;
  domain: string;
  /** The address it came to. */
  user: string;
  kind: MailKind;
  /** Of the newest mail about it. */
  at: string;
  state: 'open' | 'done' | 'ignored';
  /** It has just arrived, not dug out of years ago: it is said aloud and shown on the first screen. */
  fresh?: true;
  told?: true;
}
export interface SignupsDoc {
  items: Signup[];
  /** Until when each account of his has been looked at. */
  looked: Record<string, string>;
  /** Going through all of his mail, a page at a time. */
  sweep?: { todo: string[]; page?: string; fails?: number; busy?: number };
  /** When the last time through ended. */
  swept?: string;
}
export const NO_SIGNUPS: SignupsDoc = { items: [], looked: {} };

const FIRST = 7 * DAY;
const EVERY = 10 * MINUTE;
/** Of a heartbeat, where nobody waits more than 25 s for one of them: it starts nothing after this. */
const BUDGET = 9_000;
const LEASE = 60_000;
const PAGE = 50;
const MAX = 600;

// ---------------------------------------------------------------- which mail is which

/** What Gmail is asked for. `classify` decides. */
const SUBJECTS: Record<MailKind, string[]> = {
  new: [
    ...['verifica tu', 'verifica su', 'confirma tu', 'confirma su', 'activa tu', 'activa su', 'bienvenido', 'bienvenida', 'te damos la bienvenida', 'gracias por registrarte', 'gracias por crear', 'gracias por tu registro', 'cuenta creada', 'registro completado', 'completa tu registro', 'has creado'],
    ...['verify your', 'confirm your', 'activate your', 'welcome to', 'account created', 'account has been created', 'account is ready', 'thanks for signing up', 'thank you for registering', 'thanks for registering', 'thanks for creating', 'thanks for joining', 'complete your registration', 'complete your sign'],
    ...['egiaztatu', 'berretsi', 'baieztatu', 'aktibatu', 'ongi etorri', 'kontua sortu', 'izena emateagatik'],
  ],
  password: ['contraseña cambiada', 'contraseña actualizada', 'contraseña modificada', 'contraseña se ha', 'contraseña ha sido', 'has cambiado', 'password changed', 'password was', 'password has been', 'password updated', 'password reset', 'pasahitza aldatu'],
  deleted: ['cuenta eliminada', 'cuenta borrada', 'cuenta ha sido', 'cuenta se ha', 'account deleted', 'account has been', 'account was', 'account deletion', 'account closed', 'kontua ezabatu'],
};
const query = (kinds: MailKind[]) => `subject:{${kinds.flatMap((kind) => SUBJECTS[kind]).map((words) => `"${words}"`).join(' ')}} -from:me`;

const PATTERNS: Array<[MailKind, RegExp]> = [
  [
    'deleted',
    /\bcuenta\b.{0,40}\b(?:ha sido|se ha) (?:eliminad|borrad|cerrad|dado de baja)|\bcuenta (?:eliminada|borrada)\b|\baccount\b.{0,40}\b(?:has been|was|is now) (?:deleted|closed|removed)\b|\baccount (?:deleted|closed)\b|\baccount deletion confirm|\bkontua ezabatu/,
  ],
  [
    'password',
    /\bcontrasena\b.{0,40}\b(?:ha sido|se ha) (?:cambiad|modificad|actualizad|restablecid)|\bhas cambiado (?:tu|la) contrasena|\bcontrasena (?:cambiada|actualizada|modificada|restablecida)\b|\bpassword\b.{0,40}\b(?:has been|was) (?:successfully )?(?:changed|updated|reset)\b|\bpassword (?:changed|updated|reset success)|\bpasahitza aldatu (?:da|duzu)\b/,
  ],
  [
    'new',
    /\b(?:verifica|confirma|activa) (?:tu|su) (?:nueva )?(?:cuenta|correo|e-?mail|direccion|registro)\b|\bgracias por (?:registrarte|registrarse|crear (?:tu|una) cuenta|tu registro)\b|\b(?:tu|su) cuenta.{0,40}\b(?:ha sido|se ha) cread[ao]\b|\b(?:cuenta creada|registro completado|completa tu registro|has creado (?:tu|una) cuenta)\b|\b(?:verify|confirm) your (?:new )?(?:e-?mail|account|registration)\b|\bactivate your (?:new )?account\b|\byour (?:new )?.{0,30}account (?:has been |was )?(?:created|is ready)\b|\baccount (?:successfully )?created\b|\bthank(?:s| you) for (?:signing up|registering|creating (?:an|your) account|joining)\b|\bcomplete your (?:registration|sign[- ]?up)\b|\b(?:egiaztatu|berretsi|baieztatu|aktibatu) zure (?:posta|kontua|helbide|e-?posta)|\bzure kontua sortu|\bkontua sortu (?:da|duzu)\b|\bizena emateagatik\b/,
  ],
];
/** A welcome is also how a newsletter or a shop says hello: it only counts if it speaks of an account. */
const WELCOME = /\b(?:bienvenid[oa] a|te damos la bienvenida|welcome to|ongi etorri)\b/;
const ACCOUNT = /\b(?:cuenta|account|kontu\w*|usuario|username|contrasena|password|pasahitz\w*|perfil|profile|inicia sesion|sign in|log in)\b/;
/** Signing in, codes, lists, bookings and buying. */
const NEVER =
  /\b(?:inicio de sesion|inicio sesion|nuevo acceso|has iniciado sesion|sign[- ]?in attempt|new sign[- ]?in|new login|login|codigo|code|otp|kodea|newsletter|boletin|suscripcion|suscribir\w*|subscription|subscribe\w*|harpidetza|reserva|booking|reservation|pedido|order|compra|purchase|envio|factura|invoice|receipt|recibo|billete|ticket|entrada|cita|erreserba|eskaera)\b/;
/** An answer or something passed on was not sent by any site. */
const PASSED = /^(?:re|rv|fw|fwd):/;

/** Which of the three it is, or nothing. `first`: the first words of the mail. */
export function classify(subject: string, first: string, from: string): MailKind | null {
  const title = fold(subject).trim();
  // People write from these, services do not.
  if (PASSED.test(title) || /@(?:gmail|googlemail|outlook|hotmail|live|yahoo|icloud|proton|protonmail)\./i.test(from)) return null;
  const all = `${title} ${fold(first)}`;
  const kind = PATTERNS.find(([, pattern]) => pattern.test(title))?.[0];
  if (kind === 'password' || kind === 'deleted') return kind;
  if (NEVER.test(title) || /\b(?:newsletter|boletin|suscripcion|subscription|harpidetza)\b/.test(all)) return null;
  if (kind) return kind;
  return WELCOME.test(title) && ACCOUNT.test(all) && !/\b(?:pedido|order|reserva|booking|compra|purchase)\b/.test(all) ? 'new' : null;
}

/** Who sends for many: there the domain says nothing about the site. */
const SHARED = /(?:^|\.)(?:firebaseapp\.com|web\.app|vercel\.app|netlify\.app|sendgrid\.net|amazonses\.com|mailgun\.org|auth0\.com|mcsv\.net|sendinblue\.com)$/;
const ROLE =
  /\b(?:el equipo de|equipo de|equipo|the|team|support|soporte|ayuda|help|info|hola|hello|no[- ]?reply|do[- ]?not[- ]?reply|notificaciones|notifications|accounts?|cuentas|security|seguridad|registro|bienvenida|welcome|taldea)\b/gi;

/** The site behind a sender: its name, cleaned, or the word of its domain. */
export function siteOf(from: string): { key: string; site: string; domain: string } | null {
  const [, shown = '', address = from] = /^\s*"?([^"<]*?)"?\s*<([^<>]+)>\s*$/.exec(from) ?? [];
  const domain = address.split('@')[1]?.trim().toLowerCase().replace(/[^a-z0-9.-]/g, '') ?? '';
  if (!domain.includes('.')) return null;
  const word = SHARED.test(domain) ? '' : accountKeys(domain).at(-1)!;
  const name = shown
    .replace(/^.* (?:from|at) /i, '')
    .replace(ROLE, ' ')
    // Only what a name is made of: no links, no addresses, nothing that does not show.
    .replace(/[^\p{L}\p{N} .&'+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[ .&'+-]+|[ &'+-]+$/g, '')
    .slice(0, 40);
  const site = name && !shown.includes('@') ? name : word.charAt(0).toUpperCase() + word.slice(1);
  const key = (word || accountKeys(site)[0] || '').slice(0, 30);
  return key ? { key, site, domain } : null;
}

// ---------------------------------------------------------------- whether he has it

/** The same print his manager makes of each name. */
export const printOf = (salt: string, name: string): string => createHmac('sha256', salt).update(name).digest('hex').slice(0, 16);

/** Undefined when his manager has not said what it has: then nothing is taken for missing. */
function has(docs: Docs): ((item: Signup) => boolean) | undefined {
  const known = docs.read('vault', NO_VAULT).known;
  if (!known) return undefined;
  const prints = new Set(known.prints);
  return ({ site, domain }) => [...accountKeys(site), ...accountKeys(domain)].some((name) => prints.has(printOf(known.salt, name)));
}

/** Still to be dealt with. A changed password is, saved or not; a deleted account only if he may have it. */
function open(docs: Docs): Signup[] {
  const saved = has(docs);
  return docs.read('signups', NO_SIGNUPS).items.filter((item) => item.state === 'open' && (!saved || (item.kind === 'new' ? !saved(item) : item.kind === 'password' || saved(item))));
}

const write = (docs: Docs, change: (doc: SignupsDoc) => SignupsDoc) => docs.update('signups', NO_SIGNUPS, change, true);

/** The newest mail of a site is what is true about it. */
function merge(items: Signup[], found: Signup[]): Signup[] {
  const all = new Map(items.map((item) => [item.key, item]));
  for (const next of found) {
    const old = all.get(next.key);
    if (!old) all.set(next.key, next);
    else if (old.state !== 'ignored' && next.at > old.at) {
      // Still not saved: a new password does not make it any less new.
      const kind = old.state === 'open' && old.kind === 'new' && next.kind === 'password' ? 'new' : next.kind;
      all.set(next.key, { ...next, kind, fresh: next.fresh ?? old.fresh, ...(old.state === 'open' && old.kind === kind ? { told: old.told } : {}) });
    }
  }
  // What he said no to is never dropped, or it would be asked again.
  return [...all.values()].sort((a, b) => Number(b.state === 'ignored') - Number(a.state === 'ignored') || b.at.localeCompare(a.at)).slice(0, MAX);
}

/** One page of one of his accounts, and what of it is about an account. */
async function page(docs: Docs, account: string, q: string, from?: string): Promise<{ found: Signup[]; next?: string }> {
  const its = as(docs, account);
  const listed = await google(its, `${GMAIL}/messages?${new URLSearchParams({ q, maxResults: String(PAGE), ...(from ? { pageToken: from } : {}) })}`);
  const ids: string[] = (listed.messages ?? []).map((one: { id: string }) => String(one.id));
  const wanted = new URLSearchParams({ format: 'metadata' });
  for (const name of ['From', 'To', 'Subject']) wanted.append('metadataHeaders', name);
  const found: Signup[] = [];
  // A few at a time: Gmail limits how much can be asked at once.
  for (let i = 0; i < ids.length; i += 8)
    for (const mail of await Promise.all(ids.slice(i, i + 8).map((id) => google(its, `${GMAIL}/messages/${encodeURIComponent(id)}?${wanted}`)))) {
      const header = (name: string): string => String(mail.payload?.headers?.find((one: { name: string }) => one.name.toLowerCase() === name)?.value ?? '');
      if (mail.labelIds?.includes('SENT')) continue;
      const kind = classify(header('subject'), String(mail.snippet ?? ''), header('from'));
      const who = kind && siteOf(header('from'));
      if (!who) continue;
      const to = header('to').match(/[\w.+-]+@[\w.-]+\.\w+/g);
      found.push({ ...who, kind, user: (to?.length === 1 ? to[0]! : account).toLowerCase().slice(0, 120), at: new Date(Number(mail.internalDate ?? 0)).toISOString(), state: 'open' });
    }
  return { found, next: listed.nextPageToken };
}

// ---------------------------------------------------------------- what has just arrived

/** What has arrived since the last look. */
export async function lookForSignups(ctx: Context): Promise<void> {
  const { now, docs } = ctx;
  const { looked } = docs.read('signups', NO_SIGNUPS);
  // One already saved is over, so that a later change of its password is heard of as that.
  await settleSaved(ctx);
  for (const { email } of accounts(docs)) {
    const since = looked[email] ? Date.parse(looked[email]) : now.getTime() - FIRST;
    if (looked[email] && now.getTime() - since < EVERY) continue;
    // Some of the overlap comes twice: by site and date it counts once.
    // One account that does not answer does not stop the others: it is looked at again from where it was.
    const answer = await page(docs, email, `${query(['new', 'password', 'deleted'])} after:${Math.floor((since - EVERY) / 1000)}`).catch((error: unknown) => {
      if (error instanceof GoogleError) return null;
      throw error;
    });
    if (!answer) continue;
    const { found } = answer;
    await write(docs, (doc) => ({ ...doc, looked: { ...doc.looked, [email]: now.toISOString() }, items: merge(doc.items, found.map((item) => ({ ...item, fresh: true as const })).reverse()) }));
    await settleSaved(ctx);
  }
}

const SAID: Record<MailKind, (names: string[], unsure: boolean) => string> = {
  new: (names, unsure) =>
    names.length === 1
      ? `Te has creado una cuenta en ${names[0]}${unsure ? '. ¿La tienes guardada?' : ' y no la tienes guardada.'}`
      : `Te has creado cuentas en ${join(names)}${unsure ? '. ¿Las tienes guardadas?' : ' y no las tienes guardadas.'}`,
  password: (names) => `Has cambiado la contraseña de ${join(names)}. ¿La actualizas en tu gestor?`,
  deleted: (names) => `Has borrado tu cuenta de ${join(names)}. Quítala de tu gestor si la tenías.`,
};

function notice(kind: MailKind, items: Signup[], unsure: boolean): Notice {
  const keys = items.map(({ key }) => key);
  const [one] = items;
  const web = (path: string) => env.address && `${env.address}${path}`;
  const link = (label: string, url: string | undefined) => (url ? [{ label, url }] : []);
  const act = (label: string, what: 'have' | 'ignore') => ({ label, act: { action: 'signup' as const, do: what, keys } });
  return {
    id: `signup-${kind}-${items.map(({ key, at }) => `${key}@${at}`).join()}`,
    title: kind === 'new' ? 'Cuenta nueva' : kind === 'password' ? 'Contraseña cambiada' : 'Cuenta borrada',
    text: SAID[kind](items.map(({ site }) => site), unsure),
    buttons:
      kind === 'deleted'
        ? [...link('Abrir mi gestor', VAULT_APP), act('Ya está', 'have')]
        : [
            ...link(items.length === 1 ? 'Guardarla' : 'Verlas', web(items.length === 1 ? `/?cuenta=${one!.key}` : '/control#correo')),
            act(items.length === 1 ? 'Ya la tengo' : 'Ya las tengo', 'have'),
            act('No me hace falta', 'ignore'),
          ],
    sensitive: true,
  };
}

/** Once, and all of a kind together. `notify` leaves it for the morning if he is asleep. */
async function tell(ctx: Context): Promise<void> {
  const due = () => open(ctx.docs).filter((item) => item.fresh && !item.told);
  if (!due().length) return;
  let mine: Signup[] = [];
  await write(ctx.docs, (doc) => {
    const keys = new Set(due().map(({ key }) => key));
    mine = doc.items.filter((item) => keys.has(item.key) && !item.told);
    return { ...doc, items: doc.items.map((item) => (keys.has(item.key) ? { ...item, told: true as const } : item)) };
  });
  for (const kind of ['new', 'password', 'deleted'] as const) {
    const items = mine.filter((item) => item.kind === kind);
    if (items.length) await ctx.notify(notice(kind, items, !has(ctx.docs)));
  }
}

// ---------------------------------------------------------------- all of them, from years ago

export const sweeping = (ctx: Pick<Context, 'docs'>): boolean => Boolean(ctx.docs.read('signups', NO_SIGNUPS).sweep);

export async function startSweep(ctx: Context): Promise<void> {
  if (ctx.demo) return;
  const his = accounts(ctx.docs).map(({ email }) => email);
  if (!his.length) throw new NotConnected('google', 'Google no está conectado.');
  await write(ctx.docs, (doc) => (doc.sweep ? doc : { ...doc, sweep: { todo: his } }));
}

/** As many pages as fit in the time, saving where it is. Two at once do not do the same one. */
export async function sweep(ctx: Context, budget = BUDGET): Promise<void> {
  const start = Date.now();
  let mine = false;
  await write(ctx.docs, (doc) => {
    mine = Boolean(doc.sweep) && (doc.sweep!.busy ?? 0) <= start;
    return mine ? { ...doc, sweep: { ...doc.sweep!, busy: start + LEASE } } : doc;
  });
  if (!mine) return;
  try {
    do {
      const { todo, page: from } = ctx.docs.read('signups', NO_SIGNUPS).sweep!;
      const { found, next } = await page(ctx.docs, todo[0]!, query(['new', 'deleted']), from);
      const rest = next ? todo : todo.slice(1);
      await write(ctx.docs, (doc) => ({
        ...doc,
        items: merge(doc.items, found),
        ...(rest.length ? { sweep: { todo: rest, page: next, busy: doc.sweep?.busy } } : { sweep: undefined, swept: ctx.now.toISOString() }),
      }));
    } while (sweeping(ctx) && Date.now() - start < budget);
  } catch (error) {
    if (!(error instanceof GoogleError)) throw error;
    // It tries again in the next beat; an account that goes on failing is left out.
    await write(ctx.docs, (doc) => {
      if (!doc.sweep) return doc;
      const fails = (doc.sweep.fails ?? 0) + 1;
      const todo = fails < 5 ? doc.sweep.todo : doc.sweep.todo.slice(1);
      return { ...doc, sweep: todo.length ? { todo, ...(fails < 5 ? { page: doc.sweep.page, fails } : {}) } : undefined };
    });
  } finally {
    await write(ctx.docs, (doc) => (doc.sweep ? { ...doc, sweep: { ...doc.sweep, busy: undefined } } : doc));
  }
}

/** Part of the heartbeat. */
export async function tickSignups(ctx: Context): Promise<boolean> {
  if (ctx.google !== 'connected') return false;
  await lookForSignups(ctx);
  await tell(ctx);
  if (!sweeping(ctx)) return true;
  await sweep(ctx);
  const { swept } = ctx.docs.read('signups', NO_SIGNUPS);
  const left = readSignups(ctx).items.length;
  // He had gone, so he is told that it is his turn.
  if (!sweeping(ctx) && left)
    await ctx.notify({ id: `signups-swept-${swept}`, title: 'Tus cuentas', text: `Ya he repasado tu correo: ${left === 1 ? 'hay una cuenta' : `hay ${left} cuentas`} por mirar.`, buttons: env.address ? [{ label: 'Verlas', url: `${env.address}/control#correo` }] : [] });
  return true;
}

// ---------------------------------------------------------------- what he does and sees

/** `have`: it is in his manager. `ignore`: not to be asked about that site again. */
export async function settle(ctx: Pick<Context, 'docs'>, keys: string[], how: 'have' | 'ignore'): Promise<void> {
  const tried = keys.filter(isVerifiedCard);
  if (tried.length) await settleVerified(ctx.docs, tried, how);
  const which = new Set(keys.filter((key) => !isVerifiedCard(key)));
  if (!which.size) return;
  await write(ctx.docs, (doc) => ({ ...doc, items: doc.items.map((item) => (which.has(item.key) ? { ...item, state: how === 'ignore' ? ('ignored' as const) : ('done' as const) } : item)) }));
}

/** His manager has said what it has: the new ones that are there are closed for good. */
export async function settleSaved(ctx: Pick<Context, 'docs'>): Promise<void> {
  const saved = has(ctx.docs);
  if (!saved) return;
  const keys = ctx.docs.read('signups', NO_SIGNUPS).items.filter((item) => item.state === 'open' && item.kind === 'new' && saved(item)).map(({ key }) => key);
  if (keys.length) await settle(ctx, keys, 'have');
}

export function readSignups({ docs }: Pick<Context, 'docs'>): SignupsView {
  const { sweep: going, swept } = docs.read('signups', NO_SIGNUPS);
  // One that has been tried is asked for there, with its address and its date: not twice.
  const tried = new Set(verifiedAccounts(docs).flatMap(({ service, user }) => accountKeys(service).map((name) => `${name} ${user.toLowerCase()}`)));
  const mail = open(docs).filter(({ kind, site, user }) => kind !== 'new' || !accountKeys(site).some((name) => tried.has(`${name} ${user}`)));
  const unsure = mail.length > 0 && !has(docs);
  return {
    items: [...verifiedItems(docs), ...mail.map(({ key, site, user, kind, fresh }) => ({ key, site, user, kind, ...(fresh ? { fresh } : {}) }))],
    ...(unsure ? { unsure: true as const } : {}),
    ...(going ? { sweeping: true as const } : {}),
    ...(swept ? { swept } : {}),
  };
}

/** What she answers when he asks which are not saved. */
export function saySignups(ctx: Pick<Context, 'docs'>): string {
  const { items, unsure, sweeping: going } = readSignups(ctx);
  const names = items.filter(({ kind }) => kind !== 'deleted').map(({ site }) => site);
  const more = going ? ' Sigo mirando correos de atrás.' : '';
  if (!names.length) return going ? 'Estoy repasando tu correo. Míralo en Control, en Correo.' : 'No veo ninguna cuenta sin guardar.';
  return `${unsure ? 'No sé cuáles tienes en tu gestor. Cuentas que veo en tu correo' : 'Sin guardar'}: ${some(names, 6)}. Las tienes en Control, en Correo.${more}`;
}
