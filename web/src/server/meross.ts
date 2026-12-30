/**
 * Meross cloud, direct: the unofficial protocol the Meross app itself speaks.
 * There is no public Meross API, so this is reverse-engineered from public
 * write-ups (openHAB binding docs, MerossIot protocol notes) and implemented
 * from that specification, not copied from any of them. Meross can change or
 * rate-limit it at any time: too many logins left open is error 1301 and can
 * suspend the account for hours. So a login is always paired with its logout,
 * and what it gives (the key of the account and the list of devices) is kept
 * sealed in his documents: a new server instance does not log in again.
 * Nothing polls.
 *
 * A normal user connects Meross from Helen herself (Ajustes → Conexiones →
 * Meross): email and password go over HTTPS to his own Helen, which signs in
 * once to check them and keeps them sealed (AES-256-GCM, purpose `meross`) in
 * her hidden `meross` document — the same way Google's refresh token is kept.
 * An account with a second step asks for its code there, once: it is used and
 * never stored.
 * Meross offers OAuth account linking only to big platforms (Google, Alexa,
 * SmartThings); there is no public developer registration, so this in-app
 * connect form is the equivalent flow. The server environment
 * (HELEN_MEROSS_EMAIL / HELEN_MEROSS_PASSWORD, optional
 * HELEN_MEROSS_API_BASE) stays as a fallback for whoever installs Helen.
 * Without either, the adapter says so and touches nothing. The password never
 * leaves this file except as its MD5 inside the signed signIn params, which
 * is what the protocol demands; it is never logged or sent back to a client.
 *
 * Shape of the protocol:
 * - HTTP: POST {apiBase}/v1/Auth/signIn, then /v1/Device/devList with the
 *   token (and /v1/Hub/getSubDevices for what hangs from a hub), then
 *   /v1/Profile/logout. Bodies are {params, sign, timestamp, nonce}
 *   where params is base64 JSON and sign is MD5 of the app constant below,
 *   the timestamp, the nonce and the params, in that order.
 * - Control: MQTT over TLS to the broker signIn/devList name (port 443),
 *   username the account userId, password MD5(userId + account key). A
 *   command is published to /appliance/<uuid>/subscribe and the device
 *   answers on /app/<userId>-<appId>/subscribe (the header `from`), signed
 *   with MD5(messageId + key + timestamp), and its answer carries the same
 *   messageId. What is said to each kind of device is in `merossDevices.ts`.
 */
import { createHash, randomBytes } from 'node:crypto';
import { connect as tlsConnect } from 'node:tls';
import { agree, reached, type HomeOrder } from '../lib/casa.ts';
import { capError } from './capabilities.ts';
import { seal, unseal } from './crypto.ts';
import { redact } from './env.ts';
import { askRule, dropRule, expandMerossDevices, hasRule, howItIs, keepsRules, merossIs, offRule, orders, questions, type MerossAnswer, type MerossAsk, type MerossChannel, type MerossRawDevice, type MerossReading } from './merossDevices.ts';
import type { Docs } from './tool.ts';

/** The Meross app's own signing constant, published in every protocol write-up. Not a credential of Eneko's. */
const APP_SIGNING_CONSTANT = '23x17ahWarFH6w29';
export const MEROSS_DEFAULT_API_BASE = 'https://iotx-eu.meross.com';
/** A list younger than this is not asked again, not even for a device that is not in it: every login counts. */
const LIST_MS = 10 * 60_000;
/** After too many logins Meross blocks the account for hours, and insisting makes it longer. */
const BLOCKED_MS = 60 * 60_000;
const HTTP_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 4_000;
/** Everything that is said to one device. By voice there are about eight seconds for the whole answer. */
const TALK_TIMEOUT_MS = 7_500;
/** How long it is waited for what is asked but not needed, once what is needed has come. */
const EXTRA_MS = 700;

const md5 = (text: string): string => createHash('md5').update(text).digest('hex');

export interface MerossReady {
  ready: boolean;
  reason?: string;
  email?: string;
  apiBase?: string;
  /** Where the credentials come from: his connected account, or the installer's environment. */
  from?: 'cuenta' | 'servidor';
}

