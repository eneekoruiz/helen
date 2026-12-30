/**
 * Lets his database sleep. Every computer asks once a minute and the schedule every quarter of an hour: if each of them
 * woke it up, its free hours would run out before the month does, and his Recordatorios with them.
 * What it takes to answer "nothing new" is kept in the cache of the platform, sealed. Losing it only means asking again.
 */
import type { PcReply, PcReport } from '../lib/contract.ts';
import { newId, seal, sign, unseal } from './crypto.ts';
import { env } from './env.ts';
import { MINUTE } from './time.ts';

interface Cache {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: { ttl?: number; name?: string }): Promise<unknown>;
}

/** What a computer said last. */
export interface Heard {
  at: string;
  report: PcReport;
}
interface Known extends Heard {
  /** Session that Recordatorios accepted, so that nobody gets an answer with an invented one. */
  token: string;
  mark: string;
  answer: Pick<PcReply, 'next' | 'peers'>;
}

/** What he does directly in Recordatorios is not seen from here, so nothing rests for longer than this. */
export const REST = 40 * MINUTE;
const DAY_SECONDS = 86_400;

const ownDb = (): boolean => Boolean(env.ownDb.url && env.ownDb.token);
/** In her own database there is only one person, whatever address each door knows him by. */
const who = (email: string): string => (ownDb() ? env.ownerId : email);

/** The one `getCache` of `@vercel/functions` hands out. Outside Vercel there is none, and everything asks the database. */
const cache = (): Cache | undefined => (globalThis as unknown as Record<symbol, { get?(): { cache?: Cache } | undefined } | undefined>)[Symbol.for('@vercel/request-context')]?.get?.()?.cache;

// A new version of Helen starts from scratch: she may have something new to do.
const place = (name: string): string => sign('calm', `${process.env.VERCEL_DEPLOYMENT_ID ?? ''} ${name}`);

async function read<T>(name: string): Promise<T | null> {
  try {
    const value = await cache()?.get(place(name));
    return typeof value === 'string' ? unseal<T>('calm', value) : null;
  } catch {
    return null;
  }
}

async function keep(name: string, value: unknown): Promise<boolean> {
  try {
    const store = cache();
    await store?.set(place(name), seal('calm', value, DAY_SECONDS), { ttl: DAY_SECONDS, name: 'helen' });
    return Boolean(store);
  } catch {
    return false;
  }
}

/** Where there is no cache, on his own computer, one process is all there is. */
const beside = new Map<string, unknown>();
/** Something that waits a few minutes for whoever comes for it, sealed like the rest. */
export async function leave(name: string, value: unknown): Promise<void> {
  if (!(await keep(name, value))) beside.set(name, value);
}
/** What is there, without taking it. */
export const glance = async <T>(name: string): Promise<T | null> => (await read<T>(name)) ?? ((beside.get(name) as T | undefined) ?? null);
/** It is given once. */
export async function take<T>(name: string): Promise<T | null> {
  const found = await glance<T>(name);
  beside.delete(name);
  if (found) await keep(name, null);
  return found;
}

/** Changes every time Helen writes something of his, from any channel. Null without a cache. */
export async function mark(email: string): Promise<string | null> {
  const known = await read<string>(`mark ${who(email)}`);
  if (known) return known;
  const fresh = newId();
  return (await keep(`mark ${who(email)}`, fresh)) ? fresh : null;
}

/** Whether anything has been written since the copy with that mark. Without a cache there is no way of knowing: it has to be looked at. */
export async function outdated(email: string, known: string | null): Promise<boolean> {
  const now = await mark(email);
  return !now || now !== known;
}

/** After writing. `known` is the mark this copy of his data had: null comes back when another channel has written since. */
export async function changed(email: string, known: string | null): Promise<string | null> {
  if (!cache()) return null;
  const before = await read<string>(`mark ${who(email)}`);
  const fresh = newId();
  return (await keep(`mark ${who(email)}`, fresh)) && before === known ? fresh : null;
}

/** Nothing is due before `until`, going by the data that had this mark. */
export async function rest(email: string, seen: string | null, until: number): Promise<void> {
  if (seen && until > Date.now()) await keep(`rest ${who(email)}`, { mark: seen, until });
}

/** Until when there is nothing to do; null when it has to be looked at. */
export async function resting(email: string): Promise<{ mark: string; until: number } | null> {
  const [now, quiet] = await Promise.all([read<string>(`mark ${who(email)}`), read<{ mark: string; until: number }>(`rest ${who(email)}`)]);
  return now && quiet && quiet.mark === now && quiet.until > Date.now() ? quiet : null;
}

/** The last word of each computer, which is often newer than what the database has. */
export async function heard(email: string, ids: string[]): Promise<Record<string, Heard>> {
  if (!cache()) return {};
  const all = await Promise.all(ids.map(async (id) => [id, await read<Known>(`pc ${who(email)} ${id}`)] as const));
  return Object.fromEntries(all.flatMap(([id, known]) => (known ? [[id, { at: known.at, report: known.report }]] : [])));
}

const fingerprint = (token: string): string => sign('calm', token);

export const listen = (email: string, token: string, seen: string | null, report: PcReport, answer: Known['answer']): Promise<boolean> =>
  keep(`pc ${who(email)} ${report.device.id}`, { at: new Date().toISOString(), report, token: fingerprint(token), mark: seen ?? '', answer } satisfies Known);

/** The answer for a computer that says nothing new while nothing is due, or null to do it properly. */
export async function shortcut(email: string, token: string, report: PcReport, alike: (a: PcReport, b: PcReport) => boolean): Promise<PcReply | null> {
  if (!cache() || report.results?.length) return null;
  const [quiet, known] = await Promise.all([resting(email), read<Known>(`pc ${who(email)} ${report.device.id}`)]);
  if (!quiet || !known || known.mark !== quiet.mark || known.token !== fingerprint(token) || !alike(known.report, report)) return null;
  await listen(email, token, quiet.mark, report, known.answer);
  return { ok: true, jobs: [], ...known.answer, next: Math.max(3, Math.min(known.answer.next, Math.ceil((quiet.until - Date.now()) / 1000))) };
}

/** The account the scheduled look works for. */
export const nothingDue = async (): Promise<boolean> => Boolean((env.email || ownDb()) && (await resting(env.email ?? '')));
