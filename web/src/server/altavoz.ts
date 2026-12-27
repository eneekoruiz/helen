/**
 * Phase 9 on the server: one hidden document `altavoz` with the music source
 * and session (81), radio and podcast stations (82), the rain watch (83),
 * alarms with snooze (84), voice routines (86), room devices, the intercom
 * and broadcasts (87/88/90), sleep sounds, stories and audiobooks (91),
 * bookings that never pay (92), voice profiles without biometrics (93) and
 * contact drafts (94). Everything switches off in Control → Funciones
 * («Altavoz y música», «Reservas», «Llamadas a contactos») without deleting
 * what she knows. Spending, paying, booking and calling always ask first.
 */
import {
  ALTA_LIMITS,
  alarmNext,
  alarmStopped,
  bookingStep,
  cleanStreamUrl,
  findDevice,
  handover,
  matchRoutine,
  musicQuery,
  parsePodcastFeed,
  plain,
  rainChange,
  SLEEP_SOUNDS,
  snooze,
  whoSpeaks,
  type Alarm,
  type AltavozView,
  type BookItem,
  type Booking,
  type ContactDraft,
  type IntercomMessage,
  type MusicDo,
  type MusicSource,
  type Playback,
  type RoomDevice,
  type Station,
  type VoiceProfile,
  type VoiceRoutine,
} from '../lib/altavoz.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { cityOf, forecast } from './extras/weather.ts';
import { nextRun } from './settings.ts';
import { spotifyConfigured, spotifyPlayback } from './spotify.ts';
import { isOff } from './switches.ts';
import { clock, dayOf, MINUTE } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';

export interface AltavozDoc {
  source?: MusicSource;
  playback?: Playback | null;
  stations?: Station[];
  alarms?: Alarm[];
  routines?: VoiceRoutine[];
  devices?: RoomDevice[];
  inbox?: IntercomMessage[];
  books?: BookItem[];
  bookings?: Booking[];
  voiceProfiles?: VoiceProfile[];
  drafts?: ContactDraft[];
  rainWatch?: boolean;
  rainTold?: string[];
}
export const NO_ALTA: AltavozDoc = {};
export const readAlta = (docs: Docs): AltavozDoc => docs.read('altavoz', NO_ALTA);
const edit = (ctx: Pick<ToolContext, 'docs'>, change: (doc: AltavozDoc) => AltavozDoc) => ctx.docs.update('altavoz', NO_ALTA, change);
const clean = (text: string | undefined, max = 160): string => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const need = (text: string | undefined, question: string): string => {
  const value = clean(text);
  if (!value) throw new ToolError(question);
  return value;
};

// ---------------------------------------------------------------- 81: music

export async function setMusicSource(ctx: ToolContext, source: MusicSource): Promise<MusicSource> {
  await edit(ctx, (doc) => ({ ...doc, source }));
  return source;
}

export interface MusicOrder {
  do: MusicDo;
  title?: string;
  artist?: string;
  mood?: string;
  room?: string;
  volume?: number;
  source?: MusicSource;
}

/**
 * One music order. By computer: the media keys that already exist, so it
 * controls whatever sounds there; by artist or mood she cannot choose inside
 * another app, so that goes to Spotify (Premium, his OAuth) or to Helen's
 * queue as a delegation, said plainly. The session is kept either way, so
 * pause, skip and moving rooms know what sounds.
 */
