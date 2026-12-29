import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { adapterForEntity, findDevice, homeAdapters, policyFor, runHome, scheduleAutoOff } from '../src/server/homeDevices.ts';
import {
  connectMeross,
  disconnectMeross,
  expandMerossDevices,
  merossAccountState,
  merossDevices,
  merossOnOff,
  merossReady,
  merossState,
  merossSwitch,
  merossTransport,
  mqttPackets,
  mqttPublishPacket,
  resetMerossCache,
  type MerossSocket,
} from '../src/server/meross.ts';
import type { ToolContext } from '../src/server/tool.ts';
import { token, World } from './fakes.ts';

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const HEATER = '1905058745381039083434298f1f0e8e';
const STRIP = '2008192442191190825548e1e92cb133';
const BULB = '2104299362209390850248e1e96eeccb';

const DEVICES = [
  { uuid: HEATER, onlineStatus: 1, devName: 'Estufa salón', deviceType: 'mss310', channels: [{}], domain: 'mqtt-eu.meross.com' },
  { uuid: STRIP, onlineStatus: 1, devName: 'Regleta', deviceType: 'mss425', channels: [{}, { devName: 'Lámpara' }, { devName: 'Cargador' }], domain: 'mqtt-eu.meross.com' },
  { uuid: BULB, onlineStatus: 2, devName: 'Bombilla', deviceType: 'msl120', channels: [{}], domain: 'mqtt-eu.meross.com' },
];

/** A fake Meross cloud: checks the signed body the way the real one would, and counts logins. */
function fakeCloud(overrides: { signIn?: object; devList?: object } = {}) {
  const calls: string[] = [];
  const bodies: Array<Record<string, any>> = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    calls.push(path);
    const body = JSON.parse(String(init.body)) as Record<string, any>;
    bodies.push(body);
    assert.equal(body.sign, md5(`23x17ahWarFH6w29${body.timestamp}${body.nonce}${body.params}`), 'signed as the protocol demands');
    const params = JSON.parse(Buffer.from(body.params, 'base64').toString('utf8'));
    if (path.endsWith('/Auth/signIn')) {
      assert.equal(params.email, 'eneko@example.com');
      assert.equal(params.password, md5('una-clave-de-prueba'), 'password travels as its MD5, never in clear');
      assert.ok(!String(init.body).includes('una-clave-de-prueba'));
      return Response.json(overrides.signIn ?? { apiStatus: 0, data: { token: 'token-de-prueba', key: 'clave-de-cuenta', userid: '1234567', mqttDomain: 'mqtt-eu.meross.com', domain: 'https://iotx-eu.meross.com' } });
    }
    assert.equal((init.headers as Record<string, string>).authorization, 'Basic token-de-prueba');
    if (path.endsWith('/Device/devList')) return Response.json(overrides.devList ?? { apiStatus: 0, data: DEVICES });
    if (path.endsWith('/Auth/logout')) return Response.json({ apiStatus: 0, data: {} });
    return Response.json({ apiStatus: 404 });
  };
  return { calls, bodies, fetch };
}