interface MerossAccount {
  email: string;
  password: string;
  apiBase: string;
}

/** What the hidden document holds: the account and its session sealed, plus what may be shown. Never the password in clear. */
export interface MerossDoc {
  sealed?: string;
  /** What the last login gave, so that the next server instance needs none. */
  session?: string;
  email?: string;
  connectedAt?: string;
  devices?: string[];
  /** Meross has closed its door until then. */
  blockedUntil?: string;
}
export const NO_MEROSS: MerossDoc = {};
const YEARS = 10 * 365 * 86_400;

const validBase = (apiBase: string): boolean => {
  try {
    const url = new URL(apiBase);
    return url.protocol === 'https:' && (url.hostname === 'meross.com' || url.hostname.endsWith('.meross.com'));
  } catch {
    return false;
  }
};

/** His connected account, opened. Null when he has not connected Meross (or the server secret changed). */
function connectedAccount(docs?: Docs): MerossAccount | null {
  if (!docs) return null;
  const account = unseal<MerossAccount>('meross', docs.read('meross', NO_MEROSS).sealed);
  return account?.email && account.password && validBase(account.apiBase) ? account : null;
}

/** How the connection is, for Ajustes and the card. No password, ever. */
export function merossAccountState(docs: Docs): { connected: boolean; email?: string; connectedAt?: string; devices: string[]; fromServer: boolean } {
  const doc = docs.read('meross', NO_MEROSS);
  const account = connectedAccount(docs);
  return {
    connected: Boolean(account),
    ...(account ? { email: account.email } : {}),
    ...(doc.connectedAt ? { connectedAt: doc.connectedAt } : {}),
    devices: doc.devices ?? [],
    fromServer: !account && merossReady().ready,
  };
}

/** Configured or honestly not. Never logs in just to answer this. His connected account first, the environment as fallback. */
export function merossReady(docs?: Docs): MerossReady {
  const account = connectedAccount(docs);
  if (account) return { ready: true, email: account.email, apiBase: account.apiBase, from: 'cuenta' };
  const email = process.env.HELEN_MEROSS_EMAIL?.trim();
  const password = process.env.HELEN_MEROSS_PASSWORD;
  const apiBase = (process.env.HELEN_MEROSS_API_BASE?.trim() || MEROSS_DEFAULT_API_BASE).replace(/\/+$/, '');
  if (!email && !password)
    return { ready: false, reason: 'Meross no está conectado: conéctalo en Ajustes, en Conexiones, con el correo y la contraseña de tu cuenta Meross. Sin eso no toco ningún aparato Meross.' };
  if (!email) return { ready: false, reason: 'Falta HELEN_MEROSS_EMAIL en el entorno del servidor.' };
  if (!password) return { ready: false, reason: 'Falta HELEN_MEROSS_PASSWORD en el entorno del servidor. No la guardes en el repo ni la pegues en el chat.' };
  if (!validBase(apiBase))
    return { ready: false, reason: 'HELEN_MEROSS_API_BASE tiene que ser una dirección https de Meross, como https://iotx-eu.meross.com: no mando tu contraseña a otro sitio.' };
  return { ready: true, email, apiBase, from: 'servidor' };
}

/** The credentials to sign in with, from wherever they live. Internal: the password goes nowhere else. */
function merossCredentials(docs?: Docs): MerossAccount {
  const account = connectedAccount(docs);
  if (account) return account;
  const ready = merossReady();
  if (!ready.ready) throw capError(501, 'adapter_unavailable', ready.reason!, { adapter: 'meross' });
  return { email: ready.email!, password: process.env.HELEN_MEROSS_PASSWORD!, apiBase: ready.apiBase! };
}

// ------------------------------------------------------------------ transport

export interface MerossSocket {
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  write(chunk: Buffer): unknown;
  end(): unknown;
  destroy(): unknown;
}

