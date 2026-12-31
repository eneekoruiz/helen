/**
 * Philips Air+ cloud, direct: the unofficial protocol the Air+ app itself
 * speaks, for the AC0650/10 purifier (cloud-only, FUSION/MUJI). There is no
 * public Philips API for it, so this follows the protocol as documented by
 * the open-source Philips integrations (Gigya CDC OTP + OIDC PKCE, Versuni
 * DaConnect REST, AWS IoT MQTT over WSS with a custom authorizer, NCP
 * setPort/getPort) and is implemented from that specification. Philips can
 * change or rate-limit it at any time.
 *
 * A normal user connects Philips from Helen herself (Ajustes → Conexiones →
 * Philips Air+): he writes his Air+ email, Philips mails him a one-time
 * code, he writes that code in Helen, and she exchanges it (OTP login, then
 * OIDC authorization-code + PKCE with `prompt=none`, no client secret: the
 * Air+ app is a public client) for tokens she keeps sealed (AES-256-GCM,
 * purpose `philips`) in her hidden `philips` document — the same way Meross
 * and Google's refresh token are kept. No password is ever asked, and the
 * code, the vToken and the tokens never leave this file, are never logged
 * and are never sent back to a client. Without a connection the adapter
 * says so and touches nothing.
 *
 * Shape of the protocol:
 * - OTP: POST cdc.accounts.home.id/accounts.auth.otp.email.sendCode, then
 *   .../accounts.auth.otp.email.login with the code and the vToken.
 * - OIDC: GET .../oidc/op/v1.0/<apiKey>/authorize?prompt=none&PKCE… (302
 *   with `context`), socialize.getIDs for a gmidTicket, then
 *   .../authorize/continue?context&login_token&gmidTicket (302 with `code`),
 *   then POST .../token. Refresh is the same /token with the refresh token.
 *   Devices paired in the Air+ app are registered against the Air+ OAuth
 *   client; ones paired in HomeID against that client, so both are tried.
 * - REST: prod.eu-da.iot.versuni.com/api/da — /user/self/device lists his
 *   devices (thingName, friendlyName, ctn), /user/self/get-id (id_token)
 *   gives the MQTT userId, /user/self/signature the custom-authorizer
 *   signature. Nothing polls: a call is made only when he asks or the
 *   geofence fires, and the device list is cached in memory.
 * - Control: MQTT 3.1.1 over WSS to ats.prod.eu-da.iot.versuni.com/mqtt
 *   (custom authorizer headers, no Origin, client id `<userId>_<uuid>`).
 *   Power is the AWS shadow (`powerOn`); the mode is NCP
 *   `da_ctrl/<thing>/to_ncp` setPort on the Control port, property D0310C
 *   (AC0650: gentle 1, sleep 17, turbo 18). State is read back from the
 *   shadow and the Status port (D0310C mode, D0310D fan speed) in the same
 *   session: a mode that does not read back is unknown, never success.
 *   Docs: docs/PHILIPS.md.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { connect as tlsConnect } from 'node:tls';
import { capError } from './capabilities.ts';
import { seal, unseal } from './crypto.ts';
import { redact } from './env.ts';
import { mqttPackets, mqttPacket, mqttSubscribePacket } from './meross.ts';
import type { Docs } from './tool.ts';

/** The Air+ / HomeID apps' own public identifiers, published in every protocol write-up. Not credentials of Eneko's. */
const GIGYA_API_KEY = '4_JGZWlP8eQHpEqkvQElolbA';
const GIGYA_BASE = 'https://cdc.accounts.home.id';
const OIDC_ISSUER = `${GIGYA_BASE}/oidc/op/v1.0/${GIGYA_API_KEY}`;
export const PHILIPS_API_BASE = 'https://prod.eu-da.iot.versuni.com/api/da';
export const PHILIPS_MQTT_HOST = 'ats.prod.eu-da.iot.versuni.com';
const USER_AGENT = 'Air (com.philips.ph.homecare; build:3.16.1; locale:es_ES; Android:12 Sdk:2.2.0) okhttp/4.12.0';
const DEVICES_CACHE_MS = 10 * 60_000;
const HTTP_TIMEOUT_MS = 15_000;
const MQTT_TIMEOUT_MS = 25_000;
const YEARS = 10 * 365 * 86_400;

/** The two public OAuth clients a purifier can be paired under. Neither sends a secret; PKCE is the proof. */
const OAUTH_CLIENTS = {
  airplus: {
    clientId: '-XsK7O6iEkLml77yDGDUi0ku',
    redirectUri: 'com.philips.air://loginredirect',
    scope:
      'openid email profile address DI.Account.read DI.Account.write DI.AccountProfile.read DI.AccountProfile.write DI.AccountGeneralConsent.read DI.AccountGeneralConsent.write DI.GeneralConsent.read subscriptions profile_extended consents DI.AccountSubscription.read DI.AccountSubscription.write',
  },
  homeid: {
    clientId: '-u6aTznrxp9_9e_0a57CpvEG',
    redirectUri: 'com.philips.ka.oneka.app.prod://oauthredirect',
    scope:
      'openid profile email offline_access DI.Account.read DI.AccountProfile.read DI.AccountProfile.write DI.AccountGeneralConsent.read DI.AccountGeneralConsent.write DI.GeneralConsent.read DI.GeneralConsent.write VoiceProvider.read VoiceProvider.write subscriptions consent profile_extended DI.AccountSubscription.write DI.AccountSubscription.read',
  },
} as const;
export type PhilipsOAuthClient = keyof typeof OAUTH_CLIENTS;

/** AC0650 operationMode (D0310C). Gentle is 1 on this model; there is no auto. */
export const PHILIPS_MODES = { gentle: 1, sleep: 17, turbo: 18 } as const;
export type PhilipsMode = keyof typeof PHILIPS_MODES;
export const philipsModeOf = (code: unknown): PhilipsMode | undefined =>
  (Object.entries(PHILIPS_MODES) as Array<[PhilipsMode, number]>).find(([, value]) => value === Number(code))?.[0];

