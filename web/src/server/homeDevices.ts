/**
 * Home devices behind one adapter boundary: Home Assistant (his own
 * instance, token only in the environment), Meross direct (his cloud account,
 * connected from Helen and kept sealed, unofficial protocol: meross.ts) and
 * Philips Air+ direct (his purifier account, connected from Helen and kept
 * sealed, unofficial protocol: philips.ts) and Alexa tomorrow (Smart Home
 * skill with account linking, not connected yet).
 * The policy lives here, not in the
 * adapters: lights are low risk, a heater/stove is not.
 *
 * Heater rules, fixed in code: turning it on or setting a temperature is done
 * when he asks for it, with a bounded run time and a bounded temperature, and it
 * always leaves an auto-off timer. Turning anything off is always allowed. A plug
 * may feed anything, so that one waits for his yes.
 * A state that cannot be read back is `unknown`, never success.
 */
import { capError } from './capabilities.ts';
import { newId } from './crypto.ts';
import { haService, haState, haStates, homeAssistantReady, type HaEntity } from './hogar.ts';
import { merossDevices, merossReady, merossState, merossSwitch, type MerossChannel } from './meross.ts';
import { philipsDevices, philipsPower, philipsReady, philipsSetMode, philipsState, type PhilipsDevice, type PhilipsDeviceState, type PhilipsMode } from './philips.ts';
import { likeness } from './tasks.ts';
import { clock, DAY, MINUTE } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';

export type AdapterId = 'home_assistant' | 'meross' | 'philips' | 'alexa';
export type DeviceKind = 'light' | 'heater' | 'switch' | 'climate' | 'purifier' | 'other';
export type HomeAction = 'turn_on' | 'turn_off' | 'set_temperature' | 'set_mode';
export type { PhilipsMode };

export interface HomeDevice {
  adapter: AdapterId;
  entityId: string;
  name: string;
  kind: DeviceKind;
  /** 'on' | 'off' | 'unknown' | whatever the adapter honestly reports. */
  state: string;
  temperature?: number;
  /** The one it has been told to reach. */
  target?: number;
  /** A purifier's mode as read back: gentle, sleep or turbo. */
  mode?: PhilipsMode;
}

/** What has to be done with one of them. */
export interface HomeOrder {
  adapter?: AdapterId;
  entityId: string;
  action: HomeAction;
  minutes?: number;
  temperature?: number;
  mode?: PhilipsMode;
}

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

const HEATER_WORDS = /estufa|calefac|heater|radiador|brasero|chimenea|pellet/;
const PURIFIER_WORDS = /purificador|philips|air\+/;

export function kindOf(entityId: string, name = ''): DeviceKind {
  const domain = entityId.split('.')[0] ?? '';
  const words = `${entityId} ${name}`.toLowerCase();
  if (HEATER_WORDS.test(words)) return 'heater';
  if (PURIFIER_WORDS.test(words)) return 'purifier';
  if (domain === 'light') return 'light';
  if (domain === 'climate') return 'climate';
  if (domain === 'switch') return 'switch';
  return 'other';
}

export interface PolicyDecision {
  risk: 'execute' | 'approval';
  minutes: number;
  temperature?: number;
  why: string;
}