/** A fake MQTT broker plus the devices behind it: answers CONNECT/SUBSCRIBE and speaks ToggleX/System.All. */
class FakeBroker implements MerossSocket {
  connectFields: string[] = [];
  published: Array<{ topic: string; message: any }> = [];
  private listeners: Record<string, ((arg: any) => void) | undefined> = {};
  private state: Map<string, number>;
  connackCode: number;
  constructor(state: Map<string, number>, connackCode = 0) {
    this.state = state;
    this.connackCode = connackCode;
  }
  on(event: string, listener: (arg: any) => void) {
    this.listeners[event] = listener;
    return this;
  }
  private emit(packet: Buffer) {
    queueMicrotask(() => this.listeners.data?.(packet));
  }
  write(chunk: Buffer) {
    for (const packet of mqttPackets(Buffer.from(chunk)).packets) {
      if (packet.type === 1) {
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
      } else if (packet.type === 8) {
        this.emit(Buffer.from([0x90, 0x03, 0x00, 0x01, 0x00]));
      } else if (packet.type === 3) {
        const topicLength = packet.payload.readUInt16BE(0);
        const topic = packet.payload.subarray(2, 2 + topicLength).toString('utf8');
        const message = JSON.parse(packet.payload.subarray(2 + topicLength).toString('utf8'));
        this.published.push({ topic, message });
        const uuid = topic.split('/')[2]!;
        const { namespace, method, messageId, from } = message.header;
        assert.equal(message.header.sign, md5(`${messageId}clave-de-cuenta${message.header.timestamp}`), 'command signed with the account key');
        let payload: object = {};
        if (namespace === 'Appliance.Control.ToggleX') {
          this.state.set(`${uuid}:${message.payload.togglex.channel}`, message.payload.togglex.onoff);
          payload = { togglex: message.payload.togglex };
        } else if (namespace === 'Appliance.System.All') {
          const togglex = [...this.state.entries()].filter(([key]) => key.startsWith(`${uuid}:`)).map(([key, onoff]) => ({ channel: Number(key.split(':')[1]), onoff }));
          payload = { all: { system: { online: { status: 1 } }, digest: { togglex } } };
        }
        const reply = { header: { messageId, namespace, method: `${method}ACK`, payloadVersion: 1, from: `/appliance/${uuid}/publish`, timestamp: message.header.timestamp, sign: 'x' }, payload };
        this.emit(mqttPublishPacket(from, JSON.stringify(reply)));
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

async function withMeross<T>(cloud: ReturnType<typeof fakeCloud>, broker: FakeBroker, run: () => Promise<T>): Promise<T> {
  const realFetch = merossTransport.fetch;
  const realConnect = merossTransport.connect;
  const saved = { ...process.env };
  process.env.HELEN_MEROSS_EMAIL = 'eneko@example.com';
  process.env.HELEN_MEROSS_PASSWORD = 'una-clave-de-prueba';
  delete process.env.HELEN_MEROSS_API_BASE;
  delete process.env.HELEN_HOME_ASSISTANT_URL;
  delete process.env.HELEN_HOME_ASSISTANT_TOKEN;
  merossTransport.fetch = cloud.fetch;
  merossTransport.connect = async () => broker;
  resetMerossCache();
  try {
    return await run();
  } finally {
    merossTransport.fetch = realFetch;
    merossTransport.connect = realConnect;
    resetMerossCache();
    for (const name of ['HELEN_MEROSS_EMAIL', 'HELEN_MEROSS_PASSWORD', 'HELEN_MEROSS_API_BASE', 'HELEN_HOME_ASSISTANT_URL', 'HELEN_HOME_ASSISTANT_TOKEN'])
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
  }
}

const stubCtx = (): ToolContext => {
  const store = new Map<string, object>();
  return {
    now: new Date('2026-12-29T21:00:00Z'),
    timeZone: 'Europe/Madrid',
    channel: 'web',
    said: '',
    docs: {
      read: (name: string, empty: object) => store.get(name) ?? empty,
      update: async (name: string, empty: object, change: (doc: any) => any) => {
        const next = change(store.get(name) ?? empty);
        store.set(name, next);
        return next;
      },
    },
    notify: async () => undefined,
  } as unknown as ToolContext;
};

test('without credentials Meross is honestly unavailable and nothing is called', async () => {
  const saved = { email: process.env.HELEN_MEROSS_EMAIL, password: process.env.HELEN_MEROSS_PASSWORD };
  delete process.env.HELEN_MEROSS_EMAIL;
  delete process.env.HELEN_MEROSS_PASSWORD;
  resetMerossCache();
  let called = false;
  const realFetch = merossTransport.fetch;
  merossTransport.fetch = async () => {
    called = true;
    return Response.json({});
  };
  try {
    const ready = merossReady();
    assert.equal(ready.ready, false);
    assert.match(ready.reason!, /Conéctalo en Ajustes|conéctalo en Ajustes/);
    assert.equal(homeAdapters.meross.available(stubCtx()).ready, false);
    await assert.rejects(() => homeAdapters.meross.list(stubCtx()), /no está conectado/);
    assert.equal(called, false, 'no login is attempted without credentials');
  } finally {
    merossTransport.fetch = realFetch;
    if (saved.email) process.env.HELEN_MEROSS_EMAIL = saved.email;
    if (saved.password) process.env.HELEN_MEROSS_PASSWORD = saved.password;
    resetMerossCache();
  }
});

test('a non-Meross api base is refused before any password could leave', () => {
  process.env.HELEN_MEROSS_EMAIL = 'eneko@example.com';
  process.env.HELEN_MEROSS_PASSWORD = 'una-clave-de-prueba';
  process.env.HELEN_MEROSS_API_BASE = 'https://example.com';
  try {
    assert.equal(merossReady().ready, false);
    assert.match(merossReady().reason!, /dirección https de Meross/);
  } finally {
    delete process.env.HELEN_MEROSS_EMAIL;
    delete process.env.HELEN_MEROSS_PASSWORD;
    delete process.env.HELEN_MEROSS_API_BASE;
  }
});

test('login lists channels, logs out to release the token, and caches the list', async () => {
  const cloud = fakeCloud();
  const broker = new FakeBroker(new Map());
  await withMeross(cloud, broker, async () => {
    const devices = await homeAdapters.meross.list(stubCtx());
    assert.deepEqual(
      devices.map(({ entityId, name, kind, state }) => ({ entityId, name, kind, state })),
      [
        { entityId: `meross:${HEATER}:0`, name: 'Estufa salón', kind: 'heater', state: 'unknown' },
        { entityId: `meross:${STRIP}:1`, name: 'Lámpara', kind: 'switch', state: 'unknown' },
        { entityId: `meross:${STRIP}:2`, name: 'Cargador', kind: 'switch', state: 'unknown' },
        { entityId: `meross:${BULB}:0`, name: 'Bombilla', kind: 'light', state: 'unavailable' },
      ],
    );
    assert.deepEqual(cloud.calls, ['/v1/Auth/signIn', '/v1/Device/devList', '/v1/Auth/logout']);
    await homeAdapters.meross.list(stubCtx());
    assert.equal(cloud.calls.filter((path) => path.endsWith('signIn')).length, 1, 'the cached list does not burn another token');
  });
});

test('state is read from the device over MQTT, and switching reads back before claiming it', async () => {
  const cloud = fakeCloud();
  const state = new Map([[`${HEATER}:0`, 0], [`${STRIP}:1`, 1], [`${STRIP}:2`, 0]]);
  const broker = new FakeBroker(state);
  await withMeross(cloud, broker, async () => {
    assert.equal((await merossState(`meross:${HEATER}:0`)).state, 'off');
    assert.deepEqual(broker.connectFields.slice(1), [broker.connectFields[1], '1234567', md5('1234567clave-de-cuenta')]);
    assert.match(broker.connectFields[1]!, /^app:[0-9a-f]{32}$/);
    const after = await merossSwitch(`meross:${STRIP}:2`, true);
    assert.equal(after.state, 'on');
    assert.equal(state.get(`${STRIP}:2`), 1);
    assert.deepEqual(
      broker.published.map(({ message }) => message.header.namespace),
      ['Appliance.System.All', 'Appliance.Control.ToggleX', 'Appliance.System.All'],
    );
    // Offline and unknown devices are said plainly, never switched blind.
    assert.equal((await merossState(`meross:${BULB}:0`)).state, 'unavailable');
    await assert.rejects(() => merossSwitch(`meross:${BULB}:0`, true), /desconectado/);
    await assert.rejects(() => merossState('meross:noexiste123:0'), /no consta en tu cuenta/);
    await assert.rejects(() => homeAdapters.meross.apply(stubCtx(), `meross:${HEATER}:0`, 'set_temperature', 21), /solo se enciende y se apaga/);
  });
});

test('runHome reuses the heater policy and timer for a Meross plug named Estufa', async () => {
  const cloud = fakeCloud();
  const state = new Map([[`${HEATER}:0`, 0]]);
  const broker = new FakeBroker(state);
  await withMeross(cloud, broker, async () => {
    const ctx = stubCtx();
    const found = await findDevice(ctx, 'la estufa del salón');
    assert.equal(found.adapter, 'meross');
    assert.equal(found.kind, 'heater');
    assert.equal(policyFor(found.kind, 'turn_on', {}).risk, 'approval');
    const done = await runHome(ctx, 'eneko', { adapter: 'meross', entityId: found.entityId, action: 'turn_on', minutes: 30 });
    assert.equal(done.device.state, 'on');
    assert.ok(done.timer, 'a heater on a Meross plug still leaves its auto-off timer');
    assert.equal(done.timer!.adapter, 'meross');
    assert.equal(adapterForEntity(found.entityId).id, 'meross', 'apagar meross:… no necesita adaptador dicho');
    const scheduled = await scheduleAutoOff(ctx, 'eneko', { entityId: found.entityId, minutes: 10 });
    assert.equal(scheduled.timer.adapter, 'meross');
    const off = await runHome(ctx, 'eneko', { entityId: found.entityId, action: 'turn_off' });
    assert.equal(off.device.state, 'off');
  });
});

test('Meross refusals are clear and never retried in a loop: 1301, bad credentials, devList failure still logs out', async () => {
  const broker = new FakeBroker(new Map());
  const limited = fakeCloud({ signIn: { apiStatus: 1301, info: 'too many tokens' } });
  await withMeross(limited, broker, async () => {
    await assert.rejects(() => merossDevices(), /1301/);
    assert.equal(limited.calls.length, 1, 'one login attempt, no retry loop against a rate limit');
  });
  const wrong = fakeCloud({ signIn: { apiStatus: 1004, info: 'wrong password' } });
  await withMeross(wrong, broker, async () => {
    await assert.rejects(() => merossDevices(), /apiStatus 1004/);
  });
  const brokenList = fakeCloud({ devList: { apiStatus: 500, info: 'boom' } });
  await withMeross(brokenList, broker, async () => {
    await assert.rejects(() => merossDevices(), /lista de dispositivos/);
    assert.deepEqual(brokenList.calls, ['/v1/Auth/signIn', '/v1/Device/devList', '/v1/Auth/logout'], 'the token is released even when listing fails');
  });
});

test('an MQTT refusal is reported, not dressed as success', async () => {
  const cloud = fakeCloud();
  const broker = new FakeBroker(new Map([[`${HEATER}:0`, 0]]), 5);
  await withMeross(cloud, broker, async () => {
    await assert.rejects(() => merossState(`meross:${HEATER}:0`), /rechaza la conexión/);
    broker.connackCode = 0;
    assert.equal((await merossState(`meross:${HEATER}:0`)).state, 'off', 'the cached session was forgotten, so it logs in fresh');
    assert.equal(cloud.calls.filter((path) => path.endsWith('signIn')).length, 2);
  });
});

test('channel expansion and on/off parsing follow the documented shapes', () => {
  assert.deepEqual(expandMerossDevices([{ uuid: 'x'.repeat(32), devName: 'Solo', deviceType: 'mss110', onlineStatus: 1, channels: [{}] }]).map((one) => one.channel), [0]);
  assert.equal(merossOnOff({ payload: { all: { digest: { togglex: [{ channel: 2, onoff: 1 }] } } } }, 2), true);
  assert.equal(merossOnOff({ payload: { all: { digest: { togglex: { channel: 0, onoff: 0 } } } } }, 0), false);
  assert.equal(merossOnOff({ payload: { all: { digest: { light: { onoff: 1 } } } } }, 0), true);
  assert.equal(merossOnOff({ payload: {} }, 0), undefined);
});

test('capabilities and health name the meross adapter without claiming it is configured', async () => {
  new World();
  const saved = { email: process.env.HELEN_MEROSS_EMAIL, password: process.env.HELEN_MEROSS_PASSWORD };
  delete process.env.HELEN_MEROSS_EMAIL;
  delete process.env.HELEN_MEROSS_PASSWORD;
  try {
    const req = new Request('https://helen.example/api/agent/v2/capabilities', { headers: { authorization: `Bearer ${token()}` } });
    const body = (await (await agentV2Routes.capabilities(req, undefined)).json()) as any;
    assert.equal(body.adapters.meross.ready, false);
    assert.match(body.adapters.meross.reason, /conéctalo en Ajustes/);
    const health = (await (await agentV2Routes.health(new Request('https://helen.example/api/agent/v2/health', { headers: { authorization: `Bearer ${token()}` } }), undefined)).json()) as any;
    assert.equal(health.home.meross.ready, false);
  } finally {
    if (saved.email) process.env.HELEN_MEROSS_EMAIL = saved.email;
    if (saved.password) process.env.HELEN_MEROSS_PASSWORD = saved.password;
  }
});

test('connecting from Helen checks the account, seals it, and needs no environment', async () => {
  const cloud = fakeCloud();
  const broker = new FakeBroker(new Map([[`${HEATER}:0`, 1]]));
  const realFetch = merossTransport.fetch;
  const realConnect = merossTransport.connect;
  const saved = { ...process.env };
  process.env.HELEN_SECRET = 'secreto-de-prueba-meross';
  delete process.env.HELEN_MEROSS_EMAIL;
  delete process.env.HELEN_MEROSS_PASSWORD;
  merossTransport.fetch = cloud.fetch;
  merossTransport.connect = async () => broker;
  resetMerossCache();
  try {
    const ctx = stubCtx();
    assert.equal(merossReady(ctx.docs).ready, false, 'nothing connected and no environment: honestly unavailable');
    const done = await connectMeross(ctx.docs, ' Eneko@Example.com ', 'una-clave-de-prueba');
    assert.equal(done.email, 'eneko@example.com');
    assert.deepEqual(done.devices, ['Estufa salón', 'Lámpara', 'Cargador', 'Bombilla']);
    const doc = ctx.docs.read('meross', {}) as Record<string, unknown>;
    assert.ok(!JSON.stringify(doc).includes('una-clave-de-prueba'), 'the password is never stored in clear');
    assert.equal(merossAccountState(ctx.docs).connected, true);
    assert.equal(merossReady(ctx.docs).from, 'cuenta');
    assert.equal(homeAdapters.meross.available(ctx).ready, true);
    assert.equal((await homeAdapters.meross.state(ctx, `meross:${HEATER}:0`)).state, 'on', 'the connected account drives listing and state');
    await disconnectMeross(ctx.docs);
    assert.equal(merossAccountState(ctx.docs).connected, false);
    assert.equal(merossReady(ctx.docs).ready, false, 'disconnecting forgets the account');
  } finally {
    merossTransport.fetch = realFetch;
    merossTransport.connect = realConnect;
    resetMerossCache();
    for (const name of ['HELEN_SECRET', 'HELEN_MEROSS_EMAIL', 'HELEN_MEROSS_PASSWORD'])
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
  }
});

test('a wrong Meross password connects nothing and stores nothing', async () => {
  const cloud = fakeCloud({ signIn: { apiStatus: 1004, info: 'wrong password' } });
  const realFetch = merossTransport.fetch;
  const saved = { ...process.env };
  process.env.HELEN_SECRET = 'secreto-de-prueba-meross';
  merossTransport.fetch = cloud.fetch;
  resetMerossCache();
  try {
    const ctx = stubCtx();
    await assert.rejects(() => connectMeross(ctx.docs, 'eneko@example.com', 'una-clave-de-prueba'), /apiStatus 1004/);
    assert.deepEqual(ctx.docs.read('meross', {}), {}, 'nothing was stored');
    assert.equal(merossAccountState(ctx.docs).connected, false);
  } finally {
    merossTransport.fetch = realFetch;
    resetMerossCache();
    if (saved.HELEN_SECRET === undefined) delete process.env.HELEN_SECRET;
    else process.env.HELEN_SECRET = saved.HELEN_SECRET;
  }
});
