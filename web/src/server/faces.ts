/**
 * Opening her with his face, his fingerprint or the code of the device (WebAuthn, what are called passkeys). The device
 * checks that it is him and signs what it was asked: here there is only the public half of the key, which opens nothing.
 */
import { createHash, createPublicKey, randomBytes, verify, type KeyObject } from 'node:crypto';
import { same } from './crypto.ts';
import { ApiError } from './http.ts';

export interface Face {
  /** The one the device gave it. */
  id: string;
  name: string;
  /** SPKI, DER. */
  key: string;
  at: string;
}

export const newChallenge = (): string => randomBytes(32).toString('base64url');

const bytes = (text: string): Buffer => Buffer.from(text, 'base64url');
const sha256 = (data: string | Buffer): Buffer => createHash('sha256').update(data).digest();
const refused = () => new ApiError(400, 'internal', 'No he podido comprobar que eres tú. Prueba otra vez.', { retry: false });

/** Somebody was there and the device knew them; `NEW`: it comes with a key made just now. */
const [PRESENT, KNOWN, NEW] = [0x01, 0x04, 0x40];

/** What both answers have to say: what they were asked, from this very address, and that the device has recognised him. */
function check(type: 'webauthn.create' | 'webauthn.get', client: string, auth: Buffer, challenge: string, origin: string, flags: number): void {
  let said: { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
  try {
    said = JSON.parse(bytes(client).toString('utf8')) as typeof said;
  } catch {
    throw refused();
  }
  const here = said.type === type && same(said.challenge, challenge) && said.origin === origin && !said.crossOrigin;
  if (!here || auth.length < 37 || !auth.subarray(0, 32).equals(sha256(new URL(origin).hostname)) || (auth[32]! & flags) !== flags) throw refused();
}

/** The two kinds every device has: P-256 and RSA. */
function keyOf(der: string): KeyObject {
  try {
    const key = createPublicKey({ key: bytes(der), format: 'der', type: 'spki' });
    if ((key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1') || (key.asymmetricKeyType === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048)) return key;
  } catch {
    // Said below.
  }
  throw refused();
}

interface Asked {
  challenge: string;
  /** Where the page is seen from. */
  origin: string;
}

/** A new one, made in a browser where he is already in. */
export function added({ id, key, client, auth }: { id: string; key: string; client: string; auth: string }, { challenge, origin }: Asked): Pick<Face, 'id' | 'key'> {
  const data = bytes(auth);
  check('webauthn.create', client, data, challenge, origin, PRESENT | KNOWN | NEW);
  // After the counter: who made it (16), how long its name is (2) and the name.
  const length = data.length > 55 ? data.readUInt16BE(53) : 0;
  if (!length || !data.subarray(55, 55 + length).equals(bytes(id))) throw refused();
  keyOf(key);
  return { id, key };
}

/** One he already had says that it is him. */
export function proved(face: Face, { client, auth, signature }: { client: string; auth: string; signature: string }, { challenge, origin }: Asked): void {
  const data = bytes(auth);
  check('webauthn.get', client, data, challenge, origin, PRESENT | KNOWN);
  if (!verify('sha256', Buffer.concat([data, sha256(bytes(client))]), keyOf(face.key), bytes(signature))) throw refused();
}