/** The fixed rules. A heater that is on without a timer is the failure this exists to prevent. */
export function policyFor(kind: DeviceKind, action: HomeAction, input: { minutes?: number; temperature?: number; mode?: PhilipsMode }): PolicyDecision {
  if (action === 'turn_off') return { risk: 'execute', minutes: 0, why: 'Apagar siempre se puede, sin aprobación.' };
  if (kind === 'purifier' && (action === 'turn_on' || action === 'set_mode')) {
    if (action === 'set_mode' && !input.mode) throw capError(400, 'validation_failed', '¿Qué modo: gentle (suave), sleep (sueño) o turbo?');
    return { risk: 'execute', minutes: 0, why: 'Un purificador es bajo riesgo y reversible: se pone el modo y se lee de vuelta.' };
  }
  if (action === 'set_mode') throw capError(400, 'validation_failed', 'Solo el purificador acepta modos (gentle, sleep, turbo).');
  if (kind === 'light' && action === 'turn_on') return { risk: 'execute', minutes: 0, why: 'Una luz es bajo riesgo y reversible.' };
  if (kind === 'heater' || kind === 'climate') {
    const minutes = input.minutes ?? HEATER_DEFAULT_MINUTES;
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > HEATER_MAX_MINUTES)
      throw capError(400, 'limit_exceeded', `La estufa/calefacción se enciende como mucho ${HEATER_MAX_MINUTES} minutos seguidos, con apagado automático.`, { maxMinutes: HEATER_MAX_MINUTES });
    if (input.temperature !== undefined && (input.temperature < HEATER_MIN_TEMPERATURE || input.temperature > HEATER_MAX_TEMPERATURE))
      throw capError(400, 'limit_exceeded', `Temperatura fuera de límites (${HEATER_MIN_TEMPERATURE}–${HEATER_MAX_TEMPERATURE} °C).`, {
        minTemperature: HEATER_MIN_TEMPERATURE,
        maxTemperature: HEATER_MAX_TEMPERATURE,
      });
    return {
      risk: 'execute',
      minutes: Math.round(minutes),
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      why: 'Estufa/calefacción: directo cuando Eneko lo pide, tiempo acotado y apagado automático.',
    };
  }
  if (action === 'set_temperature') throw capError(400, 'validation_failed', 'Solo un termostato/estufa acepta temperatura.');
  return { risk: 'approval', minutes: 0, why: 'Un enchufe u otro aparato puede alimentar cualquier cosa: lo aprueba Eneko.' };
}

const view = (entity: HaEntity): HomeDevice => {
  const name = String(entity.attributes?.friendly_name ?? entity.entity_id);
  const temperature = Number(entity.attributes?.current_temperature ?? entity.attributes?.temperature);
  const target = Number(entity.attributes?.temperature);
  return {
    adapter: 'home_assistant',
    entityId: entity.entity_id,
    name,
    kind: kindOf(entity.entity_id, name),
    state: entity.state || 'unknown',
    ...(Number.isFinite(temperature) ? { temperature } : {}),
    ...(entity.attributes?.temperature != null && Number.isFinite(target) ? { target } : {}),
  };
};

export interface HomeAdapter {
  id: AdapterId;
  available(ctx: ToolContext): { ready: boolean; reason?: string };
  list(ctx: ToolContext): Promise<HomeDevice[]>;
  state(ctx: ToolContext, entityId: string): Promise<HomeDevice>;
  apply(ctx: ToolContext, entityId: string, action: HomeAction, temperature?: number, mode?: PhilipsMode): Promise<HomeDevice>;
}

/** A Meross channel as a home device. The name decides heater-ness, exactly as with Home Assistant: an «Estufa» on a plug is a heater. */
const merossView = (device: MerossChannel, state: string): HomeDevice => ({
  adapter: 'meross',
  entityId: device.entityId,
  name: device.name,
  kind: kindOf(device.deviceType.startsWith('msl') ? 'light.meross' : 'switch.meross', device.name),
  state,
});

