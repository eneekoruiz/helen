import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, test } from 'node:test';
import { howIs, type HomeAction } from '../src/lib/casa.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { adapterForEntity, findDevice, findDevices, homeAdapters, listHome, policyFor, runHome, scheduleAutoOff, tickHome, waitingToGoOff } from '../src/server/homeDevices.ts';
import {
  connectMeross,
  disconnectMeross,
  merossAccountState,
  merossDevices,
  merossReady,
  merossState,
  merossTransport,
  mqttPackets,
  mqttPublishPacket,
  resetMerossCache,
  type MerossSocket,
} from '../src/server/meross.ts';
import { expandMerossDevices, howItIs } from '../src/server/merossDevices.ts';
import type { ToolContext } from '../src/server/tool.ts';
import { token, World } from './fakes.ts';

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const EMAIL = 'eneko@example.com';
const PASSWORD = 'una-clave-de-prueba';
const uuid = (n: number) => String(n).padStart(32, '0');
const [HEATER, STRIP, BULB, GARAGE, BLIND, WALL, HUB, FAN, LOST] = Array.from({ length: 9 }, (_, i) => uuid(i + 1)) as [string, string, string, string, string, string, string, string, string];
const id = (device: string, which: number | string = 0) => `meross:${device}:${which}`;

/** As the account lists them: `onlineStatus` 1 is online, 2 is not. */
const DEVICES = [
  { uuid: HEATER, onlineStatus: 1, devName: 'Estufa salón', deviceType: 'mss310', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: STRIP, onlineStatus: 1, devName: 'Regleta', deviceType: 'mss425f', channels: [{}, { devName: 'Lámpara' }, { devName: 'Cargador' }], domain: 'mqtt-eu.meross.com' },
  { uuid: BULB, onlineStatus: 1, devName: 'Bombilla del pasillo', deviceType: 'msl120', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: GARAGE, onlineStatus: 1, devName: 'Garaje', deviceType: 'msg100', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: BLIND, onlineStatus: 1, devName: 'Persiana del cuarto', deviceType: 'mrs100', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: WALL, onlineStatus: 1, devName: 'Termostato', deviceType: 'mts200', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: HUB, onlineStatus: 1, devName: 'Central', deviceType: 'msh300', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: FAN, onlineStatus: 1, devName: 'Ventilador', deviceType: 'mfc100', channels: [{}, { devName: 'Luz del ventilador' }, { devName: 'Aspas' }], domain: 'mqtt-eu.meross.com' },
  // Meross still says that it is online: he unplugged it a moment ago.
  { uuid: LOST, onlineStatus: 1, devName: 'Enchufe del trastero', deviceType: 'mss110', channels: [{}], domain: 'mqtt-eu.meross.com' },
];
const SUBS = [
  { subDeviceId: '120027D21C19', subDeviceType: 'ms100', subDeviceName: 'Sensor del baño' },
  { subDeviceId: '01008C11', subDeviceType: 'mts100v3', subDeviceName: 'Radiador del cuarto' },
];

/** A fake Meross cloud: checks the signed body the way the real one would, and counts logins. */
function fakeCloud(overrides: { signIn?: object | ((params: any) => object); devList?: object } = {}) {
  const calls: string[] = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    calls.push(path);
    const body = JSON.parse(String(init.body)) as Record<string, any>;
    assert.equal(body.sign, md5(`23x17ahWarFH6w29${body.timestamp}${body.nonce}${body.params}`), 'signed as the protocol demands');
    const params = JSON.parse(Buffer.from(body.params, 'base64').toString('utf8'));
    if (path === '/v1/Auth/signIn') {
      assert.equal(params.email, EMAIL);
      assert.equal(params.password, md5(PASSWORD), 'password travels as its MD5, never in clear');
      assert.ok(!String(init.body).includes(PASSWORD));
      const answer = typeof overrides.signIn === 'function' ? overrides.signIn(params) : overrides.signIn;
      return Response.json(answer ?? { apiStatus: 0, data: { token: 'token-de-prueba', key: 'clave-de-cuenta', userid: '1234567', mqttDomain: 'mqtt-eu.meross.com', domain: 'https://iotx-eu.meross.com' } });
    }
    assert.equal((init.headers as Record<string, string>).authorization, 'Basic token-de-prueba');
    if (path === '/v1/Device/devList') return Response.json(overrides.devList ?? { apiStatus: 0, data: DEVICES });
    if (path === '/v1/Hub/getSubDevices') return Response.json({ apiStatus: 0, data: params.uuid === HUB ? SUBS : [] });
    if (path === '/v1/Profile/logout') return Response.json({ apiStatus: 0, data: {} });
    return new Response(null, { status: 404 });
  };
  const logins = () => calls.filter((path) => path === '/v1/Auth/signIn').length;
  return { calls, logins, fetch };
}