export interface PhilipsReady {
  ready: boolean;
  reason?: string;
  email?: string;
}

interface PhilipsTokens {
  accessToken: string;
  refreshToken: string;
  idToken?: string;
  /** Epoch ms when the access token stops working. */
  expiresAt: number;
}

interface PhilipsAccount {
  email: string;
  client: PhilipsOAuthClient;
  tokens: PhilipsTokens;
}

/** What the hidden document holds: the account sealed, plus what may be shown. Never a token in clear. */
export interface PhilipsDoc {
  sealed?: string;
  /** A half-finished OTP login, sealed the same way; it expires with the code. */
  pendingSealed?: string;
  email?: string;
  connectedAt?: string;
  devices?: string[];
  /** Last geofence mode applied, so crossing the same fence twice does not rewrite it. */
  geofence?: { where: 'casa' | 'fuera'; mode: PhilipsMode; at: string };
}
export const NO_PHILIPS: PhilipsDoc = {};

/** His connected account, opened. Null when he has not connected Philips (or the server secret changed). */
function connectedAccount(docs?: Docs): PhilipsAccount | null {
  if (!docs) return null;
  const account = unseal<PhilipsAccount>('philips', docs.read('philips', NO_PHILIPS).sealed);
  return account?.email && account.tokens?.refreshToken && OAUTH_CLIENTS[account.client] ? account : null;
}

/** How the connection is, for Ajustes and the card. No token, ever. */
export function philipsAccountState(docs: Docs): { connected: boolean; email?: string; connectedAt?: string; devices: string[] } {
  const doc = docs.read('philips', NO_PHILIPS);
  const account = connectedAccount(docs);
  return {
    connected: Boolean(account),
    ...(account ? { email: account.email } : {}),
    ...(doc.connectedAt ? { connectedAt: doc.connectedAt } : {}),
    devices: doc.devices ?? [],
  };
}

/** Configured or honestly not. Never logs in just to answer this. */
export function philipsReady(docs?: Docs): PhilipsReady {
  const account = connectedAccount(docs);
  if (account) return { ready: true, email: account.email };
  return {
    ready: false,
    reason: 'Philips Air+ no está conectado: conéctalo en Ajustes, en Conexiones, con el correo de tu cuenta Air+ y el código que Philips te mande a ese correo. Sin eso no toco el purificador.',
  };
}

function accountOrThrow(docs?: Docs): PhilipsAccount {
  const account = connectedAccount(docs);
  if (!account) throw capError(501, 'adapter_unavailable', philipsReady(docs).reason!, { adapter: 'philips' });
  return account;
}

// ------------------------------------------------------------------ transport

export interface PhilipsDevice {
  entityId: string;
  thingName: string;
  name: string;
  model?: string;
}

export interface PhilipsDeviceState {
  device: PhilipsDevice;
  /** Read from the device, never assumed. */
  power?: boolean;
  mode?: PhilipsMode;
  /** D0310D as reported (0 while off or idling). */
  fanSpeed?: number;
  /** Filter hours left, when the device reports them. */
  filterCleanHours?: number;
  filterHepaHours?: number;
  properties: Record<string, unknown>;
}

export interface PhilipsMqttSession {
  accessToken: string;
  signature: string;
  userId: string;
  thingName: string;
  /** What to do once the real state is known: nothing, power, or a mode (which powers on first). */
  want?: { power: boolean } | { mode: PhilipsMode };
  timeoutMs: number;
}

/** The transport, so tests answer with a fake Philips cloud and no real account is touched. */
export const philipsTransport = {
  fetch: (url: string, init: RequestInit): Promise<Response> => fetch(url, { ...init, redirect: 'manual' }),
  mqtt: (session: PhilipsMqttSession): Promise<Omit<PhilipsDeviceState, 'device'>> => mqttSession(session),
};

// ------------------------------------------------------------------ HTTP

const refused = (what: string, status: number): never => {
  throw capError(
    status === 401 || status === 403 ? 502 : 502,
    'adapter_unavailable',
    status === 401 || status === 403
      ? `Philips rechaza ${what} (HTTP ${status}): la conexión ha caducado o ese correo no es el de la cuenta Air+ del purificador. Reconecta Philips en Ajustes, en Conexiones. No he tocado nada.`
      : `Philips rechaza ${what} (HTTP ${status}). No he tocado nada.`,
    { adapter: 'philips', status },
  );
};

async function philipsFetch(url: string, init: RequestInit, what: string): Promise<Response> {
  // One retry on a network failure («fetch failed»): a dropped connection to
  // Gigya/Versuni is transient far more often than it is a verdict, and making
  // him ask for a fresh code over it is how a second envío happens.
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await philipsTransport.fetch(url, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    } catch (error) {
      if (attempt === 0) {
        console.error(`[philips] ${what}: ${redact(error instanceof Error ? error.message : 'sin respuesta').slice(0, 120)}, reintento`);
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      throw capError(502, 'device_state_unknown', `No llego a la nube de Philips para ${what} (${redact(error instanceof Error ? error.message : 'sin respuesta')}). No he tocado nada.`, {
        adapter: 'philips',
      });
    }
  }
}

const form = (fields: Record<string, string>, cookie?: string): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'accept-language': 'es-ES,es;q=0.9', 'user-agent': USER_AGENT, ...(cookie ? { cookie } : {}) },
  body: new URLSearchParams(fields).toString(),
});

/** Gigya binds the OTP to cookies set when the code is sent; keep them (sealed) and replay them on login/OIDC. */
export const cookiesOf = (response: Response): string =>
  (response.headers.getSetCookie?.() ?? []).map((one) => one.split(';')[0]).filter(Boolean).join('; ');
