import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from './env.ts';
import { ApiError } from './http.ts';

/** One key per purpose, so a value made for one thing is useless for another. */
function key(purpose: string): Buffer {
  // The demo has nothing to protect: it has to work in a preview without a single variable.
  const secret = env.secret ?? (purpose === 'demo' ? 'demo' : undefined);
  if (!secret) throw new ApiError(503, 'internal', 'Falta HELEN_SECRET en el servidor.', { retry: false });
  return Buffer.from(hkdfSync('sha256', secret, 'helen-web', purpose, 32));
}

/** Encrypts and authenticates a value (AES-256-GCM). */
export function seal(purpose: string, value: unknown, ttlSeconds: number): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(purpose), iv);
  const plain = JSON.stringify({ e: Math.floor(Date.now() / 1000) + ttlSeconds, v: value });
  return Buffer.concat([iv, cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

/** The value, or null when it was changed, belongs to something else or has expired. */
export function unseal<T>(purpose: string, sealed: string | undefined): T | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(purpose), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(-16));
    const plain = Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]).toString('utf8');
    const { e, v } = JSON.parse(plain) as { e: number; v: T };
    return e > Date.now() / 1000 ? v : null;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return null;
  }
}

export const sign = (purpose: string, text: string): string =>
  createHmac('sha256', key(purpose)).update(text).digest('base64url');

/** The same text for the same value: the database gives objects back with their keys in another order. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, item) => (item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item));

/** Comparison that takes the same time wherever the difference is. */
export function same(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  // Hashing first hides the length too.
  const digest = (value: string) => createHmac('sha256', 'length').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export const newId = (): string => randomBytes(9).toString('base64url');
