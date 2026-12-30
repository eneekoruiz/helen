/**
 * Each Meross device: what it is, what it is asked, how it says it is and what it is told. The shapes are the ones real
 * devices answer with (the public traces of the meross_lan project and the notes of MerossIot). Pure: the account and
 * the talking are in `meross.ts`.
 */
import { createHash } from 'node:crypto';
import { colorOf, hexOf, type DeviceKind, type HomeAction, type HomeDevice, type HomeOrder } from '../lib/casa.ts';

export interface MerossAsk {
  method: 'GET' | 'SET' | 'DELETE';
  namespace: string;
  payload: Record<string, unknown>;
  /** Not needed: its silence or its refusal stops nothing. */
  optional?: boolean;
}

/** One thing he can name: a device, an outlet of a strip, one of the doors of an opener, or what hangs from a hub. */
export interface MerossChannel {
  entityId: string;
  uuid: string;
  /** 0 is a device with only one. On a strip, 1..n are its outlets. */
  channel: number;
  /** Its id in the hub, when it hangs from one. */
  sub?: string;
  name: string;
  deviceType: string;
  /** What Meross said when it listed it. How it is now, only the device knows. */
  online: boolean;
  domain?: string;
}

export interface MerossRawDevice {
  uuid?: string;
  onlineStatus?: number;
  devName?: string;
  deviceType?: string;
  channels?: Array<{ devName?: string; type?: string }>;
  domain?: string;
  /** What hangs from it when it is a hub, asked apart. */
  subs?: Array<{ subDeviceId?: string; subDeviceType?: string; subDeviceName?: string }>;
}

export const merossEntityId = (uuid: string, which: number | string): string => `meross:${uuid}:${which}`;

/** devList names channels by position: [{}] is one outlet (channel 0); [{}, {devName}, …] is a strip whose outlets are 1..n (0 would switch them all). */
export function expandMerossDevices(raw: MerossRawDevice[]): MerossChannel[] {
  return raw.flatMap((device) => {
    const { uuid } = device;
    if (!uuid) return [];
    const deviceType = (device.deviceType ?? '').toLowerCase();
    const name = device.devName?.trim() || device.deviceType || uuid;
    const common = { uuid, online: device.onlineStatus === 1, ...(device.domain ? { domain: device.domain } : {}) };
    if (device.subs)
      return device.subs.flatMap(({ subDeviceId: sub, subDeviceType, subDeviceName }) =>
        sub ? [{ ...common, entityId: merossEntityId(uuid, sub), channel: 0, sub, name: subDeviceName?.trim() || `${name} ${sub}`, deviceType: (subDeviceType ?? '').toLowerCase() }] : [],
      );
    const channels = device.channels?.length ? device.channels : [{}];
    if (channels.length === 1) return [{ ...common, entityId: merossEntityId(uuid, 0), channel: 0, name, deviceType }];
    return channels.slice(1).map((one, i) => ({ ...common, entityId: merossEntityId(uuid, i + 1), channel: i + 1, name: one?.devName?.trim() || `${name} ${i + 1}`, deviceType }));
  });
}

type Shape = 'plug' | 'light' | 'door' | 'shutter' | 'thermostat' | 'valve' | 'fan' | 'spray' | 'diffuser' | 'sensor' | 'other';

/** By how Meross calls each family. What is not here is a plug: that is what mss, mop and map are. */
const FAMILIES: ReadonlyArray<[RegExp, Shape]> = [
  [/^(?:msl|hp1)/, 'light'],
  [/^msg/, 'door'],
  [/^mrs/, 'shutter'],
  [/^mts1/, 'valve'],
  [/^mts(?:2|9)/, 'thermostat'],
  [/^mfc/, 'fan'],
  [/^msxh/, 'spray'],
  [/^mod/, 'diffuser'],
  [/^(?:ms|gs|ma)\d/, 'sensor'],
  [/^(?:mts|mst|msh|em)\d/, 'other'],
];
const KINDS: Record<Shape, { kind: DeviceKind; can: HomeAction[] }> = {
  plug: { kind: 'switch', can: ['turn_on', 'turn_off'] },
  light: { kind: 'light', can: ['turn_on', 'turn_off', 'set_level', 'set_color'] },
  door: { kind: 'door', can: ['open', 'close'] },
  shutter: { kind: 'cover', can: ['open', 'close', 'stop', 'set_level'] },
  thermostat: { kind: 'climate', can: ['turn_on', 'turn_off', 'set_temperature'] },
  valve: { kind: 'climate', can: ['turn_on', 'turn_off', 'set_temperature'] },
  fan: { kind: 'fan', can: ['turn_on', 'turn_off', 'set_level'] },
  spray: { kind: 'humidifier', can: ['turn_on', 'turn_off'] },
  diffuser: { kind: 'humidifier', can: ['turn_on', 'turn_off'] },
  sensor: { kind: 'sensor', can: [] },
  other: { kind: 'other', can: [] },
};