/** The devices of a house as they are inside, with the shapes of the public traces of real ones. */
function realHouse() {
  const plugs: Record<string, number[]> = { [HEATER]: [0], [STRIP]: [0, 1, 0], [FAN]: [0, 0, 0] };
  const state = {
    plugs,
    light: { capacity: 6, channel: 0, rgb: 255, temperature: 55, luminance: 40, transform: 0 } as Record<string, any>,
    bulb: 0,
    garage: 0,
    blind: 0,
    moving: 0,
    wall: { channel: 0, onoff: 0, mode: 4, state: 0, currentTemp: 185, manualTemp: 190, targetTemp: 190, min: 50, max: 350 } as Record<string, any>,
    valve: { onoff: 0, room: 172, currentSet: 180, mode: 3 },
    speed: 1,
    rules: {} as Record<string, any>,
    /** They do not hear anything: unplugged, or without wifi. */
    deaf: new Set([LOST]),
    /** It says yes to everything and does nothing. */
    stubborn: new Set<string>(),
    /** What it does not know how to do. */
    refuses: new Set<string>(),
  };
  const togglex = (device: string) => (plugs[device] ?? []).map((onoff, channel) => ({ channel, onoff, lmTime: 1676020428 }));
  const digest = (device: string): object => {
    if (device === BULB) return { togglex: [{ channel: 0, onoff: state.bulb, lmTime: 1 }], triggerx: [], timerx: [], light: state.light };
    if (device === GARAGE) return { togglex: [{ channel: 0, onoff: 0, lmTime: 0 }], triggerx: [], timerx: [], garageDoor: [{ channel: 0, open: state.garage, lmTime: 0 }] };
    if (device === BLIND) return { triggerx: [], timerx: [] };
    if (device === WALL) return { thermostat: { mode: [state.wall], windowOpened: [{ channel: 0, status: 0 }] } };
    if (device === FAN) return { light: { capacity: 4, channel: 1, luminance: 100, onoff: 0 }, fan: [{ channel: 2, speed: state.speed, maxSpeed: 3 }], togglex: togglex(FAN), triggerx: [], timerx: [] };
    if (device === HUB)
      return {
        hub: {
          hubId: 1,
          mode: 0,
          subdevice: [
            { id: '120027D21C19', status: 1, onoff: 0, lastActiveTime: 1706081299, ms100: { latestTime: 1706081299, latestTemperature: 91, latestHumidity: 720, voltage: 2624 } },
            { id: '01008C11', status: 1, scheduleBMode: 6, onoff: state.valve.onoff, lastActiveTime: 1706081477, mts100v3: { mode: 0 } },
          ],
        },
      };
    return { togglex: togglex(device), triggerx: [], timerx: [] };
  };
  const answer = (device: string, method: string, namespace: string, payload: any): object | undefined => {
    if (state.refuses.has(namespace)) return undefined;
    const deed = method === 'SET' && !state.stubborn.has(device);
    switch (namespace) {
      case 'Appliance.System.All':
        return { all: { system: { hardware: { type: 'x' }, online: { status: 1 } }, digest: digest(device) } };
      case 'Appliance.Control.ToggleX':
        if (deed && device === BULB) state.bulb = payload.togglex.onoff;
        else if (deed) plugs[device]![payload.togglex.channel] = payload.togglex.onoff;
        return {};
      case 'Appliance.Control.Light':
        if (deed) Object.assign(state.light, payload.light);
        return {};
      case 'Appliance.Control.Electricity':
        return { electricity: { channel: 0, current: 34, voltage: 2274, power: plugs[device]?.[0] ? 1_500_000 : 0, config: {} } };
      case 'Appliance.GarageDoor.State':
        assert.equal(payload.state.uuid, device);
        // It answers at once and the door takes its time: its sensor still says how it was.
        return { state: { channel: 0, open: state.garage, lmTime: 0, execute: 1 } };
      case 'Appliance.RollerShutter.Position':
        if (deed) state.moving = payload.position.position === -1 ? 0 : payload.position.position > state.blind ? 1 : 2;
        return method === 'GET' ? { position: [{ channel: 0, position: state.blind }] } : {};
      case 'Appliance.RollerShutter.State':
        return { state: [{ channel: 0, state: state.moving, stoppedAt: 0 }] };
      case 'Appliance.Control.Thermostat.Mode':
        if (deed) Object.assign(state.wall, payload.mode[0], payload.mode[0].manualTemp ? { targetTemp: payload.mode[0].manualTemp } : {});
        return {};
      case 'Appliance.Hub.Mts100.All':
        assert.deepEqual(payload, { all: [{ id: '01008C11' }] });
        return { all: [{ id: '01008C11', online: { status: 1 }, togglex: { onoff: state.valve.onoff }, mode: { state: state.valve.mode }, temperature: { room: state.valve.room, currentSet: state.valve.currentSet } }] };
      case 'Appliance.Hub.ToggleX':
        state.valve.onoff = payload.togglex[0].onoff;
        return {};
      case 'Appliance.Hub.Mts100.Mode':
        state.valve.mode = payload.mode[0].state;
        return {};
      case 'Appliance.Hub.Mts100.Temperature':
        state.valve.currentSet = payload.temperature[0].custom;
        return {};
      case 'Appliance.Control.Fan':
        state.speed = payload.fan[0].speed;
        return {};
      case 'Appliance.Control.TriggerX': {
        const rule = payload.triggerx;
        if (method === 'SET') state.rules[rule.id] = rule;
        if (method === 'DELETE') delete state.rules[rule.id];
        return method === 'GET' ? { triggerx: state.rules[rule.id] ? [state.rules[rule.id]] : [] } : {};
      }
      default:
        return undefined;
    }
  };
  return { state, answer };
}