/** The transport, so tests answer with a fake Meross cloud and no real account is touched. */
export const merossTransport = {
  /** A device that is on and online answers in well under a second: after this many milliseconds it is not there. */
  patience: 3_500,
  fetch: (url: string, init: RequestInit): Promise<Response> => fetch(url, init),
  connect: (host: string, port: number): Promise<MerossSocket> =>
    new Promise((resolve, reject) => {
      const socket = tlsConnect({ host, port, servername: host }, () => {
        socket.setTimeout(0);
        socket.off('error', reject);
        resolve(socket as unknown as MerossSocket);
      });
      // Its own `timeout` only tells: it is this that lets go.
      socket.setTimeout(CONNECT_TIMEOUT_MS, () => socket.destroy(new Error('no contesta')));
      socket.once('error', reject);
    }),
};

// ------------------------------------------------------------------ HTTP API

interface MerossCreds {
  key: string;
  userId: string;
  mqttDomain?: string;
}

interface MerossReply {
  apiStatus?: number;
  info?: string;
  data?: Record<string, unknown> | unknown[];
}

const signedBody = (params: Record<string, unknown>): string => {
  const encoded = Buffer.from(JSON.stringify(params)).toString('base64');
  const nonce = randomBytes(8).toString('hex').toUpperCase();
  const timestamp = Date.now();
  return JSON.stringify({ params: encoded, sign: md5(`${APP_SIGNING_CONSTANT}${timestamp}${nonce}${encoded}`), timestamp, nonce });
};

async function merossPost(apiBase: string, path: string, params: Record<string, unknown>, token?: string): Promise<MerossReply> {
  let response: Response;
  try {
    response = await merossTransport.fetch(`${apiBase}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Basic ${token}` } : {}) },
      body: signedBody(params),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
  } catch (error) {
    throw capError(502, 'device_state_unknown', `No llego a la nube de Meross (${redact(error instanceof Error ? error.message : 'sin respuesta')}). No he tocado nada.`, { adapter: 'meross' });
  }
  const reply = (await response.json().catch(() => null)) as MerossReply | null;
  if (!reply || typeof reply.apiStatus !== 'number')
    throw capError(502, 'device_state_unknown', `Meross ha contestado algo que no entiendo (HTTP ${response.status}). No he tocado nada.`, { adapter: 'meross' });
  return reply;
}

const NOT_YOURS = 'El correo o la contraseña no son los de tu cuenta Meross, los de su app.';
/** What Meross says with a number, said with words. */
const REFUSALS: Record<number, string> = {
  1001: NOT_YOURS,
  1002: 'Meross no tiene ninguna cuenta con ese correo.',
  1003: 'Meross dice que esa cuenta está desactivada o borrada.',
  1004: NOT_YOURS,
  1005: 'Meross no tiene ninguna cuenta con ese correo.',
  1006: NOT_YOURS,
  1008: 'Meross no tiene ninguna cuenta con ese correo.',
  1032: 'Ese código no vale o ya ha caducado. Escribe el que sale ahora.',
  1033: 'Tu cuenta Meross pide un código de dos pasos: conéctala otra vez en Ajustes, en Conexiones, y escríbelo.',
};
const NEEDS_CODE = 1033;
/** Too many logins open, too often or locked. It passes by itself, and only by itself. */
const TOO_MANY = new Set([1028, 1035, 1042, 1301]);
const tooMany = (apiStatus?: number) =>
  capError(429, 'adapter_unavailable', `Meross ha cortado los inicios de sesión${apiStatus ? ` (código ${apiStatus})` : ''}: puede durar unas horas y no insisto, porque insistir lo alarga. Lo vuelvo a intentar más tarde.`, { adapter: 'meross', ...(apiStatus ? { apiStatus } : {}) });

const merossRefused = (what: string, reply: MerossReply) => {
  const { apiStatus = 0 } = reply;
  if (TOO_MANY.has(apiStatus)) return tooMany(apiStatus);
  const known = REFUSALS[apiStatus];
  if (known) return capError(400, 'adapter_unavailable', known, { adapter: 'meross', apiStatus });
  const detail = reply.info ? `: ${redact(String(reply.info)).slice(0, 120)}` : '';
  return capError(502, 'adapter_unavailable', `Meross rechaza ${what} (código ${apiStatus}${detail}). No he tocado ningún aparato.`, { adapter: 'meross', apiStatus });
};