export async function music(ctx: Context, order: MusicOrder): Promise<{ done: string; playback: Playback | null; delegated?: string }> {
  const doc = readAlta(ctx.docs);
  const source = order.source ?? doc.source ?? 'pc';
  const now = ctx.now;
  let playback = doc.playback ?? null;
  const save = async (next: Playback | null) => {
    playback = next;
    await edit(ctx, (stored) => ({ ...stored, source, playback: next }));
  };
  const device = order.room ? findDevice(doc.devices ?? [], order.room) : null;
  if (device && 'unclear' in device) throw new ToolError(`¿En cuál? Hay: ${device.unclear.join(', ')}.`);
  const room = device && 'device' in device ? device.device : undefined;

  if (order.do === 'ver')
    return { done: playback ? `${playback.state === 'sonando' ? 'Suena' : 'En pausa'}: ${playback.title}${playback.room ? ` en ${playback.room}` : ''}.` : 'No suena nada ahora.', playback };

  if (source === 'spotify') {
    const out = await spotifyPlayback(order.do === 'poner' ? 'poner' : order.do === 'parar' ? 'pausar' : order.do, {
      query: musicQuery(order),
      volume: order.volume,
    });
    if (order.do === 'poner')
      await save({ id: newId(), kind: 'musica', title: clean(order.title) || musicQuery(order), ...(order.artist ? { artist: clean(order.artist) } : {}), ...(order.mood ? { mood: clean(order.mood) } : {}), source, ...(room ? { deviceId: room.id, room: room.room } : {}), state: 'sonando', positionSec: 0, updatedAt: now.toISOString() });
    else if (playback) await save({ ...playback, state: order.do === 'pausar' || order.do === 'parar' ? 'pausado' : 'sonando', updatedAt: now.toISOString() });
    return { done: out.done, playback };
  }

  if (source === 'helen' || (order.do === 'poner' && (order.artist || order.mood || order.title) && !ctx.pc.state().some(({ online, can }) => online && can.includes('media')))) {
    const what = `Pon música${musicQuery(order) ? `: ${musicQuery(order)}` : ''}${room ? ` en ${room.room}` : ''}. Helen no puede elegirla dentro de otra aplicación sin Spotify Premium conectado; hazlo tú con tus conectores y dile a Eneko qué suena.`;
    const { delegateToHelen } = await import('./permisos.ts');
    await delegateToHelen(ctx, what);
    await save({ id: newId(), kind: 'musica', title: musicQuery(order) || 'Música', ...(order.artist ? { artist: clean(order.artist) } : {}), ...(order.mood ? { mood: clean(order.mood) } : {}), source: 'helen', ...(room ? { deviceId: room.id, room: room.room } : {}), state: 'pausado', positionSec: 0, updatedAt: now.toISOString() });
    return { done: 'Se lo dejo a Helen en su cola: ella sí puede elegirla con sus conectores. Te aviso con lo que ponga.', playback, delegated: what };
  }

  // By computer: media keys and volume, the ones that already exist.
  const target = ctx.pc.state().find(({ online, can }) => online && can.includes('media'));
  if (!target && order.do !== 'parar') throw new ToolError('No hay ningún ordenador encendido que me deje tocar la música. Enciéndelo, conecta Spotify o déjaselo a Helen.');
  const key = { poner: 'play', seguir: 'play', pausar: 'play', saltar: 'siguiente', anterior: 'anterior' } as const;
  if (order.do === 'volumen') {
    const volume = order.volume === undefined ? 'sube' : String(Math.min(100, Math.max(0, Math.round(order.volume))));
    await ctx.pc.enqueue({ kind: 'do', action: 'volume', arg: volume }, { device: target!.id });
    return { done: `Volumen ${volume === 'sube' ? 'más alto' : `al ${volume} %`} en ${target!.name}.`, playback };
  }
  if (order.do === 'parar') {
    if (target && playback?.state === 'sonando') await ctx.pc.enqueue({ kind: 'do', action: 'media', arg: 'play' }, { device: target.id });
    await save(playback ? { ...playback, state: 'parado', updatedAt: now.toISOString() } : null);
    return { done: 'Música parada.', playback };
  }
  await ctx.pc.enqueue({ kind: 'do', action: 'media', arg: key[order.do] }, { device: target!.id });
  if (order.do === 'poner')
    await save({ id: newId(), kind: 'musica', title: musicQuery(order) || 'Lo que suene en el ordenador', ...(order.artist ? { artist: clean(order.artist) } : {}), ...(order.mood ? { mood: clean(order.mood) } : {}), source: 'pc', ...(room ? { deviceId: room.id, room: room.room } : {}), state: 'sonando', positionSec: 0, updatedAt: now.toISOString() });
  else if (playback) await save({ ...playback, state: order.do === 'pausar' ? 'pausado' : 'sonando', updatedAt: now.toISOString() });
  const done =
    order.do === 'poner'
      ? musicQuery(order)
        ? `Le doy al play en ${target!.name}. Elegir «${musicQuery(order)}» dentro de otra aplicación no puedo sin Spotify: si no es eso, dímelo y se lo dejo a Helen.`
        : `Música en marcha en ${target!.name}.`
      : order.do === 'pausar'
        ? `Pausada en ${target!.name}.`
        : order.do === 'seguir'
          ? `Sigue en ${target!.name}.`
          : order.do === 'saltar'
            ? 'Siguiente canción.'
            : 'Canción anterior.';
  return { done, playback };
}

