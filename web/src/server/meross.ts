/**
 * Meross cloud, direct: the unofficial protocol the Meross app itself speaks.
 * There is no public Meross API, so this is reverse-engineered from public
 * write-ups (openHAB binding docs, MerossIot protocol notes) and implemented
 * from that specification, not copied from any of them. Meross can change or
 * rate-limit it at any time: too many logins without logout is error 1301 and
 * can suspend the account for hours, so a login here is always paired with a
 * logout and the device list is cached in memory. Nothing polls.
 *
 * A normal user connects Meross from Helen herself (Ajustes → Conexiones →
 * Meross): email and password go over HTTPS to his own Helen, which signs in
 * once to check them and keeps them sealed (AES-256-GCM, purpose `meross`) in
 * her hidden `meross` document — the same way Google's refresh token is kept.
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
 *   token, then /v1/Auth/logout. Bodies are {params, sign, timestamp, nonce}
 *   where params is base64 JSON and sign is MD5 of the app constant below,
 *   the timestamp, the nonce and the params, in that order.
 * - Control: MQTT over TLS to the broker signIn/devList name (port 443),
 *   username the account userId, password MD5(userId + account key). A
 *   command is published to /appliance/<uuid>/subscribe and the device
 *   answers on /app/<userId>-<appId>/subscribe (the header `from`), signed
 *   with MD5(messageId + key + timestamp). State is Appliance.System.All,
 *   on/off per channel is Appliance.Control.ToggleX.
 */
import { createHash, randomBytes } from 'node:crypto';
import { connect as tlsConnect } from 'node:tls';
import { capError } from './capabilities.ts';
import { seal, unseal } from './crypto.ts';
import { redact } from './env.ts';
import type { Docs } from './tool.ts';

/** The Meross app's own signing constant, published in every protocol write-up. Not a credential of Eneko's. */
const APP_SIGNING_CONSTANT = '23x17ahWarFH6w29';
export const MEROSS_DEFAULT_API_BASE = 'https://iotx-eu.meross.com';
const DEVICES_CACHE_MS = 10 * 60_000;
const HTTP_TIMEOUT_MS = 10_000;
const MQTT_TIMEOUT_MS = 12_000;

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

