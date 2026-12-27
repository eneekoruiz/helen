/**
 * Phase 9, «todo lo que hace Alexa», the sums and the rules: music, radio and
 * podcasts, rain warnings, alarms with snooze, voice routines, notices to
 * every device, the intercom, quick answers, the fixed tablet, sleep sounds,
 * stories and audiobooks, bookings that never pay by herself, who is speaking
 * and calling or writing to a contact. Pure: no network, no clock of its own.
 *
 * Honest limits, said wherever they bite: Spotify playback control needs
 * Premium and his own OAuth (the token lives only in the server environment,
 * never in a document); continuous listening only works with the tablet page
 * open and plugged in, never with a locked phone; an alarm that must not fail
 * belongs to the phone clock, this one rings through notices and computers.
 */

import { when } from './dates.ts';
import { listed } from './money.ts';

export const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// ---------------------------------------------------------------- 81: music

export type MusicSource = 'pc' | 'spotify' | 'helen' | 'radio';
export type PlayKind = 'musica' | 'radio' | 'podcast' | 'sonido' | 'audiolibro' | 'cuento';

export interface Playback {
  id: string;
  kind: PlayKind;
  title: string;
  artist?: string;
  mood?: string;
  source: MusicSource;
  /** Room device it sounds on, when he named one. */
  deviceId?: string;
  room?: string;
  state: 'sonando' | 'pausado' | 'parado';
  positionSec: number;
  url?: string;
  updatedAt: string;
}

/** What he asked the music to do, read from his words when the model passes them on. */
export type MusicDo = 'poner' | 'pausar' | 'seguir' | 'saltar' | 'anterior' | 'parar' | 'volumen' | 'ver';

export const MOODS = ['tranquilo', 'concentrarse', 'entrenar', 'fiesta', 'dormir', 'cocinar', 'conducir'] as const;

/** The search words for Spotify or for Helen: artist and mood, never invented. */
export function musicQuery(input: { artist?: string; mood?: string; title?: string }): string {
  return [input.title, input.artist, input.mood && MOODS.includes(input.mood as (typeof MOODS)[number]) ? `música para ${input.mood}` : input.mood]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 120);
}

/** Moving the session to another room keeps what sounds and where it was (90). */
export function handover(playback: Playback, to: { deviceId: string; room: string }, now: Date): Playback {
  const elapsed = playback.state === 'sonando' ? Math.max(0, Math.floor((now.getTime() - Date.parse(playback.updatedAt)) / 1000)) : 0;
  return { ...playback, deviceId: to.deviceId, room: to.room, positionSec: playback.positionSec + elapsed, updatedAt: now.toISOString() };
}

// ---------------------------------------------------------------- 82: radio and podcasts

export interface Station {
  id: string;
  name: string;
  kind: 'radio' | 'podcast';
  /** Public stream or RSS feed he configured. No credentials inside, ever. */
  url: string;
  addedAt: string;
}

/** A stream he can configure: http(s), no user or password in the address. */
export function cleanStreamUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface Episode {
  title: string;
  url: string;
  at?: string;
}

const unescapeXml = (text: string): string =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();

/** The episodes of a podcast RSS feed: title and the audio enclosure, nothing else trusted. */
export function parsePodcastFeed(xml: string, max = 10): Episode[] {
  const episodes: Episode[] = [];
  for (const item of xml.split(/<item[\s>]/).slice(1)) {
    const title = unescapeXml(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const url = item.match(/<enclosure[^>]*\burl="([^"]+)"/)?.[1] ?? '';
    const at = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim();
    const clean = cleanStreamUrl(unescapeXml(url));
    if (title && clean) episodes.push({ title: title.slice(0, 200), url: clean, ...(at && !Number.isNaN(Date.parse(at)) ? { at: new Date(at).toISOString() } : {}) });
    if (episodes.length >= max) break;
  }
  return episodes;
}

// ---------------------------------------------------------------- 83: rain warning

export interface RainHour {
  at: string;
  rain: number;
}

/**
 * The first hour in the next stretch where rain becomes likely, when before it
 * was not: she warns once about the change, not every hour it rains. `told`
 * holds the keys already warned (`2026-12-22T18:00`).
 */
export function rainChange(hours: RainHour[], now: Date, told: string[], threshold = 60, withinHours = 12): { at: string; rain: number; key: string } | null {
  const from = now.getTime();
  const until = from + withinHours * 3_600_000;
  const soon = hours
    .map((hour) => ({ ...hour, time: Date.parse(hour.at) }))
    .filter(({ time }) => time >= from - 3_600_000 && time <= until)
    .sort((a, b) => a.time - b.time);
  for (const hour of soon) {
    if (hour.rain < threshold) continue;
    const key = hour.at.slice(0, 13);
    if (told.includes(key)) return null;
    return { at: hour.at, rain: hour.rain, key };
  }
  return null;
}

