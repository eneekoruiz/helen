/** Where she is open, telling him when somebody comes in, and closing it all at once. */
import type { LockedWhy, Place } from '../lib/contract.ts';
import { readable } from './cipher.ts';
import type { Context } from './context.ts';
import { NO_CHAT, NO_PC, StoreDocs } from './docs.ts';
import type { Face } from './faces.ts';
import { ApiError } from './http.ts';
import { NO_KEYS } from './keys.ts';
import { NO_NUDGES } from './notices.ts';
import type { Store } from './recordatorios.ts';
import { DAY, dayOf } from './time.ts';
import type { ToolContext } from './tool.ts';

export interface AccessDoc {
  places: Place[];
  /** The ones he has closed, for as long as their cookie would last. */
  closed?: Array<{ id: string; at: string }>;
  /** Whoever came in before this is out. */
  since?: string;
  /** Closed everywhere, since when. */
  shut?: string;
  faces?: Face[];
  /** Minutes without using her before she asks for his face again. */
  after?: number;
}
export const NO_ACCESS: AccessDoc = { places: [] };
export const AFTER = 5;
const MONTH = 30 * DAY;

export const readAccess = (store: Store): AccessDoc => new StoreDocs(store).read('access', NO_ACCESS);

/** What the cookie says about when he came in. The ones from before said nothing. */
export interface Ticket {
  id?: string;
  at?: number;
}
/** He closed that one, or all of them. */
export const isGone = ({ since, closed }: AccessDoc, { id, at = 0 }: Ticket): boolean => (since ? at < Date.parse(since) : false) || Boolean(id && closed?.some((one) => one.id === id));

/** Why somebody who is signed in still gets nothing. `seen`: his face was seen a moment ago. */
export function barrier(store: Store, seen: boolean): LockedWhy | null {
  const { shut, faces } = readAccess(store);
  return shut ? 'todo' : faces?.length && !seen ? 'cara' : readable(store) ? null : 'llave';
}

const WHY: Record<LockedWhy, string> = {
  cara: 'Está cerrada. Ábrela con tu cara, tu huella o el código del dispositivo.',
  todo: 'Lo cerraste todo. Entra en la web con tu contraseña para abrirlo otra vez.',
  llave: 'Tus datos están cifrados y falta la llave. Entra en la web y escribe tu código de recuperación.',
};
export const closed = (why: LockedWhy): ApiError => new ApiError(423, 'locked', WHY[why], { retry: false, extra: { why } });

export const isShut = (store: Store): boolean => Boolean(readAccess(store).shut);
/** For whoever comes without a browser: Telegram, the Echo, Siri, the terminal and his password manager. */
export function requireOpen(store: Store): void {
  if (isShut(store)) throw closed('todo');
}

const DEVICES: Array<[RegExp, string]> = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Macintosh|Mac OS/, 'Mac'], [/CrOS/, 'Chromebook'], [/Linux/, 'Linux']];
const BROWSERS: Array<[RegExp, string]> = [[/HelenApp/, 'la app'], [/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
const first = (all: Array<[RegExp, string]>, text: string): string | undefined => all.find(([is]) => is.test(text))?.[1];
/** "iPhone con Safari". */
export function placeName(agent: string | null): string {
  const text = agent ?? '';
  const [device, browser] = [first(DEVICES, text) ?? 'Un dispositivo', first(BROWSERS, text)];
  return browser ? `${device} con ${browser}` : device;
}

/** He is there: once a day is enough to write it down. */
export async function visited(ctx: Context, id: string, name: string, at: number): Promise<void> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const { places } = ctx.docs.read('access', NO_ACCESS);
  if (places.some((place) => place.id === id && place.seen === today && place.name === name)) return;
  await ctx.docs.update('access', NO_ACCESS, (doc) => {
    // A cookie lasts a month: after that, that place is closed by itself.
    const others = doc.places.filter((place) => place.id !== id && ctx.now.getTime() - Date.parse(place.seen) < MONTH);
    return { ...doc, places: [...others, { id, name, at: new Date(at).toISOString(), seen: today }].slice(-30) };
  });
}

/** Somebody has come in with his password. If it was not him, one tap closes everything. */
export async function cameIn(ctx: Context, id: string, name: string, at: number): Promise<void> {
  await visited(ctx, id, name, at);
  await ctx.notify({
    id: `place-${id}`,
    title: 'Han entrado en Helen',
    text: `Con tu contraseña, desde ${name}. Si has sido tú, no hagas nada.`,
    buttons: [{ label: 'No he sido yo: ciérralo todo', act: { action: 'shut' } }],
    loud: true,
  });
}

export async function closePlace({ docs, now }: Context, id: string): Promise<void> {
  await docs.update('access', NO_ACCESS, (doc) => ({
    ...doc,
    places: doc.places.filter((place) => place.id !== id),
    closed: [...(doc.closed ?? []).filter((one) => now.getTime() - Date.parse(one.at) < MONTH), { id, at: now.toISOString() }].slice(-60),
  }));
}

/** Everybody out but this one, which needs a new cookie: any from before is worth nothing. */
export async function closeOthers({ docs, now }: Context, id: string): Promise<void> {
  await docs.update('access', NO_ACCESS, ({ closed: _, ...doc }) => ({ ...doc, places: doc.places.filter((place) => place.id === id), since: now.toISOString() }));
}

/**
 * «Bloquéalo todo». Nobody gets anything from any side, him included, until he signs in with his password and opens it.
 * What was about to happen does not, the buttons of old messages do nothing, and the keys of Siri are gone for good.
 */
export async function shut(ctx: ToolContext): Promise<void> {
  const { docs } = ctx;
  const at = new Date(Math.max(Date.now(), ctx.now.getTime())).toISOString();
  // First what matters: if the rest fails, she is closed all the same.
  await docs.update('access', NO_ACCESS, ({ closed: _, ...doc }) => ({ ...doc, shut: at, since: at, places: [] }));
  await docs.update('devices', NO_KEYS, () => NO_KEYS);
  await docs.update('nudges', NO_NUDGES, (doc) => ({ ...doc, taps: {}, held: [] }));
  await docs.update('pc', NO_PC, (doc) => ({ ...doc, jobs: [] }));
  await docs.update('chat', NO_CHAT, ({ pending: _, ...doc }) => doc);
}

export const reopen = async ({ docs }: Context): Promise<void> => void (await docs.update('access', NO_ACCESS, ({ shut: _, ...doc }) => doc));