/** Moving what sounds to another room (90): the session travels, position included. */
export async function movePlayback(ctx: Context, roomWords: string): Promise<Playback> {
  const doc = readAlta(ctx.docs);
  if (!doc.playback) throw new ToolError('No suena nada que pasar a otra habitación.');
  const found = findDevice(doc.devices ?? [], roomWords);
  if (!found) throw new ToolError(`No tengo registrado ningún aparato en «${roomWords}». Regístralo en Control, en Altavoz, o dime la habitación exacta.`);
  if ('unclear' in found) throw new ToolError(`¿A cuál? Hay: ${found.unclear.join(', ')}.`);
  const next = handover(doc.playback, { deviceId: found.device.id, room: found.device.room }, ctx.now);
  await edit(ctx, (stored) => ({ ...stored, playback: next }));
  if (found.device.kind === 'pc') {
    const pc = ctx.pc.state().find(({ id, online }) => id === found.device.id && online);
    if (pc?.can.includes('media')) await ctx.pc.enqueue({ kind: 'do', action: 'media', arg: 'play' }, { device: pc.id });
    if (pc?.can.includes('notify')) await ctx.pc.enqueue({ kind: 'do', action: 'notify', arg: `Sigue aquí: ${next.title}` }, { device: pc.id });
  } else {
    await pushInbox(ctx, { from: 'Helen', toDeviceId: found.device.id, toRoom: found.device.room, kind: 'aviso', text: `Sigue aquí: ${next.title}${next.url ? ` · ${next.url}` : ''}` });
  }
  return next;
}

// ---------------------------------------------------------------- 82: radio and podcasts

export async function addStation(ctx: ToolContext, input: { name: string; kind: 'radio' | 'podcast'; url: string }): Promise<Station> {
  const url = cleanStreamUrl(input.url);
  if (!url) throw new ToolError('Esa dirección no vale: tiene que ser http o https, sin usuario ni contraseña dentro.');
  const station: Station = { id: newId(), name: need(input.name, '¿Cómo se llama la emisora o el pódcast?'), kind: input.kind, url, addedAt: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, stations: [...(doc.stations ?? []).filter((one) => plain(one.name) !== plain(station.name)), station].slice(-40) }));
  return station;
}

export async function playStation(ctx: Context, words: string): Promise<{ done: string; playback: Playback }> {
  const stations = readAlta(ctx.docs).stations ?? [];
  const station = stations.find((one) => plain(one.name) === plain(words)) ?? stations.filter((one) => plain(one.name).includes(plain(words)));
  const chosen = Array.isArray(station) ? (station.length === 1 ? station[0] : undefined) : station;
  if (!chosen) throw new ToolError(stations.length ? `¿Cuál? Tienes: ${stations.map(({ name }) => name).join(', ')}.` : 'No tienes emisoras ni pódcast configurados. Añade uno con su dirección pública en Control, en Altavoz.');
  let title = chosen.name;
  let url = chosen.url;
  if (chosen.kind === 'podcast') {
    const response = await fetch(chosen.url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    if (!response?.ok) throw new ToolError(`El pódcast «${chosen.name}» no contesta ahora.`);
    const [episode] = parsePodcastFeed(await response.text());
    if (!episode) throw new ToolError(`En «${chosen.name}» no veo episodios con audio.`);
    title = `${chosen.name}: ${episode.title}`;
    url = episode.url;
  }
  const playback: Playback = { id: newId(), kind: chosen.kind, title, source: 'radio', state: 'sonando', positionSec: 0, url, updatedAt: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, playback }));
  return { done: `Suena ${title}. Lo tienes en Control, en Altavoz, y en la tablet.`, playback };
}