function shapeOf({ deviceType, channel }: MerossChannel): Shape {
  const shape = FAMILIES.find(([family]) => family.test(deviceType))?.[1] ?? 'plug';
  // A ceiling fan has its lamp in channel 1 and the fan in the 2.
  return shape === 'fan' && channel === 1 ? 'light' : shape;
}
export const merossIs = (one: MerossChannel): { kind: DeviceKind; can: HomeAction[] } => KINDS[shapeOf(one)];

const get = (namespace: string, payload: Record<string, unknown>, optional?: boolean): MerossAsk => ({ method: 'GET', namespace, payload, optional });
const set = (namespace: string, payload: Record<string, unknown>): MerossAsk => ({ method: 'SET', namespace, payload });

/** The plugs that measure what they give. */
const METERS = /^(?:mss31|mss305|mop3|msp)/;

/** What it takes to know how it is. The first is always its whole state. */
export function questions(one: MerossChannel): MerossAsk[] {
  const all = get('Appliance.System.All', { all: {} });
  switch (shapeOf(one)) {
    case 'shutter':
      return [all, get('Appliance.RollerShutter.Position', { position: [] }), get('Appliance.RollerShutter.State', { state: [] }, true)];
    case 'valve':
      return [all, get('Appliance.Hub.Mts100.All', { all: [{ id: one.sub }] })];
    default:
      return METERS.test(one.deviceType) ? [all, get('Appliance.Control.Electricity', { electricity: { channel: one.channel } }, true)] : [all];
  }
}

export type MerossAnswer = Record<string, any> | undefined;
export type MerossReading = Pick<HomeDevice, 'state' | 'temperature' | 'target' | 'level' | 'color' | 'humidity' | 'watts'>;

/** Meross writes one as an object and several as a list, also for the same thing. */
const list = (value: unknown): Array<Record<string, any>> => (Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []);
const digestOf = (answer: MerossAnswer): Record<string, any> => answer?.all?.digest ?? {};
const at = (value: unknown, channel: number) => list(value).find((one) => Number(one.channel ?? 0) === channel);
const onOff = (value: Record<string, any> | undefined): string => (value?.onoff === 1 ? 'on' : value?.onoff === 0 ? 'off' : 'unknown');
const scaled = (value: unknown, by: number): number | undefined => (typeof value === 'number' ? value / by : undefined);

/** Whatever hangs from a hub tells how it is under a word of its own. */
function sensorSays(sub: Record<string, any> | undefined): MerossReading {
  if (!sub) return { state: 'unknown' };
  if (sub.status !== 1) return { state: 'unavailable' };
  const { ms100, tempHumi, doorWindow, waterLeak, smokeAlarm } = sub;
  if (ms100 || tempHumi) {
    const temperature = scaled(ms100?.latestTemperature, 10) ?? scaled(tempHumi?.temp, 100);
    return { state: temperature === undefined ? 'unknown' : 'on', temperature, humidity: scaled(ms100?.latestHumidity ?? tempHumi?.humi, 10) };
  }
  if (doorWindow) return { state: doorWindow.status === 1 ? 'open' : 'closed' };
  if (waterLeak) return { state: waterLeak.latestWaterLeak === 1 ? '¡hay agua!' : 'seco' };
  if (smokeAlarm) return { state: smokeAlarm.status === 170 ? 'sin humo' : smokeAlarm.status >= 23 && smokeAlarm.status <= 27 ? '¡alarma!' : 'averiado' };
  return { state: 'unknown' };
}

