/**
 * Home devices behind one adapter boundary: Home Assistant (his own instance), Meross direct (his cloud account,
 * unofficial protocol: meross.ts) and Alexa tomorrow (Smart Home skill with account linking, not connected yet).
 * The policy lives here, not in the adapters: a lamp is low risk, a heater is not, and a door opens his house.
 *
 * Heater rules, fixed in code: turning it on or setting a temperature is done when he asks for it, with a bounded run
 * time and a bounded temperature, and it always leaves an auto-off timer. Turning off, closing and stopping are always
 * allowed. A plug may feed anything and a scene may do anything, so those wait for his yes, and so does opening a door.
 * A state that cannot be read back is `unknown`, never success.
 */
import { z } from 'zod';
import { agree, colorOf, hexOf, HOME_ACTIONS, howIs, reached, type AdapterId, type DeviceKind, type HomeAction, type HomeDevice, type HomeOrder } from '../lib/casa.ts';
import { capError } from './capabilities.ts';
import { newId } from './crypto.ts';
import { noteDown } from './docs.ts';
import { haService, haState, haStates, homeAssistantReady, type HaEntity } from './hogar.ts';
import { merossChannel, merossDevices, merossDo, merossLetGo, merossReady, merossState, merossStates } from './meross.ts';
import { merossIs, type MerossChannel, type MerossReading } from './merossDevices.ts';
import { likeness } from './tasks.ts';
import { clock, DAY, MINUTE } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

export type { AdapterId, DeviceKind, HomeAction, HomeDevice, HomeOrder } from '../lib/casa.ts';

export interface HomeTimer {
  id: string;
  adapter: AdapterId;
  entityId: string;
  offAt: string;
  createdAt: string;
  /** failed: a whole day trying and it never read back as off. */
  status: 'pending' | 'done' | 'failed';
  /** How it is called, to say it. */
  name?: string;
  /** The device keeps it too, by its own means: it goes off even if nobody here can tell it. */
  itself?: boolean;
  error?: string;
}

export interface HomeDevicesDoc {
  timers: HomeTimer[];
  audit: Array<{ at: string; actor: string; action: string; entityId?: string; ok: boolean; detail?: string }>;
}
export const NO_HOME_DEVICES: HomeDevicesDoc = { timers: [], audit: [] };

export const HEATER_MAX_MINUTES = 120;
export const HEATER_DEFAULT_MINUTES = 45;
export const HEATER_MAX_TEMPERATURE = 26;
export const HEATER_MIN_TEMPERATURE = 5;
/** For what does not heat: as long as he wants, up to a day. */
export const MAX_MINUTES = 24 * 60;

/** An order as it comes from outside. What each device takes of it is seen later, with the device. */
export const homeOrder = z.object({
  adapter: z.enum(['home_assistant', 'meross', 'alexa']).optional(),
  entityId: z.string().trim().min(3).max(120),
  action: z.enum(HOME_ACTIONS),
  minutes: z.number().min(1).max(MAX_MINUTES).optional(),
  temperature: z.number().min(0).max(40).optional(),
  level: z.number().min(0).max(100).optional(),
  color: z.string().trim().min(2).max(40).optional(),
});

const HEATS = /estufa|calefac|heater|radiador|brasero|chimenea|pellet/;
/** What can have a heater behind it, however it is called by its maker. */
const MAY_HEAT: ReadonlySet<DeviceKind> = new Set(['switch', 'climate', 'light', 'fan', 'other']);
const heats = (kind: DeviceKind, words: string): DeviceKind => (MAY_HEAT.has(kind) && HEATS.test(fold(words)) ? 'heater' : kind);

export const kindOf = (entityId: string, name = ''): DeviceKind => heats(DOMAINS[entityId.split('.')[0]!]?.kind ?? 'other', `${entityId} ${name}`);

export interface PolicyDecision {
  risk: 'execute' | 'approval';
  minutes: number;
  temperature?: number;
  why: string;
}