// ---------------------------------------------------------------- 83: rain, by herself

export async function setRainWatch(ctx: ToolContext, on: boolean): Promise<boolean> {
  await edit(ctx, (doc) => ({ ...doc, rainWatch: on }));
  return on;
}

/** Part of the heartbeat: warns once when rain becomes likely in the next hours. */
export async function tickRain(ctx: Context): Promise<void> {
  if (isOff(ctx, 'altavoz')) return;
  const doc = readAlta(ctx.docs);
  if (doc.rainWatch === false) return;
  const city = cityOf(ctx);
  if (!city) return;
  // Once an hour at most: the forecast does not change faster.
  const hourKey = `rain-check-${dayOf(ctx.now, ctx.timeZone)}-${clock(ctx.now, ctx.timeZone).slice(0, 2)}`;
  if ((doc.rainTold ?? []).includes(hourKey)) return;
  let hours: Array<{ at: string; rain: number }>;
  try {
    const found = await forecast(city, ctx);
    // Forecast hours are wall time in his zone; compare as instants of that wall clock.
    hours = found.hours.map(({ at, rain }) => ({ at: `${at}:00`, rain }));
  } catch {
    return;
  }
  const wallNow = new Date(`${dayOf(ctx.now, ctx.timeZone)}T${clock(ctx.now, ctx.timeZone)}:00`);
  const change = rainChange(hours, wallNow, doc.rainTold ?? []);
  await edit(ctx, (stored) => ({ ...stored, rainTold: [...(stored.rainTold ?? []), hourKey, ...(change ? [change.key] : [])].slice(-60) }));
  if (!change) return;
  await ctx.notify({
    id: `lluvia-${change.key}`,
    title: 'Va a llover',
    text: `En ${city} la probabilidad de lluvia sube al ${change.rain} % hacia las ${change.at.slice(11, 16)}. Coge paraguas si sales.`,
  });
}

// ---------------------------------------------------------------- 84: alarms

/** The next time his wall clock shows the hour of one that repeats. */
const again = ({ at, days }: Pick<Alarm, 'at' | 'days'>, { now, timeZone }: ToolContext): string => nextRun({ on: true, at: clock(new Date(at), timeZone), days }, now, timeZone)!;

export async function addAlarm(ctx: ToolContext, input: { label: string; at: string; days?: number[]; snoozeMinutes?: number }): Promise<Alarm> {
  if (Number.isNaN(Date.parse(input.at))) throw new ToolError('No entiendo a qué hora es la alarma.');
  const days = [...new Set((input.days ?? []).filter((day) => day >= 1 && day <= 7))].sort();
  const alarm: Alarm = {
    id: newId(),
    label: clean(input.label) || 'Alarma',
    at: days.length ? again({ at: input.at, days }, ctx) : new Date(input.at).toISOString(),
    days,
    snoozeMinutes: Math.min(60, Math.max(1, Math.round(input.snoozeMinutes ?? 10))),
    state: 'pendiente',
  };
  await edit(ctx, (doc) => ({ ...doc, alarms: [...(doc.alarms ?? []).filter((one) => one.state !== 'hecha'), alarm].slice(-30) }));
  return alarm;
}

export async function snoozeAlarm(ctx: ToolContext, idOrWords: string, minutes?: number): Promise<Alarm> {
  let found: Alarm | undefined;
  await edit(ctx, (doc) => {
    const alarms = doc.alarms ?? [];
    found = alarms.find((one) => one.id === idOrWords) ?? alarms.filter((one) => one.state !== 'hecha' && plain(one.label).includes(plain(idOrWords))).at(-1) ?? alarms.filter((one) => one.state === 'sonando').at(-1);
    if (!found) return doc;
    const next = snooze(found, ctx.now, minutes);
    found = next;
    return { ...doc, alarms: alarms.map((one) => (one.id === next.id ? next : one)) };
  });
  if (!found) throw new ToolError('No hay ninguna alarma sonando que posponer.');
  return found;
}