/** What the hidden document holds: the account sealed, plus what may be shown. Never the password in clear. */
export interface MerossDoc {
  sealed?: string;
  email?: string;
  connectedAt?: string;
  devices?: string[];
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

export interface MerossMqttRequest {
  topic: string;
  message: string;
  messageId: string;
  namespace: string;
}

export interface MerossMqttSession {
  host: string;
  port: number;
  username: string;
  password: string;
  clientId: string;
  subscribeTopics: string[];
  requests: MerossMqttRequest[];
  timeoutMs: number;
}

/** The transport, so tests answer with a fake Meross cloud and no real account is touched. */
export const merossTransport = {
  fetch: (url: string, init: RequestInit): Promise<Response> => fetch(url, init),
  connect: (host: string, port: number): Promise<MerossSocket> =>
    new Promise((resolve, reject) => {
      const socket = tlsConnect({ host, port, servername: host, timeout: MQTT_TIMEOUT_MS }, () => resolve(socket as unknown as MerossSocket));
      socket.once('error', reject);
    }),
  mqtt: (session: MerossMqttSession): Promise<string[]> => mqttSession(session),
};

// ------------------------------------------------------------------ HTTP API

interface MerossCreds {
  key: string;
  userId: string;
  mqttDomain?: string;
}

interface MerossRawDevice {
  uuid?: string;
  onlineStatus?: number;
  devName?: string;
  deviceType?: string;
  channels?: Array<{ devName?: string; type?: string }>;
  domain?: string;
}

/** One channel of one device: what Helen calls a device. Channel 0 is a single-outlet device; on a strip, 1..n are its outlets. */
export interface MerossChannel {
  entityId: string;
  uuid: string;
  channel: number;
  name: string;
  deviceType: string;
  online: boolean;
  domain?: string;
}

export const merossEntityId = (uuid: string, channel: number): string => `meross:${uuid}:${channel}`;

export function parseMerossEntityId(entityId: string): { uuid: string; channel: number } | undefined {
  const match = /^meross:([A-Za-z0-9_-]{8,64}):(\d{1,2})$/.exec(entityId.trim());
  return match ? { uuid: match[1]!, channel: Number(match[2]) } : undefined;
}

/** devList names channels by position: [{}] is one outlet (channel 0); [{}, {devName}, …] is a strip whose outlets are 1..n (0 would switch them all). */
export function expandMerossDevices(raw: MerossRawDevice[]): MerossChannel[] {
  const out: MerossChannel[] = [];
  for (const device of raw) {
    if (!device.uuid) continue;
    const name = device.devName?.trim() || device.deviceType || device.uuid;
    const channels = Array.isArray(device.channels) && device.channels.length ? device.channels : [{}];
    const indexes = channels.length <= 1 ? [0] : channels.map((_, index) => index).filter((index) => index > 0);
    for (const channel of indexes)
      out.push({
        entityId: merossEntityId(device.uuid, channel),
        uuid: device.uuid,
        channel,
        name: channels.length <= 1 ? name : channels[channel]?.devName?.trim() || `${name} ${channel}`,
        deviceType: (device.deviceType ?? '').toLowerCase(),
        online: device.onlineStatus === 1,
        ...(device.domain ? { domain: device.domain } : {}),
      });
  }
  return out;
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

const merossRefused = (what: string, reply: MerossReply): never => {
  if (reply.apiStatus === 1301)
    throw capError(
      429,
      'adapter_unavailable',
      'Meross ha cortado los inicios de sesión (error 1301, demasiados tokens sin cerrar): la cuenta puede quedar bloqueada unas horas. No reintento por mi cuenta; espera y prueba primero solo a listar.',
      { adapter: 'meross', apiStatus: 1301 },
    );
  const detail = reply.info ? `: ${redact(String(reply.info)).slice(0, 120)}` : '';
  throw capError(502, 'adapter_unavailable', `Meross rechaza ${what} (apiStatus ${reply.apiStatus}${detail}). Revisa que el correo y la contraseña sean los de tu cuenta Meross (la de la app); no he tocado ningún aparato.`, {
    adapter: 'meross',
    apiStatus: reply.apiStatus,
  });
};

interface MerossSession {
  creds: MerossCreds;
  devices: MerossChannel[];
}

/** In-memory only, per server instance: the account key for MQTT and the last device list. The HTTP token is never kept. */
let cache: { fingerprint: string; session: MerossSession; at: number } | undefined;
let inflight: Promise<MerossSession> | undefined;

export function resetMerossCache(): void {
  cache = undefined;
  inflight = undefined;
}

async function loginAndList(email: string, password: string, apiBase: string): Promise<MerossSession> {
  const signInParams = { email, password: md5(password), encryption: 1, accountCountryCode: 'ES', agree: 1 };
  let base = apiBase;
  let reply = await merossPost(base, '/v1/Auth/signIn', signInParams);
  // Wrong region answers with the right domain in data.domain; follow it once, and only inside meross.com.
  const suggested = !Array.isArray(reply.data) ? String(reply.data?.domain ?? '') : '';
  if (reply.apiStatus !== 0 && /^https:\/\/[a-z0-9-]+\.meross\.com\/?$/.test(suggested) && suggested.replace(/\/$/, '') !== base) {
    base = suggested.replace(/\/$/, '');
    reply = await merossPost(base, '/v1/Auth/signIn', signInParams);
  }
  if (reply.apiStatus !== 0 || Array.isArray(reply.data) || !reply.data?.token || !reply.data?.key || reply.data?.userid == null) merossRefused('el inicio de sesión', reply);
  const data = reply.data as Record<string, unknown>;
  const token = String(data.token);
  const creds: MerossCreds = { key: String(data.key), userId: String(data.userid), ...(data.mqttDomain ? { mqttDomain: String(data.mqttDomain) } : {}) };
  try {
    const listed = await merossPost(base, '/v1/Device/devList', {}, token);
    if (listed.apiStatus !== 0 || !Array.isArray(listed.data)) merossRefused('la lista de dispositivos', listed);
    return { creds, devices: expandMerossDevices(listed.data as MerossRawDevice[]) };
  } finally {
    // Releasing the token is what keeps the account away from error 1301. Best effort: a failed logout must not hide the result.
    await merossPost(base, '/v1/Auth/logout', {}, token).catch(() => undefined);
  }
}

/** The device list, from memory when it is fresh: every login is a token Meross counts. */
export async function merossDevices(docs?: Docs, force = false): Promise<MerossSession> {
  const account = merossCredentials(docs);
  const fingerprint = `${account.email}@${account.apiBase}`;
  if (!force && cache?.fingerprint === fingerprint && Date.now() - cache.at < DEVICES_CACHE_MS) return cache.session;
  inflight ??= loginAndList(account.email, account.password, account.apiBase)
    .then((session) => {
      cache = { fingerprint, session, at: Date.now() };
      return session;
    })
    .finally(() => {
      inflight = undefined;
    });
  return inflight;
}

async function merossChannel(entityId: string, docs?: Docs): Promise<{ session: MerossSession; device: MerossChannel }> {
  const parsed = parseMerossEntityId(entityId);
  if (!parsed) throw capError(400, 'validation_failed', `«${entityId}» no es un aparato Meross: su id es como «meross:<uuid>:<canal>», el que sale al listar con el adaptador meross.`);
  let session = await merossDevices(docs);
  let device = session.devices.find((one) => one.entityId === entityId);
  if (!device) {
    session = await merossDevices(docs, true);
    device = session.devices.find((one) => one.entityId === entityId);
  }
  if (!device) throw capError(404, 'device_unknown', `Ese aparato Meross no consta en tu cuenta (${entityId}). Lista primero con el adaptador meross y usa el id que salga.`, { adapter: 'meross' });
  return { session, device };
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

const publishPayload = (payload: Buffer): string | undefined => {
  if (payload.length < 2) return undefined;
  const topicLength = payload.readUInt16BE(0);
  return payload.subarray(2 + topicLength).toString('utf8');
};

/** A short-lived MQTT session: connect, subscribe, ask each request in turn, disconnect. No standing connection to leak. */
async function mqttSession(session: MerossMqttSession): Promise<string[]> {
  const socket = await merossTransport.connect(session.host, session.port).catch((error: unknown) => {
    throw capError(502, 'device_state_unknown', `No llego al servidor MQTT de Meross (${redact(error instanceof Error ? error.message : 'sin respuesta')}). No doy nada por hecho.`, { adapter: 'meross' });
  });
  return new Promise<string[]>((resolve, reject) => {
    const answers: string[] = [];
    let buffer = Buffer.alloc(0);
    let stage: 'connack' | 'suback' | 'answers' = 'connack';
    let waiting = 0;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      try {
        socket.write(mqttPacket(0xe0, Buffer.alloc(0)));
        socket.end();
      } catch {
        socket.destroy();
      }
      if (error) reject(error);
      else resolve(answers);
    };
    const deadline = setTimeout(
      () => finish(capError(502, 'device_state_unknown', 'El aparato Meross no ha contestado a tiempo: su estado consta desconocido, no lo des por hecho.', { adapter: 'meross' })),
      session.timeoutMs,
    );
    const ask = () => {
      const request = session.requests[waiting];
      if (!request) return finish();
      socket.write(mqttPublishPacket(request.topic, request.message));
    };
    socket.on('error', (error) => finish(capError(502, 'device_state_unknown', `La conexión con Meross se ha cortado (${redact(error.message)}). Estado desconocido.`, { adapter: 'meross' })));
    socket.on('close', () => finish(capError(502, 'device_state_unknown', 'Meross ha cerrado la conexión sin contestar: estado desconocido.', { adapter: 'meross' })));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { packets, rest } = mqttPackets(buffer);
      buffer = Buffer.from(rest);
      for (const packet of packets) {
        if (stage === 'connack' && packet.type === 2) {
          if (packet.payload[1] !== 0)
            return finish(capError(502, 'adapter_unavailable', `El servidor MQTT de Meross rechaza la conexión (código ${packet.payload[1]}): puede que la clave de la cuenta haya cambiado. No he tocado nada.`, { adapter: 'meross' }));
          stage = 'suback';
          socket.write(mqttSubscribePacket(1, session.subscribeTopics));
        } else if (stage === 'suback' && packet.type === 9) {
          stage = 'answers';
          ask();
        } else if (stage === 'answers' && packet.type === 3) {
          const text = publishPayload(packet.payload);
          const request = session.requests[waiting];
          if (!text || !request) continue;
          let header: { messageId?: string; namespace?: string; method?: string } = {};
          try {
            header = (JSON.parse(text) as { header?: typeof header }).header ?? {};
          } catch {
            continue;
          }
          const matches = header.messageId === request.messageId || (header.namespace === request.namespace && /ACK$|^PUSH$/.test(header.method ?? ''));
          if (!matches) continue;
          answers.push(text);
          waiting += 1;
          if (waiting >= session.requests.length) return finish();
          ask();
        }
      }
    });
    socket.write(mqttConnectPacket(session.clientId, session.username, session.password));
  });
}