/** It leaves things calmer than they were, so it does not matter whose idea it is. A garage door that comes down does move. */
export const harmless = (action: HomeAction, kind: DeviceKind): boolean => action === 'turn_off' || action === 'stop' || (action === 'close' && kind !== 'door');
/** What anybody turns on and off without thinking about it. */
const EASY: ReadonlySet<DeviceKind> = new Set(['light', 'cover', 'fan', 'humidifier', 'media', 'vacuum']);

const minutesUpTo = (minutes: number, max: number, message: string): number => {
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > max) throw capError(400, 'limit_exceeded', message, { maxMinutes: max });
  return Math.round(minutes);
};
const heaterMinutes = (minutes = HEATER_DEFAULT_MINUTES): number =>
  minutesUpTo(minutes, HEATER_MAX_MINUTES, `La estufa/calefacción se enciende como mucho ${HEATER_MAX_MINUTES} minutos seguidos, con apagado automático.`);
const anyMinutes = (minutes: number): number => minutesUpTo(minutes, MAX_MINUTES, 'El apagado se programa como mucho para dentro de un día.');
const isHeater = (kind: DeviceKind): boolean => kind === 'heater' || kind === 'climate';

/** The fixed rules. A heater that is on without a timer is the failure this exists to prevent. */
export function policyFor(kind: DeviceKind, action: HomeAction, input: Pick<HomeOrder, 'minutes' | 'temperature'>): PolicyDecision {
  if (['turn_off', 'close', 'stop'].includes(action)) return { risk: 'execute', minutes: 0, why: 'Apagar, cerrar y parar siempre se puede, sin aprobación.' };
  if (isHeater(kind)) {
    const { temperature } = input;
    const minutes = heaterMinutes(input.minutes);
    if (temperature !== undefined && (temperature < HEATER_MIN_TEMPERATURE || temperature > HEATER_MAX_TEMPERATURE))
      throw capError(400, 'limit_exceeded', `Temperatura fuera de límites (${HEATER_MIN_TEMPERATURE}–${HEATER_MAX_TEMPERATURE} °C).`, {
        minTemperature: HEATER_MIN_TEMPERATURE,
        maxTemperature: HEATER_MAX_TEMPERATURE,
      });
    return { risk: 'execute', minutes, ...(temperature !== undefined ? { temperature } : {}), why: 'Estufa/calefacción: directo cuando Eneko lo pide, tiempo acotado y apagado automático.' };
  }
  if (action === 'set_temperature') throw capError(400, 'validation_failed', 'Solo un termostato/estufa acepta temperatura.');
  if (kind === 'door' || kind === 'lock') return { risk: 'approval', minutes: 0, why: 'Abrir una puerta, un cierre o una llave de paso lo aprueba Eneko.' };
  const minutes = action === 'turn_on' && input.minutes !== undefined ? anyMinutes(input.minutes) : 0;
  if (EASY.has(kind)) return { risk: 'execute', minutes, why: 'Es de bajo riesgo y reversible.' };
  return { risk: 'approval', minutes, why: 'Un enchufe, una escena u otro aparato puede hacer cualquier cosa: lo aprueba Eneko.' };
}

export interface HomeAdapter {
  id: AdapterId;
  available(ctx: ToolContext): { ready: boolean; reason?: string };
  /** What there is. `live`: and how each one is, asked to the devices. `fresh`: with what he has added since. */
  list(ctx: ToolContext, options?: { live?: boolean; fresh?: boolean }): Promise<HomeDevice[]>;
  /** What it is and what it can do. How it is may not come: for that, `state`. */
  about(ctx: ToolContext, entityId: string): Promise<HomeDevice>;
  state(ctx: ToolContext, entityId: string): Promise<HomeDevice>;
  /** Does it and reads it back. `itself`: the device keeps by its own means when it goes off. */
  apply(ctx: ToolContext, order: HomeOrder): Promise<{ device: HomeDevice; itself?: boolean }>;
  /** It is told to forget when it went off by itself: he has given another hour. */
  letGo?(ctx: ToolContext, entityId: string): Promise<void>;
}

// ---------------------------------------------------------------- Home Assistant