/** `forGood`: he no longer wants it. Otherwise only the ring he is hearing ends. */
export async function stopAlarm(ctx: ToolContext, idOrWords: string, forGood = false): Promise<Alarm> {
  let found: Alarm | undefined;
  await edit(ctx, (doc) => {
    const alarms = doc.alarms ?? [];
    found = alarms.find((one) => one.id === idOrWords) ?? alarms.filter((one) => one.state !== 'hecha' && plain(one.label).includes(plain(idOrWords))).at(-1);
    if (!found) return doc;
    const next = alarmStopped(found, forGood);
    found = next;
    return { ...doc, alarms: alarms.map((one) => (one.id === next.id ? next : one)) };
  });
  if (!found) throw new ToolError('Esa alarma ya no está.');
  return found;
}

/** When the next one rings, to be there on time. */
export function nextAlarm(ctx: ToolContext): number | null {
  if (isOff(ctx, 'altavoz')) return null;
  const all = (readAlta(ctx.docs).alarms ?? []).flatMap((alarm) => alarmNext(alarm) ?? []);
  return all.length ? Math.min(...all) : null;
}

/** Part of the heartbeat: alarms ring through notices and computers, with snooze buttons. */
export async function tickAlarms(ctx: Context): Promise<void> {
  if (isOff(ctx, 'altavoz')) return;
  const now = ctx.now.getTime();
  const due = (readAlta(ctx.docs).alarms ?? []).filter((alarm) => (alarmNext(alarm) ?? Infinity) <= now);
  for (const alarm of due) {
    const ringing = ({ snoozedUntil: _, ...one }: Alarm): Alarm => ({ ...one, state: 'sonando', rungAt: ctx.now.toISOString(), ...(one.days.length ? { at: again(one, ctx) } : {}) });
    await edit(ctx, (doc) => ({ ...doc, alarms: (doc.alarms ?? []).map((one) => (one.id === alarm.id ? ringing(one) : one)) }));
    const at = alarmNext(alarm)!;
    const late = now - at >= 2 * MINUTE;
    const text = `${alarm.label}: ${late ? `era a las ${clock(at, ctx.timeZone)} y son` : 'son'} las ${clock(ctx.now, ctx.timeZone)}.${alarm.snoozedUntil ? '' : ' Una alarma que no puede fallar va en el reloj del móvil; esta suena por avisos y ordenadores.'}`;
    for (const { id, online, can } of ctx.pc.state()) if (online && can.includes('notify')) await ctx.pc.enqueue({ kind: 'do', action: 'notify', arg: text }, { device: id });
    await ctx.notify({
      id: `alarma-${alarm.id}-${new Date(at).toISOString()}`,
      title: 'Alarma',
      text,
      loud: true,
      buttons: [
        { label: `Posponer ${alarm.snoozeMinutes} min`, act: { action: 'alarmSnooze', id: alarm.id } },
        { label: 'Ya estoy', act: { action: 'alarmStop', id: alarm.id } },
      ],
    });
  }
}

// ---------------------------------------------------------------- 86: voice routines

export async function addVoiceRoutine(ctx: ToolContext, input: { phrase: string; order: string }): Promise<VoiceRoutine> {
  const routine: VoiceRoutine = { id: newId(), phrase: need(input.phrase, '¿Con qué frase la disparo?'), order: need(input.order, '¿Y qué hago cuando la digas?'), on: true };
  await edit(ctx, (doc) => ({ ...doc, routines: [...(doc.routines ?? []).filter((one) => plain(one.phrase) !== plain(routine.phrase)), routine].slice(-30) }));
  return routine;
}

export async function setVoiceRoutine(ctx: ToolContext, phrase: string, on: boolean): Promise<VoiceRoutine> {
  let found: VoiceRoutine | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    routines: (doc.routines ?? []).map((one) => {
      if (plain(one.phrase) !== plain(phrase)) return one;
      found = { ...one, on };
      return found;
    }),
  }));
  if (!found) throw new ToolError(`No tengo ninguna rutina con la frase «${phrase}».`);
  return found;
}

/** What a sentence triggers, marking it used. Unclear triggers nothing. */
export async function triggerRoutine(ctx: ToolContext, said: string): Promise<{ order: string; phrase: string } | { unclear: string[] } | null> {
  const found = matchRoutine(readAlta(ctx.docs).routines ?? [], said);
  if (!found || 'unclear' in found) return found;
  await edit(ctx, (doc) => ({ ...doc, routines: (doc.routines ?? []).map((one) => (one.id === found.routine.id ? { ...one, lastAt: ctx.now.toISOString() } : one)) }));
  return { order: found.routine.order, phrase: found.routine.phrase };
}

