/**
 * Helen's own owner identity, in her own database: entering Helen no longer
 * means entering Recordatorios. The credential is a scrypt hash in the hidden
 * `identity` document; the session token is sealed by this server.
 *
 * Whose it is, only the server says (HELEN_OWNER_EMAIL or RECORDATORIOS_EMAIL):
 * anybody can open an account in Recordatorios, so having one proves nothing.
 *
 * His password, without inventing authentication:
 * - HELEN_OWNER_PASSWORD, while the server has it: changing it there changes it here.
 * - If not, the last one that Recordatorios has accepted: its hash is kept, so
 *   the next entry is Helen's own even if Neon falls again. When it is another
 *   one, he has changed it there and the one before stops working here too; when
 *   his account asks for a second step, a password is not enough and none is kept.
 * - If there is none yet, the one of the channels (RECORDATORIOS_PASSWORD).
 * Recordatorios stays an integration for his tasks, never the identity.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { same, seal, unseal } from './crypto.ts';
import { StoreDocs } from './docs.ts';
import { env } from './env.ts';
import { hasOwnDb, ownStore } from './ownStore.ts';
import type { Store } from './recordatorios.ts';

export interface IdentityDoc {
  email?: string;
  salt?: string;
  hash?: string;
  /** How much work the hash takes. Missing on the first ones, made with less. */
  cost?: number;
  seededAt?: string;
  seededFrom?: 'entorno' | 'recordatorios';
  /** His account asks for a second step: no password kept here is enough. */
  twoStep?: true;
  /** The last session of Recordatorios he came in with, sealed: how she sees his tasks when he is not there (`SplitStore.again`). */
  session?: string;
}
const NO_IDENTITY: IdentityDoc = {};
const DAY = 86_400;
const MONTH = 30 * DAY;

/** What OWASP asks of scrypt. */
const COST = 2 ** 17;
let turn: Promise<unknown> = Promise.resolve();
/** One at a time: each needs 128 MB, and anybody can ask for one by trying to sign in. */
function hashOf(password: string, salt: string, cost: number): Promise<Buffer> {
  const mine = turn.then(() => new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, { N: cost, r: 8, p: 1, maxmem: 256 * cost * 8 }, (error, key) => (error ? reject(error) : resolve(key)))));
  turn = mine.catch(() => undefined);
  return mine;
}

async function matches(password: string, { salt, hash, cost = 2 ** 14 }: IdentityDoc): Promise<boolean> {
  if (!salt || !hash) return false;
  const [a, b] = [await hashOf(password, salt, cost), Buffer.from(hash, 'base64url')];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The addresses that the server says are his. When it says none, nobody can be told apart from him, so nobody is. */
export const isOwner = (email?: string): boolean => Boolean(email) && [env.ownerEmail, env.email].includes(email!.toLowerCase());

/** The account of Recordatorios that is his. With two addresses it is the one of the channels: the other may be anybody's there. */
export const isHisAccount = (email?: string): boolean => Boolean(email) && email!.toLowerCase() === (env.email ?? env.ownerEmail);

/** Keeps the hash of the password that Recordatorios has just accepted. True when it was not that one. */
export async function seedIdentity(store: Store, email: string, password: string): Promise<boolean> {
  if (!hasOwnDb() || !password || !isHisAccount(email)) return false;
  const docs = new StoreDocs(store);
  const old = docs.read('identity', NO_IDENTITY);
  if (old.hash && isOwner(old.email) && old.cost === COST && (await matches(password, old))) return false;
  const salt = randomBytes(16).toString('base64url');
  const hash = (await hashOf(password, salt, COST)).toString('base64url');
  let seeded = false;
  await docs.update('identity', NO_IDENTITY, (doc): IdentityDoc => {
    // Somebody else has kept one meanwhile: the next time it is looked at again.
    seeded = doc.hash === old.hash;
    return seeded ? { session: doc.session, email: email.toLowerCase(), salt, hash, cost: COST, seededAt: new Date().toISOString(), seededFrom: 'recordatorios' } : doc;
  });
  return seeded;
}

/** His account has asked for a second step: from now on his password alone does not open this door either. */
export async function needTwoSteps(store: Store, email: string): Promise<void> {
  if (isHisAccount(email)) await new StoreDocs(store).update('identity', NO_IDENTITY, ({ session }): IdentityDoc => ({ session, twoStep: true }));
}

/** His own session of Helen, without Recordatorios. Null when it is not him, or when there is nothing here to know it with. */
export async function ownLogin(email: string, password: string): Promise<string | null> {
  const wanted = email.trim().toLowerCase();
  if (!hasOwnDb() || !isOwner(wanted)) return null;
  if (env.ownerPassword) return same(password, env.ownerPassword) ? ownerToken(wanted) : null;
  const store = ownStore();
  await store.load();
  const doc = new StoreDocs(store).read('identity', NO_IDENTITY);
  if (doc.twoStep) return null;
  const his = doc.hash && isOwner(doc.email) ? await matches(password, doc) : same(password, env.password);
  return his ? ownerToken(wanted) : null;
}

interface Claims {
  id: string;
  email: string;
  /** When it was issued. The first ones did not say. */
  at?: number;
}
/** A session token Helen herself issued: sealed, purpose-bound, a month long. */
export const ownerToken = (email: string): string => `helen-owner.${seal('owner-session', { email: email.toLowerCase(), id: env.ownerId, at: Date.now() } satisfies Claims, MONTH)}`;

/** Who an own token says it is for, or null when Helen did not issue it or she is no longer theirs. */
export function ownerClaims(token: string): Claims | null {
  if (typeof token !== 'string' || !token.startsWith('helen-owner.')) return null;
  const opened = unseal<Claims>('owner-session', token.slice('helen-owner.'.length));
  return opened && opened.id === env.ownerId && isOwner(opened.email) ? opened : null;
}

/** Another one for the one that has been used for a day, or null: the month counts from the last time he was here, not from the first. */
export function renewedOwner(token: string): string | null {
  const mine = ownerClaims(token);
  return mine && Date.now() - (mine.at ?? 0) > DAY * 1000 ? ownerToken(mine.email) : null;
}