/** What a login gives. The token it came with is let go at once. */
interface MerossSession {
  /** Of which account and which password: with another one, it is another session. */
  of: string;
  creds: MerossCreds;
  devices: MerossChannel[];
  at: number;
}

const markOf = ({ email, password, apiBase }: MerossAccount): string => createHash('sha256').update(JSON.stringify([email, password, apiBase])).digest('base64url');

let cache: MerossSession | undefined;
let inflight: { of: string; login: Promise<MerossSession> } | undefined;

export function resetMerossCache(): void {
  cache = undefined;
  inflight = undefined;
}

/** In, the list, and out. Nothing here is tried twice. */
async function logIn(account: MerossAccount, code?: string): Promise<MerossSession> {
  const { email, password, apiBase } = account;
  const signIn = (base: string) => merossPost(base, '/v1/Auth/signIn', { email, password: md5(password), encryption: 1, accountCountryCode: '--', agree: 1, ...(code ? { mfaCode: code } : {}) });
  let base = apiBase;
  let reply = await signIn(base);
  // Wrong region answers with the right domain in data.domain; follow it once, and only inside meross.com.
  const suggested = !Array.isArray(reply.data) ? String(reply.data?.domain ?? '').replace(/\/$/, '') : '';
  if (reply.apiStatus !== 0 && validBase(suggested) && suggested !== base) {
    base = suggested;
    reply = await signIn(base);
  }
  if (reply.apiStatus !== 0 || Array.isArray(reply.data) || !reply.data?.token || !reply.data?.key || reply.data?.userid == null) throw merossRefused('el inicio de sesión', reply);
  const data = reply.data;
  const token = String(data.token);
  try {
    const listed = await merossPost(base, '/v1/Device/devList', {}, token);
    if (listed.apiStatus !== 0 || !Array.isArray(listed.data)) throw merossRefused('la lista de aparatos', listed);
    const raw = listed.data as MerossRawDevice[];
    await Promise.all(
      raw
        .filter(({ deviceType }) => /^msh/i.test(deviceType ?? ''))
        .map(async (hub) => {
          // Without what hangs from it, the rest of his house is worth the same.
          const hanging = await merossPost(base, '/v1/Hub/getSubDevices', { uuid: hub.uuid }, token).catch(() => undefined);
          hub.subs = Array.isArray(hanging?.data) ? (hanging.data as MerossRawDevice['subs']) : [];
        }),
    );
    return {
      of: markOf(account),
      creds: { key: String(data.key), userId: String(data.userid), ...(data.mqttDomain ? { mqttDomain: String(data.mqttDomain) } : {}) },
      devices: expandMerossDevices(raw),
      at: Date.now(),
    };
  } finally {
    // Releasing the token is what keeps the account away from error 1301. Best effort: a failed logout must not hide the result.
    await merossPost(base, '/v1/Profile/logout', {}, token).catch(() => undefined);
  }
}

/** The session of his account: the one kept while it serves, or a new one. `fresh` asks for the list again if it is not of just now. */
async function merossSession(docs?: Docs, fresh = false): Promise<MerossSession> {
  const account = merossCredentials(docs);
  const of = markOf(account);
  const doc = docs?.read('meross', NO_MEROSS);
  const kept = [cache, unseal<MerossSession>('meross-session', doc?.session)].filter((one) => one?.of === of).sort((a, b) => b!.at - a!.at)[0];
  if (kept && (!fresh || Date.now() - kept.at < LIST_MS)) return (cache = kept);
  if (doc?.blockedUntil && Date.parse(doc.blockedUntil) > Date.now()) {
    if (kept) return kept;
    throw tooMany();
  }
  if (inflight?.of !== of) {
    const login = logIn(account)
      .then(async (session) => {
        cache = session;
        await keep(docs, session);
        return session;
      })
      .finally(() => {
        inflight = undefined;
      });
    inflight = { of, login };
  }
  try {
    return await inflight!.login;
  } catch (error) {
    if ((error as { status?: number }).status === 429) await docs?.update('meross', NO_MEROSS, (now) => ({ ...now, blockedUntil: new Date(Date.now() + BLOCKED_MS).toISOString() }), true).catch(() => undefined);
    // What is kept still opens the door: an old list is better than none.
    if (kept) return kept;
    throw error;
  }
}

