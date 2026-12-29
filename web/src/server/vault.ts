/**
 * What waits for his password manager. The browser locks it with the manager's public key, so nothing here can read it.
 * The manager comes for it with a code that he pastes once: only its print is kept.
 */
import { randomBytes } from 'node:crypto';
import type { Card, HelenState, Packet, Sealed, VaultKey } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { canonical, newId, same, sign } from './crypto.ts';
import { NO_CHAT } from './docs.ts';
import { MINUTE } from './time.ts';
import { NotConnected, ToolError, type Docs, type ToolContext } from './tool.ts';

export interface VaultDoc {
  /** A code that nobody has used yet. */
  offer?: { print: string; until: string };
  /** `seal` ties the key to the code: writing another one in his data is not enough to read what he saves. */
  link?: { print: string; key: VaultKey; seal: string; since: string };
  packets: Array<Packet & { card: string }>;
  /** Which sites it has an account in, as prints made with a salt of its own: only if he has said it may say so. */
  known?: { salt: string; prints: string[] };
}
export const NO_VAULT: VaultDoc = { packets: [] };

const MAX = 50;
export const OFFER_MINUTES = 15;

const print = (code: string): string => sign('vault-code', code);
const seal = (link: Pick<NonNullable<VaultDoc['link']>, 'print' | 'key'>): string => sign('vault-key', canonical([link.print, link.key]));

/** A code of ours. Whether it is still worth anything is in his data. */
export function isCode(code: string): boolean {
  const [, made, signature] = /^hlv_([\w-]{32})([\w-]{43})$/.exec(code) ?? [];
  return Boolean(made) && same(signature, sign('vault', made!));
}

/** Connected, with the key that the manager itself sent. */
const linked = ({ link }: VaultDoc) => (link && same(link.seal, seal(link)) ? link : undefined);

export function vaultState(docs: Docs): HelenState['vault'] {
  const doc = docs.read('vault', NO_VAULT);
  const link = linked(doc);
  return link && { key: link.key, since: link.since, waiting: doc.packets.length };
}

/**
 * Cómo está la conexión con Contras, para enseñarlo por MCP y por la API sin
 * enseñar ni el código ni la clave: conectado, código esperando a que lo
 * pegue, código caducado o sin conectar, y en cada caso el paso exacto que
 * sigue. «Sin conectar» a secas no dice qué hacer; esto sí.
 */
export interface VaultConnection {
  estado: 'conectado' | 'codigo_esperando' | 'codigo_caducado' | 'sin_conectar';
  desde?: string;
  codigo_hasta?: string;
  paquetes_esperando: number;
  paso_exacto: string;
}

export function vaultConnection(docs: Docs, now = new Date()): VaultConnection {
  const doc = docs.read('vault', NO_VAULT);
  const link = linked(doc);
  if (link)
    return {
      estado: 'conectado',
      desde: link.since,
      paquetes_esperando: doc.packets.length,
      paso_exacto: doc.packets.length
        ? `Abre Contras, desbloquéalo y toca Guardar en ${doc.packets.length === 1 ? 'el paquete que espera' : `los ${doc.packets.length} paquetes que esperan`}: nada se guarda en Contras sin ese toque.`
        : 'Nada: Contras está conectado y no espera ningún paquete.',
    };
  if (doc.offer && doc.offer.until > now.toISOString())
    return {
      estado: 'codigo_esperando',
      codigo_hasta: doc.offer.until,
      paquetes_esperando: 0,
      paso_exacto: `En Contras, desbloqueado: Ajustes → Conectar con Helen, pega el código que te dio Helen (vale hasta ${doc.offer.until}) y dale a Conectar. Si no tienes el código a mano, crea otro en Helen (Ajustes → Gestor de contraseñas → Conectar); el anterior deja de valer.`,
    };
  if (doc.offer)
    return {
      estado: 'codigo_caducado',
      codigo_hasta: doc.offer.until,
      paquetes_esperando: 0,
      paso_exacto:
        'El código caducó. En Helen: Ajustes → Gestor de contraseñas → Conectar, y en Contras desbloqueado: Ajustes → Conectar con Helen, pega el código nuevo (dura quince minutos) y dale a Conectar.',
    };
  return {
    estado: 'sin_conectar',
    paquetes_esperando: 0,
    paso_exacto:
      'En Helen: Ajustes → Gestor de contraseñas → Conectar (te da un código de quince minutos). En Contras, desbloqueado: Ajustes → Conectar con Helen, pega el código y dale a Conectar.',
  };
}