/** One signed command to one device, over one MQTT connection. The reply is the device's own JSON. */
async function merossCommand(session: MerossSession, device: MerossChannel, commands: Array<{ method: 'GET' | 'SET'; namespace: string; payload: Record<string, unknown> }>): Promise<Array<Record<string, any>>> {
  const { creds } = session;
  const appId = randomBytes(16).toString('hex');
  const from = `/app/${creds.userId}-${appId}/subscribe`;
  const host = device.domain || creds.mqttDomain;
  if (!host || !/^[a-z0-9.-]+\.meross\.com$/i.test(host))
    throw capError(502, 'adapter_unavailable', 'Meross no me ha dicho a qué servidor MQTT hablar para ese aparato. No he tocado nada.', { adapter: 'meross' });
  const requests = commands.map(({ method, namespace, payload }) => {
    const messageId = randomBytes(16).toString('hex');
    const timestamp = Math.floor(Date.now() / 1000);
    const header = { from, messageId, method, namespace, payloadVersion: 1, sign: md5(`${messageId}${creds.key}${timestamp}`), timestamp };
    return { topic: `/appliance/${device.uuid}/subscribe`, message: JSON.stringify({ header, payload }), messageId, namespace };
  });
  const answers = await merossTransport.mqtt({
    host,
    port: 443,
    username: creds.userId,
    password: md5(`${creds.userId}${creds.key}`),
    clientId: `app:${appId}`,
    subscribeTopics: [from, `/app/${creds.userId}/subscribe`],
    requests,
    timeoutMs: MQTT_TIMEOUT_MS,
  }).catch((error: unknown) => {
    // A refused MQTT login usually means the account key changed (password reset):
    // forget the cached session so the next attempt logs in fresh instead of failing forever.
    if (error instanceof Error && error.message.includes('rechaza la conexión')) resetMerossCache();
    throw error;
  });
  return answers.map((text) => {
    try {
      return JSON.parse(text) as Record<string, any>;
    } catch {
      return {};
    }
  });
}

