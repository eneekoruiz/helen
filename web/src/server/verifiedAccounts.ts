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
import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto';
import type { Sealed, VaultKey } from '../lib/contract.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
type Ctx = Pick<ToolContext, 'docs' | 'now'>;
import { leave, vaultConnection, vaultState } from './vault.ts';

export interface VerifiedAccountMeta {
  service: string;
  user: string;
  url: string;
  verifiedAt: string;
  note?: string;
}
export interface VerifiedRecord extends Required<Omit<VerifiedAccountMeta, 'note'>> {
  note: string;
  card: string;
  /** falta_contrasena: probada, pero nadie ha sellado aún la contraseña. en_buzon: paquete esperando en Contras. */
  status: 'falta_contrasena' | 'en_buzon';
  updatedAt: string;
}
interface VerifiedDoc { accounts: VerifiedRecord[] }
const NO_VERIFIED: VerifiedDoc = { accounts: [] };
const DOC = 'cuentasverificadas';

const isLine = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value);

/** Los mismos límites que Contras exige al abrir: lo que no pasaría allí no se registra aquí. */
export function checkVerifiedMeta(meta: VerifiedAccountMeta, now = new Date()): Omit<VerifiedRecord, 'card' | 'status' | 'updatedAt'> {
  const { service, user, url, verifiedAt, note = '' } = meta ?? ({} as VerifiedAccountMeta);
  if (!isLine(service, 80) || !service.trim()) throw new ToolError('Falta el servicio de la cuenta probada.');
  if (!isLine(user, 120)) throw new ToolError('El usuario de la cuenta probada no cabe.');
  if (!isLine(url, 500) || !/^https:\/\/[^\s]+$/i.test(url.trim())) throw new ToolError('La dirección de la cuenta probada tiene que ser https.');
  const when = typeof verifiedAt === 'string' ? Date.parse(verifiedAt) : NaN;
  if (Number.isNaN(when) || when > now.getTime() + 86_400_000) throw new ToolError('La fecha de comprobación no vale.');
  if (typeof note !== 'string' || note.length > 1000) throw new ToolError('La nota de la cuenta probada no cabe.');
  return { service: service.trim(), user: user.trim(), url: url.trim(), verifiedAt: new Date(when).toISOString(), note: note.trim() };
}

export const cardOf = (service: string): string =>
  `verificada-${service.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'cuenta'}`;

/**
 * Sella una cuenta probada con la clave pública de la bóveda, igual que
 * `sealVerifiedAccount` en Contras: clave de un solo uso RSA-OAEP, contenido
 * AES-GCM con relleno a múltiplos de 512, contraseña intacta sin recortar.
 * Solo para quien ya tiene la contraseña por una vía segura (el navegador de
 * Eneko); nunca se expone por MCP.
 */
export function sealVerifiedAccount(publicKey: VaultKey, account: VerifiedAccountMeta & { password: string }): Sealed {
  const meta = checkVerifiedMeta(account);
  if (!isLine(account?.password, 200) || !account.password.trim()) throw new ToolError('Falta la contraseña de la cuenta probada.');
  if (publicKey?.kty !== 'RSA' || !/^[\w-]{342,683}$/.test(publicKey.n ?? '') || publicKey.e !== 'AQAB') throw new ToolError('Esa clave pública no es la de la bóveda.');
  const secret = { what: 'contraseña', service: meta.service, user: meta.user, password: account.password, note: meta.note, url: meta.url, verifiedAt: meta.verifiedAt };
  const once = randomBytes(32);
  const iv = randomBytes(12);
  const plain = Buffer.from(JSON.stringify(secret), 'utf8');
  const padded = Buffer.alloc(Math.ceil(plain.length / 512) * 512, 32);
  plain.copy(padded);
  const cipher = createCipheriv('aes-256-gcm', once, iv);
  const data = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);
  const key = publicEncrypt(
    { key: createPublicKey({ key: { kty: 'RSA', n: publicKey.n, e: publicKey.e }, format: 'jwk' }), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(once.toString('base64'), 'utf8'),
  );
  return { key: key.toString('base64'), iv: iv.toString('base64'), data: data.toString('base64') };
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

export const verifiedAccounts = (docs: Docs): VerifiedRecord[] => docs.read(DOC, NO_VERIFIED).accounts;

/** Registra (o actualiza) la prueba sin contraseña: queda «falta_contrasena» hasta sellarla. */
export async function registerVerified(ctx: Ctx, metas: VerifiedAccountMeta[]): Promise<VerifiedRecord[]> {
  if (!Array.isArray(metas) || !metas.length || metas.length > 50) throw new ToolError('Pásame entre 1 y 50 cuentas probadas.');
  const checked = metas.map((meta) => checkVerifiedMeta(meta, ctx.now));
  let out: VerifiedRecord[] = [];
  await ctx.docs.update(DOC, NO_VERIFIED, (doc) => {
    const accounts = [...doc.accounts];
    out = checked.map((meta) => {
      const card = cardOf(meta.service);
      const before = accounts.findIndex((one) => one.card === card && one.user.toLowerCase() === meta.user.toLowerCase());
      const record: VerifiedRecord = { ...meta, card, status: before >= 0 ? accounts[before]!.status : 'falta_contrasena', updatedAt: ctx.now.toISOString() };
      if (before >= 0) accounts[before] = record; else accounts.push(record);
      return record;
    });
    return { accounts };
  });
  return out;
}

/** Deja en el buzón cifrado un paquete ya sellado y marca la cuenta «en_buzon». */
export async function leaveVerified(ctx: Ctx, meta: VerifiedAccountMeta, packet: Sealed): Promise<VerifiedRecord> {
  const state = vaultState(ctx.docs);
  if (!state) throw new ToolError(`Tu gestor no está conectado con Helen. Paso exacto: ${vaultConnection(ctx.docs, ctx.now).paso_exacto}`);
  const [record] = await registerVerified(ctx, [meta]);
  const checked = checkSealedPacket(record!.card, state.since, packet);
  await leave(ctx, checked.card, checked.since, checked.packet);
  let out = record!;
  await ctx.docs.update(DOC, NO_VERIFIED, (doc) => ({
    accounts: doc.accounts.map((one) => (one.card === record!.card && one.user === record!.user ? (out = { ...one, status: 'en_buzon', updatedAt: ctx.now.toISOString() }) : one)),
  }));
  return out;
}

export const verifiedState = (docs: Docs, now = new Date()) => {
  const vault = vaultState(docs);
  const accounts = verifiedAccounts(docs);
  return {
    gestor_conectado: Boolean(vault),
    conexion_contras: vaultConnection(docs, now),
    ...(vault ? { desde: vault.since, paquetes_esperando: vault.waiting } : {}),
    cuentas: accounts.map(({ service, user, url, verifiedAt, status, card }) => ({ service, user, url, verifiedAt, status, card })),
    faltan_contrasena: accounts.filter((one) => one.status === 'falta_contrasena').map((one) => one.service),
    en_buzon: accounts.filter((one) => one.status === 'en_buzon').map((one) => one.service),
  };
};