const mergeCookies = (a: string, b: string): string => {
  const jar = new Map<string, string>();
  for (const part of `${a}; ${b}`.split(';')) { const [k, ...v] = part.trim().split('='); if (k) jar.set(k, v.join('=')); }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
};

async function jsonOf(response: Response): Promise<Record<string, any>> {
  const body = (await response.json().catch(() => null)) as Record<string, any> | null;
  return body && typeof body === 'object' ? body : {};
}

/** Gigya answer with its real shape kept: a non-JSON reply (WAF/block) is not a wrong code. */
async function gigyaJson(response: Response, what: string): Promise<Record<string, any>> {
  const text = await response.text().catch(() => '');
  let body: Record<string, any> | null = null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, any>;
  } catch { /* not JSON: handled below with status and content type */ }
  if (!body) {
    const type = response.headers.get('content-type') ?? 'sin tipo';
    console.error(`[philips] ${what}: HTTP ${response.status} ${type} no-JSON (${text.length} bytes)`);
    throw capError(502, 'adapter_unavailable', `Philips ha contestado algo que no es su respuesta normal al ${what} (HTTP ${response.status}, ${type}): puede estar bloqueando la petición desde el servidor. El código no consta como rechazado; pide uno nuevo y prueba otra vez.`, { adapter: 'philips', status: response.status });
  }
  if (body.errorCode !== 0 || what === 'comprobar el código')
    console.error(`[philips] ${what}: HTTP ${response.status} errorCode=${String(body.errorCode)} ${redact(String(body.errorMessage ?? '')).slice(0, 120)} keys=${Object.keys(body).join(',')} sessionInfoKeys=${Object.keys(body.sessionInfo ?? {}).join(',')}`);
  return body;
}

/** Gigya SDKs initialise with getIDs (gmid/ucid cookies) before any login; do the same. */
async function gigyaSeedCookie(): Promise<string> {
  try {
    const response = await philipsFetch(`${GIGYA_BASE}/socialize.getIDs`, form({ APIKey: GIGYA_API_KEY, includeTicket: 'true', format: 'json' }), 'preparar la conexión');
    await response.text().catch(() => '');
    return cookiesOf(response);
  } catch {
    return '';
  }
}

/** Step one of connecting: Philips mails him a code. The vToken stays sealed in Helen, never in the browser. */
export async function requestPhilipsOtp(docs: Docs, email: string): Promise<{ email: string }> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw capError(400, 'validation_failed', 'Escribe el correo de tu cuenta Philips Air+, el de la app.');
  const seed = await gigyaSeedCookie();
  const response = await philipsFetch(`${GIGYA_BASE}/accounts.auth.otp.email.sendCode`, form({ email: clean, apiKey: GIGYA_API_KEY, format: 'json' }, seed), 'pedir el código');
  const body = await gigyaJson(response, 'pedir el código');
  if (body.errorCode !== 0 || !body.vToken)
    throw capError(502, 'adapter_unavailable', `Philips no ha mandado el código (HTTP ${response.status}, Philips ${String(body.errorCode)}${body.errorMessage ? `: ${redact(String(body.errorMessage)).slice(0, 120)}` : ''}). Revisa que el correo sea el de tu cuenta Air+.`, {
      adapter: 'philips',
    });
  await docs.update('philips', NO_PHILIPS, (doc) => ({ ...doc, pendingSealed: seal('philips', { email: clean, vToken: String(body.vToken), cookie: mergeCookies(seed, cookiesOf(response)) }, 15 * 60) }));
  return { email: clean };
}

/** OTP login → Gigya session token. The code is his, typed in Helen; it goes to Philips and nowhere else. */
async function otpSession(email: string, code: string, vToken: string, cookie = ''): Promise<{ sessionToken: string; cookie: string }> {
  const response = await philipsFetch(
    `${GIGYA_BASE}/accounts.auth.otp.email.login`,
    form({ email, code, vToken, apiKey: GIGYA_API_KEY, format: 'json' }, cookie),
    'comprobar el código',
  );
  const body = await gigyaJson(response, 'comprobar el código');
  if (body.errorCode === 206001 || body.errorCode === 206002)
    throw capError(502, 'adapter_unavailable', 'Ese correo no es una cuenta Philips terminada de registrar: entra una vez en la app Air+ con él, acepta lo que pida, y vuelve a conectar aquí.', {
      adapter: 'philips',
    });
  // Gigya puts the login_token in sessionInfo.cookieValue (the HA integration reads exactly that);
  // sessionToken is not a field it returns, which made a good code look session-less.
  const sessionToken = body.sessionInfo?.cookieValue ?? body.sessionInfo?.sessionToken ?? body.sessionToken;
  if (body.errorCode === 0 && !sessionToken)
    throw capError(502, 'adapter_unavailable', `Philips ha aceptado el código sin dar sesión (HTTP ${response.status}, sessionInfo: ${Object.keys(body.sessionInfo ?? {}).join(', ') || 'sin sessionInfo'}). Pide un código nuevo y prueba otra vez; si se repite, es un fallo de esta conexión, no de tu cuenta Air+.`, { adapter: 'philips', status: response.status });
  if (body.errorCode !== 0 || !sessionToken)
    throw capError(400, 'validation_failed', `Ese código no vale o ha caducado (HTTP ${response.status}, Philips ${String(body.errorCode)}${body.errorMessage ? `: ${redact(String(body.errorMessage)).slice(0, 100)}` : ''}). Pide uno nuevo y escríbelo tal cual te llegue al correo.`, { adapter: 'philips' });
  return { sessionToken: String(sessionToken), cookie: mergeCookies(cookie, cookiesOf(response)) };
}