/** How it is, from what it has answered to its `questions`. What it does not say is «unknown», never supposed. */
export function howItIs(one: MerossChannel, answers: MerossAnswer[]): MerossReading {
  const [all, more, moving] = answers;
  if (!all) return { state: 'unavailable' };
  const digest = digestOf(all);
  const { channel, sub } = one;
  const toggle = at(digest.togglex, channel);
  switch (shapeOf(one)) {
    case 'plug':
      return { state: onOff(toggle ?? (channel ? undefined : list(digest.togglex)[0])), watts: scaled(more?.electricity?.power, 1000) };
    case 'light': {
      const light = at(digest.light, channel);
      return { state: onOff(toggle ?? light), level: light?.luminance, ...(light?.capacity & 1 && light ? { color: hexOf([light.rgb >> 16, (light.rgb >> 8) & 255, light.rgb & 255]) } : {}) };
    }
    case 'door': {
      const open = at(digest.garageDoor, channel)?.open;
      return { state: open === 1 ? 'open' : open === 0 ? 'closed' : 'unknown' };
    }
    case 'shutter': {
      const level = at(more?.position, channel)?.position;
      const going = at(moving?.state, channel)?.state;
      return typeof level === 'number' && level >= 0 ? { state: going === 1 ? 'opening' : going === 2 ? 'closing' : level > 0 ? 'open' : 'closed', level } : { state: 'unknown' };
    }
    case 'thermostat': {
      const fine = at(digest.thermostat?.modeB, channel);
      const mode = fine ?? at(digest.thermostat?.mode, channel);
      return { state: onOff(mode), temperature: scaled(mode?.currentTemp, fine ? 100 : 10), target: scaled(mode?.targetTemp, fine ? 100 : 10) };
    }
    case 'valve': {
      const valve = list(more?.all).find(({ id }) => id === sub);
      return valve?.online?.status === 2 ? { state: 'unavailable' } : { state: onOff(valve?.togglex), temperature: scaled(valve?.temperature?.room, 10), target: scaled(valve?.temperature?.currentSet, 10) };
    }
    case 'fan': {
      const fan = at(digest.fan, channel);
      return { state: onOff(toggle), ...(fan?.maxSpeed ? { level: Math.round((fan.speed / fan.maxSpeed) * 100) } : {}) };
    }
    case 'spray': {
      const mode = at(digest.spray, channel)?.mode;
      return { state: mode === undefined ? 'unknown' : mode === 0 ? 'off' : 'on' };
    }
    case 'diffuser': {
      const mode = at(digest.diffuser?.spray, channel)?.mode;
      return { state: mode === undefined ? 'unknown' : mode === 2 ? 'off' : 'on' };
    }
    case 'sensor':
      return sensorSays(list(digest.hub?.subdevice).find(({ id }) => id === sub));
    default:
      return { state: 'unknown' };
  }
}

