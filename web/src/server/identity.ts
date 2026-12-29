/**
 * Helen's own owner identity, in her own database: entering Helen no longer
 * means entering Recordatorios. The credential is a scrypt hash in the hidden
 * `identity` document; the session token is sealed by this server.
 *
 * Seeding, once, without inventing authentication:
 * - If the server already holds the owner's pair in its environment
 *   (HELEN_OWNER_EMAIL/PASSWORD, or the old channels pair), a login matching
 *   it seeds the hash into Turso and from then on Turso decides.
 * - A successful Recordatorios login also seeds it with the very password he
 *   just proved, so the next entry is Helen's own even if Neon falls again.
 * Recordatorios stays an integration for his tasks, never the identity.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { seal, unseal } from './crypto.ts';
import { StoreDocs } from './docs.ts';
import { env } from './env.ts';
import { hasOwnDb, ownStore } from './ownStore.ts';
import type { Store } from './recordatorios.ts';

export interface IdentityDoc {
  email?: string;
  salt?: string;
  hash?: string;
  seededAt?: string;
  seededFrom?: 'entorno' | 'recordatorios';
}
const NO_IDENTITY: IdentityDoc = {};
const MONTH = 30 * 86_400;

const hashOf = (password: string, salt: string): string => scryptSync(password, salt, 64).toString('base64url');

function matches(password: string, doc: IdentityDoc): boolean {
  if (!doc.salt || !doc.hash) return false;
  const a = Buffer.from(hashOf(password, doc.salt));
  const b = Buffer.from(doc.hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Writes the credential hash into her database if there is none yet. Never overwrites. */
export async function seedIdentity(store: Store, email: string, password: string, from: 'entorno' | 'recordatorios'): Promise<boolean> {
  if (!hasOwnDb() || !email || !password) return false;
  const docs = new StoreDocs(store);
  let seeded = false;
  await docs.update('identity', NO_IDENTITY, (doc) => {
    if (doc.hash) return doc;
    seeded = true;
    const salt = randomBytes(16).toString('base64url');
    return { email: email.toLowerCase(), salt, hash: hashOf(password, salt), seededAt: new Date().toISOString(), seededFrom: from };
  }).catch(() => undefined);
  return seeded;
}

/**
 * His own login, checked against her database (seeding from the server
 * environment on the first match). Null when it does not match or there is
 * no own database yet: the caller may then try Recordatorios as migration.
 */
export async function ownLogin(email: string, password: string): Promise<string | null> {
  if (!hasOwnDb()) return null;
  const wanted = email.trim().toLowerCase();
  const store = ownStore();
  await store.load();
  const doc = new StoreDocs(store).read('identity', NO_IDENTITY);
  if (doc.hash) return doc.email === wanted && matches(password, doc) ? ownerToken(wanted) : null;
  if (env.ownerEmail && env.ownerPassword && wanted === env.ownerEmail && password === env.ownerPassword) {
    await seedIdentity(store, wanted, password, 'entorno');
    return ownerToken(wanted);
  }
  return null;
}

/** A session token Helen herself issued: sealed, purpose-bound, a month long. */
export const ownerToken = (email: string): string => `helen-owner.${seal('owner-session', { email: email.toLowerCase(), id: env.ownerId }, MONTH)}`;

/** Who an own token says it is for, or null when Helen did not issue it. */
export function ownerClaims(token: string): { id: string; email: string } | null {
  if (typeof token !== 'string' || !token.startsWith('helen-owner.')) return null;
  const opened = unseal<{ email: string; id: string }>('owner-session', token.slice('helen-owner.'.length));
  return opened && opened.id === env.ownerId && typeof opened.email === 'string' ? opened : null;
}