// ---------------------------------------------------------------- 87/88/90: devices, broadcast, intercom

export async function registerDevice(ctx: ToolContext, input: { name: string; room: string; kind: RoomDevice['kind']; kiosk?: boolean; id?: string }): Promise<RoomDevice> {
  const device: RoomDevice = {
    id: input.id ?? newId(),
    name: need(input.name, '¿Cómo se llama el aparato?'),
    room: need(input.room, '¿En qué habitación está?'),
    kind: input.kind,
    ...(input.kiosk ? { kiosk: true } : {}),
    lastSeenAt: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, devices: [...(doc.devices ?? []).filter((one) => one.id !== device.id && plain(`${one.name} ${one.room}`) !== plain(`${device.name} ${device.room}`)), device].slice(-20) }));
  return device;
}

async function pushInbox(ctx: ToolContext, input: Omit<IntercomMessage, 'id' | 'at'>): Promise<IntercomMessage> {
  const message: IntercomMessage = { ...input, id: newId(), at: ctx.now.toISOString(), text: clean(input.text, 600) };
  await edit(ctx, (doc) => ({ ...doc, inbox: [...(doc.inbox ?? []), message].slice(-60) }));
  return message;
}

/** A notice to every device (87): Telegram/push, computers on, and registered tablets. */
export async function broadcast(ctx: Context, title: string, text: string): Promise<string[]> {
  const channels: string[] = [];
  if (await ctx.notify({ id: `difusion-${newId()}`, title, text, loud: true })) channels.push('Telegram y push');
  for (const { id, name, online, can } of ctx.pc.state())
    if (online && can.includes('notify')) {
      await ctx.pc.enqueue({ kind: 'do', action: 'notify', arg: `${title}: ${text}`.slice(0, 250) }, { device: id });
      channels.push(name);
    }
  for (const device of readAlta(ctx.docs).devices ?? [])
    if (device.kind !== 'pc') {
      await pushInbox(ctx, { from: 'Helen', toDeviceId: device.id, toRoom: device.room, kind: 'aviso', text: `${title}: ${text}` });
      channels.push(`${device.name} (${device.room})`);
    }
  return channels;
}

/** Intercom between rooms (88): text or a voice note transcript to a registered device. */
export async function intercom(ctx: Context, input: { to: string; text: string; kind?: 'texto' | 'voz'; from?: string }): Promise<{ device: RoomDevice; message: IntercomMessage }> {
  const found = findDevice(readAlta(ctx.docs).devices ?? [], input.to);
  if (!found) throw new ToolError(`No tengo registrado ningún aparato en «${input.to}». Sin un aparato en la habitación no hay altavoz que suene: regístralo en Control, en Altavoz.`);
  if ('unclear' in found) throw new ToolError(`¿A cuál? Hay: ${found.unclear.join(', ')}.`);
  const message = await pushInbox(ctx, {
    from: clean(input.from) || 'Eneko',
    toDeviceId: found.device.id,
    toRoom: found.device.room,
    kind: input.kind ?? 'texto',
    text: need(input.text, '¿Qué digo en la otra habitación?'),
  });
  if (found.device.kind === 'pc') {
    const pc = ctx.pc.state().find(({ id, online }) => id === found.device.id && online);
    if (pc?.can.includes('notify')) await ctx.pc.enqueue({ kind: 'do', action: 'notify', arg: `Intercomunicador: ${message.text}`.slice(0, 250) }, { device: pc.id });
  }
  return { device: found.device, message };
}

export async function markHeard(ctx: ToolContext, deviceId: string): Promise<number> {
  let count = 0;
  await edit(ctx, (doc) => ({
    ...doc,
    inbox: (doc.inbox ?? []).map((one) => {
      if (one.toDeviceId !== deviceId || one.heardAt) return one;
      count += 1;
      return { ...one, heardAt: ctx.now.toISOString() };
    }),
  }));
  return count;
}