const sealed = (session: MerossSession): Pick<MerossDoc, 'session' | 'devices'> => ({ session: seal('meross-session', session, YEARS), devices: session.devices.map(({ name }) => name) });
/** Not being able to write it down only costs another login. */
const keep = async (docs: Docs | undefined, session: MerossSession): Promise<void> => {
  await docs?.update('meross', NO_MEROSS, ({ blockedUntil: _, ...doc }) => ({ ...doc, ...sealed(session) }), true).catch(() => undefined);
};

/** Everything in his account, by its names. No device is asked anything. */
export const merossDevices = async (docs?: Docs, fresh = false): Promise<MerossChannel[]> => (await merossSession(docs, fresh)).devices;

/** The one with that id, asking Meross again if it was not in the list that is kept. */
export async function merossChannel(entityId: string, docs?: Docs): Promise<{ session: MerossSession; one: MerossChannel }> {
  for (const fresh of [false, true]) {
    const session = await merossSession(docs, fresh);
    const one = session.devices.find((device) => device.entityId === entityId);
    if (one) return { session, one };
  }
  throw capError(404, 'device_unknown', `Ese aparato Meross no consta en tu cuenta (${entityId}). Lista primero los que hay y usa el id que salga.`, { adapter: 'meross' });
}

// ------------------------------------------------------------------ MQTT

const remainingLength = (length: number): Buffer => {
  const bytes: number[] = [];
  let rest = length;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    bytes.push(byte);
  } while (rest > 0);
  return Buffer.from(bytes);
};

const utf8Field = (text: string): Buffer => {
  const body = Buffer.from(text, 'utf8');
  const head = Buffer.alloc(2);
  head.writeUInt16BE(body.length);
  return Buffer.concat([head, body]);
};

/** One MQTT 3.1.1 packet. Exported for the tests, which play the broker. */
export function mqttPacket(type: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([type]), remainingLength(payload.length), payload]);
}

export const mqttConnectPacket = (clientId: string, username: string, password: string): Buffer =>
  mqttPacket(
    0x10,
    Buffer.concat([utf8Field('MQTT'), Buffer.from([4, 0xc2, 0, 60]), utf8Field(clientId), utf8Field(username), utf8Field(password)]),
  );

export const mqttSubscribePacket = (packetId: number, topics: string[]): Buffer => {
  const head = Buffer.alloc(2);
  head.writeUInt16BE(packetId);
  return mqttPacket(0x82, Buffer.concat([head, ...topics.flatMap((topic) => [utf8Field(topic), Buffer.from([0])])]));
};

export const mqttPublishPacket = (topic: string, message: string): Buffer => mqttPacket(0x30, Buffer.concat([utf8Field(topic), Buffer.from(message, 'utf8')]));

/** Splits a stream chunk into whole packets, keeping the partial tail. */
export function mqttPackets(buffer: Buffer): { packets: Array<{ type: number; payload: Buffer }>; rest: Buffer } {
  const packets: Array<{ type: number; payload: Buffer }> = [];
  let offset = 0;
  while (offset < buffer.length) {
    let length = 0;
    let multiplier = 1;
    let cursor = offset + 1;
    let byte = 0;
    do {
      if (cursor >= buffer.length) return { packets, rest: buffer.subarray(offset) };
      byte = buffer[cursor++]!;
      length += (byte & 0x7f) * multiplier;
      multiplier *= 128;
    } while (byte & 0x80);
    if (cursor + length > buffer.length) return { packets, rest: buffer.subarray(offset) };
    packets.push({ type: buffer[offset]! >> 4, payload: buffer.subarray(cursor, cursor + length) });
    offset = cursor + length;
  }
  return { packets, rest: Buffer.alloc(0) };
}