/** OIDC authorization code + PKCE from a Gigya session, over plain HTTP (`prompt=none`: he already consented in the app). */
async function oidcTokens(sessionToken: string, client: PhilipsOAuthClient, cookie = ''): Promise<PhilipsTokens> {
  const cfg = OAUTH_CLIENTS[client];
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authorize = new URL(`${OIDC_ISSUER}/authorize`);
  authorize.search = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: cfg.redirectUri,
    scope: cfg.scope,
    state: randomBytes(16).toString('base64url'),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'none',
  }).toString();
  const first = await philipsFetch(authorize.toString(), { headers: { 'user-agent': USER_AGENT, ...(cookie ? { cookie } : {}) } }, 'entrar en Philips');
  cookie = mergeCookies(cookie, cookiesOf(first));
  const context = new URL(first.headers.get('location') ?? 'https://invalid/', GIGYA_BASE).searchParams.get('context');
  if (!context) refused('el inicio de sesión', first.status);
  const ids = await jsonOf(
    await philipsFetch(`${GIGYA_BASE}/socialize.getIDs`, form({ APIKey: GIGYA_API_KEY, includeTicket: 'true', format: 'json' }, cookie), 'entrar en Philips'),
  );
  if (!ids.gmidTicket) throw capError(502, 'adapter_unavailable', 'Philips no me ha dejado completar el inicio de sesión. Prueba otra vez; si sigue, entra en la app Air+ y vuelve.', { adapter: 'philips' });
  const cont = new URL(`${OIDC_ISSUER}/authorize/continue`);
  cont.search = new URLSearchParams({ context: context!, login_token: sessionToken, gmidTicket: String(ids.gmidTicket), client_id: cfg.clientId }).toString();
  const second = await philipsFetch(cont.toString(), { headers: { 'user-agent': USER_AGENT, ...(cookie ? { cookie } : {}) } }, 'entrar en Philips');
  const location = new URL(second.headers.get('location') ?? 'https://invalid/', GIGYA_BASE);
  const code = location.searchParams.get('code');
  if (!code) refused('el inicio de sesión', second.status);
  return tokenExchange({ client_id: cfg.clientId, grant_type: 'authorization_code', code: code!, redirect_uri: cfg.redirectUri, code_verifier: verifier });
}

async function tokenExchange(fields: Record<string, string>): Promise<PhilipsTokens> {
  const response = await philipsFetch(`${OIDC_ISSUER}/token`, form(fields), 'guardar la conexión');
  const body = await jsonOf(response);
  if (!body.access_token || !body.refresh_token) refused('guardar la conexión', response.status);
  return {
    accessToken: String(body.access_token),
    refreshToken: String(body.refresh_token),
    ...(body.id_token ? { idToken: String(body.id_token) } : {}),
    expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000,
  };
}

/** A live access token, refreshing (and resealing) when it is about to expire. */
async function liveTokens(docs: Docs, account: PhilipsAccount): Promise<PhilipsTokens> {
  if (account.tokens.expiresAt - Date.now() > 5 * 60_000) return account.tokens;
  const cfg = OAUTH_CLIENTS[account.client];
  const tokens = await tokenExchange({ client_id: cfg.clientId, grant_type: 'refresh_token', refresh_token: account.tokens.refreshToken }).catch((error: unknown) => {
    throw capError(502, 'adapter_unavailable', 'La conexión con Philips ha caducado: reconéctala en Ajustes, en Conexiones, con el código que te mande al correo. No he tocado nada.', {
      adapter: 'philips',
      cause: error instanceof Error ? error.message : undefined,
    });
  });
  const next: PhilipsAccount = { ...account, tokens: { ...tokens, idToken: tokens.idToken ?? account.tokens.idToken } };
  await docs.update('philips', NO_PHILIPS, (doc) => ({ ...doc, sealed: seal('philips', next, YEARS) }));
  return next.tokens;
}

const bearer = (tokens: PhilipsTokens): Record<string, string> => ({ authorization: `Bearer ${tokens.accessToken}`, accept: 'application/json', 'user-agent': USER_AGENT });

export const philipsEntityId = (thingName: string): string => `philips:${thingName}`;
export const parsePhilipsEntityId = (entityId: string): string | undefined => /^philips:([A-Za-z0-9_-]{3,80})$/.exec(entityId.trim())?.[1];

/** His purifiers as the registry names them. Only records with a thingName can be controlled. */
export function expandPhilipsDevices(raw: unknown): PhilipsDevice[] {
  const list = Array.isArray(raw) ? raw : ((raw as Record<string, any>)?.devices ?? (raw as Record<string, any>)?.data ?? (raw as Record<string, any>)?.items ?? []);
  if (!Array.isArray(list)) return [];
  return list.flatMap((one: Record<string, any>) => {
    const thingName = String(one?.thingName ?? '');
    if (!thingName) return [];
    const model = String(one.ctn ?? one.model ?? '').split('/')[0] || undefined;
    return [
      {
        entityId: philipsEntityId(thingName),
        thingName,
        name: String(one.friendlyName ?? '').trim() || (model ? `Purificador Philips ${model}` : 'Purificador Philips'),
        ...(model ? { model } : {}),
      },
    ];
  });
}

let cache: { email: string; devices: PhilipsDevice[]; at: number } | undefined;
export function resetPhilipsCache(): void {
  cache = undefined;
}

async function listDevices(tokens: PhilipsTokens): Promise<PhilipsDevice[]> {
  const response = await philipsFetch(`${PHILIPS_API_BASE}/user/self/device`, { headers: bearer(tokens) }, 'ver tus aparatos Philips');
  if (!response.ok) refused('ver tus aparatos Philips', response.status);
  return expandPhilipsDevices(await response.json().catch(() => null));
}

/** The device list, from memory when it is fresh: every call is one Philips counts. */
export async function philipsDevices(docs: Docs, force = false): Promise<PhilipsDevice[]> {
  const account = accountOrThrow(docs);
  if (!force && cache?.email === account.email && Date.now() - cache.at < DEVICES_CACHE_MS) return cache.devices;
  const devices = await listDevices(await liveTokens(docs, account));
  cache = { email: account.email, devices, at: Date.now() };
  return devices;
}