// ---------------------------------------------------------------- 91: sleep sounds, stories, audiobooks

export async function playSleepSound(ctx: ToolContext, words: string): Promise<Playback> {
  const sound = SLEEP_SOUNDS.find((one) => plain(one.name) === plain(words) || one.id === plain(words).replace(/ /g, '-')) ?? SLEEP_SOUNDS[0]!;
  const playback: Playback = { id: newId(), kind: 'sonido', title: sound.name, source: 'radio', state: 'sonando', positionSec: 0, updatedAt: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, playback }));
  return playback;
}

export async function addBook(ctx: ToolContext, input: { title: string; author?: string; kind: BookItem['kind']; url?: string; fileName?: string }): Promise<BookItem> {
  const url = input.url ? cleanStreamUrl(input.url) : undefined;
  if (input.url && !url) throw new ToolError('Esa dirección no vale: tiene que ser http o https, sin credenciales dentro.');
  const book: BookItem = {
    id: newId(),
    title: need(input.title, '¿Cómo se llama?'),
    ...(input.author ? { author: clean(input.author) } : {}),
    kind: input.kind,
    ...(url ? { url } : {}),
    ...(input.fileName ? { fileName: clean(input.fileName) } : {}),
    positionSec: 0,
    addedAt: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, books: [...(doc.books ?? []).filter((one) => plain(one.title) !== plain(book.title)), book].slice(-60) }));
  return book;
}

export async function playBook(ctx: ToolContext, words: string): Promise<{ book: BookItem; playback: Playback }> {
  const books = readAlta(ctx.docs).books ?? [];
  const hits = books.filter((one) => plain(one.title).includes(plain(words)) || plain(words).includes(plain(one.title)));
  if (hits.length !== 1) throw new ToolError(books.length ? `¿Cuál? Tienes: ${books.map(({ title }) => title).join(', ')}.` : 'No tienes audiolibros ni cuentos guardados. Añade uno con su archivo o su dirección.');
  const book = hits[0]!;
  const playback: Playback = { id: newId(), kind: book.kind, title: book.title, source: 'radio', state: 'sonando', positionSec: book.positionSec, ...(book.url ? { url: book.url } : {}), updatedAt: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, playback }));
  return { book, playback };
}

export async function saveBookPosition(ctx: ToolContext, id: string, positionSec: number): Promise<void> {
  await edit(ctx, (doc) => ({ ...doc, books: (doc.books ?? []).map((one) => (one.id === id ? { ...one, positionSec: Math.max(0, Math.floor(positionSec) || 0) } : one)) }));
}

// ---------------------------------------------------------------- 92: bookings

export async function proposeBooking(ctx: ToolContext, input: { what: string; where?: string; when?: string; people?: number; priceCents?: number; note?: string }): Promise<Booking> {
  const booking: Booking = {
    id: newId(),
    what: need(input.what, '¿Qué reservo o compro?'),
    ...(input.where ? { where: clean(input.where) } : {}),
    ...(input.when ? { when: clean(input.when) } : {}),
    ...(input.people ? { people: Math.min(50, Math.max(1, Math.round(input.people))) } : {}),
    ...(input.priceCents !== undefined ? { priceCents: Math.max(0, Math.round(input.priceCents)) } : {}),
    status: 'propuesta',
    payment: 'nunca_sola',
    ...(input.note ? { note: clean(input.note, 300) } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, bookings: [...(doc.bookings ?? []), booking].slice(-40) }));
  return booking;
}

/** Confirming or delegating needs his yes, checked by the ask flow; paying is never a step. */
export async function stepBooking(ctx: Context, id: string, step: 'confirmar' | 'delegar' | 'cancelar' | 'hecha'): Promise<Booking> {
  let found: Booking | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    bookings: (doc.bookings ?? []).map((one) => {
      if (one.id !== id) return one;
      found = bookingStep(one, step, true);
      return found;
    }),
  }));
  if (!found) throw new ToolError('Esa reserva ya no está.');
  if (step === 'delegar') {
    const { delegateToHelen } = await import('./permisos.ts');
    await delegateToHelen(
      ctx,
      `Reserva confirmada por Eneko, hazla tú con tus conectores y avísale: ${found.what}${found.where ? ` en ${found.where}` : ''}${found.when ? `, ${found.when}` : ''}${found.people ? `, para ${found.people}` : ''}. Si hay que pagar, para antes de pagar y pídele el sí con el total exacto: nunca pagues sola.`,
    );
  }
  return found;
}