interface MerossMessage {
  header?: { messageId?: string; method?: string };
  payload?: Record<string, any>;
}
function messageIn(payload: Buffer): MerossMessage {
  try {
    return JSON.parse(payload.subarray(2 + payload.readUInt16BE(0)).toString('utf8')) as MerossMessage;
  } catch {
    return {};
  }
}

const lost = (message: string) => capError(502, 'device_state_unknown', message, { adapter: 'meross' });
const wait = (ms: number) => new Promise<undefined>((done) => setTimeout(done, ms));

/** Only meross.com, with the port it may come with. */
function brokerOf(domain: string | undefined): { host: string; port: number } {
  const [, host, port] = /^((?:[a-z0-9-]+\.)+meross\.com)(?::(\d{2,5}))?$/i.exec(domain ?? '') ?? [];
  if (!host) throw capError(502, 'adapter_unavailable', 'Meross no me ha dicho a qué servidor hablar para ese aparato. No he tocado nada.', { adapter: 'meross' });
  return { host, port: Number(port ?? 443) };
}

type Asked = MerossAsk & { uuid: string };
/** Sends all of them at once and answers what each device has said. `patience`: how long it waits for the ones that are not needed. */
type Ask = (asked: Asked[], patience?: number) => Promise<MerossAnswer[]>;

/** Meross has changed the key of his account: what is kept opens nothing any more. */
class KeyChanged extends Error {}

/** One conversation with his devices: in, what has to be said, and out. No standing connection to leak. */
async function withBroker<T>({ creds }: MerossSession, domain: string | undefined, talk: (ask: Ask) => Promise<T>): Promise<T> {
  const { host, port } = brokerOf(domain ?? creds.mqttDomain);
  const appId = randomBytes(16).toString('hex');
  const from = `/app/${creds.userId}-${appId}/subscribe`;
  const socket = await merossTransport.connect(host, port).catch((error: unknown) => {
    throw lost(`No llego a los servidores de Meross (${redact(error instanceof Error ? error.message : 'sin respuesta')}). No doy nada por hecho.`);
  });
  const waiting = new Map<string, (message: MerossMessage) => void>();
  let buffer: Buffer = Buffer.alloc(0);
  let listening!: () => void;
  let stop!: (why: Error) => void;
  const ready = new Promise<void>((resolve) => (listening = resolve));
  const stopped = new Promise<never>((_, reject) => (stop = reject));
  stopped.catch(() => undefined);
  const deadline = setTimeout(() => stop(lost('El aparato no ha contestado a tiempo: no sé cómo está y no lo doy por hecho.')), TALK_TIMEOUT_MS);
  socket.on('error', (error) => stop(lost(`La conexión con Meross se ha cortado (${redact(error.message)}). No sé cómo ha quedado.`)));
  socket.on('close', () => stop(lost('Meross ha cerrado la conexión sin contestar: no sé cómo ha quedado.')));
  socket.on('data', (chunk) => {
    const { packets, rest } = mqttPackets(Buffer.concat([buffer, chunk]));
    buffer = Buffer.from(rest);
    for (const { type, payload } of packets) {
      if (type === 2 && payload[1] !== 0) stop(new KeyChanged());
      else if (type === 2) socket.write(mqttSubscribePacket(1, [from, `/app/${creds.userId}/subscribe`]));
      else if (type === 9) listening();
      else if (type === 3) {
        const message = messageIn(payload);
        waiting.get(message.header?.messageId ?? '')?.(message);
      }
    }
  });

  const ask: Ask = async (asked, patience = EXTRA_MS) => {
    const sent = asked.map(({ uuid, method, namespace, payload, optional }) => {
      const messageId = randomBytes(16).toString('hex');
      const timestamp = Math.floor(Date.now() / 1000);
      const header = { from, messageId, method, namespace, payloadVersion: 1, sign: md5(`${messageId}${creds.key}${timestamp}`), timestamp };
      const answer = new Promise<MerossAnswer>((resolve, reject) => {
        // Only its own answer counts: what another device tells meanwhile is not about this.
        waiting.set(messageId, (message) => {
          waiting.delete(messageId);
          if (message.header?.method !== 'ERROR') resolve(message.payload ?? {});
          else if (optional) resolve(undefined);
          else reject(lost(`El aparato ha contestado que eso no lo puede hacer (código ${Number(message.payload?.error?.code) || 'desconocido'}).`));
        });
      });
      socket.write(mqttPublishPacket(`/appliance/${uuid}/subscribe`, JSON.stringify({ header, payload })));
      return { answer, optional };
    });
    // That one of them is refused is told below, by whoever waits for it.
    const needed = Promise.allSettled(sent.filter(({ optional }) => !optional).map(({ answer }) => answer));
    return Promise.all(sent.map(({ answer, optional }) => (optional ? Promise.race([answer, needed.then(() => wait(patience))]) : answer)));
  };

  try {
    socket.write(mqttConnectPacket(`app:${appId}`, creds.userId, md5(`${creds.userId}${creds.key}`)));
    return await Promise.race([ready.then(() => talk(ask)), stopped]);
  } finally {
    clearTimeout(deadline);
    try {
      socket.write(mqttPacket(0xe0, Buffer.alloc(0)));
      socket.end();
    } catch {
      socket.destroy();
    }
  }
}

