/**
 * His Google account: OAuth with PKCE, the renewal token sealed in the hidden document `google`, and every call to
 * Google's APIs. No library: it is a handful of HTTPS requests.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Back } from '../../lib/conexiones.ts';
import type { Kept } from '../books.ts';
import { newId, same, seal, sign, unseal } from '../crypto.ts';
import { env } from '../env.ts';
import { ApiError, origin } from '../http.ts';
import type { Docs } from '../tool.ts';

export interface GoogleAccount {
  /** Renewal token, sealed with the server's secret: in Recordatorios it is noise. */
  refresh?: string;
  email?: string;
  /** What he calls it: "universidad". */
  name?: string;
  /** Other addresses this account can sign with. */
  aliases?: string[];
  /** He lets her take things out of his inbox. */
  tidies?: true;
  /** How he writes, taken from his sent mail. */
  style?: { at: string; hello?: string; bye?: string; words: number; usted: boolean };
  /** Her folders in his Drive: '' is "Helen", and by their name the ones inside. */
  folders?: Record<string, string>;
  /** The spreadsheets she keeps there, by "folder/name". */
  books?: Record<string, Kept>;
}
/** His main account, and the others he has connected for their mail. */
export interface GoogleDoc extends GoogleAccount {
  /** The two keys of his Google project, sealed, when he gave them in Ajustes instead of in Vercel. */
  client?: string;
  others?: GoogleAccount[];
  /** Drafts already sent, newest last: the same one never goes twice. */
  sent?: string[];
}
export const NO_GOOGLE: GoogleDoc = {};

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  // The whole of it, and not only what she makes: she has to find and put in order what he already has.
  'https://www.googleapis.com/auth/drive',
];
/** To find somebody's address by their name. Without them she looks in his mail, which is slower and knows fewer people. */
const LOOKING = ['https://www.googleapis.com/auth/contacts.readonly', 'https://www.googleapis.com/auth/contacts.other.readonly', 'https://www.googleapis.com/auth/directory.readonly'];
/** To archive in his Gmail what he archives here. Without it, it only goes from her list. */
const TIDY = 'https://www.googleapis.com/auth/gmail.modify';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YEARS = 10 * 365 * 86_400;
const FLOW = 'helen_google';

export const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const PEOPLE = 'https://people.googleapis.com/v1';

/** `status` is what Google answered, 0 when it could not be reached. */
export class GoogleError extends ApiError {
  readonly google: number;
  constructor(google: number, message: string) {
    super(502, 'internal', message);
    this.google = google;
  }
}

const redirectUri = (req: Request) => `${origin(req)}/api/google/callback`;
const flowCookie = (req: Request, value: string, age: number) =>
  `${FLOW}=${value}; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=${age}${origin(req).startsWith('https:') ? '; Secure' : ''}`;

interface Keys {
  id: string;
  secret: string;
}
const keysOf = (docs: Docs): Keys | null => env.googleClient ?? unseal<Keys>('google-client', docs.read('google', NO_GOOGLE).client);

function client(docs: Docs): Keys {
  const found = keysOf(docs);
  if (!found) throw new ApiError(503, 'internal', 'Faltan las dos claves de tu proyecto de Google. Se ponen en Ajustes, y los pasos están en docs/GOOGLE.md.', { retry: false });
  return found;
}

export const googleState = (docs: Docs): 'off' | 'ready' | 'connected' => (!keysOf(docs) ? 'off' : docs.read('google', NO_GOOGLE).refresh ? 'connected' : 'ready');

/** The keys he pastes in Ajustes. Google is asked first with a code that does not exist: what it complains about says whether they are right. */
export async function keepClient(req: Request, docs: Docs, keys: Keys): Promise<void> {
  const bad = (message: string) => new ApiError(400, 'internal', message, { retry: false });
  const { body } = await tokenRequest(keys, { grant_type: 'authorization_code', code: 'prueba', redirect_uri: redirectUri(req) });
  if (body.error === 'redirect_uri_mismatch') throw bad(`Las claves valen, pero falta la dirección de vuelta. En ese cliente de Google añade ${redirectUri(req)} y prueba otra vez.`);
  if (body.error === 'invalid_client' || body.error === 'unauthorized_client') throw bad('Google no reconoce esas claves. Cópialas otra vez enteras: el ID acaba en apps.googleusercontent.com.');
  await docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, client: seal('google-client', keys, YEARS) }));
}