/** The code he pastes in the manager. It is seen once and is good for a while. */
export async function offer({ docs, now }: Context): Promise<string> {
  const made = randomBytes(24).toString('base64url');
  const code = `hlv_${made}${sign('vault', made)}`;
  await docs.update('vault', NO_VAULT, (doc) => {
    if (linked(doc)) throw new ToolError('Tu gestor ya está conectado. Desconéctalo antes de crear otro código.');
    return { packets: [], offer: { print: print(code), until: new Date(now.getTime() + OFFER_MINUTES * MINUTE).toISOString() } };
  });
  return code;
}

/** The manager answers with its public key. From then on that code only works with that key. */
export async function pair({ docs, now }: Context, code: string, key: VaultKey): Promise<'ok' | 'unknown' | 'taken'> {
  let result: 'ok' | 'unknown' | 'taken' = 'unknown';
  await docs.update('vault', NO_VAULT, (doc) => {
    const link = linked(doc);
    if (link && same(link.print, print(code))) {
      result = canonical(link.key) === canonical(key) ? 'ok' : 'taken';
      return doc;
    }
    result = doc.offer && doc.offer.until > now.toISOString() && same(doc.offer.print, print(code)) ? 'ok' : 'unknown';
    return result === 'ok' ? { packets: [], link: { print: print(code), key, seal: seal({ print: print(code), key }), since: now.toISOString() } } : doc;
  });
  return result;
}

/** What waits for whoever has the code, or null when it is not the one. */
export function waiting(docs: Docs, code: string): Packet[] | null {
  const doc = docs.read('vault', NO_VAULT);
  return same(linked(doc)?.print, print(code)) ? doc.packets.map(({ id, at, key, iv, data }) => ({ id, at, key, iv, data })) : null;
}

/** Collected or thrown away. */
export const drop = async (docs: Docs, id: string): Promise<void> => void (await docs.update('vault', NO_VAULT, (doc) => ({ ...doc, packets: doc.packets.filter((packet) => packet.id !== id) })));

/** What the manager says it has, or nothing at all when he takes it back. False when the code is not the one. */
export async function know(docs: Docs, code: string, known: VaultDoc['known']): Promise<boolean> {
  if (!waiting(docs, code)) return false;
  await docs.update('vault', NO_VAULT, (doc) => ({ ...doc, known }));
  return true;
}

/** From either side. What was waiting goes with it: without that key nobody can open it. */
export const unlink = async (docs: Docs): Promise<void> => void (await docs.update('vault', NO_VAULT, () => NO_VAULT));

/** Leaves one for the manager and closes its card. The same card sent twice is one. `since`: the connection it was locked for. */
export async function leave(ctx: Pick<ToolContext, 'docs' | 'now'> & { store?: Context['store'] }, card: string, since: string, { key, iv, data }: Sealed): Promise<void> {
  const { docs, store, now } = ctx;
  const both = async () => {
    await docs.update('vault', NO_VAULT, (doc) => {
      const link = linked(doc);
      if (!link) throw new NotConnected('gestor', 'Tu gestor ya no está conectado.');
      if (link.since !== since) throw new ToolError('Has vuelto a conectar tu gestor mientras tanto. Dale otra vez a guardar.');
      const others = doc.packets.filter((packet) => packet.card !== card);
      if (others.length >= MAX) throw new ToolError(`Tu gestor tiene ${MAX} sin recoger. Ábrelo, guárdalas y prueba otra vez.`);
      return { ...doc, packets: [...others, { id: newId(), card, at: now.toISOString(), key, iv, data }] };
    });
    const done = (item: Card): Card => (item.kind === 'secret' && item.id === card ? { ...item, saved: true } : item);
    await docs.update('chat', NO_CHAT, (doc) => ({ ...doc, turns: doc.turns.map((turn) => (turn.cards ? { ...turn, cards: turn.cards.map(done) } : turn)) }));
  };
  await (store?.batch?.(both) ?? both());
}