/** `withBroker`, and in again with a new key, once, when Meross no longer takes the one that was kept. */
async function converse<T>(docs: Docs | undefined, session: MerossSession, domain: string | undefined, talk: (ask: Ask) => Promise<T>): Promise<T> {
  try {
    return await withBroker(session, domain, talk);
  } catch (error) {
    if (!(error instanceof KeyChanged)) throw error;
  }
  cache = undefined;
  await docs?.update('meross', NO_MEROSS, ({ session: _, ...doc }) => doc, true).catch(() => undefined);
  return withBroker(await merossSession(docs), domain, talk).catch((error: unknown) => {
    if (!(error instanceof KeyChanged)) throw error;
    cache = undefined;
    throw capError(502, 'adapter_unavailable', 'Meross rechaza la conexión con la clave de tu cuenta, también recién entrada. No he tocado nada.', { adapter: 'meross' });
  });
}

/** Asks several of them at once. Two outlets of the same strip are one question. */
async function look(ask: Ask, ones: MerossChannel[]): Promise<MerossAnswer[][]> {
  const asked = new Map<string, Asked>();
  const keys = ones.map((one) =>
    questions(one).map((question) => {
      const key = JSON.stringify([one.uuid, question.namespace, question.payload]);
      asked.set(key, { ...question, uuid: one.uuid, optional: true });
      return key;
    }),
  );
  const answers = await ask([...asked.values()], merossTransport.patience);
  const by = new Map([...asked.keys()].map((key, i) => [key, answers[i]]));
  return keys.map((mine) => mine.map((key) => by.get(key)));
}

export interface MerossDeviceState {
  device: MerossChannel;
  reading: MerossReading;
}

/** All of his, each one told by itself. The ones that do not answer are «unavailable»: unplugged or without wifi. */
export async function merossStates(docs?: Docs, fresh = false): Promise<MerossDeviceState[]> {
  const session = await merossSession(docs, fresh);
  const brokers = [...new Set(session.devices.map(({ domain }) => domain))];
  const all = await Promise.all(
    brokers.map(async (domain) => {
      const ones = session.devices.filter((one) => one.domain === domain);
      const answers = await converse(docs, session, domain, (ask) => look(ask, ones));
      return ones.map((device, i) => ({ device, reading: howItIs(device, answers[i]!) }));
    }),
  );
  return all.flat();
}

/** One of them, told by itself. */
export async function merossState(entityId: string, docs?: Docs): Promise<MerossDeviceState> {
  const { session, one } = await merossChannel(entityId, docs);
  const [answers] = await converse(docs, session, one.domain, (ask) => look(ask, [one]));
  return { device: one, reading: howItIs(one, answers!) };
}

