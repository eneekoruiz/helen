/**
 * That a request really comes from Amazon and from his skill: the address of the certificate, its chain up to a trusted
 * root, the signature of the exact body, the time and the id of the skill. The same checks as src/assistant/alexa.ts.
 */
import { verify, X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';

const TOLERANCE_MS = 150_000;
const DAY_MS = 86_400_000;

export interface AlexaRequest {
  session?: { new?: boolean; attributes?: Record<string, unknown>; application?: { applicationId?: string }; user?: { userId?: string } };
  context?: { System?: { application?: { applicationId?: string }; user?: { userId?: string } } };
  request: { type: string; requestId?: string; timestamp: string; intent?: { name: string; slots?: Record<string, { value?: string } | undefined> } };
}

export class NotAmazon extends Error {}

export function validCertUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === 'https:' && url.hostname === 's3.amazonaws.com' && (url.port === '' || url.port === '443') &&
    url.pathname.replace(/\/{2,}/g, '/').startsWith('/echo.api/') && !url.username && !url.password
  );
}

let systemRoots: X509Certificate[] | null = null;
const trusted = () => (systemRoots ??= rootCertificates.map((pem) => new X509Certificate(pem)));
const current = (cert: X509Certificate, now: Date) => Date.parse(cert.validFrom) <= now.getTime() && now.getTime() <= Date.parse(cert.validTo);

const signed = (cert: X509Certificate, by: X509Certificate) => by.ca && cert.checkIssued(by) && cert.verify(by.publicKey);

/** The certificate whose key signs the requests. */
export function verifyChain(pem: string, now: Date, roots: X509Certificate[] = trusted()): X509Certificate {
  const chain = (pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []).map((block) => new X509Certificate(block));
  const [leaf] = chain;
  if (!leaf) throw new NotAmazon('empty chain');
  if (!(leaf.subjectAltName ?? '').split(/,\s*/).includes('DNS:echo-api.amazon.com')) throw new NotAmazon('certificate of somebody else');
  // Up from the leaf, each one signed by the next, until one that this machine trusts. What comes after that one does not count.
  for (const [index, cert] of chain.entries()) {
    if (!current(cert, now)) throw new NotAmazon('expired certificate');
    if (roots.some((root) => root.fingerprint256 === cert.fingerprint256 || (signed(cert, root) && current(root, now)))) return leaf;
    const issuer = chain[index + 1];
    if (issuer && !signed(cert, issuer)) throw new NotAmazon('broken chain');
  }
  throw new NotAmazon('unknown root');
}

const certificates = new Map<string, { leaf: X509Certificate; until: number }>();
/** A captured request is valid for a couple of minutes: it only works once. */
const seen = new Map<string, number>();

export async function verifyAlexa(body: Uint8Array, headers: Headers, skills: string[], { now = new Date(), roots }: { now?: Date; roots?: X509Certificate[] } = {}): Promise<AlexaRequest> {
  const url = headers.get('signaturecertchainurl') ?? '';
  const signature = headers.get('signature-256') ?? '';
  if (!signature || !validCertUrl(url)) throw new NotAmazon('no signature');
  let entry = certificates.get(url);
  if (!entry || entry.until < now.getTime()) {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'error' });
    const pem = response.ok ? await response.text() : '';
    if (!pem || pem.length > 65_536) throw new NotAmazon(`certificate not available: ${response.status}`);
    const leaf = verifyChain(pem, now, roots);
    entry = { leaf, until: Math.min(Date.parse(leaf.validTo), now.getTime() + DAY_MS) };
    if (certificates.size > 20) certificates.clear();
    certificates.set(url, entry);
  }
  if (!verify('sha256', body, entry.leaf.publicKey, Buffer.from(signature, 'base64'))) throw new NotAmazon('wrong signature');

  const envelope = JSON.parse(new TextDecoder().decode(body)) as AlexaRequest;
  const { request, session, context } = envelope;
  const at = Date.parse(request?.timestamp ?? '');
  if (!Number.isFinite(at) || Math.abs(now.getTime() - at) > TOLERANCE_MS) throw new NotAmazon('too old');
  const skill = context?.System?.application?.applicationId ?? session?.application?.applicationId;
  if (!skill || !skills.includes(skill)) throw new NotAmazon('another skill');
  for (const [id, until] of seen) if (until <= now.getTime()) seen.delete(id);
  if (!request.requestId || seen.has(request.requestId)) throw new NotAmazon('already handled');
  seen.set(request.requestId, now.getTime() + 2 * TOLERANCE_MS);
  return envelope;
}

/** Only for tests. */
export const forgetAmazon = (): void => {
  certificates.clear();
  seen.clear();
};
