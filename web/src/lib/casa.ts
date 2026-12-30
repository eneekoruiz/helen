/**
 * The things of a house that Helen can handle, whoever makes them: what each one is, what it can be asked and how it is
 * said. Pure, for the server and for the screen.
 */

/** `door` is a door or a garage and `lock` its lock: what they open is the house. */
export type DeviceKind = 'light' | 'heater' | 'switch' | 'climate' | 'cover' | 'door' | 'lock' | 'fan' | 'humidifier' | 'media' | 'vacuum' | 'scene' | 'sensor' | 'other';

/** `open` and `close` are also to unlock and to lock. `set_level` is how bright, how open, how fast or how loud, from 0 to 100. */
export const HOME_ACTIONS = ['turn_on', 'turn_off', 'open', 'close', 'stop', 'set_level', 'set_color', 'set_temperature'] as const;
export type HomeAction = (typeof HOME_ACTIONS)[number];

/** How it is asked for in words, by him and by whoever asks in his name. */
export const HOME_WORDS = {
  encender: 'turn_on',
  apagar: 'turn_off',
  abrir: 'open',
  cerrar: 'close',
  parar: 'stop',
  nivel: 'set_level',
  color: 'set_color',
  temperatura: 'set_temperature',
} as const satisfies Record<string, HomeAction>;

export type AdapterId = 'home_assistant' | 'meross' | 'alexa';

export interface HomeDevice {
  adapter: AdapterId;
  entityId: string;
  name: string;
  kind: DeviceKind;
  /** «on», «off», «open», «closed»…, what a sensor reads, or «unknown» and «unavailable» when it cannot be told. */
  state: string;
  /** What it takes. A sensor takes nothing. */
  can: HomeAction[];
  temperature?: number;
  /** The one it has been told to reach. */
  target?: number;
  /** Per cent: how bright, how open, how fast or how loud. */
  level?: number;
  /** «#ff8800». */
  color?: string;
  humidity?: number;
  /** What it is using now, in watts. */
  watts?: number;
}

/** Everything he has, for the screen. */
export interface House {
  /** `offAt`: when it goes off by itself. */
  devices: Array<HomeDevice & { offAt?: string }>;
  /** Who does not answer, and why. */
  failures: string[];
}

/** What has to be done with one of them. */
export interface HomeOrder {
  adapter?: AdapterId;
  entityId: string;
  action: HomeAction;
  /** Turning on: when it goes off by itself. */
  minutes?: number;
  temperature?: number;
  level?: number;
  /** «rojo», «cálida» or «#ff8800». */
  color?: string;
}

/** By how the word starts, without accents: «roja», «verdes», «azulado». */
const COLORS: ReadonlyArray<[RegExp, string]> = [
  [/\broj/, '#ff0000'],
  [/\bnaranja/, '#ff7a00'],
  [/\bambar/, '#ffb000'],
  [/\bamarill/, '#ffe000'],
  [/\bverde/, '#00ff00'],
  [/\bturquesa/, '#00e0c0'],
  [/\bcian/, '#00ffff'],
  [/\bazul/, '#0000ff'],
  [/\b(?:violeta|morad|purpura)/, '#8f00ff'],
  [/\blila/, '#b57edc'],
  [/\b(?:magenta|fucsia)/, '#ff0090'],
  [/\bros[ao]/, '#ff5fa2'],
];
const WHITES: ReadonlyArray<[RegExp, number]> = [
  [/\bcalid/, 2700],
  [/\bfri[oa]/, 6500],
  [/\b(?:blanc|neutr|natural)/, 4000],
];

/** A colour for a lamp: red, green and blue, or how warm the white is, in kelvin. */
export type LampColor = { rgb: [number, number, number] } | { kelvin: number };

const bare = (words = ''): string =>
  words
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function colorOf(words: string | undefined): LampColor | undefined {
  const said = bare(words);
  const kelvin = /^(\d{4}) ?k$/.exec(said);
  if (kelvin) return { kelvin: Math.min(6500, Math.max(2000, Number(kelvin[1]))) };
  const hex = /^#[0-9a-f]{6}$/.test(said) ? said : /blanc/.test(said) ? undefined : COLORS.find(([word]) => word.test(said))?.[1];
  if (hex) return { rgb: [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number] };
  const white = WHITES.find(([word]) => word.test(said));
  return white && { kelvin: white[1] };
}

export const hexOf = (rgb: readonly number[]): string => `#${rgb.slice(0, 3).map((one) => Math.max(0, Math.min(255, Math.round(one))).toString(16).padStart(2, '0')).join('')}`;

