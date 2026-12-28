/**
 * The notices that depend on where he is: the washing machine, what there is to do as he gets home, sitting too long, his
 * gym when he leaves it and the days it opens other hours.
 * He shares them with Muse, so each one says who gives it, and what one of the two changes the other gets to know. Pure:
 * what has to be said now, with what is known now. What is not known is never taken for granted.
 */

import type { SpotType } from './contract.ts';

export const RULE_IDS = ['lavadora', 'casa', 'quieto', 'cierre', 'horarios'] as const;
export type RuleId = (typeof RULE_IDS)[number];
export type Who = 'helen' | 'muse';

interface Param {
  id: string;
  name: string;
  unit: 'min' | 'h';
  value: number;
  min: number;
  max: number;
}
export interface Rule {
  id: RuleId;
  name: string;
  does: string;
  params: Param[];
}
export const RULES: readonly Rule[] = [
  {
    id: 'lavadora',
    name: 'Lavadora',
    does: 'Avisa cuando acaba, si estás en casa. Si estás fuera se calla hasta que entras, e insiste hasta que la tiendas.',
    params: [
      { id: 'insiste', name: 'Insiste cada', unit: 'min', value: 30, min: 10, max: 180 },
      { id: 'fuera', name: 'Si sigues fuera, proponer pedírselo a alguien cada', unit: 'min', value: 60, min: 30, max: 240 },
      { id: 'olor', name: 'Hay que volver a ponerla a las', unit: 'h', value: 4, min: 2, max: 12 },
    ],
  },
  {
    id: 'casa',
    name: 'Al llegar a casa',
    does: 'Junta en un solo aviso lo que puedes hacer allí en un rato: la lavadora, lo de casa que toca y lo primero de la limpieza. Una vez al día, y nunca de noche.',
    params: [{ id: 'fuera', name: 'Si has estado fuera al menos', unit: 'min', value: 60, min: 15, max: 480 }],
  },
  {
    id: 'quieto',
    name: 'Levantarte',
    does: 'Si llevas un rato largo sin moverte, estés donde estés, te dice que te des un paseo. Cualquier paseo cuenta y empieza de cero.',
    params: [
      { id: 'minutos', name: 'Avisa a los', unit: 'min', value: 60, min: 20, max: 240 },
      { id: 'desde', name: 'No molesta desde las', unit: 'h', value: 0, min: 0, max: 23 },
      { id: 'hasta', name: 'hasta las', unit: 'h', value: 8, min: 0, max: 23 },
    ],
  },
  {
    id: 'cierre',
    name: 'Al salir del gimnasio',
    does: 'Te dice cuánto has estado, qué has hecho, qué parte de la rutina llevas y en qué has subido. Lo que no hayas apuntado te lo pregunta: no lo da por no hecho.',
    params: [{ id: 'minimo', name: 'Si has estado al menos', unit: 'min', value: 20, min: 5, max: 120 }],
  },
  {
    id: 'horarios',
    name: 'Horario del gimnasio',
    does: 'Por la mañana, solo los días que cierra o abre menos horas de lo normal. Lo mira en su web.',
    params: [{ id: 'hora', name: 'Lo dice a las', unit: 'h', value: 8, min: 5, max: 12 }],
  },
];
export const ruleOf = (id: string): Rule | undefined => RULES.find((rule) => rule.id === id);

/** How he has one of them. Only what he has changed. */
export interface RuleState {
  off?: true;
  /** Who gives it. Without it, Helen. */
  by?: Who;
  params?: Record<string, number>;
}
export const valuesOf = (id: RuleId, state?: RuleState): Record<string, number> => Object.fromEntries(ruleOf(id)!.params.map((param) => [param.id, state?.params?.[param.id] ?? param.value]));
/** What does not fit is left out: it is never rounded to something nobody has said. */
export function fitting(id: RuleId, given: Record<string, unknown> = {}): { params: Record<string, number>; wrong: string[] } {
  const params: Record<string, number> = {};
  const wrong: string[] = [];
  for (const [key, value] of Object.entries(given)) {
    const param = ruleOf(id)!.params.find((one) => one.id === key);
    if (param && typeof value === 'number' && Number.isFinite(value) && value >= param.min && value <= param.max) params[key] = Math.round(value);
    else wrong.push(param ? `${key} va de ${param.min} a ${param.max}` : `no hay ningún «${key}»`);
  }
  return { params, wrong };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** «1 h 20 min». */
export const lasting = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
};

// ---------------------------------------------------------------- the washing machine

export interface Laundry {
  id: string;
  startedAt: string;
  endsAt: string;
  /** When he was told, at home, that it is there to hang. The last of them. */
  toldAt?: string;
  times?: number;
  /** How many times he has been told while he was out. */
  out?: number;
  /** It has been in there too long: it goes in again. */
  late?: true;
}
export type Place = 'casa' | 'fuera' | 'desconocida';
export interface Say {
  /** Changes with each different thing to say, so nothing is said twice. */
  key: string;
  title: string;
  text: string;
  next: Laundry;
}