/** A Philips purifier as a home device. Its state is the mode read back, or off, or honestly unknown. */
const philipsView = (device: PhilipsDevice, state?: PhilipsDeviceState): HomeDevice => ({
  adapter: 'philips',
  entityId: device.entityId,
  name: device.name,
  kind: 'purifier',
  state: !state ? 'unknown' : state.power === false ? 'off' : state.mode ?? (state.power ? 'on' : 'unknown'),
  ...(state?.mode ? { mode: state.mode } : {}),
});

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
    list: async (ctx) => (await haStates(ctx)).filter((entity) => /^(light|switch|climate)\./.test(entity.entity_id)).map(view),
    state: async (ctx, entityId) => view(await haState(ctx, entityId)),
    apply: async (ctx, entityId, action, temperature) => {
      const domain = entityId.split('.')[0]!;
      if (action === 'set_temperature') {
        if (domain !== 'climate') throw capError(400, 'validation_failed', 'Ese aparato solo se enciende y se apaga: la temperatura se pone en un termostato.');
        await haService(ctx, domain, action, entityId, { temperature });
        return view(await haState(ctx, entityId));
      }
      await haService(ctx, domain, action, entityId);
      // Read back: a service call that "worked" while the device stayed off is unknown, not success.
      return view(await haState(ctx, entityId));
    },
  },
  meross: {
    id: 'meross',
    available: (ctx) => {
      const ready = merossReady(ctx.docs);
      return ready.ready ? { ready: true } : { ready: false, reason: ready.reason };
    },
    // Listing does not switch or interrogate anything: a channel's state here is
    // only what devList knows (online or not). Reading one device reads it for real.
    list: async (ctx) => (await merossDevices(ctx.docs)).devices.map((device) => merossView(device, device.online ? 'unknown' : 'unavailable')),
    state: async (ctx, entityId) => {
      const { device, state } = await merossState(entityId, ctx.docs);
      return merossView(device, state);
    },
    apply: async (ctx, entityId, action) => {
      if (action === 'set_temperature') throw capError(400, 'validation_failed', 'Un aparato Meross de los que controlo solo se enciende y se apaga: no acepta temperatura.');
      const { device, state } = await merossSwitch(entityId, action === 'turn_on', ctx.docs);
      return merossView(device, state);
    },
  },
  philips: {
    id: 'philips',
    available: (ctx) => {
      const ready = philipsReady(ctx.docs);
      return ready.ready ? { ready: true } : { ready: false, reason: ready.reason };
    },
    // Listing reads each purifier live over MQTT: «casa ver» must show the
    // real mode (sleep/turbo/…), not a permanent unknown. A purifier that
    // does not answer stays honestly unknown and does not break the list.
    list: async (ctx) => {
      const devices: HomeDevice[] = [];
      for (const device of await philipsDevices(ctx.docs)) {
        try {
          const state = await philipsState(ctx.docs, device.entityId);
          devices.push(philipsView(state.device, state));
        } catch {
          devices.push(philipsView(device));
        }
      }
      return devices;
    },
    state: async (ctx, entityId) => { const state = await philipsState(ctx.docs, entityId); return philipsView(state.device, state); },
    apply: async (ctx, entityId, action, _temperature, mode) => {
      if (action === 'set_temperature') throw capError(400, 'validation_failed', 'El purificador no acepta temperatura: acepta encender, apagar y los modos gentle, sleep y turbo.');
      const state =
        action === 'set_mode' ? await philipsSetMode(ctx.docs, entityId, mode!) : await philipsPower(ctx.docs, entityId, action === 'turn_on');
      return philipsView(state.device, state);
    },
  },
  alexa: {
    id: 'alexa',
    available: () => ({ ready: false, reason: 'Sin Smart Home skill con account linking; la skill actual solo recibe voz.' }),
    list: async () => alexaUnavailable(),
    state: async () => alexaUnavailable(),
    apply: async () => alexaUnavailable(),
  },
};

export const adapterOf = (id: string): HomeAdapter => {
  const adapter = homeAdapters[id as AdapterId];
  if (!adapter) throw capError(400, 'validation_failed', `Adaptador desconocido: ${id}. Hay home_assistant, meross, philips y alexa.`);
  return adapter;
};

/** The adapter an entityId belongs to, so «apagar meross:…» needs no adapter said out loud. */
export const adapterForEntity = (entityId: string, explicit?: AdapterId): HomeAdapter =>
  adapterOf(explicit ?? (entityId.startsWith('meross:') ? 'meross' : entityId.startsWith('philips:') ? 'philips' : 'home_assistant'));