const STATES: Record<string, string> = {
  on: 'encendido',
  off: 'apagado',
  open: 'abierto',
  closed: 'cerrado',
  opening: 'abriéndose',
  closing: 'cerrándose',
  locked: 'con el cierre echado',
  unlocked: 'sin el cierre echado',
  locking: 'echando el cierre',
  unlocking: 'quitando el cierre',
  jammed: 'atascado',
  heat: 'encendido',
  cool: 'enfriando',
  heat_cool: 'en automático',
  auto: 'en automático',
  dry: 'secando el aire',
  fan_only: 'solo ventilando',
  playing: 'sonando',
  paused: 'en pausa',
  idle: 'parado',
  standby: 'en espera',
  cleaning: 'limpiando',
  docked: 'en su base',
  returning: 'volviendo a su base',
  unavailable: 'sin conexión',
  unknown: 'no sé cómo está',
};
/** By the first word of its name, which is what it is: «Estufa: encendida», «Luces del salón: apagadas», «Garaje: abierto». */
export function agree(name: string | undefined, said: string): string {
  const [first = ''] = bare(name).split(/[^a-z]+/);
  const she = /(?:as?|^luz|^luces|^tele|^tv|cion|ciones|dad)$/.test(first) && !/^(?:clima|sistema|programa)/.test(first);
  const many = /[aeo]s$/.test(first);
  const ends = `${she ? 'a' : 'o'}${many ? 's' : ''}`;
  return said.replace(/se apaga solo\b/, `se apaga${many ? 'n' : ''} sol${ends}`).replace(/\b(encendid|apagad|abiert|cerrad|parad|atascad|puest|desenchufad|apagarl|Apágal)o\b/g, `$1${ends}`);
}
const number = (value: number): string => value.toLocaleString('es-ES', { maximumFractionDigits: 1 });

/** «encendido al 40 %, 21,5 °C»: how it is, in one line and without guessing. */
export function howIs(device: Pick<HomeDevice, 'state' | 'kind'> & Partial<HomeDevice>): string {
  const { state, kind, name, level, temperature, target, humidity, watts } = device;
  // What it says of itself is when it was last used.
  if (kind === 'scene') return state === 'unavailable' ? STATES[state]! : 'lista';
  const off = state === 'off' || state === 'closed' || state === 'unavailable';
  const said = [
    kind === 'sensor' && (temperature !== undefined || humidity !== undefined) && state !== 'unavailable' ? '' : (STATES[state] ?? state) + (level !== undefined && !off ? ` al ${Math.round(level)} %` : ''),
    temperature === undefined ? '' : `${number(temperature)} °C`,
    target === undefined || off ? '' : `puesto a ${number(target)} °C`,
    humidity === undefined ? '' : `${number(humidity)} % de humedad`,
    watts === undefined || off ? '' : `gasta ${number(watts)} W`,
  ]
    .filter(Boolean)
    .join(', ');
  return agree(name, said);
}

const OPENING = ['open', 'opening', 'unlocked', 'unlocking'];
const CLOSING = ['closed', 'closing', 'locked', 'locking'];
const OFF = ['off', 'standby', 'docked', 'returning'];

/** Did it end where he wanted? What cannot be read is never a yes. */
export function reached(device: Pick<HomeDevice, 'state' | 'target' | 'level'> & { kind?: DeviceKind }, order: Pick<HomeOrder, 'action' | 'temperature' | 'level'>): 'verified' | 'unknown' | 'mismatch' {
  const { state, target, level, kind } = device;
  if (!state || state === 'unavailable') return 'unknown';
  // A scene has nothing to read back: it was told and it took it.
  if (kind === 'scene') return 'verified';
  if (state === 'unknown') return 'unknown';
  const yes = (ok: boolean) => (ok ? 'verified' : 'mismatch');
  switch (order.action) {
    case 'turn_on':
    case 'set_color':
      return yes(!OFF.includes(state));
    case 'turn_off':
      return yes(OFF.includes(state));
    case 'open':
      return yes(OPENING.includes(state));
    case 'close':
      return yes(CLOSING.includes(state));
    case 'stop':
      return 'verified';
    case 'set_temperature':
      return target === undefined ? 'unknown' : yes(target === order.temperature && state !== 'off');
    case 'set_level':
      // A blind is still on its way, and a fan only has so many speeds.
      if (state === 'opening' || state === 'closing') return 'verified';
      return level === undefined ? 'unknown' : yes(Math.abs(level - (order.level ?? 0)) <= (kind === 'fan' ? 35 : 5));
  }
}
