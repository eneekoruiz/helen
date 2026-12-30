/**
 * Cuentas ya probadas camino de Contras. Equivalente en Helen local de
 * `sealVerifiedAccount` / `verifiedAccountRequest` de Contras
 * (passwordmanager/src/services/helenApi.ts): mismos límites, mismo paquete.
 *
 * La contraseña en sí nunca pasa por MCP ni por el chat: o se sella en el
 * navegador de Eneko (tarjeta segura, `lock` con url y verifiedAt) o llega
 * aquí ya sellada con la clave pública de la bóveda. Esta herramienta solo
 * registra los metadatos de la prueba y deja el paquete sellado en el buzón
 * cifrado (`leave`); nada se guarda en Contras sin que Eneko toque Guardar.
 */
import { createHash } from 'node:crypto';
import { lock } from '../lib/client/vault.ts';
import type { Sealed, SignupsView, VaultKey } from '../lib/contract.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
import { leave, NO_VAULT, vaultConnection, vaultState } from './vault.ts';

type Ctx = Pick<ToolContext, 'docs' | 'now'>;

export interface VerifiedAccountMeta {
  service: string;
  user: string;
  url: string;
  verifiedAt: string;
  note?: string;
}
export interface VerifiedRecord extends Required<VerifiedAccountMeta> {
  /** La de su tarjeta y su paquete: otra cuenta del mismo servicio tiene la suya. */
  card: string;
  /**
   * falta_contrasena: probada, pero nadie ha sellado aún la contraseña. en_buzon: paquete esperando en Contras.
   * recogida: ya no está en el buzón, o Eneko ha dicho que la tiene. descartada: ha dicho que no le hace falta.
   */
  status: 'falta_contrasena' | 'en_buzon' | 'recogida' | 'descartada';
  updatedAt: string;
  /** Cuándo se dejó en el buzón. */
  leftAt?: string;
}
interface VerifiedDoc { accounts: VerifiedRecord[] }
const NO_VERIFIED: VerifiedDoc = { accounts: [] };
const DOC = 'cuentasverificadas';
const MAX = 300;

const isLine = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value);

/** Lo que Contras no acepta al abrir se dice antes de sellar: después, la contraseña ya escrita se perdería. */
export function checkProof({ url, verifiedAt }: { url?: string; verifiedAt?: string }, now = new Date()): { url?: string; verifiedAt?: string } {
  if (url !== undefined && (!isLine(url, 500) || !/^https:\/\/[^\s]+$/i.test(url.trim()))) throw new ToolError('La dirección de la cuenta probada tiene que ser https.');
  const when = typeof verifiedAt === 'string' ? Date.parse(verifiedAt) : NaN;
  if (verifiedAt !== undefined && (Number.isNaN(when) || when > now.getTime() + 86_400_000)) throw new ToolError('La fecha de comprobación no vale.');
  return { ...(url === undefined ? {} : { url: url.trim() }), ...(verifiedAt === undefined ? {} : { verifiedAt: new Date(when).toISOString() }) };
}

/** Los mismos límites que Contras exige al abrir: lo que no pasaría allí no se registra aquí. */
export function checkVerifiedMeta(meta: VerifiedAccountMeta, now = new Date()): Required<VerifiedAccountMeta> {
  const { service, user, url = '', verifiedAt = '', note = '' } = meta ?? ({} as VerifiedAccountMeta);
  if (!isLine(service, 80) || !service.trim()) throw new ToolError('Falta el servicio de la cuenta probada.');
  if (!isLine(user, 120)) throw new ToolError('El usuario de la cuenta probada no cabe.');
  if (typeof note !== 'string' || note.length > 1000) throw new ToolError('La nota de la cuenta probada no cabe.');
  const proof = checkProof({ url, verifiedAt }, now) as { url: string; verifiedAt: string };
  return { service: service.trim(), user: user.trim(), ...proof, note: note.trim() };
}