/** Where to send him to give permission, and the cookie that ties the way back to this browser. */
export function startConnect(req: Request, account: string, docs: Docs, back: Back = '/settings'): { url: string; cookie: string } {
  const { id } = client(docs);
  const verifier = randomBytes(48).toString('base64url');
  const nonce = newId();
  const state = `${nonce}.${sign('google-state', `${account}.${nonce}`)}`;
  const query = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: [...SCOPES, ...LOOKING, TIDY].join(' '),
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    // Without both, Google gives no renewal token the second time. And he chooses which account it is.
    access_type: 'offline',
    prompt: 'consent select_account',
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${query}`, cookie: flowCookie(req, seal('google-flow', { state, verifier, back }, 600), 600) };
}

export const endFlow = (req: Request): string => flowCookie(req, '', 0);

async function tokenRequest({ id, secret }: Keys, fields: Record<string, string>): Promise<{ ok: boolean; status: number; body: any }> {
  const response = await reach(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...fields }).toString(),
  });
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => ({})) };
}

/** The way back from Google: checks it is his, trades the code, keeps the renewal token and says where he was. */
export async function finishConnect(req: Request, account: string, docs: Docs): Promise<Back> {
  const url = new URL(req.url);
  const cookie = req.headers.get('cookie')?.split(/;\s*/).find((part) => part.startsWith(`${FLOW}=`))?.slice(FLOW.length + 1);
  const flow = unseal<{ state: string; verifier: string; back?: Back }>('google-flow', cookie);
  const state = url.searchParams.get('state') ?? '';
  const [nonce, signature] = state.split('.');
  const bad = (message: string) => new ApiError(400, 'internal', message, { retry: false });
  if (url.searchParams.get('error')) throw bad('No has dado el permiso, así que no he conectado nada.');
  if (!flow || !same(flow.state, state) || !same(signature, sign('google-state', `${account}.${nonce}`)))
    throw bad('Ese enlace de vuelta ya no vale. Pulsa otra vez «Conectar Google».');
  const { ok, body } = await tokenRequest(client(docs), { grant_type: 'authorization_code', code: url.searchParams.get('code') ?? '', code_verifier: flow.verifier, redirect_uri: redirectUri(req) });
  if (!ok || !body.refresh_token) throw bad('Google no ha aceptado la conexión. Revisa el cliente y la dirección de vuelta (docs/GOOGLE.md) y prueba otra vez.');
  const granted = String(body.scope ?? '').split(' ');
  if (!SCOPES.every((scope) => granted.includes(scope))) throw bad('Faltan permisos: vuelve a conectar y marca todas las casillas (calendario, leer correo, enviarlo y Drive).');
  const ask = async (path: string): Promise<any> => reach(`${GMAIL}/${path}`, { headers: { authorization: `Bearer ${body.access_token}` } }).then((answer) => (answer.ok ? answer.json() : {}));
  const email = String((await ask('profile')).emailAddress ?? '').toLowerCase();
  if (!email) throw bad('No he podido entrar en Gmail. Comprueba que la API de Gmail está activada en tu proyecto.');
  const signs = ((await ask('settings/sendAs').catch(() => ({}))).sendAs ?? []) as Array<{ sendAsEmail: string; isPrimary?: boolean; verificationStatus?: string }>;
  const aliases = signs.filter(({ isPrimary, verificationStatus }) => !isPrimary && verificationStatus !== 'pending').map(({ sendAsEmail }) => sendAsEmail.toLowerCase());
  const fresh = { refresh: seal('google-refresh', body.refresh_token, YEARS), email, ...(aliases.length ? { aliases } : {}), ...(granted.includes(TIDY) ? { tidies: true as const } : {}) };
  await docs.update('google', NO_GOOGLE, (doc) => {
    const { others = [], sent, client: keys, ...main } = doc;
    // The folders and spreadsheets she made are only there if it is the same account as before.
    const again = ({ name, folders, books }: GoogleAccount) => ({ ...fresh, name, folders, books });
    if (!main.refresh || main.email === email) return { ...(main.email === email ? again(main) : fresh), sent, client: keys, others: others.filter((account) => account.email !== email) };
    const known = others.find((account) => account.email === email);
    return { ...doc, others: known ? others.map((account) => (account === known ? again(known) : account)) : [...others, fresh].slice(-5) };
  });
  return flow.back ?? '/settings';
}

/** Short-lived keys, per renewal token, for as long as this server instance lives. */
const access = new Map<string, { token: string; until: number }>();
export const resetGoogle = (): void => access.clear();

const forget = (docs: Docs) => docs.update('google', NO_GOOGLE, ({ refresh: _, style: __, ...rest }) => rest);

/** One of his accounts, or the main one. If it was the main one, the next takes its place. */
export async function disconnect(docs: Docs, email?: string): Promise<void> {
  const doc = docs.read('google', NO_GOOGLE);
  const refresh = unseal<string>('google-refresh', (!email || email === doc.email ? doc : doc.others?.find((account) => account.email === email))?.refresh);
  // Best effort: here it is forgotten whatever Google answers.
  if (refresh) await reach('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refresh }) }).catch(() => undefined);
  access.clear();
  if (email && email !== doc.email) return void (await docs.update('google', NO_GOOGLE, ({ others = [], ...rest }) => ({ ...rest, others: others.filter((account) => account.email !== email) })));
  await forget(docs);
  await docs.update('google', NO_GOOGLE, ({ others = [], sent, client: keys, ...gone }) => ({ ...(others[0] ?? gone), sent, client: keys, others: others.slice(1) }));
}

async function accessToken(docs: Docs): Promise<string> {
  const sealed = docs.read('google', NO_GOOGLE).refresh;
  if (!sealed) throw new GoogleError(401, 'Google no está conectado.');
  const known = access.get(sealed);
  if (known && known.until > Date.now()) return known.token;
  const refresh = unseal<string>('google-refresh', sealed);
  const answer = refresh ? await tokenRequest(client(docs), { grant_type: 'refresh_token', refresh_token: refresh }) : null;
  if (!answer || answer.body.error === 'invalid_grant') {
    await forget(docs);
    throw new GoogleError(401, 'La conexión con Google ha caducado o la has retirado.');
  }
  if (!answer.ok || !answer.body.access_token) throw new GoogleError(answer.status, 'Google no me ha dejado entrar ahora. Prueba en un momento.');
  access.set(sealed, { token: answer.body.access_token, until: Date.now() + (Number(answer.body.expires_in ?? 3600) - 60) * 1000 });
  return answer.body.access_token;
}

const lost = () => new GoogleError(0, 'No he podido hablar con Google. Prueba en un momento.');

async function reach(url: string, init: RequestInit, wait = 15_000): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(wait) });
  } catch {
    throw lost();
  }
}

/** What Google says when something is missing or not allowed, told so that he can do something about it. */
function explain(status: number, detail: string): string {
  const api = /((?:\w+ ){1,3}API) has not been used/.exec(detail)?.[1];
  if (api || /is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(detail)) return `Falta activar ${api ?? 'una API'} en tu proyecto de Google (docs/GOOGLE.md).`;
  if (/insufficientFilePermissions/i.test(detail)) return 'Ese archivo es de otra persona y no te deja hacer eso.';
  if (/insufficient/i.test(detail)) return 'Me faltan permisos de Google. Vuelve a conectarlo en Ajustes y marca todas las casillas.';
  if (/storageQuotaExceeded/i.test(detail)) return 'Tu Drive está lleno. Haz sitio y prueba otra vez.';
  if (status === 404) return 'Google no encuentra eso.';
  if (status === 429 || /rateLimitExceeded|quotaExceeded/i.test(detail)) return 'Google pide ir más despacio. Prueba en un minuto.';
  return 'Google ha respondido con un error. Prueba en un momento.';
}

interface Call {
  /** When it is not one of the usual two: GET without a body and POST with it. */
  method?: 'PATCH' | 'DELETE';
  /** The body is already packed, as this. Otherwise it goes as JSON. */
  type?: string;
  /** The answer is a file, not JSON. */
  file?: boolean;
}

/** A call to one of Google's APIs as him. */
export async function google<T = any>(docs: Docs, url: string, body?: unknown, { method, type, file }: Call = {}): Promise<T> {
  for (let again = false; ; again = true) {
    const token = await accessToken(docs);
    const response = await reach(
      url,
      {
        method: method ?? (body === undefined ? 'GET' : 'POST'),
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': type ?? 'application/json' }) },
        ...(body === undefined ? {} : { body: type ? (body as BodyInit) : JSON.stringify(body) }),
      },
      type || file ? 40_000 : 15_000,
    );
    if (response.status === 204) return undefined as T;
    if (response.ok)
      try {
        // Some answer a change with nothing at all.
        return (file ? Buffer.from(await response.arrayBuffer()) : JSON.parse((await response.text()) || 'null')) as T;
      } catch {
        throw lost();
      }
    if (response.status === 401 && !again) {
      access.clear();
      continue;
    }
    throw new GoogleError(response.status, explain(response.status, await response.text().catch(() => '')));
  }
}