/** A fake MQTT broker with that house behind it. */
class FakeBroker implements MerossSocket {
  connectFields: string[] = [];
  said: Array<{ device: string; method: string; namespace: string; payload: any }> = [];
  talks = 0;
  connackCode = 0;
  readonly house = realHouse();
  private listeners: Record<string, ((arg: any) => void) | undefined> = {};
  on(event: string, listener: (arg: any) => void) {
    this.listeners[event] = listener;
    return this;
  }
  private emit(packet: Buffer) {
    // In two pieces, as the network may bring them.
    queueMicrotask(() => {
      this.listeners.data?.(packet.subarray(0, 3));
      this.listeners.data?.(packet.subarray(3));
    });
  }
  write(chunk: Buffer) {
    for (const packet of mqttPackets(Buffer.from(chunk)).packets) {
      if (packet.type === 1) {
        this.talks += 1;
        // CONNECT: protocol name, level/flags/keepalive, then clientId, username, password.
        let offset = 0;
        const fields: string[] = [];
        while (offset < packet.payload.length) {
          const length = packet.payload.readUInt16BE(offset);
          fields.push(packet.payload.subarray(offset + 2, offset + 2 + length).toString('utf8'));
          offset += 2 + length;
          if (fields.length === 1) offset += 4;
        }
        this.connectFields = fields;
        this.emit(Buffer.from([0x20, 0x02, 0x00, this.connackCode]));
      } else if (packet.type === 8) this.emit(Buffer.from([0x90, 0x03, 0x00, 0x01, 0x00]));
      else if (packet.type === 3) {
        const topicLength = packet.payload.readUInt16BE(0);
        const device = packet.payload.subarray(2, 2 + topicLength).toString('utf8').split('/')[2]!;
        const { header, payload } = JSON.parse(packet.payload.subarray(2 + topicLength).toString('utf8'));
        const { namespace, method, messageId, from, timestamp, sign } = header;
        assert.equal(sign, md5(`${messageId}clave-de-cuenta${timestamp}`), 'command signed with the account key');
        this.said.push({ device, method, namespace, payload });
        if (this.house.state.deaf.has(device)) continue;
        // What another device tells meanwhile, with its own id: it is not the answer to anything.
        this.emit(mqttPublishPacket(from, JSON.stringify({ header: { messageId: 'de-otro', namespace, method: 'PUSH' }, payload: { all: { digest: { togglex: [{ channel: 0, onoff: 1 }] } } } })));
        const answer = this.house.answer(device, method, namespace, payload);
        this.emit(mqttPublishPacket(from, JSON.stringify({ header: { messageId, namespace, method: answer ? `${method}ACK` : 'ERROR', payloadVersion: 1, timestamp }, payload: answer ?? { error: { code: 5000 } } })));
      }
    }
    return true;
  }
  end() {
    return this;
  }
  destroy() {
    return this;
  }
}

const NOW = new Date('2026-12-29T21:00:00Z');
/** His documents and nothing else. `kept`: the ones of before, as another instance of the server finds them. */
function his(kept = new Map<string, object>(), now = NOW) {
  const told: Array<{ title: string; text: string }> = [];
  const ctx = {
    now,
    timeZone: 'Europe/Madrid',
    channel: 'web',
    said: '',
    docs: {
      read: (name: string, empty: object) => kept.get(name) ?? empty,
      update: async (name: string, empty: object, change: (doc: any) => any) => {
        const next = change(kept.get(name) ?? empty);
        kept.set(name, next);
        return next;
      },
    },
    notify: async (notice: { title: string; text: string }) => void told.push(notice),
  } as unknown as ToolContext;
  return Object.assign(ctx, { kept, told });
}