/** The on/off a System.All reply reports for a channel, or undefined when it does not say. */
export function merossOnOff(reply: Record<string, any>, channel: number): boolean | undefined {
  const digest = reply?.payload?.all?.digest ?? reply?.payload?.digest;
  const togglex = digest?.togglex;
  const entries = Array.isArray(togglex) ? togglex : togglex && typeof togglex === 'object' ? [togglex] : [];
  const entry = entries.find((one: any) => Number(one?.channel ?? 0) === channel) ?? (channel === 0 ? entries[0] : undefined);
  if (entry && (entry.onoff === 0 || entry.onoff === 1)) return entry.onoff === 1;
  const light = digest?.light;
  if (light && (light.onoff === 0 || light.onoff === 1)) return light.onoff === 1;
  return undefined;
}

export interface MerossDeviceState {
  device: MerossChannel;
  /** 'on' | 'off' | 'unknown' | 'unavailable': read from the device, never assumed. */
  state: string;
}

/** Reads one channel's real state from the device itself (Appliance.System.All). */
export async function merossState(entityId: string, docs?: Docs): Promise<MerossDeviceState> {
  const { session, device } = await merossChannel(entityId, docs);
  if (!device.online) return { device, state: 'unavailable' };
  const [reply] = await merossCommand(session, device, [{ method: 'GET', namespace: 'Appliance.System.All', payload: { all: {} } }]);
  const on = merossOnOff(reply ?? {}, device.channel);
  return { device, state: on === undefined ? 'unknown' : on ? 'on' : 'off' };
}

/** Switches one channel and reads it back in the same session: the returned state is what the device then reported. */
export async function merossSwitch(entityId: string, on: boolean, docs?: Docs): Promise<MerossDeviceState> {
  const { session, device } = await merossChannel(entityId, docs);
  if (!device.online)
    throw capError(502, 'device_state_unknown', `${device.name} consta desconectado en Meross: no puedo encenderlo ni apagarlo, y no finjo que sí.`, { adapter: 'meross' });
  const [, readBack] = await merossCommand(session, device, [
    { method: 'SET', namespace: 'Appliance.Control.ToggleX', payload: { togglex: { channel: device.channel, onoff: on ? 1 : 0 } } },
    { method: 'GET', namespace: 'Appliance.System.All', payload: { all: {} } },
  ]);
  const now = merossOnOff(readBack ?? {}, device.channel);
  return { device, state: now === undefined ? 'unknown' : now ? 'on' : 'off' };
}

// ------------------------------------------------------------------ conectar

/**
 * «Conectar Meross», for a normal user: he writes his Meross email and
 * password in Helen (never in Vercel, never in chat), she signs in once to
 * check them and list his devices, and only then keeps them sealed in her
 * hidden document. A wrong password stores nothing. Returns device names.
 */
export async function connectMeross(docs: Docs, email: string, password: string): Promise<{ email: string; devices: string[] }> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || !password)
    throw capError(400, 'validation_failed', 'Escribe el correo de tu cuenta Meross y su contraseña, los de la app Meross.');
  const apiBase = MEROSS_DEFAULT_API_BASE;
  const session = await loginAndList(clean, password, apiBase);
  const devices = session.devices.map((device) => device.name);
  await docs.update('meross', NO_MEROSS, () => ({
    sealed: seal('meross', { email: clean, password, apiBase } satisfies MerossAccount, YEARS),
    email: clean,
    connectedAt: new Date().toISOString(),
    devices,
  }));
  cache = { fingerprint: `${clean}@${apiBase}`, session, at: Date.now() };
  return { email: clean, devices };
}

/** Forgets his Meross account. The environment fallback, if the installer set one, is theirs to remove. */
export async function disconnectMeross(docs: Docs): Promise<void> {
  await docs.update('meross', NO_MEROSS, () => ({}));
  resetMerossCache();
}