async function philipsDevice(docs: Docs, entityId: string): Promise<{ account: PhilipsAccount; tokens: PhilipsTokens; device: PhilipsDevice }> {
  const thingName = parsePhilipsEntityId(entityId);
  if (!thingName) throw capError(400, 'validation_failed', `«${entityId}» no es un aparato Philips: su id es como «philips:<thing>», el que sale al listar con el adaptador philips.`);
  const account = accountOrThrow(docs);
  let device = (await philipsDevices(docs)).find((one) => one.thingName === thingName);
  if (!device) device = (await philipsDevices(docs, true)).find((one) => one.thingName === thingName);
  if (!device) throw capError(404, 'device_unknown', `Ese purificador no consta en tu cuenta Philips (${entityId}). Lista primero con el adaptador philips y usa el id que salga.`, { adapter: 'philips' });
  return { account, tokens: await liveTokens(docs, account), device };
}

/** The MQTT userId (client-id prefix the authorizer expects) and a fresh signature. Both are credentials: never logged. */
async function mqttCredentials(tokens: PhilipsTokens): Promise<{ userId: string; signature: string }> {
  if (!tokens.idToken) throw capError(502, 'adapter_unavailable', 'A la conexión de Philips le falta el token de identidad: reconéctala en Ajustes, en Conexiones.', { adapter: 'philips' });
  const idResponse = await philipsFetch(
    `${PHILIPS_API_BASE}/user/self/get-id`,
    { method: 'POST', headers: { ...bearer(tokens), 'content-type': 'application/json' }, body: JSON.stringify({ idToken: tokens.idToken }) },
    'hablar con el purificador',
  );
  if (!idResponse.ok) refused('hablar con el purificador', idResponse.status);
  const userId = String((await jsonOf(idResponse)).userId ?? '');
  const signResponse = await philipsFetch(`${PHILIPS_API_BASE}/user/self/signature`, { headers: bearer(tokens) }, 'hablar con el purificador');
  if (!signResponse.ok) refused('hablar con el purificador', signResponse.status);
  const signature = String((await jsonOf(signResponse)).signature ?? '');
  if (!userId || !signature) throw capError(502, 'adapter_unavailable', 'Philips no me ha dado lo necesario para hablar con el purificador. No he tocado nada.', { adapter: 'philips' });
  return { userId, signature };
}

async function runMqtt(docs: Docs, entityId: string, want?: PhilipsMqttSession['want']): Promise<PhilipsDeviceState> {
  const { tokens, device } = await philipsDevice(docs, entityId);
  const { userId, signature } = await mqttCredentials(tokens);
  const state = await philipsTransport.mqtt({ accessToken: tokens.accessToken, signature, userId, thingName: device.thingName, want, timeoutMs: MQTT_TIMEOUT_MS });
  return { device, ...state };
}

/** Reads the purifier's real state (shadow power + NCP Status mode). */
export const philipsState = (docs: Docs, entityId: string): Promise<PhilipsDeviceState> => runMqtt(docs, entityId);

/** Powers it and reads it back in the same session. */
export async function philipsPower(docs: Docs, entityId: string, on: boolean): Promise<PhilipsDeviceState> {
  const state = await runMqtt(docs, entityId, { power: on });
  if (state.power !== on)
    throw capError(502, 'device_state_unknown', `No he podido comprobar que ${state.device.name} haya quedado ${on ? 'encendido' : 'apagado'}: consta ${state.power === undefined ? 'desconocido' : state.power ? 'encendido' : 'apagado'}. No lo des por hecho.`, {
      adapter: 'philips',
    });
  return state;
}

/** Sets gentle/sleep/turbo (D0310C 1/17/18), powering on first, and reads the mode back before claiming it. */
export async function philipsSetMode(docs: Docs, entityId: string, mode: PhilipsMode): Promise<PhilipsDeviceState> {
  if (!(mode in PHILIPS_MODES)) throw capError(400, 'validation_failed', 'El purificador acepta los modos gentle (suave), sleep (sueño) y turbo.');
  const state = await runMqtt(docs, entityId, { mode });
  if (!state.power || state.mode !== mode)
    throw capError(502, 'device_state_unknown', `No he podido comprobar que ${state.device.name} haya quedado en modo ${mode}: consta ${state.power ? (state.mode ?? 'encendido sin modo legible') : 'apagado o desconocido'}. No lo des por hecho.`, {
      adapter: 'philips',
    });
  return state;
}

/**
 * Geofence: home confirmed → sleep, away confirmed → turbo, unknown → nothing.
 * Only ever called with a confirmed presence, and only when Philips is connected.
 * No blind dedupe: the real state is read first, every time. Already on in
 * the right mode → nothing is written. Off, or in another mode → power on,
 * set the mode and read it back before claiming it (philipsSetMode does all
 * three, and throws when the read-back does not confirm).
 */
export async function philipsGeofence(
  docs: Docs,
  where: 'casa' | 'fuera' | 'desconocida',
): Promise<{ acted: boolean; already?: boolean; mode?: PhilipsMode; name?: string }> {
  if (where === 'desconocida' || !philipsReady(docs).ready) return { acted: false };
  const mode: PhilipsMode = where === 'casa' ? 'sleep' : 'turbo';
  const [device] = await philipsDevices(docs);
  if (!device) return { acted: false };
  const before = await philipsState(docs, device.entityId);
  if (before.power && before.mode === mode) {
    await docs.update('philips', NO_PHILIPS, (current) => ({ ...current, geofence: { where, mode, at: new Date().toISOString() } }));
    return { acted: false, already: true, mode, name: before.device.name };
  }
  const state = await philipsSetMode(docs, device.entityId, mode);
  await docs.update('philips', NO_PHILIPS, (current) => ({ ...current, geofence: { where, mode, at: new Date().toISOString() } }));
  return { acted: true, mode, name: state.device.name };
}