const NAMES = ['HELEN_SECRET', 'HELEN_MEROSS_EMAIL', 'HELEN_MEROSS_PASSWORD', 'HELEN_MEROSS_API_BASE', 'HELEN_HOME_ASSISTANT_URL', 'HELEN_HOME_ASSISTANT_TOKEN'];
let saved: Record<string, string | undefined> = {};
const real = { ...merossTransport };
beforeEach(() => {
  saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  for (const name of NAMES) delete process.env[name];
  process.env.HELEN_SECRET = 'secreto-de-prueba-meross';
  resetMerossCache();
  merossTransport.patience = 150;
});
afterEach(() => {
  Object.assign(merossTransport, real);
  resetMerossCache();
  for (const name of NAMES)
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
});
/** His account is on the server, and its cloud and its devices are these. */
function plug(cloud = fakeCloud(), broker = new FakeBroker()) {
  process.env.HELEN_MEROSS_EMAIL = EMAIL;
  process.env.HELEN_MEROSS_PASSWORD = PASSWORD;
  merossTransport.fetch = cloud.fetch;
  merossTransport.connect = async (host, port) => {
    assert.deepEqual([host, port], ['mqtt-eu.meross.com', 443]);
    return broker;
  };
  return { cloud, broker, house: broker.house.state };
}

// ---------------------------------------------------------------- la cuenta

test('without credentials Meross is honestly unavailable and nothing is called', async () => {
  let called = false;
  merossTransport.fetch = async () => {
    called = true;
    return Response.json({});
  };
  const ready = merossReady();
  assert.equal(ready.ready, false);
  assert.match(ready.reason!, /conéctalo en Ajustes/);
  assert.equal(homeAdapters.meross.available(his()).ready, false);
  await assert.rejects(() => homeAdapters.meross.list(his()), /no está conectado/);
  assert.equal(called, false, 'no login is attempted without credentials');
});

test('a non-Meross api base is refused before any password could leave', () => {
  Object.assign(process.env, { HELEN_MEROSS_EMAIL: EMAIL, HELEN_MEROSS_PASSWORD: PASSWORD, HELEN_MEROSS_API_BASE: 'https://example.com' });
  assert.equal(merossReady().ready, false);
  assert.match(merossReady().reason!, /dirección https de Meross/);
});

test('one login lists everything, with what hangs from a hub, and lets the token go where Meross takes it', async () => {
  const { cloud, broker } = plug();
  const devices = await homeAdapters.meross.list(his());
  assert.deepEqual(
    devices.map(({ name, kind, can }) => [name, kind, can.length]),
    [
      ['Estufa salón', 'heater', 2],
      ['Lámpara', 'switch', 2],
      ['Cargador', 'switch', 2],
      ['Bombilla del pasillo', 'light', 4],
      ['Garaje', 'door', 2],
      ['Persiana del cuarto', 'cover', 4],
      ['Termostato', 'climate', 3],
      ['Sensor del baño', 'sensor', 0],
      ['Radiador del cuarto', 'heater', 3],
      ['Luz del ventilador', 'light', 4],
      ['Aspas', 'fan', 3],
      ['Enchufe del trastero', 'switch', 2],
    ],
  );
  assert.deepEqual(cloud.calls, ['/v1/Auth/signIn', '/v1/Device/devList', '/v1/Hub/getSubDevices', '/v1/Profile/logout']);
  assert.equal(broker.talks, 0, 'their names do not wake any device');
});

test('the login is kept sealed: another instance of the server does not log in again, and with another password nothing of it is used', async () => {
  const { cloud } = plug();
  const ctx = his();
  await merossDevices(ctx.docs);
  const doc = JSON.stringify(ctx.kept.get('meross'));
  assert.ok(!doc.includes('clave-de-cuenta') && !doc.includes(HEATER), 'the key of his account is not in clear');
  resetMerossCache();
  assert.equal((await merossState(id(HEATER), ctx.docs)).reading.state, 'off');
  assert.equal(cloud.logins(), 1);
  // Meross counts the logins that stay open, and with too many it shuts the account for hours.
  assert.equal(cloud.calls.filter((path) => path.endsWith('/logout')).length, 1);
  resetMerossCache();
  process.env.HELEN_MEROSS_PASSWORD = 'otra';
  await assert.rejects(merossDevices(ctx.docs));
  assert.equal(cloud.logins(), 2);
});