// ---------------------------------------------------------------- 84: alarms

export interface Alarm {
  id: string;
  label: string;
  /** ISO instant of the next ring. One that repeats has here its next day as soon as it rings, so it never depends on his tap. */
  at: string;
  /** 1 Monday to 7 Sunday; empty: once. */
  days: number[];
  snoozeMinutes: number;
  state: 'pendiente' | 'sonando' | 'pospuesta' | 'hecha';
  snoozedUntil?: string;
  rungAt?: string;
}

/** When it rings next, or null: one that has rung waits for him, unless it repeats. */
export function alarmNext({ state, at, days, snoozedUntil }: Alarm): number | null {
  if (state === 'hecha') return null;
  const all = [...(state === 'pendiente' || days.length ? [at] : []), ...(state === 'pospuesta' && snoozedUntil ? [snoozedUntil] : [])].map((iso) => Date.parse(iso));
  return all.length ? Math.min(...all) : null;
}

const WEEK = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];
/** «mañana, 7:00 · cada lunes y jueves». */
export const alarmSays = (alarm: Alarm, now: Date): string =>
  [
    alarm.state === 'sonando' && !alarm.days.length ? 'ha sonado' : when(alarm.state === 'pospuesta' ? alarm.snoozedUntil! : alarm.at, false, now),
    alarm.days.length === 7 ? 'cada día' : alarm.days.length ? `los ${listed(alarm.days.map((day) => WEEK[day - 1]!))}` : '',
  ].filter(Boolean).join(' · ');

/** Snooze moves the ring, it does not cancel the alarm. */
export function snooze(alarm: Alarm, now: Date, minutes = alarm.snoozeMinutes): Alarm {
  const wait = Math.min(60, Math.max(1, Math.round(minutes) || 10));
  return { ...alarm, state: 'pospuesta', snoozeMinutes: wait, snoozedUntil: new Date(now.getTime() + wait * 60_000).toISOString() };
}

/** He is up: this ring ends. One that repeats stays for its next day; `forGood` takes it away. */
export function alarmStopped({ snoozedUntil: _, ...alarm }: Alarm, forGood = false): Alarm {
  const ringing = alarm.state === 'sonando' || alarm.state === 'pospuesta';
  return { ...alarm, state: ringing && alarm.days.length && !forGood ? 'pendiente' : 'hecha' };
}

// ---------------------------------------------------------------- 86: voice routines

export interface VoiceRoutine {
  id: string;
  /** The trigger phrase, in his words: «modo cine». */
  phrase: string;
  /** What she does, as if he asked it then. */
  order: string;
  on: boolean;
  lastAt?: string;
}

/**
 * The routine a sentence triggers, or null. Exact phrase or the phrase inside
 * a short sentence; two routines matching is unclear and triggers none.
 */
export function matchRoutine(routines: VoiceRoutine[], said: string): { routine: VoiceRoutine } | { unclear: string[] } | null {
  const words = plain(said);
  if (!words) return null;
  const hits = routines.filter((routine) => routine.on && plain(routine.phrase) && (words === plain(routine.phrase) || words.split(' ').length <= 8 && ` ${words} `.includes(` ${plain(routine.phrase)} `)));
  if (hits.length === 1) return { routine: hits[0]! };
  return hits.length > 1 ? { unclear: hits.map(({ phrase }) => phrase) } : null;
}

// ---------------------------------------------------------------- 87/88/90: devices and rooms

export interface RoomDevice {
  id: string;
  name: string;
  room: string;
  kind: 'pc' | 'tablet' | 'movil' | 'altavoz';
  /** Fixed screen, always on and plugged in: the kiosk (90). */
  kiosk?: boolean;
  lastSeenAt?: string;
}

export interface IntercomMessage {
  id: string;
  from: string;
  toDeviceId: string;
  toRoom: string;
  kind: 'texto' | 'voz' | 'aviso';
  text: string;
  at: string;
  heardAt?: string;
}

/** The device he means by room or name; two alike is unclear, never guessed. */
export function findDevice(devices: RoomDevice[], words: string): { device: RoomDevice } | { unclear: string[] } | null {
  const wanted = plain(words);
  if (!wanted) return null;
  const exact = devices.filter((device) => plain(device.room) === wanted || plain(device.name) === wanted || device.id === words);
  const hits = exact.length ? exact : devices.filter((device) => plain(`${device.name} ${device.room}`).includes(wanted));
  if (hits.length === 1) return { device: hits[0]! };
  return hits.length > 1 ? { unclear: hits.map(({ name, room }) => `${name} (${room})`) } : null;
}