// ------------------------------------------------------------------ conectar

/**
 * «Conectar Philips Air+», for a normal user: the code Philips mailed him,
 * written in Helen (never in chat), is exchanged once for tokens; his
 * purifiers are listed to prove it works, and only then is anything kept,
 * sealed. A wrong code stores nothing. Returns device names.
 */
export async function connectPhilips(docs: Docs, email: string, code: string): Promise<{ email: string; devices: string[] }> {
  const clean = email.trim().toLowerCase();
  // A second envío of the same form (the success toast was seen, the card had
  // not caught up) must not spend the code again nor fail on a fresh fetch:
  // already connected with this email is the answer, from what is stored.
  const already = philipsAccountState(docs);
  if (already.connected && already.email === clean) return { email: clean, devices: already.devices };
  const pending = unseal<{ email: string; vToken: string; cookie?: string }>('philips', docs.read('philips', NO_PHILIPS).pendingSealed);
  if (!pending || pending.email !== clean)
    throw capError(400, 'validation_failed', 'Primero pide el código: escribe tu correo de Air+ y pulsa «Mandarme el código». Luego escribe aquí el código que te llegue.');
  if (!/^\d{4,8}$/.test(code.trim())) throw capError(400, 'validation_failed', 'El código de Philips son los dígitos que te han llegado al correo, tal cual.');
  const { sessionToken, cookie } = await otpSession(clean, code.trim(), pending.vToken, pending.cookie ?? '');
  // Air+ first: that is where an AC0650 paired in the Air+ app lives. HomeID
  // is the same account and the same session, for one paired there instead.
  let lastError: unknown;
  for (const client of ['airplus', 'homeid'] as const) {
    try {
      const tokens = await oidcTokens(sessionToken, client, cookie);
      const devices = await listDevices(tokens);
      if (!devices.length) {
        lastError = new Error('sin aparatos');
        continue;
      }
      const account: PhilipsAccount = { email: clean, client, tokens };
      const names = devices.map((device) => device.name);
      try {
        await docs.update('philips', NO_PHILIPS, (doc) => ({
          sealed: seal('philips', account, YEARS),
          email: clean,
          connectedAt: new Date().toISOString(),
          devices: names,
          ...(doc.geofence ? { geofence: doc.geofence } : {}),
        }));
        // Success is only said after reading it back as connected: a toast
        // «Philips conectado: Dormitorio» over a document that did not stick
        // is exactly the failure this guards.
        const keptState = philipsAccountState(docs);
        if (!keptState.connected || keptState.email !== clean || !keptState.devices.length)
          throw new Error('la conexión no consta guardada al releerla');
      } catch (error) {
        console.error('[philips] guardar la conexión:', redact(error instanceof Error ? error.message : 'unknown').slice(0, 160));
        throw capError(502, 'adapter_unavailable', `Philips ha aceptado el código y veo tu purificador (${names.join(', ')}), pero la conexión no se ha guardado en Helen. No la doy por conectada: pide un código nuevo y prueba otra vez.`, { adapter: 'philips' });
      }
      cache = { email: clean, devices, at: Date.now() };
      return { email: clean, devices: names };
    } catch (error) {
      // A persistence failure is not «no purifier in the other client»: say it.
      if (error instanceof Error && /no se ha guardado/.test(error.message)) throw error;
      lastError = error;
    }
  }
  throw capError(
    502,
    'adapter_unavailable',
    'El código vale, pero en esa cuenta Philips no veo ningún purificador. Revisa que el AC0650 esté en la app Air+ con ese mismo correo y vuelve a conectar. No he guardado nada.',
    { adapter: 'philips', cause: lastError instanceof Error ? redact(lastError.message).slice(0, 160) : undefined },
  );
}

/** Forgets his Philips account and any half-finished login. */
export async function disconnectPhilips(docs: Docs): Promise<void> {
  await docs.update('philips', NO_PHILIPS, () => ({}));
  resetPhilipsCache();
}

// ------------------------------------------------------------------ MQTT over WSS

const utf8Field = (text: string): Buffer => {
  const body = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(2);
  head.writeUInt16BE(body.length);
  return Buffer.concat([head, body]);
};

/** MQTT CONNECT with no username/password: the custom authorizer already vouched for the WSS upgrade. */
export const philipsConnectPacket = (clientId: string): Buffer =>
  mqttPacket(0x10, Buffer.concat([utf8Field('MQTT'), Buffer.from([4, 0x02, 0, 30]), utf8Field(clientId)]));

/** QoS 1 publish, as the app sends shadow and NCP commands. */
export function philipsPublishPacket(topic: string, message: string, packetId: number): Buffer {
  const head = Buffer.alloc(2);
  head.writeUInt16BE(packetId);
  return mqttPacket(0x32, Buffer.concat([utf8Field(topic), head, Buffer.from(message, 'utf8')]));
}

/** One NCP command, as the app builds it. Exported for the tests. */
export function ncpCommand(command: 'getAllPorts' | 'getPort' | 'setPort', portName?: string, properties?: Record<string, unknown>): { cid: string; message: string } {
  const cid = randomBytes(4).toString('hex');
  const payload: Record<string, unknown> = {
    cid,
    time: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    type: 'command',
    cn: command,
    ct: 'mobile',
    ...(portName ? { data: { portName, ...(properties ? { properties } : {}) } } : {}),
  };
  return { cid, message: JSON.stringify(payload) };
}