type Service = readonly [name: string, data?: (order: HomeOrder) => object];
const ON_OFF = { turn_on: ['turn_on'], turn_off: ['turn_off'] } as const satisfies Partial<Record<HomeAction, Service>>;
const paint = ({ level, color }: HomeOrder): object => {
  const tint = colorOf(color);
  return { ...(level === undefined ? {} : { brightness_pct: level }), ...(tint ? ('rgb' in tint ? { rgb_color: tint.rgb } : { color_temp_kelvin: tint.kelvin }) : {}) };
};
const GO = { kind: 'scene', does: { turn_on: ['turn_on'] } } as const;
const PRESS = { kind: 'scene', does: { turn_on: ['press'] } } as const;

/** Every domain of his Home Assistant that makes sense to ask for, whoever makes the device: what it is and the service that does each thing. */
const DOMAINS: Record<string, { kind: DeviceKind; does: Partial<Record<HomeAction, Service>> }> = {
  light: { kind: 'light', does: { turn_on: ['turn_on', paint], turn_off: ['turn_off'], set_level: ['turn_on', paint], set_color: ['turn_on', paint] } },
  switch: { kind: 'switch', does: ON_OFF },
  input_boolean: { kind: 'switch', does: ON_OFF },
  climate: { kind: 'climate', does: { ...ON_OFF, set_temperature: ['set_temperature', ({ temperature }) => ({ temperature })] } },
  water_heater: { kind: 'heater', does: ON_OFF },
  humidifier: { kind: 'humidifier', does: ON_OFF },
  fan: { kind: 'fan', does: { ...ON_OFF, set_level: ['set_percentage', ({ level }) => ({ percentage: level })] } },
  cover: { kind: 'cover', does: { open: ['open_cover'], close: ['close_cover'], stop: ['stop_cover'], set_level: ['set_cover_position', ({ level }) => ({ position: level })] } },
  valve: { kind: 'door', does: { open: ['open_valve'], close: ['close_valve'], stop: ['stop_valve'] } },
  lock: { kind: 'lock', does: { open: ['unlock'], close: ['lock'] } },
  media_player: { kind: 'media', does: { ...ON_OFF, stop: ['media_stop'], set_level: ['volume_set', ({ level = 0 }) => ({ volume_level: level / 100 })] } },
  vacuum: { kind: 'vacuum', does: { turn_on: ['start'], turn_off: ['return_to_base'], stop: ['stop'] } },
  scene: GO,
  script: GO,
  button: PRESS,
  input_button: PRESS,
  sensor: { kind: 'sensor', does: {} },
  binary_sensor: { kind: 'sensor', does: {} },
};
const domainOf = (entityId: string): string => entityId.split('.')[0]!;

/** What a sensor that only says yes or no is saying. The rest of the sensors of a house are of no use to him in a list. */
const YES_NO: Record<string, readonly [yes: string, no: string]> = {
  door: ['open', 'closed'],
  window: ['open', 'closed'],
  garage_door: ['open', 'closed'],
  opening: ['open', 'closed'],
  smoke: ['¡humo!', 'sin humo'],
  gas: ['¡gas!', 'sin gas'],
  carbon_monoxide: ['¡monóxido de carbono!', 'sin monóxido de carbono'],
  moisture: ['¡hay agua!', 'seco'],
  motion: ['hay movimiento', 'sin movimiento'],
  occupancy: ['hay alguien', 'no hay nadie'],
  presence: ['hay alguien', 'no hay nadie'],
};
const MEASURES = ['temperature', 'humidity', 'power'];
const useful = ({ entity_id: id, attributes }: HaEntity): boolean => {
  const { kind } = DOMAINS[domainOf(id)] ?? {};
  const what = String(attributes?.device_class);
  return kind === 'sensor' ? what in YES_NO || MEASURES.includes(what) : Boolean(kind);
};

const numberIn = (value: unknown): number | undefined => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value));
const perCent = (value: unknown, of = 100): number | undefined => {
  const read = numberIn(value);
  return read === undefined ? undefined : Math.round((read / of) * 100);
};
/** Only what is known: an absent number is not a zero. */
const known = <T extends object>(values: T): T => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as T;

