/**
 * His documents locked in his own database: whoever takes a copy of it reads nothing of what Helen keeps there.
 *
 * They are all locked with one key made for that. The key is kept twice, locked too: with the server's secret, to use it
 * every day, and with a code that only he has, for the day that secret is lost. What the Recordatorios app shows (tasks,
 * lists, his weight and his mood) cannot be locked from here: the app has to read it.
 */
import { hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { lock, seal, unlock, unseal } from './crypto.ts';
import { ApiError } from './http.ts';
import { HIDDEN } from './lists.ts';
import type { Raw, Snapshot, Store } from './recordatorios.ts';
import { ToolError } from './tool.ts';

/** Never locked: these say how to open the rest, and who can come in. */
export const KEYS = `${HIDDEN}helen_keys`;
const PLAIN: ReadonlySet<string> = new Set([KEYS, `${HIDDEN}helen_access`]);
const CENTURY = 100 * 365 * 86_400;

interface KeysDoc {
  /** Since when they are locked. */
  at: string;
  /** The key, locked with the server's secret and with his code. */
  server: string;
  recovery: string;
  /** He wants them open again: nothing else is locked, and this goes away with the last one. */
  off?: true;
}
type Data = Pick<Snapshot, 'lists'>;

const keysOf = (data: Data): KeysDoc | null => {
  const row = data.lists.get(KEYS);
  return row && !row.deleted_at && typeof row.helen?.server === 'string' ? (row.helen as KeysDoc) : null;
};
const putKeys = (data: Data, keys: KeysDoc | null): Raw => ({ ...data.lists.get(KEYS), id: KEYS, deleted_at: keys ? null : new Date().toISOString(), helen: keys });

/** The key itself, by what it is locked in: opening it every time would only be slower. */
const known = new Map<string, Buffer>();
/** Null when the server's secret is not the one it was locked with. */
function keyOf({ server }: KeysDoc): Buffer | null {
  const before = known.get(server);
  if (before) return before;
  const key = unseal<string>('data', server);
  if (!key) return null;
  if (known.size > 20) known.clear();
  known.set(server, Buffer.from(key, 'base64'));
  return known.get(server)!;
}
/** Only for tests. */
export const forgetKeys = (): void => known.clear();

const lost = () => new ApiError(423, 'locked', 'Tus datos están cifrados y la llave del servidor ha cambiado. Entra en la web y escribe tu código de recuperación.', { retry: false, extra: { why: 'llave' } });

/** Each version of a document is only opened once. */
const opened = new WeakMap<object, Record<string, any>>();

/**
 * A locked document is exactly `{ sealed }` and nothing else. A plain document
 * may carry its own `sealed` field beside others (Philips and Meross keep their
 * account sealed that way): taking that for this lock made a just-connected
 * purifier unreadable («llave cambiada») and the connection look unpersisted.
 */
export const isLockedDoc = (helen: unknown): helen is { sealed: string } =>
  Boolean(helen) && typeof helen === 'object' && typeof (helen as { sealed?: unknown }).sealed === 'string' && Object.keys(helen as object).length === 1;

/** What a document says, locked or not. Undefined when there is none. */
export function contents(data: Data, id: string): Record<string, any> | undefined {
  const row = data.lists.get(id);
  const helen = row?.helen;
  if (!row || row.deleted_at || !helen || typeof helen !== 'object') return undefined;
  if (!isLockedDoc(helen)) return helen;
  const before = opened.get(helen);
  if (before) return before;
  const keys = keysOf(data);
  const key = keys && keyOf(keys);
  if (!key) throw lost();
  const value = JSON.parse(inflateRawSync(unlock(key, Buffer.from(helen.sealed, 'base64'), id)).toString()) as Record<string, any>;
  opened.set(helen, value);
  return value;
}

/** How a document has to be kept right now. */
export function kept(data: Data, id: string, value: object): object {
  const keys = keysOf(data);
  if (!keys || keys.off || PLAIN.has(id)) return value;
  const key = keyOf(keys);
  if (!key) throw lost();
  return { sealed: lock(key, deflateRawSync(JSON.stringify(value)), id).toString('base64') };
}

/** Without the letters and figures that are mistaken for others when they are copied by hand. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newCode = (): string => Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
const fromCode = (code: string): Buffer => Buffer.from(hkdfSync('sha256', code.toUpperCase().replace(/[^A-Z0-9]/g, ''), 'helen-web', 'recovery', 32));
const wrap = (key: Buffer, code: string): Pick<KeysDoc, 'server' | 'recovery'> => ({ server: seal('data', key.toString('base64'), CENTURY), recovery: lock(fromCode(code), key, KEYS).toString('base64') });

export type Sealing = { at: string } | null;
/** Since when his documents are locked. Null when they are not. */
export const sealing = ({ data }: Pick<Store, 'data'>): Sealing => {
  const keys = keysOf(data);
  return keys && !keys.off ? { at: keys.at } : null;
};
/** False when they are locked and this server cannot open them. */
export const readable = ({ data }: Pick<Store, 'data'>): boolean => {
  const keys = keysOf(data);
  return !keys || keyOf(keys) !== null;
};

/** Locks everything there is and answers his code, which is seen once. */
export async function sealAll(store: Store, now: Date): Promise<string> {
  const code = newCode();
  const key = randomBytes(32);
  await store.write((data) => {
    const keys = keysOf(data);
    if (keys && !keys.off) throw new ToolError('Tus datos ya están cifrados.');
    // Halfway through opening them there is a key already: some are still locked with it.
    const same = keys && keyOf(keys);
    return { lists: [putKeys(data, { at: now.toISOString(), ...wrap(same || key, code) })] };
  });
  await tidy(store);
  return code;
}

/** Leaves them as they were before. */
export async function unsealAll(store: Store): Promise<void> {
  await store.write((data) => {
    const keys = keysOf(data);
    if (keys && !keyOf(keys)) throw lost();
    return keys ? { lists: [putKeys(data, { ...keys, off: true })] } : {};
  });
  await tidy(store);
}

/** Another code. The one before stops working. */
export async function changeCode(store: Store): Promise<string> {
  const code = newCode();
  await store.write((data) => {
    const keys = keysOf(data);
    const key = keys && !keys.off ? keyOf(keys) : null;
    if (!key) throw new ToolError('Tus datos no están cifrados.');
    return { lists: [putKeys(data, { ...keys!, ...wrap(key, code) })] };
  });
  return code;
}

/** With his code, this server learns the key again. False when that is not the code. */
export async function recover(store: Store, code: string): Promise<boolean> {
  let ok = false;
  await store.write((data) => {
    const keys = keysOf(data);
    ok = false;
    if (!keys) return {};
    try {
      const key = unlock(fromCode(code), Buffer.from(keys.recovery, 'base64'), KEYS);
      ok = true;
      return { lists: [putKeys(data, { ...keys, server: seal('data', key.toString('base64'), CENTURY) })] };
    } catch {
      return {};
    }
  });
  return ok;
}

/**
 * Locks what is open, or opens what is locked, whichever he wants. It goes document by document and each one can be read
 * either way, so if it is cut in the middle nothing is lost: the heartbeat goes on with it.
 */
export async function tidy(store: Store): Promise<void> {
  const off = keysOf(store.data)?.off;
  const wrong = (data: Data, id: string): boolean => isLockedDoc(data.lists.get(id)?.helen) === Boolean(off);
  const left = () => [...store.data.lists.keys()].filter((id) => id.startsWith(`${HIDDEN}helen_`) && !PLAIN.has(id) && contents(store.data, id) && wrong(store.data, id));
  if (!keysOf(store.data) || (!off && !left().length)) return;
  for (const id of left())
    await store.write((data) => {
      const value = contents(data, id);
      return value && wrong(data, id) ? { lists: [{ ...data.lists.get(id)!, helen: kept(data, id, value) }] } : {};
    });
  if (off && !left().length) await store.write((data) => (keysOf(data)?.off ? { lists: [putKeys(data, null)] } : {}));
}
