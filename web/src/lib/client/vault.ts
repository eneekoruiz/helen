/** A password is made and locked here, in his browser. What leaves it can only be opened by his manager. */
import type { Card, Sealed, VaultKey } from '../contract.ts';

/** What he fills in, and what the manager finds when it opens the packet. */
export interface Entry {
  what: Extract<Card, { kind: 'secret' }>['what'];
  service: string;
  user: string;
  password: string;
  note: string;
  /** Cuenta ya probada: dirección https y cuándo se probó. Contras lo guarda como comprobada. */
  url?: string;
  verifiedAt?: string;
}

/** The most that fits in each box. The manager checks the same ones. */
export const FITS = { service: 80, user: 120, password: 200, note: 1000 } as const;

/** Without the ones that look alike: some day he has to copy it from one screen to another. */
const KINDS = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!#$%&*+-=?@'];
const ALL = KINDS.join('');

function letter(): string {
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    // Past the last whole round the first letters would come up more often.
    if (n! < 256 - (256 % ALL.length)) return ALL[n! % ALL.length]!;
  }
}

/** 20 characters, some of every kind. */
export function makePassword(): string {
  for (;;) {
    const made = Array.from({ length: 20 }, letter);
    if (KINDS.every((kind) => made.some((one) => kind.includes(one)))) return made.join('');
  }
}

const base64 = (bytes: ArrayBuffer | Uint8Array): string => btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(''));

/** Locks it with a key used once, and that key with his manager's. */
export async function lock(entry: Entry, { kty, n, e }: VaultKey): Promise<Sealed> {
  const text = new TextEncoder();
  const his = await crypto.subtle.importKey('jwk', { kty, n, e }, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const once = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = text.encode(JSON.stringify(entry));
  // Filled up with spaces: from outside, not even how long it is.
  const padded = new Uint8Array(Math.ceil(plain.length / 512) * 512).fill(32);
  padded.set(plain);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await crypto.subtle.importKey('raw', once, 'AES-GCM', false, ['encrypt']), padded);
  return { key: base64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, his, text.encode(base64(once)))), iv: base64(iv), data: base64(data) };
}