// ---------------------------------------------------------------- 89: quick answers

const number = (text: string): number => Number(text.replace(',', '.'));
const sayNumber = (value: number): string => String(Math.round(value * 1000) / 1000).replace('.', ',');

/** Arithmetic with two numbers and one operation, worked out here, never by guessing. */
function arithmetic(words: string): string | null {
  const ops: Array<[RegExp, (a: number, b: number) => number, string]> = [
    [/^(-?\d+(?:[.,]\d+)?) (?:mas|\+) (-?\d+(?:[.,]\d+)?)$/, (a, b) => a + b, '+'],
    [/^(-?\d+(?:[.,]\d+)?) (?:menos|-) (-?\d+(?:[.,]\d+)?)$/, (a, b) => a - b, '−'],
    [/^(-?\d+(?:[.,]\d+)?) (?:por|x|\*) (-?\d+(?:[.,]\d+)?)$/, (a, b) => a * b, '×'],
    [/^(-?\d+(?:[.,]\d+)?) (?:entre|\/) (-?\d+(?:[.,]\d+)?)$/, (a, b) => a / b, '÷'],
  ];
  for (const [pattern, run, sign] of ops) {
    const found = pattern.exec(words);
    if (!found) continue;
    const [a, b] = [number(found[1]!), number(found[2]!)];
    if (sign === '÷' && b === 0) return 'Eso no se puede dividir entre cero.';
    return `${sayNumber(a)} ${sign} ${sayNumber(b)} = ${sayNumber(run(a, b))}.`;
  }
  const percent = /^(?:el )?(\d+(?:[.,]\d+)?) (?:por ciento|%) de (\d+(?:[.,]\d+)?)$/.exec(words);
  if (percent) return `El ${sayNumber(number(percent[1]!))} % de ${sayNumber(number(percent[2]!))} es ${sayNumber((number(percent[1]!) * number(percent[2]!)) / 100)}.`;
  return null;
}

const UNITS: Array<{ from: string[]; to: string; factor: number; label: string }> = [
  { from: ['km', 'kilometros', 'kilometro'], to: 'millas', factor: 0.621371, label: 'km' },
  { from: ['millas', 'milla'], to: 'kilómetros', factor: 1.60934, label: 'millas' },
  { from: ['kg', 'kilos', 'kilo'], to: 'libras', factor: 2.20462, label: 'kg' },
  { from: ['libras', 'libra'], to: 'kilos', factor: 0.453592, label: 'libras' },
  { from: ['litros', 'litro'], to: 'galones', factor: 0.264172, label: 'litros' },
  { from: ['metros', 'metro'], to: 'pies', factor: 3.28084, label: 'metros' },
  { from: ['euros', 'euro'], to: 'céntimos', factor: 100, label: 'euros' },
];

function conversion(words: string): string | null {
  const found = /^(?:cuantos?|cuantas?) ([a-z]+) (?:son|es|hay en) (-?\d+(?:[.,]\d+)?) ([a-z]+)$/.exec(words) ?? /^(-?\d+(?:[.,]\d+)?) ([a-z]+) en ([a-z]+)$/.exec(words);
  if (!found) return null;
  const [, first, second, third] = found;
  const [amount, from, to] = /^\d|^-/.test(first!) ? [number(first!), second!, third!] : [number(second!), third!, first!];
  if ((from === 'grados' || from === 'celsius') && to === 'fahrenheit') return `${sayNumber(amount)} °C son ${sayNumber((amount * 9) / 5 + 32)} °F.`;
  if (from === 'fahrenheit' && (to === 'grados' || to === 'celsius')) return `${sayNumber(amount)} °F son ${sayNumber(((amount - 32) * 5) / 9)} °C.`;
  const unit = UNITS.find((one) => one.from.includes(from) && plain(one.to) === to);
  return unit ? `${sayNumber(amount)} ${unit.label} son ${sayNumber(amount * unit.factor)} ${unit.to}.` : null;
}

/**
 * What she answers at once, without a model and without inventing (89): sums,
 * percentages and conversions. Anything else is null and goes to the model,
 * which searches when it changes. Verified: the rest already existed.
 */
export function quickAnswer(said: string): string | null {
  const words = plain(said).replace(/^(?:cuanto es|cuanto son|calcula|dime) /, '');
  return arithmetic(words) ?? conversion(words);
}

// ---------------------------------------------------------------- 91: sleep sounds, stories, audiobooks

export interface SleepSound {
  id: string;
  name: string;
  /** How the client generates it with WebAudio: filtered noise, no file, no network. */
  noise: 'rosa' | 'marron' | 'blanco';
  filterHz: number;
  /** Slow swell, like waves, in seconds; 0 is steady. */
  swellSeconds: number;
}