/** A masked client WebSocket frame (binary). The server side is never masked. */
export function wsFrame(payload: Buffer, opcode = 0x2): Buffer {
  const mask = randomBytes(4);
  const head =
    payload.length < 126
      ? Buffer.from([0x80 | opcode, 0x80 | payload.length])
      : payload.length < 65_536
        ? Buffer.concat([Buffer.from([0x80 | opcode, 0x80 | 126]), Buffer.from([(payload.length >> 8) & 0xff, payload.length & 0xff])])
        : (() => {
            const long = Buffer.alloc(10);
            long[0] = 0x80 | opcode;
            long[1] = 0x80 | 127;
            long.writeBigUInt64BE(BigInt(payload.length), 2);
            return long;
          })();
  const masked = Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]!));
  return Buffer.concat([head, mask, masked]);
}

/** Splits a stream into whole WebSocket frames, keeping the partial tail. */
export function wsFrames(buffer: Buffer): { frames: Array<{ opcode: number; payload: Buffer }>; rest: Buffer } {
  const frames: Array<{ opcode: number; payload: Buffer }> = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset]! & 0x0f;
    const masked = (buffer[offset + 1]! & 0x80) !== 0;
    let length = buffer[offset + 1]! & 0x7f;
    let cursor = offset + 2;
    if (length === 126) {
      if (cursor + 2 > buffer.length) break;
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      if (cursor + 8 > buffer.length) break;
      length = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }
    const mask = masked ? buffer.subarray(cursor, cursor + 4) : undefined;
    if (masked) cursor += 4;
    if (cursor + length > buffer.length) break;
    const raw = buffer.subarray(cursor, cursor + length);
    frames.push({ opcode, payload: mask ? Buffer.from(raw.map((byte, index) => byte ^ mask[index % 4]!)) : Buffer.from(raw) });
    offset = cursor + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

const publishParts = (payload: Buffer): { topic: string; text: string } | undefined => {
  if (payload.length < 2) return undefined;
  const topicLength = payload.readUInt16BE(0);
  return { topic: payload.subarray(2, 2 + topicLength).toString('utf8'), text: payload.subarray(2 + topicLength).toString('utf8') };
};

/**
 * One short-lived MQTT-over-WSS session: upgrade with the custom-authorizer
 * headers, subscribe, read the shadow and the Status port, do what was
 * asked (power, or mode after powering on), read it back, disconnect. No
 * standing connection to leak, nothing polls.
 */