test('what he has added since is found by asking once more, but not every time that he names something that is not there', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const before = DEVICES.slice(0, 1);
  const listed = { apiStatus: 0, data: before };
  const { cloud } = plug(fakeCloud({ devList: listed }));
  const ctx = his();
  await merossDevices(ctx.docs);
  await assert.rejects(findDevice(ctx, 'la bombilla del pasillo'), /¿Cuál\?/);
  assert.equal(cloud.logins(), 1, 'the list is of just now');
  listed.data = DEVICES;
  t.mock.timers.tick(20 * 60_000);
  assert.equal((await findDevice(ctx, 'la bombilla del pasillo')).entityId, id(BULB));
  assert.equal(cloud.logins(), 2);
  await assert.rejects(merossState('meross:noexiste:0', ctx.docs), /no consta en tu cuenta/);
  assert.equal(cloud.logins(), 2);
});

test('Meross refusals are said in his words and never retried in a loop, and with the door shut nobody knocks for a while', async () => {
  const shut = fakeCloud({ signIn: { apiStatus: 1301, info: 'too many tokens' } });
  plug(shut);
  const ctx = his();
  await assert.rejects(merossDevices(ctx.docs), /ha cortado los inicios de sesión \(código 1301\)/);
  resetMerossCache();
  await assert.rejects(merossDevices(ctx.docs), /ha cortado los inicios de sesión/);
  assert.equal(shut.calls.length, 1, 'knocking again would keep it shut for longer');

  plug(fakeCloud({ signIn: { apiStatus: 1004, info: 'wrong password' } }));
  await assert.rejects(merossDevices(his().docs), /El correo o la contraseña no son los de tu cuenta Meross/);

  const broken = fakeCloud({ devList: { apiStatus: 500, info: 'boom' } });
  plug(broken);
  await assert.rejects(merossDevices(his().docs), /la lista de aparatos \(código 500: boom\)/);
  assert.deepEqual(broken.calls, ['/v1/Auth/signIn', '/v1/Device/devList', '/v1/Profile/logout'], 'the token is released even when listing fails');
});

test('a list that is old is better than none when Meross does not let anybody in', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  let status = 0;
  const { cloud } = plug(fakeCloud({ signIn: () => (status ? { apiStatus: status } : { apiStatus: 0, data: { token: 'token-de-prueba', key: 'clave-de-cuenta', userid: '1234567' } }) }));
  const ctx = his();
  await merossDevices(ctx.docs);
  status = 1301;
  t.mock.timers.tick(20 * 60_000);
  await assert.rejects(findDevice(ctx, 'la tostadora'), /¿Cuál\? En tu casa hay: Estufa salón/);
  assert.equal(cloud.logins(), 2);
  assert.equal((await merossState(id(HEATER), ctx.docs)).reading.state, 'off');
});

test('when Meross changes the key of his account she logs in again by herself, once', async () => {
  const { cloud, broker } = plug();
  const ctx = his();
  await merossDevices(ctx.docs);
  broker.connackCode = 5;
  const connect = merossTransport.connect;
  let tries = 0;
  merossTransport.connect = async (host, port) => {
    tries += 1;
    if (tries > 1) broker.connackCode = 0;
    return connect(host, port);
  };
  assert.equal((await merossState(id(HEATER), ctx.docs)).reading.state, 'off');
  assert.deepEqual([tries, cloud.logins()], [2, 2]);
  merossTransport.connect = async (host, port) => {
    tries += 1;
    broker.connackCode = 5;
    return connect(host, port);
  };
  await assert.rejects(merossState(id(HEATER), ctx.docs), /rechaza la conexión/);
  assert.equal(tries, 4, 'and if it is not that, it does not insist');
});

test('connecting from Helen checks the account, seals it, needs no environment, and is forgotten when he says so', async () => {
  const { cloud } = plug();
  delete process.env.HELEN_MEROSS_EMAIL;
  delete process.env.HELEN_MEROSS_PASSWORD;
  const ctx = his();
  assert.equal(merossReady(ctx.docs).ready, false, 'nothing connected and no environment: honestly unavailable');
  const done = await connectMeross(ctx.docs, ' Eneko@Example.com ', PASSWORD);
  assert.ok('email' in done && done.email === EMAIL && done.devices.includes('Radiador del cuarto'));
  assert.ok(!JSON.stringify(ctx.kept.get('meross')).includes(PASSWORD), 'the password is never stored in clear');
  assert.equal(merossAccountState(ctx.docs).connected, true);
  assert.equal(merossReady(ctx.docs).from, 'cuenta');
  assert.equal((await homeAdapters.meross.state(ctx, id(STRIP, 1))).state, 'on', 'the connected account drives listing and state');
  assert.equal(cloud.logins(), 1, 'checking it was the only login');
  await disconnectMeross(ctx.docs);
  assert.deepEqual([merossAccountState(ctx.docs).connected, merossReady(ctx.docs).ready], [false, false]);
});

