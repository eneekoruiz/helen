import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { adapterForEntity, findDevice, homeAdapters, policyFor, runHome } from '../src/server/homeDevices.ts';
import {
  connectPhilips,
  disconnectPhilips,
  expandPhilipsDevices,
  ncpCommand,
  philipsAccountState,
  philipsGeofence,
  philipsModeOf,
  philipsReady,
  philipsTransport,
  requestPhilipsOtp,
  resetPhilipsCache,
  wsFrame,
  wsFrames,
  type PhilipsMqttSession,
} from '../src/server/philips.ts';
import type { ToolContext } from '../src/server/tool.ts';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { presence } from '../src/server/spots.ts';

process.env.HELEN_SECRET = 'secreto-de-prueba-para-philips';

const THING = 'da-1234567890abcdef';
const DEVICES = [{ thingName: THING, friendlyName: 'Purificador salón', ctn: 'AC0650/10', macAddress: 'e4:bc:96:19:9a:3f' }];

/** A fake Philips cloud: OTP, OIDC PKCE, device list, get-id and signature, checked the way the real one would. */
function fakeCloud() {
  const calls: string[] = [];
  let challenge = '';
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const parsed = new URL(url);
    calls.push(parsed.pathname);
    const form = new URLSearchParams(String(init.body ?? ''));
    if (parsed.pathname.endsWith('/accounts.auth.otp.email.sendCode')) {
      assert.equal(form.get('email'), 'eneko@example.com');
      assert.ok(form.get('apiKey'), 'the app api key rides the OTP request');
      return Response.json({ errorCode: 0, vToken: 'vtoken-de-prueba' });
    }
    if (parsed.pathname.endsWith('/accounts.auth.otp.email.login')) {
      assert.equal(form.get('vToken'), 'vtoken-de-prueba');
      if (form.get('code') !== '123456') return Response.json({ errorCode: 403042, errorMessage: 'Invalid code' });
      return Response.json({ errorCode: 0, sessionInfo: { cookieName: 'glt_4_JGZWlP8eQHpEqkvQElolbA', cookieValue: 'sesion-gigya' } });
    }
    if (parsed.pathname.endsWith('/authorize')) {
      assert.equal(parsed.searchParams.get('prompt'), 'none');
      assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
      assert.equal(parsed.searchParams.get('redirect_uri'), 'com.philips.air://loginredirect', 'the Air+ client is tried first');
      challenge = parsed.searchParams.get('code_challenge') ?? '';
      return new Response(null, { status: 302, headers: { location: 'https://cdc.accounts.home.id/oidc/continue?context=ctx-de-prueba' } });
    }
    if (parsed.pathname.endsWith('/socialize.getIDs')) return Response.json({ errorCode: 0, gmidTicket: 'gmid-de-prueba' });
    if (parsed.pathname.endsWith('/authorize/continue')) {
      assert.equal(parsed.searchParams.get('context'), 'ctx-de-prueba');
      assert.equal(parsed.searchParams.get('login_token'), 'sesion-gigya');
      assert.equal(parsed.searchParams.get('gmidTicket'), 'gmid-de-prueba');
      return new Response(null, { status: 302, headers: { location: 'com.philips.air://loginredirect?code=codigo-oidc' } });
    }
    if (parsed.pathname.endsWith('/token')) {
      if (form.get('grant_type') === 'authorization_code') {
        assert.equal(form.get('code'), 'codigo-oidc');
        const verifier = form.get('code_verifier') ?? '';
        assert.equal(createHash('sha256').update(verifier).digest('base64url'), challenge, 'PKCE verifier matches the challenge');
      } else {
        assert.equal(form.get('grant_type'), 'refresh_token');
        assert.equal(form.get('refresh_token'), 'refresh-de-prueba');
      }
      return Response.json({ access_token: 'access-de-prueba', refresh_token: 'refresh-de-prueba', id_token: 'id-de-prueba', expires_in: 3600 });
    }
    const auth = (init.headers as Record<string, string>).authorization;
    assert.equal(auth, 'Bearer access-de-prueba');
    if (parsed.pathname.endsWith('/user/self/device')) return Response.json(DEVICES);
    if (parsed.pathname.endsWith('/user/self/get-id')) {
      assert.equal(JSON.parse(String(init.body)).idToken, 'id-de-prueba');
      return Response.json({ userId: 'usuario-philips' });
    }
    if (parsed.pathname.endsWith('/user/self/signature')) return Response.json({ signature: 'firma-de-prueba' });
    return Response.json({}, { status: 404 });
  };
  return { calls, fetch };
}