const fold = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const CARD = 'verificada-';
export const isVerifiedCard = (card: string): boolean => card.startsWith(CARD);

/** Una por cuenta: el servicio se lee, y la huella distingue la tuya de la de otro usuario en el mismo sitio. */
export const cardOf = (service: string, user = ''): string =>
  `${CARD}${fold(service).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'cuenta'}-${createHash('sha256').update(`${fold(service)}\n${fold(user)}`).digest('hex').slice(0, 10)}`;

/** Sella una cuenta probada igual que la tarjeta de la web y que `sealVerifiedAccount` en Contras, con la contraseña intacta. */
export async function sealVerifiedAccount(publicKey: VaultKey, account: VerifiedAccountMeta & { password: string }): Promise<Sealed> {
  const meta = checkVerifiedMeta(account);
  if (!isLine(account?.password, 200) || !account.password.trim()) throw new ToolError('Falta la contraseña de la cuenta probada.');
  if (publicKey?.kty !== 'RSA' || !/^[\w-]{342,683}$/.test(publicKey.n ?? '') || publicKey.e !== 'AQAB') throw new ToolError('Esa clave pública no es la de la bóveda.');
  return lock({ what: 'contraseña', ...meta, password: account.password }, publicKey);
}

/** Valida el paquete ya sellado como `verifiedAccountRequest` en Contras. */
export function checkSealedPacket(card: string, since: string, packet: Sealed): { card: string; since: string; packet: Sealed } {
  if (!/^[\w-]{1,40}$/.test(card ?? '')) throw new ToolError('Esa tarjeta no vale para el buzón.');
  if (Number.isNaN(Date.parse(since ?? ''))) throw new ToolError('Falta desde cuándo está conectada la bóveda.');
  for (const [field, max] of [['key', 684], ['iv', 16], ['data', 12_000]] as const) {
    const value = packet?.[field];
    if (typeof value !== 'string' || value.length > max || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new ToolError('Ese paquete no está sellado como espera el buzón.');
  }
  return { card, since: new Date(since).toISOString(), packet };
}

/** Lo que se dejó en el buzón ya no está: Contras lo ha recogido, o se fue con la conexión de antes y hay que volver a escribirla. */
export function verifiedAccounts(docs: Docs): VerifiedRecord[] {
  const { packets, link } = docs.read('vault', NO_VAULT);
  return docs.read(DOC, NO_VERIFIED).accounts.map((one) => {
    if (one.status !== 'en_buzon' || packets.some(({ card }) => card === one.card)) return one;
    return { ...one, status: link && link.since <= (one.leftAt ?? one.updatedAt) ? 'recogida' : 'falta_contrasena' };
  });
}

const change = (docs: Docs, how: (accounts: VerifiedRecord[]) => VerifiedRecord[]) => docs.update(DOC, NO_VERIFIED, ({ accounts }) => ({ accounts: how(accounts) }));

/** Registra (o actualiza) la prueba sin contraseña: queda «falta_contrasena» hasta sellarla. */
export async function registerVerified(ctx: Ctx, metas: VerifiedAccountMeta[]): Promise<VerifiedRecord[]> {
  if (!Array.isArray(metas) || !metas.length || metas.length > 50) throw new ToolError('Pásame entre 1 y 50 cuentas probadas.');
  const checked = metas.map((meta) => checkVerifiedMeta(meta, ctx.now));
  let out: VerifiedRecord[] = [];
  await change(ctx.docs, (before) => {
    // Lo que ya está en Contras o no le hace falta es lo primero que sobra.
    const over = (one: VerifiedRecord) => one.status === 'recogida' || one.status === 'descartada';
    const all = new Map(before.map((one) => [cardOf(one.service, one.user), { ...one, card: cardOf(one.service, one.user) }]));
    out = checked.map((meta) => {
      const card = cardOf(meta.service, meta.user);
      const old = all.get(card);
      const record: VerifiedRecord = { ...meta, card, status: old?.status ?? 'falta_contrasena', updatedAt: ctx.now.toISOString(), ...(old?.leftAt ? { leftAt: old.leftAt } : {}) };
      all.delete(card);
      all.set(card, record);
      return record;
    });
    const spare = [...all.values()].filter(over).slice(0, Math.max(0, all.size - MAX));
    for (const { card } of spare) all.delete(card);
    if (all.size > MAX) throw new ToolError(`Ya hay ${MAX} cuentas probadas sin guardar. Guarda o descarta alguna antes.`);
    return [...all.values()];
  });
  return out;
}

/** Su contraseña va camino de Contras, venga de su tarjeta o de un paquete ya sellado. */
export const verifiedLeft = async ({ docs, now }: Ctx, card: string): Promise<void> =>
  void (await change(docs, (accounts) => accounts.map((one) => (one.card === card ? { ...one, status: 'en_buzon', leftAt: now.toISOString(), updatedAt: now.toISOString() } : one))));

/** Lo que dice él en la lista: que ya la tiene, o que no le hace falta. */
export const settleVerified = async (docs: Docs, cards: string[], how: 'have' | 'ignore'): Promise<void> =>
  void (await change(docs, (accounts) => accounts.map((one) => (cards.includes(one.card) ? { ...one, status: how === 'have' ? 'recogida' : 'descartada' } : one))));

/** Las que esperan su contraseña, para la lista de «Cuentas sin guardar». */
export const verifiedItems = (docs: Docs): SignupsView['items'] =>
  verifiedAccounts(docs)
    .filter(({ status }) => status === 'falta_contrasena')
    .map(({ card, service, user, url, verifiedAt }) => ({ key: card, site: service, user, kind: 'verified', url, verifiedAt }));

/** La que se guarda al hablar de ella, si es una de las que esperan y no hay duda de cuál. */
export function verifiedFor(docs: Docs, service = '', user = ''): VerifiedRecord | undefined {
  const those = verifiedAccounts(docs).filter((one) => one.status === 'falta_contrasena' && fold(one.service) === fold(service) && (!user || fold(one.user) === fold(user)));
  return those.length === 1 ? those[0] : undefined;
}

/** Deja en el buzón cifrado un paquete ya sellado y marca la cuenta «en_buzon». */
export async function leaveVerified(ctx: Ctx, meta: VerifiedAccountMeta, packet: Sealed): Promise<VerifiedRecord> {
  const state = vaultState(ctx.docs);
  if (!state) throw new ToolError(`Tu gestor no está conectado con Helen. Paso exacto: ${vaultConnection(ctx.docs, ctx.now).paso_exacto}`);
  const checked = checkSealedPacket(cardOf(meta.service, meta.user), state.since, packet);
  const [record] = await registerVerified(ctx, [meta]);
  await leave(ctx, checked.card, checked.since, checked.packet);
  await verifiedLeft(ctx, checked.card);
  return { ...record!, status: 'en_buzon' };
}

export const verifiedState = (docs: Docs, now = new Date()) => {
  const vault = vaultState(docs);
  const accounts = verifiedAccounts(docs);
  const named = (status: VerifiedRecord['status']) => accounts.filter((one) => one.status === status).map((one) => one.service);
  return {
    gestor_conectado: Boolean(vault),
    conexion_contras: vaultConnection(docs, now),
    // Pública: solo sirve para cerrar un paquete, nunca para abrirlo.
    ...(vault ? { desde: vault.since, paquetes_esperando: vault.waiting, clave_publica: vault.key } : {}),
    cuentas: accounts.map(({ service, user, url, verifiedAt, status, card }) => ({ service, user, url, verifiedAt, status, card })),
    faltan_contrasena: named('falta_contrasena'),
    en_buzon: named('en_buzon'),
    recogidas: named('recogida'),
  };
};