test('an account with a second step asks for its code, which is used once and never kept', async () => {
  plug(fakeCloud({ signIn: ({ mfaCode }) => (mfaCode === '123456' ? { apiStatus: 0, data: { token: 'token-de-prueba', key: 'clave-de-cuenta', userid: '1234567', mqttDomain: 'mqtt-eu.meross.com' } } : { apiStatus: mfaCode ? 1032 : 1033 }) }));
  delete process.env.HELEN_MEROSS_EMAIL;
  delete process.env.HELEN_MEROSS_PASSWORD;
  const ctx = his();
  assert.deepEqual(await connectMeross(ctx.docs, EMAIL, PASSWORD), { needsCode: true });
  await assert.rejects(connectMeross(ctx.docs, EMAIL, PASSWORD, '000000'), /Ese código no vale/);
  assert.deepEqual(ctx.docs.read('meross', {}), {}, 'nothing was stored');
  await connectMeross(ctx.docs, EMAIL, PASSWORD, ' 123456 ');
  assert.equal(merossAccountState(ctx.docs).connected, true);
  assert.ok(!JSON.stringify(ctx.kept.get('meross')).includes('123456'));
  resetMerossCache();
  assert.equal((await homeAdapters.meross.list(ctx)).length, 12, 'and it is not asked for it again');
});

test('a wrong Meross password connects nothing and stores nothing', async () => {
  merossTransport.fetch = fakeCloud({ signIn: { apiStatus: 1004, info: 'wrong password' } }).fetch;
  const ctx = his();
  await assert.rejects(connectMeross(ctx.docs, EMAIL, PASSWORD), /no son los de tu cuenta Meross/);
  assert.deepEqual(ctx.docs.read('meross', {}), {}, 'nothing was stored');
  assert.equal(merossAccountState(ctx.docs).connected, false);
});

// ---------------------------------------------------------------- los aparatos

test('how each thing is comes from the thing itself: one that does not answer is not said to be off', async () => {
  const { broker, house } = plug();
  house.garage = 1;
  house.blind = 60;
  house.wall.onoff = 1;
  const { devices, failures } = await listHome(his(), { live: true });
  assert.deepEqual(failures, []);
  assert.deepEqual(
    devices.map((device) => [device.name, howIs(device)]),
    [
      ['Estufa salón', 'apagada'],
      ['Lámpara', 'encendida'],
      ['Cargador', 'apagado'],
      ['Bombilla del pasillo', 'apagada'],
      ['Garaje', 'abierto'],
      ['Persiana del cuarto', 'abierta al 60 %'],
      ['Termostato', 'encendido, 18,5 °C, puesto a 19 °C'],
      ['Sensor del baño', '9,1 °C, 72 % de humedad'],
      ['Radiador del cuarto', 'apagado, 17,2 °C'],
      ['Luz del ventilador', 'apagada'],
      ['Aspas', 'apagadas'],
      ['Enchufe del trastero', 'sin conexión'],
    ],
  );
  assert.equal(broker.talks, 1, 'all of them in one conversation');
  assert.equal(broker.said.filter(({ device, namespace }) => device === STRIP && namespace === 'Appliance.System.All').length, 1, 'two outlets of the same strip are one question');
  assert.deepEqual([broker.connectFields[2], broker.connectFields[3]], ['1234567', md5('1234567clave-de-cuenta')]);
  assert.match(broker.connectFields[1]!, /^app:[0-9a-f]{32}$/);
});