/**
 * Tells one of them to do something and asks it again in the same conversation: what comes back is what it says then.
 * `itself`: it keeps when it goes off by its own means, checked by reading it back.
 */
export async function merossDo(order: HomeOrder, docs?: Docs): Promise<MerossDeviceState & { itself?: boolean }> {
  const { session, one } = await merossChannel(order.entityId, docs);
  const { minutes } = order;
  return converse(docs, session, one.domain, async (ask) => {
    const said = async (asked: MerossAsk[], patience?: number) => ask(asked.map((each) => ({ ...each, uuid: one.uuid })), patience);
    const [before] = await look(ask, [one]);
    const was = howItIs(one, before!).state;
    if (was === 'unavailable') throw lost(agree(one.name, `${one.name} no contesta: parece desenchufado o sin wifi. No le he podido decir nada.`));
    // Its countdown starts when it goes on. For what was already on, or without a time, the rule of another day would get in the way.
    const rule = keepsRules(one) && (order.action === 'turn_on' && minutes && was === 'off' ? offRule(one, minutes) : (order.action === 'turn_on' || order.action === 'turn_off') && dropRule(one));
    const told = await said([...(rule ? [rule] : []), ...orders(one, order, before!)]);
    let reading: MerossReading;
    let kept: MerossAnswer;
    // Some take a moment to tell their new state: they are asked twice before saying that it has not changed.
    for (let again = 0; ; again += 1) {
      const after = await said([...questions(one), ...(rule && rule.method === 'SET' ? [askRule(one)] : [])]);
      reading = howItIs(one, after);
      kept = after.at(-1);
      if (again || reached({ ...reading, kind: merossIs(one).kind }, order) === 'verified') break;
      await wait(EXTRA_MS);
    }
    // A door takes its time: it says that it is moving, and that is what there is to tell.
    if (told.at(-1)?.state?.execute === 1 && reading.state === was) reading = { ...reading, state: order.action === 'open' ? 'opening' : 'closing' };
    return { device: one, reading, ...(rule && rule.method === 'SET' && minutes ? { itself: hasRule(one, minutes, kept) } : {}) };
  });
}

/** It no longer goes off by itself: another hour has been given, and that one Helen keeps. */
export async function merossLetGo(entityId: string, docs?: Docs): Promise<void> {
  const { session, one } = await merossChannel(entityId, docs);
  if (keepsRules(one)) await converse(docs, session, one.domain, (ask) => ask([{ ...dropRule(one), uuid: one.uuid }]));
}

// ------------------------------------------------------------------ conectar

/**
 * «Conectar Meross», for a normal user: he writes his Meross email and
 * password in Helen (never in Vercel, never in chat), she signs in once to
 * check them and list his devices, and only then keeps them sealed in her
 * hidden document. A wrong password stores nothing. Returns device names.
 */
export async function connectMeross(docs: Docs, email: string, password: string, code?: string): Promise<{ email: string; devices: string[] } | { needsCode: true }> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || !password)
    throw capError(400, 'validation_failed', 'Escribe el correo de tu cuenta Meross y su contraseña, los de la app Meross.');
  const account: MerossAccount = { email: clean, password, apiBase: MEROSS_DEFAULT_API_BASE };
  let session: MerossSession;
  try {
    session = await logIn(account, code?.trim());
  } catch (error) {
    if ((error as { extra?: { apiStatus?: number } }).extra?.apiStatus === NEEDS_CODE) return { needsCode: true };
    throw error;
  }
  await docs.update('meross', NO_MEROSS, () => ({
    sealed: seal('meross', account, YEARS),
    email: clean,
    connectedAt: new Date().toISOString(),
    ...sealed(session),
  }));
  cache = session;
  return { email: clean, devices: session.devices.map(({ name }) => name) };
}

/** Forgets his Meross account. The environment fallback, if the installer set one, is theirs to remove. */
export async function disconnectMeross(docs: Docs): Promise<void> {
  await docs.update('meross', NO_MEROSS, () => ({}));
  resetMerossCache();
}