// ---------------------------------------------------------------- 93: who is speaking

export async function addVoiceProfile(ctx: ToolContext, input: { name: string; consent: boolean; samples?: number }): Promise<VoiceProfile> {
  if (!input.consent) throw new ToolError('Sin su consentimiento claro no guardo ningún perfil de voz. Es opt-in y la huella no sale del aparato.');
  const profile: VoiceProfile = { id: newId(), name: need(input.name, '¿De quién es la voz?'), consentAt: ctx.now.toISOString(), samples: Math.max(0, Math.round(input.samples ?? 0)), enabled: true, localOnly: true };
  await edit(ctx, (doc) => ({ ...doc, voiceProfiles: [...(doc.voiceProfiles ?? []).filter((one) => plain(one.name) !== plain(profile.name)), profile].slice(-12) }));
  return profile;
}

export async function forgetVoiceProfile(ctx: ToolContext, name: string): Promise<boolean> {
  let gone = false;
  await edit(ctx, (doc) => {
    const kept = (doc.voiceProfiles ?? []).filter((one) => plain(one.name) !== plain(name));
    gone = kept.length !== (doc.voiceProfiles ?? []).length;
    return { ...doc, voiceProfiles: kept };
  });
  return gone;
}

/** Scores come from the device; the server keeps no voiceprint, only the answer. */
export function identifySpeaker(ctx: ToolContext, scores: Array<{ name: string; score: number }>): { name: string } | { unclear: true } {
  const enabled = new Set((readAlta(ctx.docs).voiceProfiles ?? []).filter(({ enabled }) => enabled).map(({ name }) => plain(name)));
  return whoSpeaks(scores.filter(({ name }) => enabled.has(plain(name))));
}

// ---------------------------------------------------------------- 94: call or write

export async function draftContact(ctx: ToolContext, input: { contactName: string; via: ContactDraft['via']; text: string }): Promise<ContactDraft> {
  const draft: ContactDraft = { id: newId(), contactName: need(input.contactName, '¿A quién?'), via: input.via, text: need(input.text, '¿Qué le digo?'), status: 'borrador', at: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, drafts: [...(doc.drafts ?? []), draft].slice(-30) }));
  return draft;
}

export async function settleDraft(ctx: ToolContext, id: string, status: 'confirmado' | 'enviado' | 'descartado'): Promise<ContactDraft> {
  let found: ContactDraft | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    drafts: (doc.drafts ?? []).map((one) => {
      if (one.id !== id) return one;
      found = { ...one, status };
      return found;
    }),
  }));
  if (!found) throw new ToolError('Ese borrador ya no está.');
  return found;
}

// ---------------------------------------------------------------- the view

export function altavozView(ctx: ToolContext): AltavozView {
  const doc = readAlta(ctx.docs);
  return {
    source: doc.source ?? 'pc',
    spotify: {
      configured: spotifyConfigured(),
      premiumNote: spotifyConfigured() ? 'Spotify conectado con tu OAuth; controlar la reproducción necesita Premium.' : 'Spotify sin conectar: necesita tu aplicación, tu OAuth oficial y Premium para reproducir dentro.',
    },
    playback: doc.playback ?? null,
    stations: doc.stations ?? [],
    alarms: (doc.alarms ?? []).filter((one) => one.state !== 'hecha'),
    routines: doc.routines ?? [],
    devices: doc.devices ?? [],
    inbox: (doc.inbox ?? []).slice(-30).reverse(),
    sleepSounds: SLEEP_SOUNDS,
    books: doc.books ?? [],
    bookings: (doc.bookings ?? []).slice(-20).reverse(),
    voiceProfiles: doc.voiceProfiles ?? [],
    drafts: (doc.drafts ?? []).slice(-20).reverse(),
    rainWatch: doc.rainWatch !== false,
    limits: ALTA_LIMITS,
  };
}