test('each kind is told in its own way, and what counts is what it says afterwards', async () => {
  const { house } = plug();
  const ctx = his();
  const run = async (entityId: string, action: HomeAction, more: object = {}) => howIs((await runHome(ctx, 'eneko', { entityId, action, ...more })).device);
  assert.equal(await run(id(STRIP, 2), 'turn_on'), 'encendido');
  assert.deepEqual(house.plugs[STRIP], [0, 1, 1], 'the other outlets stay as they were');

  assert.equal(await run(id(BULB), 'set_level', { level: 25 }), 'encendida al 25 %');
  assert.deepEqual([house.bulb, house.light.capacity, house.light.temperature], [1, 6, 55], 'the same white, dimmer');
  await run(id(BULB), 'set_color', { color: 'rojo' });
  assert.deepEqual([house.light.capacity, house.light.rgb, house.light.luminance], [5, 0xff0000, 25]);
  await run(id(BULB), 'set_color', { color: 'blanco cálido' });
  assert.deepEqual([house.light.capacity, house.light.temperature], [6, 1]);
  assert.equal(await run(id(FAN, 2), 'set_level', { level: 100 }), 'encendidas al 100 %');
  assert.deepEqual([house.speed, house.plugs[FAN]], [3, [0, 0, 1]]);

  assert.equal(await run(id(BLIND), 'open'), 'abriéndose al 0 %');
  assert.equal(await run(id(GARAGE), 'open'), 'abriéndose', 'a door takes its time and says so');

  assert.equal(await run(id(WALL), 'set_temperature', { temperature: 21 }), 'encendido, 18,5 °C, puesto a 21 °C');
  assert.equal(await run(id(HUB, '01008C11'), 'set_temperature', { temperature: 20.5 }), 'encendido, 17,2 °C, puesto a 20,5 °C');
  assert.equal(house.valve.mode, 0, 'by hand: with its own schedule it would not listen');

  await assert.rejects(run(id(HEATER), 'set_temperature', { temperature: 21 }), /Estufa salón no puede ponerse a una temperatura: sabe encenderse, apagarse/);
  await assert.rejects(run(id(HUB, '120027D21C19'), 'turn_on'), /Sensor del baño solo se puede mirar/);
  await assert.rejects(run(id(BULB), 'set_color', { color: 'chillón' }), /no lo conozco/);
});

test('nothing is said to be done when it is not known: one that is unplugged, one that ignores it and one that refuses', async () => {
  const { broker, house } = plug();
  const ctx = his();
  await assert.rejects(runHome(ctx, 'eneko', { entityId: id(LOST), action: 'turn_on' }), /Enchufe del trastero no contesta: parece desenchufado o sin wifi/);
  assert.deepEqual(broker.said.map(({ method }) => method), ['GET'], 'and nothing was sent to it blindly');
  house.stubborn.add(STRIP);
  await assert.rejects(runHome(ctx, 'eneko', { entityId: id(STRIP, 2), action: 'turn_on' }), /No he podido comprobar que Cargador haya cambiado: consta «apagado»/);
  house.refuses.add('Appliance.GarageDoor.State');
  await assert.rejects(runHome(ctx, 'eneko', { entityId: id(GARAGE), action: 'open' }), /eso no lo puede hacer \(código 5000\)/);
});

test('a heater goes off by itself even without Internet: the plug keeps its own countdown, and Helen hers', async () => {
  const { house } = plug();
  const ctx = his();
  const found = await findDevice(ctx, 'la estufa del salón');
  assert.deepEqual([found.adapter, found.kind, policyFor(found.kind, 'turn_on', {}).risk], ['meross', 'heater', 'execute']);
  assert.equal(adapterForEntity(found.entityId).id, 'meross', 'apagar meross:… no necesita adaptador dicho');
  const done = await runHome(ctx, 'eneko', { entityId: found.entityId, action: 'turn_on', minutes: 30 });
  assert.deepEqual([done.device.state, done.device.watts, done.timer!.adapter, done.timer!.itself], ['on', 1500, 'meross', true]);
  const [rule] = Object.values(house.rules);
  assert.deepEqual([rule.type, rule.enable, rule.channel, rule.rule], [0, 1, 0, { week: 255, duration: 1800 }]);
  // At its hour she turns it off as well, and takes the countdown away: the next time he turns it on by hand it stays on.
  await tickHome(his(ctx.kept, new Date(NOW.getTime() + 31 * 60_000)));
  assert.deepEqual([house.plugs[HEATER], house.rules, waitingToGoOff(ctx.docs)], [[0], {}, []]);
});

test('the countdown of the plug is only counted on when the plug has said that it has it', async () => {
  const { house } = plug();
  house.refuses.add('Appliance.Control.TriggerX');
  const ctx = his();
  const on = await runHome(ctx, 'eneko', { entityId: id(HEATER), action: 'turn_on' });
  assert.deepEqual([on.device.state, on.timer!.itself, waitingToGoOff(ctx.docs).length], ['on', undefined, 1], 'one that cannot keep it works all the same, with hers');
  house.refuses.clear();
  // It was already on: its countdown would start the next time, so hers is the only one.
  const again = await runHome(ctx, 'eneko', { entityId: id(HEATER), action: 'turn_on', minutes: 60 });
  assert.deepEqual([again.timer!.itself, house.rules], [undefined, {}]);
});