async function mqttSession(session: PhilipsMqttSession): Promise<Omit<PhilipsDeviceState, 'device'>> {
  const thing = session.thingName;
  const topics = {
    shadowGet: `$aws/things/${thing}/shadow/get`,
    shadowGetAccepted: `$aws/things/${thing}/shadow/get/accepted`,
    shadowUpdate: `$aws/things/${thing}/shadow/update`,
    shadowUpdateAccepted: `$aws/things/${thing}/shadow/update/accepted`,
    fromNcp: `da_ctrl/${thing}/from_ncp`,
    toNcp: `da_ctrl/${thing}/to_ncp`,
  };
  const socket = await new Promise<ReturnType<typeof tlsConnect>>((resolve, reject) => {
    const one = tlsConnect({ host: PHILIPS_MQTT_HOST, port: 443, servername: PHILIPS_MQTT_HOST, timeout: HTTP_TIMEOUT_MS }, () => resolve(one));
    one.once('error', reject);
  }).catch((error: unknown) => {
    throw capError(502, 'device_state_unknown', `No llego al servidor MQTT de Philips (${redact(error instanceof Error ? error.message : 'sin respuesta')}). No doy nada por hecho.`, {
      adapter: 'philips',
    });
  });

  return new Promise((resolve, reject) => {
    const properties: Record<string, unknown> = {};
    let power: boolean | undefined;
    let upgraded = false;
    let stage: 'connack' | 'suback' | 'working' = 'connack';
    let buffer = Buffer.alloc(0);
    let mqttBuffer = Buffer.alloc(0);
    let packetId = 1;
    let acted = false;
    let settled = false;
    let readPorts: string[] = [];
    let portIndex = 0;
    let lastPortAt = 0;

    const state = (): Omit<PhilipsDeviceState, 'device'> => ({
      ...(power === undefined ? {} : { power }),
      ...(philipsModeOf(properties.D0310C) ? { mode: philipsModeOf(properties.D0310C) } : {}),
      ...(Number.isFinite(Number(properties.D0310D)) && properties.D0310D !== undefined ? { fanSpeed: Number(properties.D0310D) } : {}),
      ...(properties.D0520D !== undefined ? { filterCleanHours: Number(properties.D0520D) } : {}),
      ...(properties.D0540E !== undefined ? { filterHepaHours: Number(properties.D0540E) } : {}),
      properties,
    });
    const wanted = (): boolean => {
      if (!session.want) return power !== undefined && properties.D0310C !== undefined;
      if ('power' in session.want) return power === session.want.power;
      return power === true && philipsModeOf(properties.D0310C) === session.want.mode;
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearInterval(pump);
      try {
        if (upgraded) socket.write(wsFrame(mqttPacket(0xe0, Buffer.alloc(0))));
        socket.end();
      } catch {
        socket.destroy();
      }
      if (error) reject(error);
      else resolve(state());
    };
    const deadline = setTimeout(() => {
      // A read that got the power but not the mode is still an honest read;
      // a write that never read back is not done, and says so.
      if (!session.want && power !== undefined) return finish();
      finish(capError(502, 'device_state_unknown', 'El purificador no ha contestado a tiempo: su estado consta desconocido, no lo des por hecho.', { adapter: 'philips' }));
    }, session.timeoutMs);
    const send = (packet: Buffer) => socket.write(wsFrame(packet));
    const publish = (topic: string, message: string) => send(philipsPublishPacket(topic, message, packetId++));
    const askPort = () => {
      const port = readPorts[portIndex];
      if (!port) return;
      lastPortAt = Date.now();
      publish(topics.toNcp, ncpCommand('getPort', port).message);
    };
    const act = () => {
      if (acted || !session.want) return;
      if ('power' in session.want) {
        if (power === session.want.power) return finish();
        acted = true;
        publish(topics.shadowUpdate, JSON.stringify({ state: { desired: { powerOn: session.want.power } } }));
        return;
      }
      // The device ignores a mode write while off: power first, then the mode.
      if (power === false) {
        publish(topics.shadowUpdate, JSON.stringify({ state: { desired: { powerOn: true } } }));
        return;
      }
      if (power === true && philipsModeOf(properties.D0310C) === session.want.mode) return finish();
      if (power === true) {
        acted = true;
        publish(topics.toNcp, ncpCommand('setPort', 'Control', { D0310C: PHILIPS_MODES[session.want.mode] }).message);
      }
    };
    // getPort is effectively single-threaded on this NCP and a reply can be
    // lost (QoS 0): pace the reads and move on after a few seconds.
    const pump = setInterval(() => {
      if (stage !== 'working' || settled) return;
      if (wanted()) return finish();
      if (readPorts.length && portIndex < readPorts.length && Date.now() - lastPortAt > 4_000) {
        portIndex += 1;
        askPort();
      }
      if (session.want && acted && Date.now() - lastPortAt > 4_000) {
        // Read it back again rather than trusting the write.
        readPorts = ['Status'];
        portIndex = 0;
        askPort();
        publish(topics.shadowGet, '{}');
      }
    }, 500);

    socket.on('error', (error) => finish(capError(502, 'device_state_unknown', `La conexión con Philips se ha cortado (${redact(error.message)}). Estado desconocido.`, { adapter: 'philips' })));
    socket.on('close', () => finish(capError(502, 'device_state_unknown', 'Philips ha cerrado la conexión sin contestar: estado desconocido.', { adapter: 'philips' })));
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const end = buffer.indexOf('\r\n\r\n');
        if (end < 0) return;
        const head = buffer.subarray(0, end).toString('utf8');
        if (!/^HTTP\/1\.1 101/.test(head))
          return finish(capError(502, 'adapter_unavailable', `Philips rechaza la conexión con el purificador (${head.split('\r\n')[0] ?? 'sin respuesta'}): puede que la conexión haya caducado. Reconecta Philips en Ajustes. No he tocado nada.`, { adapter: 'philips' }));
        upgraded = true;
        buffer = buffer.subarray(end + 4);
        send(philipsConnectPacket(`${session.userId}_${randomUUID()}`));
        if (!buffer.length) return;
      }
      const { frames, rest } = wsFrames(buffer);
      buffer = Buffer.from(rest);
      for (const frame of frames) {
        if (frame.opcode === 0x9) {
          socket.write(wsFrame(frame.payload, 0xa));
          continue;
        }
        if (frame.opcode === 0x8) return finish(capError(502, 'device_state_unknown', 'Philips ha cerrado la conexión sin contestar: estado desconocido.', { adapter: 'philips' }));
        if (frame.opcode !== 0x2 && frame.opcode !== 0x1 && frame.opcode !== 0x0) continue;
        mqttBuffer = Buffer.concat([mqttBuffer, frame.payload]);
        const split = mqttPackets(mqttBuffer);
        mqttBuffer = Buffer.from(split.rest);
        for (const packet of split.packets) {
          if (stage === 'connack' && packet.type === 2) {
            if (packet.payload[1] !== 0)
              return finish(capError(502, 'adapter_unavailable', `El servidor MQTT de Philips rechaza la conexión (código ${packet.payload[1]}): reconecta Philips en Ajustes. No he tocado nada.`, { adapter: 'philips' }));
            stage = 'suback';
            send(mqttSubscribePacket(1, [topics.shadowGetAccepted, topics.shadowUpdateAccepted, topics.fromNcp]));
          } else if (stage === 'suback' && packet.type === 9) {
            stage = 'working';
            publish(topics.shadowGet, '{}');
            publish(topics.toNcp, ncpCommand('getAllPorts').message);
          } else if (stage === 'working' && packet.type === 3) {
            const parts = publishParts(packet.payload);
            if (!parts) continue;
            let body: Record<string, any>;
            try {
              body = JSON.parse(parts.text) as Record<string, any>;
            } catch {
              continue;
            }
            if (parts.topic === topics.shadowGetAccepted || parts.topic === topics.shadowUpdateAccepted) {
              const reported = body.state?.reported ?? {};
              if ('powerOn' in reported) power = Boolean(reported.powerOn);
              for (const [key, value] of Object.entries(reported)) if (key !== 'powerOn') properties[key] = value;
            } else if (parts.topic === topics.fromNcp) {
              if (body.cn === 'getAllPorts' && Array.isArray(body.data)) {
                readPorts = body.data.filter((one: any) => one?.direction === 'read' && one?.portName).map((one: any) => String(one.portName));
                if (!readPorts.includes('Status')) readPorts.unshift('Status');
                portIndex = 0;
                askPort();
                continue;
              }
              const props = body.data?.properties;
              if (props && typeof props === 'object') Object.assign(properties, props);
              if (body.cn === 'getPort' && portIndex < readPorts.length) {
                portIndex += 1;
                askPort();
              }
              if (body.cn === 'setPort' && body.status !== undefined && body.status !== 0 && session.want && 'mode' in session.want) {
                // Busy or refused: read back and try once more via the pump.
                acted = false;
                lastPortAt = 0;
              }
            }
            if (wanted()) return finish();
            act();
          }
        }
      }
    });

    // The custom authorizer headers ride the upgrade; no Origin, as the app sends none.
    socket.write(
      [
        'GET /mqtt HTTP/1.1',
        `Host: ${PHILIPS_MQTT_HOST}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}`,
        'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Protocol: mqtt',
        'x-amz-customauthorizer-name: CustomAuthorizer',
        `x-amz-customauthorizer-signature: ${session.signature}`,
        `token-header: Bearer ${session.accessToken}`,
        'tenant: da',
        'content-type: application/json',
        '',
        '',
      ].join('\r\n'),
    );
  });
}