/** A fake purifier behind the MQTT transport: power and D0310C mode, read back after every write. */
function fakePurifier() {
  const state = { power: false, mode: 'gentle' as string };
  const sessions: PhilipsMqttSession[] = [];
  const mqtt = async (session: PhilipsMqttSession) => {
    sessions.push(session);
    assert.equal(session.thingName, THING);
    assert.equal(session.userId, 'usuario-philips');
    assert.equal(session.signature, 'firma-de-prueba');
    if (session.want && 'power' in session.want) state.power = session.want.power;
    if (session.want && 'mode' in session.want) {
      state.power = true;
      state.mode = session.want.mode;
    }
    return {
      power: state.power,
      mode: state.mode as 'gentle' | 'sleep' | 'turbo',
      fanSpeed: state.power ? 3 : 0,
      properties: { D0310C: { gentle: 1, sleep: 17, turbo: 18 }[state.mode], D0310D: state.power ? 3 : 0 },
    };
  };
  return { state, sessions, mqtt };
}

const stubCtx = (): ToolContext => {
  const store = new Map<string, object>();
  return {
    now: new Date('2026-12-31T15:00:00Z'),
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

async function withPhilips<T>(run: (ctx: ToolContext, cloud: ReturnType<typeof fakeCloud>, purifier: ReturnType<typeof fakePurifier>) => Promise<T>): Promise<T> {
  const cloud = fakeCloud();
  const purifier = fakePurifier();
  const realFetch = philipsTransport.fetch;
  const realMqtt = philipsTransport.mqtt;
  philipsTransport.fetch = cloud.fetch;
  philipsTransport.mqtt = purifier.mqtt;
  resetPhilipsCache();
  try {
    return await run(stubCtx(), cloud, purifier);
  } finally {
    philipsTransport.fetch = realFetch;
    philipsTransport.mqtt = realMqtt;
    resetPhilipsCache();
  }
}

async function connected(ctx: ToolContext): Promise<void> {
  await requestPhilipsOtp(ctx.docs, 'eneko@example.com');
  const done = await connectPhilips(ctx.docs, 'eneko@example.com', '123456');
  assert.deepEqual(done.devices, ['Purificador salón']);
}

test('without a connection Philips is honestly unavailable and nothing is called', async () => {
  await withPhilips(async (ctx, cloud) => {
    assert.equal(philipsReady(ctx.docs).ready, false);
    assert.match(philipsReady(ctx.docs).reason!, /conéctalo en Ajustes/);
    assert.equal(homeAdapters.philips.available(ctx).ready, false);
    await assert.rejects(() => homeAdapters.philips.list(ctx), /no está conectado/);
    assert.deepEqual(cloud.calls, []);
  });
});

test('OTP + PKCE connects, seals the tokens and lists the purifier as kind purifier', async () => {
  await withPhilips(async (ctx) => {
    await requestPhilipsOtp(ctx.docs, 'eneko@example.com');
    await assert.rejects(() => connectPhilips(ctx.docs, 'eneko@example.com', '000000'), /no vale o ha caducado/);
    assert.equal(philipsAccountState(ctx.docs).connected, false, 'a wrong code stores nothing');
    await connectPhilips(ctx.docs, 'eneko@example.com', '123456');
    const state = philipsAccountState(ctx.docs);
    assert.equal(state.connected, true);
    assert.equal(state.email, 'eneko@example.com');
    assert.ok(!JSON.stringify(state).includes('refresh-de-prueba'), 'no token is ever shown');
    const devices = await homeAdapters.philips.list(ctx);
    assert.deepEqual(
      devices.map(({ entityId, name, kind, state: shown, mode }) => ({ entityId, name, kind, state: shown, mode })),
      [{ entityId: `philips:${THING}`, name: 'Purificador salón', kind: 'purifier', state: 'off', mode: 'gentle' }],
      'listing reads the live mode over MQTT, never a permanent unknown',
    );
    assert.equal(adapterForEntity(`philips:${THING}`).id, 'philips');
    await disconnectPhilips(ctx.docs);
    assert.equal(philipsAccountState(ctx.docs).connected, false);
  });
});

test('set_mode powers on, writes D0310C and reads the mode back; geofence sleep/turbo, unknown nothing', async () => {
  await withPhilips(async (ctx, _cloud, purifier) => {
    await connected(ctx);
    assert.equal(policyFor('purifier', 'set_mode', { mode: 'sleep' }).risk, 'execute');
    const done = await runHome(ctx, 'eneko', { adapter: 'philips', entityId: `philips:${THING}`, action: 'set_mode', mode: 'sleep' });
    assert.equal(done.device.kind, 'purifier');
    assert.equal(done.device.mode, 'sleep');
    assert.equal(done.device.state, 'sleep');
    assert.equal(purifier.state.power, true);
    const found = await findDevice(ctx, 'el purificador');
    assert.equal(found.entityId, `philips:${THING}`);
    assert.equal((await philipsGeofence(ctx.docs, 'fuera')).mode, 'turbo');
    assert.equal(purifier.state.mode, 'turbo');
    assert.equal((await philipsGeofence(ctx.docs, 'casa')).mode, 'sleep');
    assert.equal(purifier.state.mode, 'sleep');
    const before = purifier.sessions.length;
    assert.equal((await philipsGeofence(ctx.docs, 'desconocida')).acted, false);
    assert.equal(purifier.sessions.length, before, 'unknown presence touches nothing');
    const off = await runHome(ctx, 'eneko', { adapter: 'philips', entityId: `philips:${THING}`, action: 'turn_off' });
    assert.equal(off.device.state, 'off');
  });
});

test('salgo de casa sin llegada registrada pone turbo y persiste fuera', async () => {
  await withPhilips(async (ctx, _cloud, purifier) => {
    await connected(ctx);
    assert.equal(presence(ctx).where, 'desconocida');
    const { di } = await takeIn(ctx as never, hereBody.parse({ que: 'salgo', sitio: 'casa' }));
    assert.equal(purifier.state.mode, 'turbo', 'leaving home fires the geofence even with no open home visit');
    assert.equal(presence(ctx).where, 'fuera', 'the departure persists as confirmed away');
    assert.match(di ?? '', /turbo, comprobado/);
    assert.match(di ?? '', /no geovalla precisa/, 'without coordinates it is compatibility, marked as not precise');
  });
});

/** Home placed on the map with the old 150 m radius still saved. */
async function seedHome(ctx: ToolContext): Promise<void> {
  await ctx.docs.update('spots', { spots: [], visits: [], health: [] }, () => ({
    spots: [{ id: 'h', name: 'casa', type: 'casa', radius: 150, lat: 40, lon: -3 }],
    visits: [],
    health: [],
  }));
}
const north = (metres: number, exactitud = 10) => ({ lat: 40 + metres / 111_320, lon: -3, exactitud });
const writes = (purifier: ReturnType<typeof fakePurifier>) => purifier.sessions.filter((session) => session.want !== undefined).length;

test('neighbourhood arrival puts no sleep on; the next precise estoy at home does, in real time', async () => {
  await withPhilips(async (ctx, _cloud, purifier) => {
    await connected(ctx);
    await seedHome(ctx);
    purifier.state.power = true;
    purifier.state.mode = 'turbo';
    const band = await takeIn(ctx as never, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(90) }));
    assert.match(band.di ?? '', /barrio/);
    assert.equal(purifier.state.mode, 'turbo', 'the band acts on nothing: no sleep from the neighbourhood');
    assert.equal(presence(ctx).where, 'desconocida', 'no home visit is created from the band');
    const far = await takeIn(ctx as never, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(150) }));
    assert.match(far.di ?? '', /fuera de la geovalla precisa/);
    assert.notEqual(purifier.state.mode, 'sleep', '150 m precise is not home either');
    const vague = await takeIn(ctx as never, hereBody.parse({ que: 'llego', sitio: 'casa', lat: 40, lon: -3, exactitud: 200 }));
    assert.match(vague.di ?? '', /barrio/);
    assert.notEqual(purifier.state.mode, 'sleep', 'bad accuracy at the door confirms nothing');
    const home = await takeIn(ctx as never, hereBody.parse({ que: 'estoy', ...north(20) }));
    assert.equal(purifier.state.mode, 'sleep', 'first precise fix at home puts sleep on');
    assert.match(home.di ?? '', /sueño, comprobado/);
    assert.equal(presence(ctx).where, 'casa');
  });
});