test('another hour is given: only the last one counts, also inside the plug', async () => {
  const { house } = plug();
  const ctx = his();
  await runHome(ctx, 'eneko', { entityId: id(HEATER), action: 'turn_on', minutes: 30 });
  const { timer } = await scheduleAutoOff(ctx, 'eneko', { entityId: id(HEATER), minutes: 90 });
  assert.deepEqual([house.rules, waitingToGoOff(ctx.docs).map(({ offAt }) => offAt)], [{}, [timer.offAt]]);
  const off = await runHome(ctx, 'eneko', { entityId: id(HEATER), action: 'turn_off' });
  assert.deepEqual([off.device.state, waitingToGoOff(ctx.docs)], ['off', []]);
  await assert.rejects(scheduleAutoOff(ctx, 'eneko', { entityId: id(HEATER) }), /ya está apagada/);
});

test('one that does not go off is said, and it is tried until it does', async () => {
  const { house } = plug();
  const ctx = his();
  await runHome(ctx, 'eneko', { entityId: id(HEATER), action: 'turn_on', minutes: 30 });
  house.deaf.add(HEATER);
  const late = his(ctx.kept, new Date(NOW.getTime() + 31 * 60_000));
  await tickHome(late);
  assert.match(`${late.told[0]?.title}. ${late.told[0]?.text}`, /No consigo apagar Estufa salón. Tocaba apagarla.*parece desenchufada.*También tenía dentro la orden de apagarse.*Apágala tú/s);
  assert.equal(waitingToGoOff(ctx.docs).length, 1);
  house.deaf.clear();
  await tickHome(his(ctx.kept, new Date(NOW.getTime() + 33 * 60_000)));
  assert.deepEqual([house.plugs[HEATER], waitingToGoOff(ctx.docs)], [[0], []]);
});

test('he names them as he likes: one, or several at once, and never by guessing', async () => {
  plug();
  const ctx = his();
  const names = async (words: string) => (await findDevices(ctx, words)).map(({ name }) => name);
  assert.deepEqual(await names('el garaje'), ['Garaje']);
  assert.deepEqual(await names('las luces'), ['Bombilla del pasillo', 'Luz del ventilador']);
  assert.deepEqual(await names('las persianas'), ['Persiana del cuarto']);
  assert.equal((await names('todo')).length, 11, 'a sensor is not turned off');
  await assert.rejects(names('el tostador'), /¿Cuál\? En tu casa hay:/);
  await assert.rejects(findDevice(ctx, 'las luces'), /¿Cuál\? Bombilla del pasillo, Luz del ventilador/);
});

test('the shapes of the list and of the answers, one by one', () => {
  assert.deepEqual(expandMerossDevices([{ uuid: uuid(1), devName: 'Solo', deviceType: 'mss110', onlineStatus: 1, channels: [{}] }]).map(({ channel }) => channel), [0]);
  assert.deepEqual(expandMerossDevices([{ devName: 'Sin id' }]), []);
  const one = (deviceType: string, channel = 0) => ({ entityId: 'x', uuid: 'x', channel, name: 'x', deviceType, online: true });
  const says = (digest: object) => [{ all: { digest } }];
  assert.equal(howItIs(one('mss110'), says({ togglex: { channel: 0, onoff: 1 } })).state, 'on', 'one is written as an object too');
  assert.equal(howItIs(one('mss425f', 2), says({ togglex: [{ channel: 1, onoff: 1 }] })).state, 'unknown', 'never supposed from another outlet');
  assert.equal(howItIs(one('msg200', 3), says({ garageDoor: [{ channel: 1, open: 1 }, { channel: 3, open: 0 }] })).state, 'closed');
  assert.deepEqual(howItIs(one('mts960'), says({ thermostat: { modeB: [{ channel: 0, onoff: 1, currentTemp: 2150, targetTemp: 2300 }] } })), { state: 'on', temperature: 21.5, target: 23 });
  assert.equal(howItIs(one('mss110'), [undefined]).state, 'unavailable');
});

test('capabilities and health name the meross adapter without claiming it is configured', async () => {
  new World();
  const ask = (path: string) => new Request(`https://helen.example/api/agent/v2/${path}`, { headers: { authorization: `Bearer ${token()}` } });
  const body = (await (await agentV2Routes.capabilities(ask('capabilities'), undefined)).json()) as any;
  assert.equal(body.adapters.meross.ready, false);
  assert.match(body.adapters.meross.reason, /conéctalo en Ajustes/);
  const health = (await (await agentV2Routes.health(ask('health'), undefined)).json()) as any;
  assert.equal(health.home.meross.ready, false);
});