/** What there is to say about it now, or null. */
export function laundrySays(laundry: Laundry, where: Place, now: Date, { insiste, fuera, olor }: Record<string, number>): Say | null {
  const ago = now.getTime() - Date.parse(laundry.endsAt);
  if (ago < 0 || laundry.late) return null;
  if (ago >= olor! * HOUR)
    return { key: 'late', title: 'La lavadora, otra vez', text: `La ropa lleva ${lasting(ago)} dentro y mojada: ya olerá a humedad. Toca volver a poner la lavadora.`, next: { ...laundry, late: true } };
  if (where === 'fuera') {
    const times = Math.floor(ago / (fuera! * MINUTE));
    return times > (laundry.out ?? 0) ? { key: `out-${times}`, title: 'La lavadora sigue sin tender', text: `Acabó hace ${lasting(ago)} y estás fuera. ¿Le pides a alguien que la tienda?`, next: { ...laundry, out: times } } : null;
  }
  const told = laundry.toldAt ? now.getTime() - Date.parse(laundry.toldAt) : null;
  // Not knowing where he is, it is said once: insisting by the clock is for when he is at home.
  if (told !== null && (where === 'desconocida' || told < insiste! * MINUTE)) return null;
  const times = (laundry.times ?? 0) + 1;
  const text = times > 1 ? `¿Has tendido ya? Lleva ${lasting(ago)} dentro.` : ago < 10 * MINUTE ? 'Ya ha acabado. Toca tender.' : `${where === 'casa' ? 'Ya estás en casa: acabó' : 'Acabó'} hace ${lasting(ago)}. Tiéndela.`;
  return { key: `home-${times}`, title: 'La lavadora', text, next: { ...laundry, toldAt: now.toISOString(), times } };
}

/** When it has to be looked at again. */
export function laundryNext({ endsAt, toldAt, out = 0, late }: Laundry, where: Place, { insiste, fuera, olor }: Record<string, number>): number {
  if (late) return Infinity;
  const end = Date.parse(endsAt);
  const soon = where === 'fuera' ? end + (out + 1) * fuera! * MINUTE : !toldAt ? end : where === 'casa' ? Date.parse(toldAt) + insiste! * MINUTE : Infinity;
  return Math.min(soon, end + olor! * HOUR);
}

// ---------------------------------------------------------------- sitting too long

export interface Move {
  /** The last time he moved. */
  last: string;
  /** When somebody last looked. With nothing recent, whether he has moved is not known. */
  seenAt: string;
  /** His phone gives this notice by itself. */
  local?: true;
  /** The last thing said, and since when he was still then. */
  told?: { last: string; times: number };
}
/** Older than this, nobody is looking. */
const FRESH = 20 * MINUTE;

export const stillFor = ({ last, seenAt }: Move, now: Date): number | null => (now.getTime() - Date.parse(seenAt) > FRESH ? null : Math.max(0, now.getTime() - Date.parse(last)));

/** `hour`: what the clock says where he is. */
export function stillSays(move: Move, now: Date, hour: number, { minutos, desde, hasta }: Record<string, number>): { text: string; next: Move } | null {
  const still = stillFor(move, now);
  const quiet = desde! <= hasta! ? hour >= desde! && hour < hasta! : hour >= desde! || hour < hasta!;
  if (still === null || move.local || quiet) return null;
  const times = Math.floor(still / (minutos! * MINUTE));
  const before = move.told?.last === move.last ? move.told.times : 0;
  return times > before ? { text: `Llevas ${lasting(still)} sin moverte. Levántate y date un paseo, aunque sea corto.`, next: { ...move, told: { last: move.last, times } } } : null;
}

// ---------------------------------------------------------------- opening hours

export interface PlaceHours {
  id: string;
  name: string;
  /** Sunday first. Each stretch, "06:30-22:00". Empty: closed. */
  week: string[][];
  /** Days that are not like the others. */
  special: Array<{ day: string; hours: string[]; why?: string }>;
  /** Its own web pages, or the page where it hangs its calendar. */
  sources: string[];
  /** When they were last read well, and what they said then. */
  checkedAt?: string;
  mark?: string;
  /** The years that `special` covers. */
  years?: number[];
  /** The last time it was tried, and why they could not be read then. */
  triedAt?: string;
  problem?: string;
}
export const STRETCH = /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-4]):[0-5]\d$/;
const minutesOf = (hours: string[]): number =>
  hours.reduce((sum, stretch) => {
    const [from, to] = stretch.split('-').map((clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))) as [number, number];
    return sum + Math.max(0, to - from);
  }, 0);
const weekday = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

export function hoursOn({ week, special }: PlaceHours, day: string): { hours: string[]; usual: string[]; why?: string; /** It closes, or opens less than usual. */ less: boolean } {
  const usual = week[weekday(day)] ?? [];
  const odd = special.find((one) => one.day === day);
  const hours = odd?.hours ?? usual;
  return { hours, usual, ...(odd?.why ? { why: odd.why } : {}), less: minutesOf(hours) < minutesOf(usual) };
}
/** «de 06:30 a 22:00», «de 8:00 a 14:00 y de 16:00 a 20:00», «cerrado». */
export const sayHours = (hours: string[]): string => (hours.length ? hours.map((stretch) => `de ${stretch.replace('-', ' a ')}`).join(' y ') : 'cerrado');

// ---------------------------------------------------------------- what one of the two has changed

export interface Change {
  id: string;
  at: string;
  from: Who;
  what: string;
  why?: string;
  rule?: RuleId;
  params?: Record<string, number>;
  /** pendiente: the other one has not said that it does it too. */
  status: 'pendiente' | 'aplicado' | 'no_aplica';
  answeredAt?: string;
  note?: string;
}

export interface ReglasView {
  rules: Array<Pick<Rule, 'id' | 'name' | 'does'> & { on: boolean; by: Who; params: Param[] }>;
  laundry?: { state: 'lavando' | 'por_tender' | 'otra_vez'; endsAt: string; id: string };
  /** Minutes without moving, or null when nobody is looking. */
  still: number | null;
  him: { where: Place; place?: string; type?: SpotType; since?: string };
  /** The first time he has moved this morning. */
  woke?: string;
  /** The face that goes with the moment, for the two assistants to have the same one. */
  face: { who: string; why?: string };
  hours: PlaceHours[];
  changes: Change[];
}