test('exit hysteresis: salgo inside the band confirms nothing; precise estoy away puts turbo on', async () => {
  await withPhilips(async (ctx, _cloud, purifier) => {
    await connected(ctx);
    await seedHome(ctx);
    await takeIn(ctx as never, hereBody.parse({ que: 'llego', sitio: 'casa', ...north(20) }));
    assert.equal(purifier.state.mode, 'sleep');
    const band = await takeIn(ctx as never, hereBody.parse({ que: 'salgo', sitio: 'casa', ...north(90) }));
    assert.match(band.di ?? '', /no confirmo que hayas salido/);
    assert.equal(purifier.state.mode, 'sleep', 'inside the hysteresis there is no turbo');
    assert.equal(presence(ctx).where, 'casa', 'the home visit stays open');
    const away = await takeIn(ctx as never, hereBody.parse({ que: 'estoy', ...north(200) }));
    assert.equal(purifier.state.mode, 'turbo', 'first precise fix away puts turbo on');
    assert.match(away.di ?? '', /turbo, comprobado/);
    assert.equal(presence(ctx).where, 'fuera');
  });
});

test('geofence reads the real state first: off powers on into sleep and turbo; already right writes nothing', async () => {
  await withPhilips(async (ctx, _cloud, purifier) => {
    await connected(ctx);
    purifier.state.power = false;
    purifier.state.mode = 'gentle';
    assert.equal((await philipsGeofence(ctx.docs, 'casa')).acted, true);
    assert.deepEqual([purifier.state.power, purifier.state.mode], [true, 'sleep'], 'off at home: powers on into sleep');
    purifier.state.power = false;
    assert.equal((await philipsGeofence(ctx.docs, 'fuera')).acted, true);
    assert.deepEqual([purifier.state.power, purifier.state.mode], [true, 'turbo'], 'off away: powers on into turbo, no blind 30-minute dedupe');
    const before = writes(purifier);
    const again = await philipsGeofence(ctx.docs, 'fuera');
    assert.deepEqual([again.acted, again.already], [false, true]);
    assert.equal(writes(purifier), before, 'already on in the right mode: read back, nothing written');
  });
});