/** Programar el apagado de algo ya encendido (encendido por Alexa, a mano o por Helen): mismo temporizador que al encender. */
export async function scheduleAutoOff(ctx: ToolContext, actor: string, order: { adapter?: AdapterId; entityId: string; minutes?: number }): Promise<{ device: HomeDevice; timer: HomeTimer }> {
  const adapter = adapterForEntity(order.entityId, order.adapter);
  const ready = adapter.available(ctx);
  if (!ready.ready) throw capError(501, 'adapter_unavailable', ready.reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
  const minutes = order.minutes ?? HEATER_DEFAULT_MINUTES;
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > HEATER_MAX_MINUTES)
    throw capError(400, 'limit_exceeded', `El apagado se programa como mucho a ${HEATER_MAX_MINUTES} minutos.`, { maxMinutes: HEATER_MAX_MINUTES });
  const device = await adapter.state(ctx, order.entityId);
  const timer: HomeTimer = { id: newId(), adapter: adapter.id, entityId: order.entityId, name: device.name, offAt: new Date(ctx.now.getTime() + Math.round(minutes) * MINUTE).toISOString(), createdAt: ctx.now.toISOString(), status: 'pending' };
  await editHome(ctx, (doc) => ({ ...doc, timers: [...(doc.timers ?? []).filter((one) => !(one.entityId === order.entityId && one.status === 'pending')), timer].slice(-100) }));
  await auditHome(ctx.docs, actor, 'home:schedule_off', true, ctx.now, order.entityId, `apagado automático ${timer.offAt}`);
  return { device, timer };
}

/** Did the device end where the action wanted? Unknown state is never a yes. */
export function verified(device: HomeDevice, action: HomeAction, temperature?: number, mode?: PhilipsMode): 'verified' | 'unknown' | 'mismatch' {
  if (action === 'set_mode') return device.mode === undefined ? 'unknown' : device.mode === mode ? 'verified' : 'mismatch';
  const state = device.state.toLowerCase();
  if (!state || state === 'unknown' || state === 'unavailable') return 'unknown';
  if (action === 'turn_off') return state === 'off' ? 'verified' : 'mismatch';
  if (action === 'turn_on') return state !== 'off' ? 'verified' : 'mismatch';
  return device.target === undefined ? 'unknown' : device.target === temperature ? 'verified' : 'mismatch';
}

export async function auditHome(docs: Docs, actor: string, action: string, ok: boolean, now: Date, entityId?: string, detail?: string): Promise<void> {
  await docs
    .update('homedevices', NO_HOME_DEVICES, (current) => ({
      ...current,
      audit: [...(current.audit ?? []), { at: now.toISOString(), actor: actor.slice(0, 80), action, ...(entityId ? { entityId } : {}), ok, ...(detail ? { detail: detail.slice(0, 200) } : {}) }].slice(-200),
    }))
    .catch(() => undefined);
}

const editHome = (ctx: ToolContext, change: (doc: HomeDevicesDoc) => HomeDevicesDoc) => ctx.docs.update('homedevices', NO_HOME_DEVICES, change);
export const waitingToGoOff = (docs: Docs): HomeTimer[] => (docs.read('homedevices', NO_HOME_DEVICES).timers ?? []).filter(({ status }) => status === 'pending');

/** «la estufa del salón», or its id. Throws when it is not clear which. */
export async function findDevice(ctx: ToolContext, words: string): Promise<HomeDevice> {
  if (/^[a-z_]+\.[a-z0-9_]+$/.test(words)) return homeAdapters.home_assistant.state(ctx, words);
  if (words.startsWith('meross:')) return homeAdapters.meross.state(ctx, words);
  if (words.startsWith('philips:')) return homeAdapters.philips.state(ctx, words);
  const devices: HomeDevice[] = [];
  const failures: string[] = [];
  for (const adapter of [homeAdapters.home_assistant, homeAdapters.meross, homeAdapters.philips])
    if (adapter.available(ctx).ready)
      try {
        devices.push(...(await adapter.list(ctx)));
      } catch (error) {
        failures.push(error instanceof Error ? error.message : adapter.id);
      }
  if (!devices.length && failures.length) throw new ToolError(failures.join(' '));
  const [best, next] = devices.map((device) => ({ device, score: likeness(device.name, words) })).sort((a, b) => b.score - a.score);
  if (best && best.score >= 0.6 && best.score > (next?.score ?? 0)) return homeAdapters[best.device.adapter].state(ctx, best.device.entityId);
  throw new ToolError(
    devices.length
      ? `¿Cuál? En tu casa hay: ${devices.slice(0, 10).map(({ name }) => name).join(', ')}.`
      : 'Ni Home Assistant, ni Meross, ni Philips me enseñan ningún aparato: o no están configurados o la cuenta no tiene aparatos.',
  );
}

