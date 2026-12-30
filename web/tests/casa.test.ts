import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { GET as look, POST as tell } from '../src/app/api/casa/route.ts';
import { DELETE as forget, GET as seeHa, POST as connectHa } from '../src/app/api/home-assistant/route.ts';
import { GET as seeMeross } from '../src/app/api/meross/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { colorOf, HOME_ACTIONS, howIs, reached, type HomeAction, type HomeDevice, type HomeOrder } from '../src/lib/casa.ts';
import { mayWrite } from '../src/server/agentTools.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { connectHomeAssistant, disconnectHomeAssistant, haTransport, homeAssistantReady, NO_HOGAR, type HaEntity } from '../src/server/hogar.ts';
import { askHome, findDevices, harmless, homeAdapters, listHome, policyFor, runHome, waitingToGoOff } from '../src/server/homeDevices.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { findTool, runTool } from '../src/server/tools/index.ts';
import { EMAIL, NOW, PASSWORD, token, World } from './fakes.ts';

const request = (where: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') =>
  new Request(`https://helen.example${where}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const json = async (response: Response) => ({ status: response.status, body: (await response.json()) as any });

const TOKEN = 'token-de-larga-duracion-de-prueba';
const HOUSE = 'https://casa.ejemplo.ui.nabu.casa';
const real = { ...haTransport };

/** A Home Assistant with one of each, with the attributes that the real one gives them. */
const entity = (entity_id: string, state: string, friendly_name: string, attributes: object = {}): HaEntity => ({ entity_id, state, attributes: { friendly_name, ...attributes } });
const ONE_OF_EACH = () => [
  // The one that a list cut at a hundred would leave out: a real house has hundreds of these before its lights.
  ...Array.from({ length: 150 }, (_, i) => entity(`sensor.bateria_${i}`, '80', `Batería ${i}`, { device_class: 'battery', unit_of_measurement: '%' })),
  entity('sun.sun', 'below_horizon', 'Sol'),
  entity('light.salon', 'on', 'Luz del salón', { supported_color_modes: ['color_temp', 'hs'], color_mode: 'hs', brightness: 128, rgb_color: [255, 136, 0] }),
  entity('light.pasillo', 'off', 'Luz del pasillo', { supported_color_modes: ['onoff'] }),
  entity('switch.cafetera', 'off', 'Cafetera'),
  entity('switch.estufa', 'off', 'Estufa'),
  entity('climate.salon', 'off', 'Termostato', { temperature: 19, current_temperature: 17.5, current_humidity: 55 }),
  entity('cover.persiana', 'open', 'Persiana del cuarto', { device_class: 'shutter', current_position: 60 }),
  entity('cover.garaje', 'closed', 'Garaje', { device_class: 'garage' }),
  entity('lock.entrada', 'locked', 'Cerradura de la entrada'),
  entity('valve.agua', 'open', 'Llave del agua'),
  entity('fan.techo', 'on', 'Ventilador', { percentage: 33 }),
  entity('media_player.tele', 'playing', 'Tele', { volume_level: 0.2 }),
  entity('vacuum.robot', 'docked', 'Aspirador'),
  entity('scene.cine', '2026-12-20T20:00:00+00:00', 'Cine'),
  entity('sensor.temperatura', '21.4', 'Temperatura del cuarto', { device_class: 'temperature', unit_of_measurement: '°C' }),
  entity('sensor.consumo', '1.2', 'Consumo de la casa', { device_class: 'power', unit_of_measurement: 'kW' }),
  entity('binary_sensor.ventana', 'on', 'Ventana de la cocina', { device_class: 'window' }),
  entity('binary_sensor.humo', 'unavailable', 'Detector de humo', { device_class: 'smoke' }),
];

/** What the real one does with each service. */
function fakeHome() {
  const all = new Map(ONE_OF_EACH().map((one) => [one.entity_id, one]));
  const asked: Array<{ service: string; body: any }> = [];
  const wrong = { status: 200, stubborn: false };
  const DOES: Record<string, (one: HaEntity, body: any) => void> = {
    turn_on: (one) => void (one.state = one.entity_id.startsWith('climate') ? 'heat' : 'on'),
    turn_off: (one) => void (one.state = 'off'),
    open_cover: (one) => void (one.state = 'opening'),
    close_cover: (one) => void (one.state = 'closing'),
    set_cover_position: (one, { position }) => void (one.attributes!.current_position = position),
    unlock: (one) => void (one.state = 'unlocked'),
    lock: (one) => void (one.state = 'locked'),
    set_temperature: (one, { temperature }) => void (one.attributes!.temperature = temperature),
    set_percentage: (one, { percentage }) => void (one.attributes!.percentage = Math.ceil(percentage / 33) * 33),
    volume_set: (one, { volume_level }) => void (one.attributes!.volume_level = volume_level),
    start: (one) => void (one.state = 'cleaning'),
    return_to_base: (one) => void (one.state = 'returning'),
  };
  haTransport.fetch = async (url, init) => {
    const { origin, pathname } = new URL(url);
    assert.equal(init.redirect, 'error', 'his token is never carried to another place');
    if (new Headers(init.headers).get('authorization') !== `Bearer ${TOKEN}`) return new Response('401: Unauthorized', { status: 401 });
    if (wrong.status !== 200) return new Response('', { status: wrong.status });
    if (origin !== HOUSE) return new Response('<html>otra cosa</html>');
    if (pathname === '/api/states') return Response.json([...all.values()]);
    const [, , what, domain, service] = pathname.split('/');
    if (what === 'states') return all.has(domain!) ? Response.json(all.get(domain!)) : new Response('', { status: 404 });
    const body = JSON.parse(String(init.body));
    asked.push({ service: `${domain}.${service}`, body });
    const one = all.get(body.entity_id)!;
    if (service === 'turn_on' && 'brightness_pct' in body) one.attributes!.brightness = Math.round(body.brightness_pct * 2.55);
    if (!wrong.stubborn) DOES[service!]?.(one, body);
    return Response.json([one]);
  };
  return { all, asked, wrong };
}

let cookie: string;
const his = async (said = '', now = NOW): Promise<Context> => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid', channel: 'web', said });
};
beforeEach(async () => {
  new World();
  cookie = (await signIn(request('/api/session', { email: EMAIL, password: PASSWORD }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});
afterEach(() => void Object.assign(haTransport, real));

// ---------------------------------------------------------------- lo que es común a todos

test('a colour said in his words, and one that is not known is not made up', () => {
  assert.deepEqual(colorOf('Azul'), { rgb: [0, 0, 255] });
  assert.deepEqual(colorOf('la luz roja'), { rgb: [255, 0, 0] });
  assert.deepEqual(colorOf('#ff8800'), { rgb: [255, 136, 0] });
  assert.deepEqual([colorOf('blanco cálido'), colorOf('fría'), colorOf('3000K'), colorOf('blanco')], [{ kelvin: 2700 }, { kelvin: 6500 }, { kelvin: 3000 }, { kelvin: 4000 }]);
  assert.deepEqual([colorOf('bonito'), colorOf(''), colorOf(undefined)], [undefined, undefined, undefined]);
});

test('how it is agrees with what it is', () => {
  const said = (name: string, state = 'off') => howIs({ name, state, kind: 'switch' });
  assert.deepEqual(['Estufa', 'Luz del salón', 'Luces del jardín', 'Persianas', 'Tele', 'Calefacción'].map((name) => said(name)), ['apagada', 'apagada', 'apagadas', 'apagadas', 'apagada', 'apagada']);
  assert.deepEqual(['Garaje', 'Enchufes', 'Radiador de la cocina', 'Climatizador', 'Clima salón', 'mss310'].map((name) => said(name)), ['apagado', 'apagados', 'apagado', 'apagado', 'apagado', 'apagado']);
  assert.equal(howIs({ state: 'on', kind: 'switch' }), 'encendido');
});

test('what cannot be read is never a yes', () => {
  const after = (state: string, action: HomeAction, more: object = {}) => reached({ state, ...more }, { action, ...more });
  for (const action of HOME_ACTIONS) assert.deepEqual([after('unknown', action), after('unavailable', action), after('', action)], ['unknown', 'unknown', 'unknown'], action);
  assert.deepEqual([after('off', 'turn_on'), after('on', 'turn_off'), after('closed', 'open'), after('unlocked', 'close')], ['mismatch', 'mismatch', 'mismatch', 'mismatch']);
  assert.deepEqual([after('opening', 'open'), after('locked', 'close'), after('docked', 'turn_off'), after('heat', 'turn_on')], ['verified', 'verified', 'verified', 'verified']);
  assert.equal(reached({ state: 'heat', target: 19 }, { action: 'set_temperature', temperature: 21 }), 'mismatch');
  assert.equal(reached({ state: 'off', target: 21 }, { action: 'set_temperature', temperature: 21 }), 'mismatch', 'with its temperature and off it does not heat');
  assert.equal(reached({ state: 'on' }, { action: 'set_level', level: 40 }), 'unknown', 'one that does not say its level');
});

test('what opens the house, a plug and a scene are for him to say; turning off never is, except a door that comes down on what is under it', () => {
  const risk = (kind: HomeDevice['kind'], action: HomeAction) => policyFor(kind, action, {}).risk;
  assert.deepEqual(['door', 'lock'].map((kind) => risk(kind as 'door', 'open')), ['approval', 'approval']);
  assert.deepEqual(['switch', 'scene', 'other'].map((kind) => risk(kind as 'switch', 'turn_on')), ['approval', 'approval', 'approval']);
  assert.deepEqual(['light', 'cover', 'fan', 'media', 'vacuum', 'heater'].map((kind) => risk(kind as 'light', kind === 'cover' ? 'open' : 'turn_on')), Array(6).fill('execute'));
  assert.deepEqual([harmless('turn_off', 'heater'), harmless('stop', 'door'), harmless('close', 'cover'), harmless('close', 'door'), harmless('open', 'cover')], [true, true, true, false, false]);
  assert.deepEqual([policyFor('heater', 'turn_on', {}).minutes, policyFor('light', 'turn_on', {}).minutes, policyFor('light', 'turn_on', { minutes: 600 }).minutes], [45, 0, 600]);
  assert.throws(() => policyFor('light', 'turn_on', { minutes: 3000 }), /como mucho para dentro de un día/);
  assert.throws(() => policyFor('light', 'set_temperature', { temperature: 20 }), /Solo un termostato/);
});

// ---------------------------------------------------------------- Home Assistant

test('everything of any brand comes in through Home Assistant: what each thing is, what it takes and how it is', async () => {
  fakeHome();
  const ctx = await his();
  await connectHomeAssistant(ctx, HOUSE, TOKEN);
  const { devices, failures } = await listHome(ctx, { live: true });
  assert.deepEqual(failures, []);
  assert.deepEqual(
    devices.map((one) => [one.name, one.kind, howIs(one)]),
    [
      ['Luz del salón', 'light', 'encendida al 50 %'],
      ['Luz del pasillo', 'light', 'apagada'],
      ['Cafetera', 'switch', 'apagada'],
      ['Estufa', 'heater', 'apagada'],
      ['Termostato', 'climate', 'apagado, 17,5 °C, 55 % de humedad'],
      ['Persiana del cuarto', 'cover', 'abierta al 60 %'],
      ['Garaje', 'door', 'cerrado'],
      ['Cerradura de la entrada', 'lock', 'con el cierre echado'],
      ['Llave del agua', 'door', 'abierto'],
      ['Ventilador', 'fan', 'encendido al 33 %'],
      ['Tele', 'media', 'sonando al 20 %'],
      ['Aspirador', 'vacuum', 'en su base'],
      ['Cine', 'scene', 'lista'],
      ['Temperatura del cuarto', 'sensor', '21,4 °C'],
      ['Consumo de la casa', 'sensor', '1.2, gasta 1200 W'],
      ['Ventana de la cocina', 'sensor', 'abierta'],
      ['Detector de humo', 'sensor', 'sin conexión'],
    ],
  );
  const can = (name: string) => devices.find((one) => one.name === name)!.can;
  assert.deepEqual([can('Luz del salón').includes('set_color'), can('Luz del pasillo')], [true, ['turn_on', 'turn_off']], 'one that only goes on and off does not offer more');
  assert.deepEqual(can('Detector de humo'), []);
});

test('each order is the service that it is in Home Assistant, with what it needs and nothing else', async () => {
  const { asked } = fakeHome();
  const ctx = await his();
  await connectHomeAssistant(ctx, HOUSE, TOKEN);
  const run = async (order: Omit<HomeOrder, 'entityId'> & { entityId: string }) => howIs((await runHome(ctx, 'eneko', order)).device);
  const said: Array<[Parameters<typeof run>[0], string, object, string]> = [
    [{ entityId: 'light.salon', action: 'set_level', level: 40 }, 'light.turn_on', { brightness_pct: 40 }, 'encendida al 40 %'],
    [{ entityId: 'light.salon', action: 'set_color', color: 'azul' }, 'light.turn_on', { rgb_color: [0, 0, 255] }, 'encendida al 40 %'],
    [{ entityId: 'light.salon', action: 'set_color', color: 'cálida' }, 'light.turn_on', { color_temp_kelvin: 2700 }, 'encendida al 40 %'],
    [{ entityId: 'cover.persiana', action: 'open' }, 'cover.open_cover', {}, 'abriéndose al 60 %'],
    [{ entityId: 'cover.persiana', action: 'set_level', level: 20 }, 'cover.set_cover_position', { position: 20 }, 'abriéndose al 20 %'],
    [{ entityId: 'lock.entrada', action: 'open' }, 'lock.unlock', {}, 'sin el cierre echado'],
    [{ entityId: 'fan.techo', action: 'set_level', level: 60 }, 'fan.set_percentage', { percentage: 60 }, 'encendido al 66 %'],
    [{ entityId: 'media_player.tele', action: 'set_level', level: 35 }, 'media_player.volume_set', { volume_level: 0.35 }, 'sonando al 35 %'],
    [{ entityId: 'vacuum.robot', action: 'turn_on' }, 'vacuum.start', {}, 'limpiando'],
    [{ entityId: 'vacuum.robot', action: 'turn_off' }, 'vacuum.return_to_base', {}, 'volviendo a su base'],
    [{ entityId: 'scene.cine', action: 'turn_on' }, 'scene.turn_on', {}, 'lista'],
  ];
  for (const [order, service, data, how] of said) {
    assert.equal(await run(order), how, service);
    assert.deepEqual(asked.at(-1), { service, body: { entity_id: order.entityId, ...data } });
  }
  // One that was off takes the temperature and stays off: it is turned on, and its time is counted.
  assert.equal(await run({ entityId: 'climate.salon', action: 'set_temperature', temperature: 21 }), 'encendido, 17,5 °C, puesto a 21 °C, 55 % de humedad');
  assert.deepEqual(asked.slice(-2).map(({ service }) => service), ['climate.set_temperature', 'climate.turn_on']);
  assert.deepEqual(waitingToGoOff(ctx.docs).map(({ entityId }) => entityId), ['climate.salon']);
  await assert.rejects(run({ entityId: 'light.pasillo', action: 'set_color', color: 'azul' }), /Luz del pasillo no puede cambiar de color/);
  await assert.rejects(run({ entityId: 'sensor.temperatura', action: 'turn_on' }), /solo se puede mirar/);
  await assert.rejects(run({ entityId: 'climate.salon', action: 'set_temperature', temperature: 35 }), /5–26 °C/);
});

test('one that says yes and stays as it was is not done', async () => {
  const { wrong } = fakeHome();
  const ctx = await his();
  await connectHomeAssistant(ctx, HOUSE, TOKEN);
  wrong.stubborn = true;
  await assert.rejects(runHome(ctx, 'eneko', { entityId: 'light.pasillo', action: 'turn_on' }), /No he podido comprobar que Luz del pasillo haya cambiado: consta «apagada»/);
});

test('it is connected with its address and a token, tried first and kept sealed; what is not right connects nothing', async () => {
  const { wrong } = fakeHome();
  const ctx = await his();
  const kept = () => JSON.stringify(ctx.docs.read('hogar', NO_HOGAR));
  await assert.rejects(connectHomeAssistant(ctx, 'http://casa.ejemplo.es', TOKEN), /tiene que ser https/, 'his token would go in clear');
  await assert.rejects(connectHomeAssistant(ctx, 'https://user:clave@casa.ejemplo.es', TOKEN), /no me cuadra/);
  await assert.rejects(connectHomeAssistant(ctx, HOUSE, 'un-token-que-no-es'), /rechaza el token/);
  await assert.rejects(connectHomeAssistant(ctx, 'https://otra-pagina.example', TOKEN), /no es un Home Assistant/);
  wrong.status = 502;
  await assert.rejects(connectHomeAssistant(ctx, HOUSE, TOKEN), /ha contestado 502/);
  wrong.status = 200;
  assert.equal(homeAssistantReady(ctx).ready, false);

  assert.deepEqual(await connectHomeAssistant(ctx, `${HOUSE}/lovelace/0`, ` ${TOKEN} `), { url: HOUSE });
  assert.deepEqual(homeAssistantReady(ctx), { ready: true, url: HOUSE });
  assert.ok(!kept().includes(TOKEN) && !kept().includes('nabu'), 'neither its token nor its address in clear');
  assert.equal((await listHome(await his())).devices.length, 17, 'and the next time she opens it by herself');
  await disconnectHomeAssistant(ctx);
  assert.equal(homeAssistantReady(ctx).ready, false);

  haTransport.fetch = async () => Promise.reject(new TypeError('fetch failed'));
  await assert.rejects(connectHomeAssistant(ctx, 'http://192.168.1.50:8123', TOKEN), /solo existe dentro de tu casa y yo estoy fuera/);
});

test('one of the two that does not answer does not hide the other, and it is said', async () => {
  fakeHome();
  const ctx = await his();
  await connectHomeAssistant(ctx, HOUSE, TOKEN);
  const { meross } = homeAdapters;
  const was = { ...meross };
  Object.assign(meross, { available: () => ({ ready: true }), list: async () => Promise.reject(new Error('Meross no contesta.')) });
  try {
    const { devices, failures } = await listHome(ctx);
    assert.deepEqual([devices.length, failures], [17, ['Meross no contesta.']]);
    await assert.rejects(findDevices(ctx, 'la tostadora'), /¿Cuál\?.*Meross no contesta/);
  } finally {
    Object.assign(meross, was);
  }
});

// ---------------------------------------------------------------- hablando

test('in his words: a colour, a level, several at once, and the garage waits for his yes', async () => {
  const { all, asked } = fakeHome();
  await connectHomeAssistant(await his(), HOUSE, TOKEN);
  const says = async (said: string, args: object) => runTool('casa_conectada', args, await his(said));
  assert.equal((await says('pon la luz del salón azul', { hacer: 'color', entidad: 'la luz del salón', color: 'azul' })).done, 'Luz del salón: encendida al 50 %.');
  assert.equal((await says('baja la persiana del cuarto al 20', { hacer: 'nivel', entidad: 'la persiana del cuarto', nivel: 20 })).done, 'Persiana del cuarto: abierta al 20 %.');
  assert.equal((await says('apaga las luces', { hacer: 'apagar', entidad: 'las luces' })).done, 'Luz del salón: apagada. Luz del pasillo: apagada.');
  const garage = await says('abre el garaje', { hacer: 'abrir', entidad: 'el garaje' });
  assert.deepEqual([garage.ask!.question, garage.ask!.detail, garage.done], ['¿Abro Garaje?', 'Se queda abierto hasta que se cierre.', undefined]);
  assert.equal(all.get('cover.garaje')!.state, 'closed');
  assert.equal(asked.some(({ body }) => body.entity_id === 'cover.garaje'), false);
  // Several plugs with one sentence is not an order that is understood.
  assert.match(JSON.stringify((await says('enciende todo', { hacer: 'encender', entidad: 'todo' })).result), /de uno en uno/);
  assert.equal(askHome({ adapter: 'home_assistant', entityId: 'scene.cine', name: 'Cine', kind: 'scene', state: 'x', can: [] }, { entityId: 'scene.cine', action: 'turn_on' }, 0).detail, 'Hace todo lo que lleve dentro.');
});

test('with nothing connected she offers to connect it, and she does not talk about what is not there', async () => {
  const reply = await runTool('casa_conectada', { hacer: 'encender', entidad: 'la luz' }, await his('enciende la luz'));
  assert.match(JSON.stringify(reply), /No hay nada de tu casa conectado/);
  assert.deepEqual(reply.cards, [{ kind: 'connect', what: 'meross' }]);
});

test('an assistant without the permission of the house does not move it, however many others it has', async () => {
  const tool = findTool('casa_conectada')!;
  const agent = (scopes: string[]) => ({ keyId: 'k', name: 'Muse', scopes }) as never;
  for (const hacer of ['encender', 'apagar', 'abrir', 'cerrar', 'nivel', 'color', 'temperatura', 'apagar_en']) {
    assert.equal(mayWrite(tool, { hacer, entidad: 'x' }, agent(['tools:read', 'tools:write', 'devices:control'])), false, hacer);
    assert.equal(mayWrite(tool, { hacer, entidad: 'x' }, agent(['home:control'])), true, hacer);
  }
});

// ---------------------------------------------------------------- las rutas de la pantalla

test('the screen sees the house and moves it, only his and only from Helen', async () => {
  const { all } = fakeHome();
  const connect = (body: object, headers: Record<string, string> = { cookie }) => connectHa(request('/api/home-assistant', body, headers), undefined);
  assert.equal((await connect({ url: HOUSE, token: TOKEN }, {})).status, 401);
  assert.equal((await connect({ url: HOUSE, token: TOKEN }, { cookie, origin: 'https://malo.example' })).status, 403);
  assert.equal((await connect({ url: HOUSE, token: 'corto' })).status, 400);
  const wrong = await json(await connect({ url: HOUSE, token: 'un-token-que-no-es' }));
  assert.deepEqual([wrong.status, /rechaza el token/.test(JSON.stringify(wrong.body))], [409, true]);
  assert.deepEqual((await json(await connect({ url: HOUSE, token: TOKEN }))).body, { url: HOUSE });
  const state = await json(await seeHa(request('/api/home-assistant', undefined, { cookie }), undefined));
  assert.deepEqual(state.body, { connected: true, url: HOUSE, fromServer: false });

  for (const route of [look, seeHa, seeMeross]) assert.equal((await route(request('/x'), undefined)).status, 401);
  const house = async () => (await json(await look(request('/api/casa', undefined, { cookie }), undefined))).body;
  const { devices, failures } = await house();
  assert.deepEqual([devices.length, failures], [17, []]);

  const move = async (body: object, headers: Record<string, string> = { cookie }) => json(await tell(request('/api/casa', body, headers), undefined));
  const heater = await move({ entityId: 'switch.estufa', action: 'turn_on', minutes: 30 });
  assert.match(heater.body.said, /^Estufa: encendida, y se apaga sola a las \d\d:\d\d\.$/);
  assert.equal((await house()).devices.find(({ name }: HomeDevice) => name === 'Estufa').offAt, heater.body.device.offAt);
  assert.match(JSON.stringify((await move({ entityId: 'switch.estufa', action: 'turn_on', minutes: 500 })).body), /120 minutos/);
  assert.equal((await move({ entityId: 'switch.estufa', action: 'turn_off' })).body.device.offAt, undefined);
  assert.equal((await move({ entityId: 'cover.garaje', action: 'open' })).body.device.state, 'opening', 'his own tap is his yes');
  assert.equal((await move({ entityId: 'light.salon', action: 'explotar' })).status, 400);
  assert.equal((await move({ entityId: 'light.salon', action: 'turn_on', de_mas: 1 })).status, 400);
  assert.equal((await move({ entityId: 'light.salon', action: 'turn_off' }, { cookie, origin: 'https://malo.example' })).status, 403);
  assert.equal(all.get('light.salon')!.state, 'on');

  assert.equal((await forget(request('/api/home-assistant', undefined, { cookie }, 'DELETE'), undefined)).status, 200);
  assert.deepEqual(await house(), { devices: [], failures: [] });
});

test('switched off in Control, the screen does not go round the back', async () => {
  fakeHome();
  await connectHomeAssistant(await his(), HOUSE, TOKEN);
  await setFeature(await his(), 'casa_conectada', false);
  const reply = await json(await tell(request('/api/casa', { entityId: 'light.salon', action: 'turn_off' }, { cookie }), undefined));
  assert.deepEqual([reply.status, /está apagada/.test(JSON.stringify(reply.body))], [409, true]);
});