/** What it is told, given how it was. More than one goes out in this order. */
export function orders(one: MerossChannel, order: Pick<HomeOrder, 'action' | 'temperature' | 'level' | 'color'>, answers: MerossAnswer[]): MerossAsk[] {
  const { action, temperature, level } = order;
  const { channel, sub, uuid } = one;
  const digest = digestOf(answers[0]);
  const onoff = action === 'turn_off' ? 0 : 1;
  const power = set('Appliance.Control.ToggleX', { togglex: { channel, onoff } });
  switch (shapeOf(one)) {
    case 'light': {
      const now = at(digest.light, channel);
      const switches = Boolean(at(digest.togglex, channel));
      const color = colorOf(order.color);
      if (!onoff || (level === undefined && !color)) return [switches ? power : set('Appliance.Control.Light', { light: { channel, onoff } })];
      // Its `capacity` says what counts of what is sent: 1 the colour, 2 the white and 4 how bright.
      const tint = color
        ? 'rgb' in color
          ? { capacity: 5, rgb: (color.rgb[0] << 16) + (color.rgb[1] << 8) + color.rgb[2] }
          : { capacity: 6, temperature: Math.round(1 + ((Math.max(2700, color.kelvin) - 2700) / 3800) * 99) }
        : { capacity: ((now?.capacity ?? 0) & 3) | 4, rgb: now?.rgb, temperature: now?.temperature };
      return [...(switches ? [power] : []), set('Appliance.Control.Light', { light: { channel, gradual: 0, ...tint, luminance: Math.max(1, Math.round(level ?? now?.luminance ?? 100)), ...(switches ? {} : { onoff }) } })];
    }
    case 'door':
      return [set('Appliance.GarageDoor.State', { state: { channel, open: action === 'open' ? 1 : 0, uuid } })];
    case 'shutter':
      return [set('Appliance.RollerShutter.Position', { position: { channel, position: action === 'open' ? 100 : action === 'close' ? 0 : action === 'stop' ? -1 : Math.round(level ?? 100) } })];
    case 'thermostat': {
      const fine = Boolean(digest.thermostat?.modeB);
      const to = temperature === undefined ? {} : fine ? { targetTemp: Math.round(temperature * 100) } : { mode: 4, manualTemp: Math.round(temperature * 10) };
      return [set(fine ? 'Appliance.Control.Thermostat.ModeB' : 'Appliance.Control.Thermostat.Mode', { [fine ? 'modeB' : 'mode']: [{ channel, onoff, ...to }] })];
    }
    case 'valve':
      return [
        set('Appliance.Hub.ToggleX', { togglex: [{ id: sub, channel: 0, onoff }] }),
        ...(temperature === undefined
          ? []
          : [set('Appliance.Hub.Mts100.Mode', { mode: [{ id: sub, state: 0 }] }), set('Appliance.Hub.Mts100.Temperature', { temperature: [{ id: sub, custom: Math.round(temperature * 10) }] })]),
      ];
    case 'fan': {
      const maxSpeed = at(digest.fan, channel)?.maxSpeed ?? 3;
      return [power, ...(level === undefined ? [] : [set('Appliance.Control.Fan', { fan: [{ channel, speed: Math.min(maxSpeed, Math.max(1, Math.round((level / 100) * maxSpeed))), maxSpeed }] })])];
    }
    case 'spray':
      return [set('Appliance.Control.Spray', { spray: { channel, mode: onoff } })];
    case 'diffuser':
      return [set('Appliance.Control.Diffuser.Spray', { type: one.deviceType, spray: [{ channel, mode: onoff ? 0 : 2 }] })];
    case 'plug':
      return [power];
    default:
      return [];
  }
}

/** Whether it can keep by itself when it goes off: what is switched with a relay of its own. */
export const keepsRules = (one: MerossChannel): boolean => ['plug', 'light'].includes(shapeOf(one));

const RULE = 'Appliance.Control.TriggerX';
/** Always the same for the same outlet, so there is only one of hers and none of his is ever touched. */
const ruleId = ({ uuid, channel }: MerossChannel): string => createHash('md5').update(`helen:${uuid}:${channel}`).digest('hex').slice(0, 16);

/**
 * «Once on, off after so many minutes», kept by the device itself: it goes off also without Internet, without Meross
 * and without Helen. It is the automatic switch-off of its own app, and he sees it there with this name.
 */
export const offRule = (one: MerossChannel, minutes: number): MerossAsk => ({
  method: 'SET',
  namespace: RULE,
  payload: { triggerx: { id: ruleId(one), type: 0, enable: 1, channel: one.channel, alias: 'Helen: se apaga solo', createTime: Math.floor(Date.now() / 1000), rule: { week: 255, duration: Math.round(minutes * 60) } } },
  optional: true,
});
export const askRule = (one: MerossChannel): MerossAsk => get(RULE, { triggerx: { id: ruleId(one) } }, true);
export const dropRule = (one: MerossChannel): MerossAsk => ({ method: 'DELETE', namespace: RULE, payload: { triggerx: { id: ruleId(one) } }, optional: true });
/** Read back from the device: written is not enough. */
export const hasRule = (one: MerossChannel, minutes: number, answer: MerossAnswer): boolean => {
  const rule = list(answer?.triggerx)[0];
  return rule?.id === ruleId(one) && rule.enable === 1 && rule.rule?.duration === Math.round(minutes * 60);
};