const view = (entity: HaEntity): HomeDevice => {
  const { entity_id: entityId, attributes: says = {} } = entity;
  const domain = domainOf(entityId);
  const { does = {} } = DOMAINS[domain] ?? {};
  const name = String(says.friendly_name ?? entityId);
  const what = String(says.device_class);
  const kind = domain === 'cover' && /^(?:garage|door|gate)$/.test(what) ? 'door' : kindOf(entityId, name);
  const state = entity.state || 'unknown';
  const lit = Array.isArray(says.supported_color_modes) ? (says.supported_color_modes as string[]) : undefined;
  const can = (Object.keys(does) as HomeAction[]).filter((action) =>
    domain !== 'light' || !lit ? true : action === 'set_level' ? lit.some((mode) => mode !== 'onoff') : action === 'set_color' ? lit.some((mode) => mode !== 'onoff' && mode !== 'brightness') : true,
  );
  const told = state !== 'unknown' && state !== 'unavailable';
  const measured = domain === 'sensor' && told ? what : undefined;
  const unit = String(says.unit_of_measurement ?? '');
  return known({
    adapter: 'home_assistant' as const,
    entityId,
    name,
    kind,
    can,
    state: domain === 'binary_sensor' && told ? (YES_NO[what]?.[state === 'on' ? 0 : 1] ?? state) : measured && !MEASURES.includes(measured) ? `${state} ${unit}`.trim() : state,
    temperature: measured === 'temperature' ? numberIn(state) : domain === 'sensor' ? undefined : numberIn(says.current_temperature),
    target: domain === 'sensor' ? undefined : numberIn(says.temperature),
    humidity: measured === 'humidity' ? numberIn(state) : numberIn(says.current_humidity),
    watts: measured === 'power' ? (numberIn(state) ?? 0) * (unit === 'kW' ? 1000 : 1) : undefined,
    level: domain === 'light' ? perCent(says.brightness, 255) : domain === 'cover' ? numberIn(says.current_position) : domain === 'fan' ? numberIn(says.percentage) : domain === 'media_player' ? perCent(says.volume_level, 1) : undefined,
    color: domain === 'light' && Array.isArray(says.rgb_color) && says.color_mode !== 'color_temp' && says.color_mode !== 'brightness' ? hexOf(says.rgb_color as number[]) : undefined,
  });
};

// ---------------------------------------------------------------- Meross

/** Its name decides whether it heats, exactly as with Home Assistant: an «Estufa» on a plug is a heater. */
const merossView = (device: MerossChannel, reading: MerossReading): HomeDevice => {
  const { kind, can } = merossIs(device);
  return known({ adapter: 'meross' as const, entityId: device.entityId, name: device.name, kind: heats(kind, device.name), can, ...reading });
};

/** Some take a moment to tell their new state: they are asked twice before saying that it has not changed. */
async function settled(read: () => Promise<HomeDevice>, order: HomeOrder): Promise<HomeDevice> {
  const device = await read();
  if (reached(device, order) === 'verified') return device;
  await new Promise((done) => setTimeout(done, 700));
  return read();
}

const alexaUnavailable = (): never => {
  throw capError(
    501,
    'adapter_unavailable',
    'Alexa todavía no controla dispositivos desde aquí: la skill actual es de entrada (hablar con Helen desde el Echo). Falta una Smart Home skill con account linking, o Home Assistant con la integración de Alexa. No se ha tocado nada.',
    { adapter: 'alexa' },
  );
};

