/**
 * His Google account: OAuth with PKCE, the renewal token sealed in the hidden document `google`, and every call to
 * Google's APIs. No library: it is a handful of HTTPS requests.
 */
import { createHash, randomBytes } from 'node:crypto';
import { newId, same, seal, sign, unseal } from '../crypto.ts';
import { env } from '../env.ts';
import { ApiError, origin } from '../http.ts';
import type { Docs } from '../tool.ts';

export interface GoogleDoc {
  /** Renewal token, sealed with the server's secret: in Recordatorios it is noise. */
  refresh?: string;
  email?: string;
  /** How he writes, taken from his sent mail. */
  style?: { at: string; hello?: string; bye?: string; words: number; usted: boolean };
  /** Drafts already sent, newest last: the same one never goes twice. */
  sent?: string[];
}
export const NO_GOOGLE: GoogleDoc = {};

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YEARS = 10 * 365 * 86_400;
const FLOW = 'helen_google';

export const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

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

function client() {
  const found = env.googleClient;
  if (!found) throw new ApiError(503, 'internal', 'Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Vercel. Los pasos están en docs/GOOGLE.md.', { retry: false });
  return found;
}

/** Where to send him to give permission, and the cookie that ties the way back to this browser. */
export function startConnect(req: Request, account: string): { url: string; cookie: string } {
  const { id } = client();
  const verifier = randomBytes(48).toString('base64url');
  const nonce = newId();
  const state = `${nonce}.${sign('google-state', `${account}.${nonce}`)}`;
  const query = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    // Without both, Google gives no renewal token the second time.
    access_type: 'offline',
    prompt: 'consent',
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${query}`, cookie: flowCookie(req, seal('google-flow', { state, verifier }, 600), 600) };
}

export const endFlow = (req: Request): string => flowCookie(req, '', 0);

async function tokenRequest(fields: Record<string, string>): Promise<{ ok: boolean; status: number; body: any }> {
  const { id, secret } = client();
  const response = await reach(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...fields }).toString(),
  });
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => ({})) };
}

/** The way back from Google: checks it is his, trades the code and keeps the renewal token. */
export async function finishConnect(req: Request, account: string, docs: Docs): Promise<void> {
  const url = new URL(req.url);
  const cookie = req.headers.get('cookie')?.split(/;\s*/).find((part) => part.startsWith(`${FLOW}=`))?.slice(FLOW.length + 1);
  const flow = unseal<{ state: string; verifier: string }>('google-flow', cookie);
  const state = url.searchParams.get('state') ?? '';
  const [nonce, signature] = state.split('.');
  const bad = (message: string) => new ApiError(400, 'internal', message, { retry: false });
  if (url.searchParams.get('error')) throw bad('No has dado el permiso, así que no he conectado nada.');
  if (!flow || !same(flow.state, state) || !same(signature, sign('google-state', `${account}.${nonce}`)))
    throw bad('Ese enlace de vuelta ya no vale. Pulsa otra vez «Conectar Google».');
  const { ok, body } = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code') ?? '', code_verifier: flow.verifier, redirect_uri: redirectUri(req) });
  if (!ok || !body.refresh_token) throw bad('Google no ha aceptado la conexión. Revisa el cliente y la dirección de vuelta (docs/GOOGLE.md) y prueba otra vez.');
  const granted = String(body.scope ?? '').split(' ');
  if (!SCOPES.every((scope) => granted.includes(scope))) throw bad('Faltan permisos: vuelve a conectar y marca todas las casillas (calendario, leer correo y enviar).');
  const profile = await reach(`${GMAIL}/profile`, { headers: { authorization: `Bearer ${body.access_token}` } });
  const email = profile.ok ? String(((await profile.json()) as any).emailAddress ?? '') : '';
  if (!email) throw bad('No he podido entrar en Gmail. Comprueba que la API de Gmail está activada en tu proyecto.');
  await docs.update('google', NO_GOOGLE, (doc) => ({ sent: doc.sent, refresh: seal('google-refresh', body.refresh_token, YEARS), email }));
}

/** Short-lived keys, per renewal token, for as long as this server instance lives. */
const access = new Map<string, { token: string; until: number }>();
export const resetGoogle = (): void => access.clear();

const forget = (docs: Docs) => docs.update('google', NO_GOOGLE, ({ refresh: _, style: __, ...rest }) => rest);

export async function disconnect(docs: Docs): Promise<void> {
  const refresh = unseal<string>('google-refresh', docs.read('google', NO_GOOGLE).refresh);
  // Best effort: here it is forgotten whatever Google answers.
  if (refresh) await reach('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refresh }) }).catch(() => undefined);
  access.clear();
  await forget(docs);
}

async function accessToken(docs: Docs): Promise<string> {
  const sealed = docs.read('google', NO_GOOGLE).refresh;
  if (!sealed) throw new GoogleError(401, 'Google no está conectado. Se conecta en Ajustes.');
  const known = access.get(sealed);
  if (known && known.until > Date.now()) return known.token;
  const refresh = unseal<string>('google-refresh', sealed);
  const answer = refresh ? await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh }) : null;
  if (!answer || answer.body.error === 'invalid_grant') {
    await forget(docs);
    throw new GoogleError(401, 'La conexión con Google ha caducado o la has retirado. Vuelve a conectarla en Ajustes.');
  }
  if (!answer.ok || !answer.body.access_token) throw new GoogleError(answer.status, 'Google no me ha dejado entrar ahora. Prueba en un momento.');
  access.set(sealed, { token: answer.body.access_token, until: Date.now() + (Number(answer.body.expires_in ?? 3600) - 60) * 1000 });
  return answer.body.access_token;
}

async function reach(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new GoogleError(0, 'No he podido hablar con Google. Prueba en un momento.');
  }
}

/** A call to one of Google's APIs as him. */
export async function google<T = any>(docs: Docs, url: string, body?: unknown): Promise<T> {
  for (let again = false; ; again = true) {
    const token = await accessToken(docs);
    const response = await reach(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.ok) return (await response.json()) as T;
    if (response.status === 401 && !again) {
      access.clear();
      continue;
    }
    const detail = await response.text().catch(() => '');
    const message = /has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(detail)
      ? 'Falta activar la API de Gmail o la de Calendar en tu proyecto de Google (docs/GOOGLE.md).'
      : /insufficient/i.test(detail)
        ? 'Me faltan permisos de Google. Vuelve a conectarlo en Ajustes y marca todas las casillas.'
        : response.status === 404
          ? 'Google no encuentra eso.'
          : response.status === 429
            ? 'Google pide ir más despacio. Prueba en un minuto.'
            : 'Google ha respondido con un error. Prueba en un momento.';
    throw new GoogleError(response.status, message);
  }
}