/**
 * Does it, reads it back and, if it heats, leaves written when it goes off by itself. Everything that turns something
 * on or off at home comes through here, whoever asks. It throws when the state cannot be read back: that is not done.
 */
export async function runHome(ctx: ToolContext, actor: string, order: HomeOrder): Promise<{ device: HomeDevice; timer?: HomeTimer }> {
  const { entityId, action } = order;
  const adapter = adapterForEntity(entityId, order.adapter);
  const ready = adapter.available(ctx);
  if (!ready.ready) throw capError(501, 'adapter_unavailable', ready.reason ?? 'Adaptador no conectado.', { adapter: adapter.id });
  const before = await adapter.state(ctx, entityId);
  const { minutes, temperature } = policyFor(before.kind, action, order);
  let timer: HomeTimer | undefined;
  if (minutes > 0) {
    // Written before it is turned on: if the server dies in between, it goes off all the same.
    timer = { id: newId(), adapter: adapter.id, entityId, name: before.name, offAt: new Date(ctx.now.getTime() + minutes * MINUTE).toISOString(), createdAt: ctx.now.toISOString(), status: 'pending' };
    await editHome(ctx, (doc) => ({ ...doc, timers: [...(doc.timers ?? []).filter((one) => !(one.entityId === entityId && one.status === 'pending')), timer!].slice(-100) }));
  }
  const device = await adapter.apply(ctx, entityId, action, temperature, order.mode);
  const ok = verified(device, action, temperature, order.mode) === 'verified';
  await auditHome(ctx.docs, actor, `home:${action}`, ok, ctx.now, entityId, ok ? timer && `apagado automático ${timer.offAt}` : `estado ${device.state}`);
  if (!ok) throw capError(502, 'device_state_unknown', `No he podido comprobar que ${device.name} haya cambiado: consta «${device.state}». No lo des por hecho.`, { device });
  if (action === 'turn_off') await editHome(ctx, (doc) => ({ ...doc, timers: (doc.timers ?? []).map((one) => (one.entityId === entityId && one.status === 'pending' ? { ...one, status: 'done' as const } : one)) }));
  return { device, ...(timer ? { timer } : {}) };
}

/** «Encendida, y se apaga sola a las 21:40». */
export const homeDone = ({ device, timer }: Awaited<ReturnType<typeof runHome>>, { action, temperature, mode }: Pick<HomeOrder, 'action' | 'temperature' | 'mode'>, timeZone: string): string =>
  `${device.name}: ${action === 'turn_off' ? 'apagado' : action === 'turn_on' ? 'encendido' : action === 'set_mode' ? `en modo ${mode}` : `a ${temperature} °C`}${timer ? `, y se apaga solo a las ${clock(new Date(timer.offAt), timeZone)}` : ''}.`;

/** When he hears that something that heats does not go off, counted from its hour. */
const INSIST = [0, 15 * MINUTE, 60 * MINUTE, 180 * MINUTE, 480 * MINUTE];

/** Part of the heartbeat, also with everything stopped: what heats goes off at its hour, and it is tried until it reads back as off. */
export async function tickHome(ctx: ToolContext): Promise<void> {
  const now = ctx.now.getTime();
  for (const timer of waitingToGoOff(ctx.docs).filter(({ offAt }) => Date.parse(offAt) <= now)) {
    let error: string | undefined;
    try {
      const after = await adapterOf(timer.adapter).apply(ctx, timer.entityId, 'turn_off');
      if (verified(after, 'turn_off') !== 'verified') error = `consta «${after.state}»`;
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
        text: `Le tocaba apagarse sola y no puedo comprobar que lo haya hecho: ${error}. Apágala tú. Yo lo sigo intentando.`,
        loud: true,
      });
  }
}