export const homeAdapters: Record<AdapterId, HomeAdapter> = {
  home_assistant: {
    id: 'home_assistant',
    available: (ctx) => {
      const ready = homeAssistantReady(ctx);
      return ready.ready ? { ready: true } : { ready: false, reason: ready.missing };
    },
    list: async (ctx) => (await haStates(ctx)).filter(useful).slice(0, 200).map(view),
    about: async (ctx, entityId) => view(await haState(ctx, entityId)),
    state: async (ctx, entityId) => view(await haState(ctx, entityId)),
    apply: async (ctx, order) => {
      const { entityId } = order;
      const domain = domainOf(entityId);
      const tell = async (action: HomeAction) => {
        const service = DOMAINS[domain]?.does[action];
        if (!service) throw capError(400, 'validation_failed', 'Ese aparato no sabe hacer eso.');
        return (await haService(ctx, domain, service[0], entityId, service[1]?.(order))).find((entity) => entity.entity_id === entityId);
      };
      const changed = await tell(order.action);
      // Read back: a service call that "worked" while the device stayed off is unknown, not success. It answers with what has changed.
      const read = async () => view(await haState(ctx, entityId));
      if (changed && reached(view(changed), order) === 'verified') return { device: view(changed) };
      if (order.action !== 'set_temperature') return { device: await settled(read, order) };
      // One that was off takes the temperature and stays off.
      if ((await read()).state === 'off') await tell('turn_on');
      return { device: await settled(read, order) };
    },
  },
  meross: {
    id: 'meross',
    available: (ctx) => {
      const ready = merossReady(ctx.docs);
      return ready.ready ? { ready: true } : { ready: false, reason: ready.reason };
    },
    // Without `live` nobody is asked how it is: Meross only knows whether it was online the day it was listed.
    list: async (ctx, { live, fresh } = {}) =>
      live ? (await merossStates(ctx.docs, fresh)).map(({ device, reading }) => merossView(device, reading)) : (await merossDevices(ctx.docs, fresh)).map((device) => merossView(device, { state: 'unknown' })),
    about: async (ctx, entityId) => merossView((await merossChannel(entityId, ctx.docs)).one, { state: 'unknown' }),
    state: async (ctx, entityId) => {
      const { device, reading } = await merossState(entityId, ctx.docs);
      return merossView(device, reading);
    },
    apply: async (ctx, order) => {
      const { device, reading, itself } = await merossDo(order, ctx.docs);
      return { device: merossView(device, reading), itself };
    },
    letGo: (ctx, entityId) => merossLetGo(entityId, ctx.docs),
  },
  alexa: {
    id: 'alexa',
    available: () => ({ ready: false, reason: 'Sin Smart Home skill con account linking; la skill actual solo recibe voz.' }),
    list: async () => alexaUnavailable(),
    about: async () => alexaUnavailable(),
    state: async () => alexaUnavailable(),
    apply: async () => alexaUnavailable(),
  },
};

export const adapterOf = (id: string): HomeAdapter => {
  const adapter = homeAdapters[id as AdapterId];
  if (!adapter) throw capError(400, 'validation_failed', `Adaptador desconocido: ${id}. Hay home_assistant, meross y alexa.`);
  return adapter;
};

/** The adapter an entityId belongs to, so «apagar meross:…» needs no adapter said out loud. */
export const adapterForEntity = (entityId: string, explicit?: AdapterId): HomeAdapter =>
  adapterOf(explicit ?? (entityId.startsWith('meross:') ? 'meross' : 'home_assistant'));