test('AC0650 mode codes, NCP command shape and WebSocket framing', () => {
  assert.equal(philipsModeOf(1), 'gentle');
  assert.equal(philipsModeOf(17), 'sleep');
  assert.equal(philipsModeOf(18), 'turbo');
  assert.equal(philipsModeOf(0), undefined);
  const { message } = ncpCommand('setPort', 'Control', { D0310C: 17 });
  const parsed = JSON.parse(message);
  assert.equal(parsed.cn, 'setPort');
  assert.equal(parsed.ct, 'mobile');
  assert.deepEqual(parsed.data, { portName: 'Control', properties: { D0310C: 17 } });
  assert.match(parsed.time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const payload = Buffer.from('mqtt-packet');
  const framed = wsFrame(payload);
  assert.equal(framed[1]! & 0x80, 0x80, 'client frames are masked');
  const { frames, rest } = wsFrames(Buffer.concat([framed, Buffer.from([0x82, 0x02, 0x68, 0x69])]));
  assert.equal(rest.length, 0);
  assert.deepEqual(frames[0]!.payload, payload);
  assert.equal(frames[1]!.payload.toString(), 'hi');
  assert.deepEqual(expandPhilipsDevices([{ friendlyName: 'Sin thing' }, ...DEVICES]).map((one) => one.thingName), [THING]);
});

test('a non-JSON Gigya reply is a block, never a wrong code; getIDs seeds cookies first', async () => {
  await withPhilips(async (ctx, cloud) => {
    await requestPhilipsOtp(ctx.docs, 'eneko@example.com');
    assert.equal(cloud.calls[0], '/socialize.getIDs', 'SDK-style cookie seed before sendCode');
    philipsTransport.fetch = async () => new Response('<html>blocked</html>', { status: 403, headers: { 'content-type': 'text/html' } });
    await assert.rejects(() => connectPhilips(ctx.docs, 'eneko@example.com', '123456'), /no consta como rechazado/);
  });
});

test('a second envío after connecting answers from what is stored, spending no code and fetching nothing', async () => {
  await withPhilips(async (ctx, cloud) => {
    await connected(ctx);
    const calls = cloud.calls.length;
    const again = await connectPhilips(ctx.docs, 'eneko@example.com', '123456');
    assert.deepEqual(again, { email: 'eneko@example.com', devices: ['Purificador salón'] });
    assert.equal(cloud.calls.length, calls, 'no second trip to Philips');
    assert.equal(philipsAccountState(ctx.docs).connected, true);
  });
});

test('listing shows the live mode, and a purifier that does not answer stays unknown without breaking the list', async () => {
  await withPhilips(async (ctx, _cloud, purifier) => {
    await connected(ctx);
    purifier.state.power = true;
    purifier.state.mode = 'sleep';
    const [live] = await homeAdapters.philips.list(ctx);
    assert.equal(live?.state, 'sleep');
    assert.equal(live?.mode, 'sleep');
    philipsTransport.mqtt = async () => {
      throw new Error('sin respuesta');
    };
    const [silent] = await homeAdapters.philips.list(ctx);
    assert.equal(silent?.name, 'Purificador salón');
    assert.equal(silent?.state, 'unknown');
    assert.equal(silent?.mode, undefined);
  });
});

test('one dropped connection to Philips is retried, not handed to him as fetch failed', async () => {
  await withPhilips(async (ctx, cloud) => {
    let dropped = false;
    const real = cloud.fetch;
    philipsTransport.fetch = async (url, init) => {
      if (!dropped && String(url).endsWith('/accounts.auth.otp.email.login')) {
        dropped = true;
        throw new TypeError('fetch failed');
      }
      return real(url, init);
    };
    await requestPhilipsOtp(ctx.docs, 'eneko@example.com');
    const done = await connectPhilips(ctx.docs, 'eneko@example.com', '123456');
    assert.deepEqual(done.devices, ['Purificador salón']);
    assert.equal(philipsAccountState(ctx.docs).connected, true);
  });
});