export const SLEEP_SOUNDS: SleepSound[] = [
  { id: 'lluvia', name: 'Lluvia', noise: 'rosa', filterHz: 1400, swellSeconds: 0 },
  { id: 'mar', name: 'Mar', noise: 'marron', filterHz: 700, swellSeconds: 9 },
  { id: 'viento', name: 'Viento', noise: 'rosa', filterHz: 500, swellSeconds: 14 },
  { id: 'ruido-rosa', name: 'Ruido rosa', noise: 'rosa', filterHz: 4000, swellSeconds: 0 },
  { id: 'fogata', name: 'Fogata', noise: 'marron', filterHz: 900, swellSeconds: 4 },
];

export interface BookItem {
  id: string;
  title: string;
  author?: string;
  kind: 'audiolibro' | 'cuento';
  /** His own file, by address; or just the name of the file he has. */
  url?: string;
  fileName?: string;
  positionSec: number;
  durationSec?: number;
  addedAt: string;
}

// ---------------------------------------------------------------- 92: bookings and shopping, never paying

export interface Booking {
  id: string;
  what: string;
  where?: string;
  when?: string;
  people?: number;
  priceCents?: number;
  status: 'propuesta' | 'confirmada' | 'delegada_helen' | 'cancelada' | 'hecha';
  /** Written down so nobody mistakes it: she never pays, the last step is his. */
  payment: 'nunca_sola';
  note?: string;
  at: string;
}

/** A booking only moves with his yes; paying is never a step she can take. */
export function bookingStep(booking: Booking, step: 'confirmar' | 'delegar' | 'cancelar' | 'hecha', hisYes: boolean): Booking {
  if (step !== 'cancelar' && !hisYes) return booking;
  const status = { confirmar: 'confirmada', delegar: 'delegada_helen', cancelar: 'cancelada', hecha: 'hecha' } as const;
  return { ...booking, status: status[step], payment: 'nunca_sola' };
}

// ---------------------------------------------------------------- 93: who is speaking

export interface VoiceProfile {
  id: string;
  name: string;
  /** Opt-in, with the day he or she said yes. The voiceprint itself never leaves the device. */
  consentAt: string;
  samples: number;
  enabled: boolean;
  localOnly: true;
}

/**
 * Who is speaking, from scores the device worked out locally. Only a clear
 * winner counts; anything close is «no claro» and she asks, she does not guess.
 * No biometric template is stored on the server: profiles keep name and consent.
 */
export function whoSpeaks(scores: Array<{ name: string; score: number }>): { name: string } | { unclear: true } {
  const sorted = [...scores].filter(({ score }) => Number.isFinite(score)).sort((a, b) => b.score - a.score);
  const [top, second] = sorted;
  if (!top || top.score < 0.85 || (second && top.score - second.score < 0.15)) return { unclear: true };
  return { name: top.name };
}

// ---------------------------------------------------------------- 94: call or write to a contact

export interface ContactDraft {
  id: string;
  contactName: string;
  via: 'llamada' | 'whatsapp' | 'correo';
  text: string;
  status: 'borrador' | 'confirmado' | 'enviado' | 'descartado';
  at: string;
}

/** The draft is shown whole before anything leaves; only his yes sends or dials. */
export const draftReady = (draft: ContactDraft): boolean => draft.status === 'borrador' && draft.text.trim().length > 0;

// ---------------------------------------------------------------- the view

export interface AltavozView {
  source: MusicSource;
  spotify: { configured: boolean; premiumNote: string };
  playback: Playback | null;
  stations: Station[];
  alarms: Alarm[];
  routines: VoiceRoutine[];
  devices: RoomDevice[];
  inbox: IntercomMessage[];
  sleepSounds: SleepSound[];
  books: BookItem[];
  bookings: Booking[];
  voiceProfiles: VoiceProfile[];
  drafts: ContactDraft[];
  rainWatch: boolean;
  limits: string[];
}

export const ALTA_LIMITS = [
  'Spotify dentro de Helen necesita Premium y tu OAuth oficial; sin eso, la música va por tu ordenador o se la dejo a Helen en su cola.',
  'Escuchar «Helen» sin tocar solo va con la tablet o la web abierta y enchufada; con el móvil bloqueado no puede.',
  'Una alarma que no puede fallar va en el reloj del móvil; las de Helen suenan por avisos y ordenadores.',
  'El intercomunicador llega a los dispositivos registrados; sin un aparato en la habitación no hay altavoz que suene.',
  'Reconocer quién habla es opt-in y local: en el servidor no se guarda ninguna huella de voz.',
  'Reservar y comprar: Helen prepara y propone, tú confirmas, y pagar nunca lo hace sola.',
];
