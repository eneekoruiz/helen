'use client';

import { useEffect, useRef, useState } from 'react';

import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { ago, clock } from '@/lib/dates';

import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';

/**
 * What he would ask a speaker for (music, alarms, something to fall asleep to) and how far she goes on her own.
 * The tablet left on in a room lives at /tablet.
 */
const SOURCES = { pc: 'el ordenador', spotify: 'Spotify', helen: 'Helen' } as const;
const LEVELS = { sola: 'Sola', consultando: 'Pregunta', nunca: 'Nunca' } as const;

export default function Altavoz({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const now = useNow();
  const view = state.altavoz;
  const permisos = state.permisos;
  const [stationName, setStationName] = useState('');
  const [stationUrl, setStationUrl] = useState('');
  const [stationKind, setStationKind] = useState<'radio' | 'podcast'>('radio');
  const [deviceName, setDeviceName] = useState('');
  const [room, setRoom] = useState('');
  const [cap, setCap] = useState('');
  const audio = useRef<HTMLAudioElement>(null);
  const noise = useRef<{ ctx: AudioContext; gain: GainNode } | null>(null);
  const [sleeping, setSleeping] = useState('');

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
    return answer;
  };

  useEffect(
    () => () => {
      noise.current?.ctx.close().catch(() => undefined);
    },
    [],
  );

  if (!view || !permisos) return <p className="empty">Sin datos de altavoz todavía.</p>;

  /** Sleep sounds (91): filtered noise made here, no file and no network. */
  const playSleep = (id: string) => {
    const sound = view.sleepSounds.find((one) => one.id === id);
    if (!sound) return;
    noise.current?.ctx.close().catch(() => undefined);
    const ctx = new AudioContext();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = sound.noise === 'blanco' ? white : (last + 0.02 * white) / 1.02;
      data[i] = sound.noise === 'marron' ? last * 3.5 : last * 2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = sound.filterHz;
    const gain = ctx.createGain();
    gain.gain.value = 0.18;
    if (sound.swellSeconds) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 1 / sound.swellSeconds;
      const depth = ctx.createGain();
      depth.gain.value = 0.08;
      lfo.connect(depth).connect(gain.gain);
      lfo.start();
    }
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
    noise.current = { ctx, gain };
    setSleeping(sound.name);
  };
  const stopSleep = () => {
    noise.current?.ctx.close().catch(() => undefined);
    noise.current = null;
    setSleeping('');
  };

  const playback = view.playback;

  return (
    <>
      <Topics title="Escuchar">
        <Topic title="Música" text={playback ? playback.title : 'Desde el ordenador, Spotify o aquí mismo'}>
          <div className="seg seg--wide" role="group" aria-label="De dónde sale la música">
            {(['pc', 'spotify', 'helen'] as const).map((source) => (
              <button key={source} type="button" aria-pressed={view.source === source} onClick={() => void send({ action: 'musicSource', source }, `La pongo desde ${SOURCES[source]}.`)}>
                {SOURCES[source].charAt(0).toUpperCase() + SOURCES[source].slice(1)}
              </button>
            ))}
          </div>
          {view.source === 'spotify' && <p className="empty">{view.spotify.premiumNote}</p>}
          {playback ? (
            <p>
              <strong>{playback.title}</strong>
              <small>
                {playback.state === 'sonando' ? 'Sonando' : 'En pausa'}
                {playback.room ? ` en ${playback.room}` : ''}
              </small>
              {playback.url ? <audio ref={audio} controls src={playback.url} /> : null}
            </p>
          ) : (
            <p className="empty">Dime «pon música tranquila» o elige una emisora.</p>
          )}
        </Topic>
        <Topic title="Radio y pódcast" text={view.stations.length ? view.stations.map(({ name }) => name).join(', ') : 'Tus emisoras'}>
          {view.stations.length ? (
            <p>
              {view.stations.map((station) => (
                <button key={station.id} type="button" className="chip" onClick={() => void send({ action: 'stationPlay', name: station.name }, `Suena ${station.name}.`)}>
                  {station.name}
                </button>
              ))}
            </p>
          ) : (
            <p className="empty">Añade tus emisoras y pódcast con su dirección.</p>
          )}
          <div className="asks">
            <label className="field">
              Nombre
              <input value={stationName} onChange={(event) => setStationName(event.target.value)} />
            </label>
            <label className="field">
              Dirección
              <input placeholder="https://…" value={stationUrl} onChange={(event) => setStationUrl(event.target.value)} />
            </label>
            <label className="field">
              Tipo
              <select value={stationKind} onChange={(event) => setStationKind(event.target.value as 'radio' | 'podcast')}>
                <option value="radio">Radio</option>
                <option value="podcast">Pódcast</option>
              </select>
            </label>
            <button
              type="button"
              className="chip"
              onClick={() => stationName.trim() && stationUrl.trim() && void send({ action: 'stationAdd', name: stationName.trim(), kind: stationKind, url: stationUrl.trim() }, 'Guardada.')}
            >
              Añadir
            </button>
          </div>
        </Topic>
        <Topic title="Para dormir" text={sleeping || 'Lluvia, ruido blanco y audiolibros'}>
          <p>
            {view.sleepSounds.map((sound) => (
              <button key={sound.id} type="button" className="chip" aria-pressed={sleeping === sound.name} onClick={() => playSleep(sound.id)}>
                {sound.name}
              </button>
            ))}
            {sleeping ? (
              <button type="button" className="chip" onClick={stopSleep}>
                Parar {sleeping}
              </button>
            ) : null}
          </p>
          {view.books.length ? (
            <ul className="plain">
              {view.books.map((book) => (
                <li key={book.id}>
                  <span className="plain__two">
                    {book.title}
                    <small>
                      {book.author ? `${book.author}, ` : ''}vas por el minuto {Math.floor(book.positionSec / 60)}
                    </small>
                  </span>
                  {book.url ? (
                    <audio
                      controls
                      src={book.url}
                      onPause={(event) => void send({ action: 'bookPosition', id: book.id, positionSec: Math.floor(event.currentTarget.currentTime) }, 'Posición guardada.')}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Dime «añade este audiolibro» con su dirección y sigo por donde lo dejaste.</p>
          )}
        </Topic>
        <Topic title="Alarmas" text={view.alarms.length ? view.alarms.map((alarm) => clock(alarm.snoozedUntil ?? alarm.at)).join(', ') : 'Ninguna puesta'}>
          {view.alarms.length ? (
            <ul className="failures">
              {view.alarms.map((alarm) => (
                <li key={alarm.id}>
                  <p>
                    <strong>{alarm.label}</strong>, a las {clock(alarm.snoozedUntil ?? alarm.at)}
                  </p>
                  <p>
                    <button type="button" className="chip" onClick={() => void send({ action: 'alarmSnooze', id: alarm.id }, 'Pospuesta.')}>
                      Posponer {alarm.snoozeMinutes} min
                    </button>
                    <button type="button" className="chip" onClick={() => void send({ action: 'alarmStop', id: alarm.id }, 'Alarma parada.')}>
                      Ya estoy
                    </button>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Dime «despiértame a las siete». La que no pueda fallar, mejor en el reloj del móvil.</p>
          )}
        </Topic>
      </Topics>
      <Topics title="En casa">
        <Topic title="Habitaciones" text={view.devices.length ? view.devices.map(({ room: where }) => where).join(', ') : 'Para hablarte en cada una'}>
          {view.devices.length ? (
            <ul className="plain">
              {view.devices.map((device) => (
                <li key={device.id}>
                  <span className="plain__two">
                    {device.name}
                    <small>
                      {device.room}
                      {device.kiosk ? ', siempre encendida' : ''}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Deja una tablet enchufada con {window.location.host}/tablet abierto y podré hablarte en esa habitación.</p>
          )}
          <div className="asks">
            <label className="field">
              Aparato
              <input placeholder="Tablet cocina" value={deviceName} onChange={(event) => setDeviceName(event.target.value)} />
            </label>
            <label className="field">
              Habitación
              <input placeholder="Cocina" value={room} onChange={(event) => setRoom(event.target.value)} />
            </label>
            <button
              type="button"
              className="chip"
              onClick={() =>
                deviceName.trim() && room.trim() && void send({ action: 'deviceRegister', name: deviceName.trim(), room: room.trim(), kind: 'tablet', kiosk: true }, 'Aparato registrado.')
              }
            >
              Añadir tablet
            </button>
          </div>
          {view.inbox.filter((one) => !one.heardAt).length ? (
            <ul className="failures">
              {view.inbox
                .filter((one) => !one.heardAt)
                .map((message) => (
                  <li key={message.id}>
                    <p>
                      <strong>{message.toRoom}:</strong> {message.text}
                    </p>
                    <button type="button" className="chip" onClick={() => void send({ action: 'intercomHeard', deviceId: message.toDeviceId }, 'Oído.')}>
                      Oído
                    </button>
                  </li>
                ))}
            </ul>
          ) : null}
        </Topic>
        <Topic title="Reservas" text={view.bookings.length ? `${view.bookings.length}` : 'Mesa, peluquería, lo que sea'}>
          {view.bookings.length ? (
            <ul className="plain">
              {view.bookings.map((booking) => (
                <li key={booking.id}>
                  <span className="plain__two">
                    {booking.what}
                    <small>{[booking.where, booking.when, booking.status].filter(Boolean).join(', ')}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Dime dónde y cuándo. La preparo, tú la confirmas y pagas tú.</p>
          )}
        </Topic>
        <Topic title="Quién habla" text={view.voiceProfiles.length ? view.voiceProfiles.map(({ name }) => name).join(', ') : 'Distinguir tu voz de otra'}>
          <p className="empty">
            {view.voiceProfiles.length ? `Reconozco a ${view.voiceProfiles.map(({ name }) => name).join(', ')}.` : 'Todavía no distingo voces.'} Si no tengo claro quién habla, pregunto. La huella de
            la voz no sale del aparato.
          </p>
        </Topic>
      </Topics>
      <section>
        <h2>Hasta dónde llega</h2>
        <div className="plain">
          <label className="switch">
            <span className="auto__name">Avisarme si va a llover</span>
            <input
              type="checkbox"
              role="switch"
              checked={view.rainWatch}
              onChange={(event) => void send({ action: 'rainWatch', on: event.target.checked }, event.target.checked ? 'Aviso de lluvia encendido.' : 'Aviso de lluvia apagado.')}
            />
          </label>
        </div>
        <div className="topics">
          <Topic
            title="Qué hace sin preguntarte"
            text={`${permisos.functions.filter(({ level }) => level === 'sola').length} cosas sola, ${permisos.functions.filter(({ level }) => level === 'consultando').length} preguntando`}
          >
            <ul className="plain">
              {permisos.functions.map((rule) => (
                <li key={rule.id}>
                  <span className="plain__two">
                    {rule.name}
                    <small>{rule.does}</small>
                  </span>
                  <span className="seg" role="group" aria-label={rule.name}>
                    {(['sola', 'consultando', 'nunca'] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={rule.level === level}
                        onClick={() => void send({ action: 'level', id: rule.id, level }, `${rule.name}: ${LEVELS[level].toLowerCase()}.`)}
                      >
                        {LEVELS[level]}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="empty">Pagar, reservar y llamar te lo pregunto siempre.</p>
          </Topic>
          <Topic title="Lo de hoy y lo que gasta" text={permisos.today.length ? `${permisos.today.length} cambios` : 'Hoy no ha cambiado nada tuyo'}>
            <p>
              {permisos.spend.todayEuros !== null ? `Hoy llevo unos ${String(permisos.spend.todayEuros).replace('.', ',')} € de IA. ` : ''}Este mes,{' '}
              {permisos.spend.monthTokens.toLocaleString('es-ES')} tokens
              {permisos.spend.capTokens ? ` de los ${permisos.spend.capTokens.toLocaleString('es-ES')} de tu tope` : ', sin tope'}.
            </p>
            {permisos.today.length ? (
              <ul className="plain">
                {permisos.today.slice(0, 8).map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="empty">Hoy todavía no he cambiado nada tuyo.</p>
            )}
            <p>
              <input aria-label="Tope mensual en tokens" inputMode="numeric" placeholder="Tope mensual en tokens (0 = sin tope)" value={cap} onChange={(event) => setCap(event.target.value)} />
              <button type="button" className="chip" onClick={() => cap.trim() && void send({ action: 'spendCap', capTokens: Number(cap) || 0 }, 'Tope guardado.')}>
                Guardar tope
              </button>
            </p>
          </Topic>
          <Topic title="Parar todo" text={permisos.paused ? 'Está parado' : 'Hasta que tú digas'}>
            <p>
              {permisos.paused ? (
                <>
                  Todo parado {ago(permisos.paused.at, now)}.
                  <button type="button" className="chip" onClick={() => void send({ action: 'resumeAll' }, 'Reanudado todo.')}>
                    Reanudar todo
                  </button>
                </>
              ) : (
                <button type="button" className="chip" onClick={() => void send({ action: 'pauseAll' }, 'Parado todo con calma.')}>
                  Parar todo
                </button>
              )}
            </p>
            <p className="empty">Dejo de hacer cosas hasta que me digas. Para echar a todo el mundo, está el cierre de Ajustes.</p>
          </Topic>
          <Topic title="Lo que queda por arreglar" text={permisos.pending.length > 1 ? `${permisos.pending.length} cosas` : permisos.pending.length ? 'Una cosa' : 'Nada'}>
            <p>
              {permisos.pending.length ? `Por arreglar: ${permisos.pending.map(({ code }) => code).join(', ')}.` : 'No queda ningún fallo ni sugerencia.'}
              {permisos.pending.length ? (
                <button type="button" className="chip" onClick={() => void send({ action: 'handoffPending' }, 'Pendientes en la cola de Helen.')}>
                  Pasárselos a Helen
                </button>
              ) : null}
            </p>
            <p className="empty">{permisos.coach.note}</p>
          </Topic>
        </div>
      </section>
      {view.limits.length > 0 && (
        <details className="fold">
          <summary>
            Lo que no puedo hacer <ChevronDown aria-hidden="true" />
          </summary>
          <ul className="plain">
            {view.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