function readyAdapter(ctx: ToolContext, entityId: string, explicit?: AdapterId): HomeAdapter {
  const adapter = adapterForEntity(entityId, explicit);
  const ready = adapter.available(ctx);
  if (!ready.ready) throw capError(501, 'adapter_unavailable', ready.reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
  return adapter;
}

/** Everything that is connected, with what each adapter that does not answer has said. One that fails does not hide the other. */
export async function listHome(ctx: ToolContext, options?: { live?: boolean; fresh?: boolean }): Promise<{ devices: HomeDevice[]; failures: string[] }> {
  const ready = [homeAdapters.home_assistant, homeAdapters.meross].filter((adapter) => adapter.available(ctx).ready);
  const lists = await Promise.allSettled(ready.map((adapter) => adapter.list(ctx, options)));
  return {
    devices: lists.flatMap((list) => (list.status === 'fulfilled' ? list.value : [])),
    failures: lists.flatMap((list, i) => (list.status === 'rejected' ? [list.reason instanceof Error ? list.reason.message : ready[i]!.id] : [])),
  };
}

const newTimer = (ctx: ToolContext, adapter: HomeAdapter, { entityId, name }: HomeDevice, minutes: number): HomeTimer => ({
  id: newId(),
  adapter: adapter.id,
  entityId,
  name,
  offAt: new Date(ctx.now.getTime() + minutes * MINUTE).toISOString(),
  createdAt: ctx.now.toISOString(),
  status: 'pending',
});
/** One per device: the last thing he has said. */
const setTimer = (ctx: ToolContext, timer: HomeTimer) =>
  editHome(ctx, (doc) => ({ ...doc, timers: [...(doc.timers ?? []).filter((one) => !(one.entityId === timer.entityId && one.status === 'pending')), timer].slice(-100) }));

/** Programar el apagado de algo ya encendido (encendido por Alexa, a mano o por Helen): mismo temporizador que al encender. */
export async function scheduleAutoOff(ctx: ToolContext, actor: string, order: { adapter?: AdapterId; entityId: string; minutes?: number }): Promise<{ device: HomeDevice; timer: HomeTimer }> {
  const adapter = readyAdapter(ctx, order.entityId, order.adapter);
  const device = await adapter.state(ctx, order.entityId);
  const minutes = isHeater(device.kind) ? heaterMinutes(order.minutes) : anyMinutes(order.minutes ?? HEATER_DEFAULT_MINUTES);
  if (device.state === 'off') throw capError(409, 'validation_failed', agree(device.name, `${device.name} ya está apagado.`), { device });
  const timer = newTimer(ctx, adapter, device, minutes);
  await setTimer(ctx, timer);
  await adapter.letGo?.(ctx, order.entityId).catch(() => undefined);
  await auditHome(ctx.docs, actor, 'home:schedule_off', true, ctx.now, order.entityId, `apagado automático ${timer.offAt}`);
  return { device, timer };
}

/** Did the device end where the action wanted? Unknown state is never a yes. */
export const verified = (device: HomeDevice, action: HomeAction, temperature?: number) => reached(device, { action, temperature });

export const auditHome = (docs: Docs, actor: string, action: string, ok: boolean, now: Date, entityId?: string, detail?: string): Promise<void> =>
  noteDown(docs, 'homedevices', NO_HOME_DEVICES, (current) => ({
    ...current,
    audit: [...(current.audit ?? []), { at: now.toISOString(), actor: actor.slice(0, 80), action, ...(entityId ? { entityId } : {}), ok, ...(detail ? { detail: detail.slice(0, 200) } : {}) }].slice(-200),
  })).catch(() => undefined);

const editHome = (ctx: ToolContext, change: (doc: HomeDevicesDoc) => HomeDevicesDoc) => ctx.docs.update('homedevices', NO_HOME_DEVICES, change);
export const waitingToGoOff = (docs: Docs): HomeTimer[] => (docs.read('homedevices', NO_HOME_DEVICES).timers ?? []).filter(({ status }) => status === 'pending');

/** «las luces», «todas las persianas del salón»: what several of them are called at once. */
const GROUPS: ReadonlyArray<[RegExp, DeviceKind[] | null]> = [
  [/\bluces\b/, ['light']],
  [/\bpersianas\b|\btoldos\b|\bcortinas\b/, ['cover']],
  [/\bestufas\b|\bradiadores\b|\bla calefaccion\b/, ['heater', 'climate']],
  [/\benchufes\b/, ['switch']],
  [/^(?:todo|toda la casa|la casa|todos los aparatos)$/, null],
];

/**
 * What he has named: «la estufa del salón», its id, or several at once with «las luces». What they are, not how they
 * are now. Throws when it is not clear which.
 */
export async function findDevices(ctx: ToolContext, words: string): Promise<HomeDevice[]> {
  if (/^[a-z_]+\.[a-z0-9_]+$/.test(words) || words.startsWith('meross:')) return [await adapterForEntity(words).about(ctx, words)];
  let devices: HomeDevice[] = [];
  let silent = '';
  for (const fresh of [false, true]) {
    const { devices: there, failures } = await listHome(ctx, { fresh });
    if (!there.length && failures.length) throw new ToolError(failures.join(' '));
    devices = there;
    silent = failures.map((failure) => ` ${failure}`).join('');
    const [best, next] = devices.map((device) => ({ device, score: likeness(device.name, words) })).sort((a, b) => b.score - a.score);
    if (best && best.score >= 0.6 && best.score > (next?.score ?? 0)) return [best.device];
    const said = fold(words).trim();
    const [group, kinds] = GROUPS.find(([name]) => name.test(said)) ?? [];
    if (!group) continue;
    const where = said.replace(group, '').replace(/\b(?:todas?|todos?|las?|los|el|de|del|en)\b/g, ' ').trim();
    const several = devices.filter(({ kind, name }) => (kinds ? kinds.includes(kind) : kind !== 'sensor' && kind !== 'scene') && (!where || likeness(name, where) >= 1));
    if (several.length) return several;
  }
  throw new ToolError(
    devices.length
      ? `¿Cuál? En tu casa hay: ${devices.slice(0, 10).map(({ name }) => name).join(', ')}.${silent}`
      : 'Ni Home Assistant ni Meross me enseñan ninguna luz, enchufe ni termostato: o no están configurados o la cuenta no tiene aparatos.',
  );
}

/** One and only one, or it asks which. */
export async function findDevice(ctx: ToolContext, words: string): Promise<HomeDevice> {
  const devices = await findDevices(ctx, words);
  if (devices.length > 1) throw new ToolError(`¿Cuál? ${devices.slice(0, 10).map(({ name }) => name).join(', ')}.`);
  return devices[0]!;
}

const WORDS: Record<HomeAction, string> = { turn_on: 'encenderse', turn_off: 'apagarse', open: 'abrirse', close: 'cerrarse', stop: 'pararse', set_level: 'regularse', set_color: 'cambiar de color', set_temperature: 'ponerse a una temperatura' };

export interface HomeResult {
  device: HomeDevice;
  timer?: HomeTimer;
}

/**
 * Does it, reads it back and, if it heats, leaves written when it goes off by itself. Everything that turns something
 * on or off at home comes through here, whoever asks. It throws when the state cannot be read back: that is not done.
 * `known`: what it is, when somebody has just looked.
 */
export async function runHome(ctx: ToolContext, actor: string, order: HomeOrder, known?: HomeDevice): Promise<HomeResult> {
  const { entityId, action } = order;
  const adapter = readyAdapter(ctx, entityId, order.adapter);
  const one = known ?? (await adapter.about(ctx, entityId));
  const { minutes, temperature } = policyFor(one.kind, action, order);
  if (!one.can.includes(action))
    throw capError(400, 'validation_failed', one.can.length ? `${one.name} no puede ${WORDS[action]}: sabe ${one.can.map((each) => WORDS[each]).join(', ')}.` : `${one.name} solo se puede mirar.`, { device: one });
  if (action === 'set_color' && !colorOf(order.color)) throw capError(400, 'validation_failed', 'Ese color no lo conozco: dime uno como rojo, azul o cálido, o su código, como #ff8800.');
  if (action === 'set_level' && order.level === undefined) throw capError(400, 'validation_failed', '¿A qué nivel, de 0 a 100?');
  // Written before it is turned on: if the server dies in between, it goes off all the same.
  const timer = minutes > 0 ? newTimer(ctx, adapter, one, minutes) : undefined;
  if (timer) await setTimer(ctx, timer);
  const { device, itself } = await adapter.apply(ctx, { ...order, minutes: minutes || undefined, temperature });
  const ok = reached(device, order) === 'verified';
  await auditHome(ctx.docs, actor, `home:${action}`, ok, ctx.now, entityId, ok ? timer && `apagado automático ${timer.offAt}${itself ? ', también en el aparato' : ''}` : `estado ${device.state}`);
  if (!ok) throw capError(502, 'device_state_unknown', `No he podido comprobar que ${device.name} haya cambiado: consta «${howIs(device)}». No lo des por hecho.`, { device });
  if (timer && itself) {
    timer.itself = true;
    await editHome(ctx, (doc) => ({ ...doc, timers: (doc.timers ?? []).map((one) => (one.id === timer.id ? { ...one, itself } : one)) }));
  }
  if (action === 'turn_off') await editHome(ctx, (doc) => ({ ...doc, timers: (doc.timers ?? []).map((one) => (one.entityId === entityId && one.status === 'pending' ? { ...one, status: 'done' as const } : one)) }));
  return { device, ...(timer ? { timer } : {}) };
}

/** What he is asked before doing it: «¿Abro el garaje?». */
export function askHome({ name, kind }: HomeDevice, { action, temperature, level, color }: HomeOrder, minutes: number): { question: string; detail: string } {
  const what: Record<HomeAction, string> = {
    turn_on: `¿${kind === 'scene' ? 'Pongo en marcha' : 'Enciendo'} ${name}?`,
    turn_off: `¿Apago ${name}?`,
    open: `¿Abro ${name}?`,
    close: `¿Cierro ${name}?`,
    stop: `¿Paro ${name}?`,
    set_temperature: `¿Pongo ${name} a ${temperature} °C?`,
    set_level: `¿Pongo ${name} al ${level} %?`,
    set_color: `¿Pongo ${name} en ${color}?`,
  };
  const stays = action === 'open' ? `${agree(name, 'Se queda abierto')} hasta que se cierre.` : kind === 'scene' ? 'Hace todo lo que lleve dentro.' : 'No se apaga por su cuenta.';
  return { question: what[action], detail: minutes ? `Se apaga a los ${minutes} minutos.` : stays };
}

/** «Estufa: encendida, y se apaga sola a las 21:40». */
export const homeDone = ({ device, timer }: HomeResult, { action, temperature }: Pick<HomeOrder, 'action' | 'temperature'>, timeZone: string): string =>
  `${device.name}: ${action === 'turn_off' ? agree(device.name, 'apagado') : action === 'set_temperature' ? `a ${temperature} °C` : action === 'stop' ? agree(device.name, 'parado') : device.kind === 'scene' ? 'en marcha' : howIs({ ...device, watts: undefined })}${
    timer ? `, y ${agree(device.name, 'se apaga solo')} a las ${clock(new Date(timer.offAt), timeZone)}${timer.itself ? ', aunque se vaya Internet' : ''}` : ''
  }.`;

/** When he hears that something that heats does not go off, counted from its hour. */
const INSIST = [0, 15 * MINUTE, 60 * MINUTE, 180 * MINUTE, 480 * MINUTE];

/** Part of the heartbeat, also with everything stopped: what heats goes off at its hour, and it is tried until it reads back as off. */
export async function tickHome(ctx: ToolContext): Promise<void> {
  const now = ctx.now.getTime();
  for (const timer of waitingToGoOff(ctx.docs).filter(({ offAt }) => Date.parse(offAt) <= now)) {
    let error: string | undefined;
    try {
      const { device } = await adapterOf(timer.adapter).apply(ctx, { entityId: timer.entityId, action: 'turn_off' });
      if (verified(device, 'turn_off') !== 'verified') error = `consta «${howIs(device)}»`;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'sin respuesta';
    }
    const late = now - Date.parse(timer.offAt);
    const status = !error ? 'done' : late > DAY ? 'failed' : 'pending';
    if (!error || status !== timer.status || error !== timer.error) await editHome(ctx, (doc) => ({ ...doc, timers: (doc.timers ?? []).map((one) => (one.id === timer.id ? { ...one, status, error } : one)) }));
    if (!error || !timer.error) await auditHome(ctx.docs, 'helen', 'home:timer:off', !error, ctx.now, timer.entityId, error);
    if (error)
      await ctx.notify({
        id: `home-off-${timer.id}-${INSIST.filter((after) => after <= late).length}`,
        title: `No consigo apagar ${timer.name ?? timer.entityId}`,
        text: agree(timer.name, `Tocaba apagarlo y no puedo comprobar que lo esté: ${error}.${timer.itself ? ' También tenía dentro la orden de apagarse a esa hora, pero no te fíes.' : ''} Apágalo tú. Yo lo sigo intentando.`),
        loud: true,
      });
  }
}
