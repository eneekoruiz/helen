'use client';

import { useEffect, useRef, useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { alarmSays } from '@/lib/altavoz';
import type { ActionRequest, HelenState } from '@/lib/contract';

import { useData } from '../HelenProvider';

/**
 * Phase 9 and the rest of phase 1 in Control: music source and session,
 * radio/podcast player, alarms with snooze, room devices and the intercom
 * inbox, sleep sounds generated in the browser, audiobooks, bookings,
 * voice profiles, permission levels, today's cost and cap, the gentle stop
 * and the pending handed to Helen. The fixed tablet lives at /tablet.
 */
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

  const big = { minHeight: 52, fontSize: '1.02rem', padding: '0.65rem 1rem' } as const;
  const playback = view.playback;

  return (
    <section>
      <h2>Altavoz y música</h2>
      <p>
        Fuente:{' '}
        {(['pc', 'spotify', 'helen'] as const).map((source) => (
          <button key={source} type="button" className="chip" aria-pressed={view.source === source} onClick={() => void send({ action: 'musicSource', source }, `Fuente: ${source}.`)}>
            {source === 'pc' ? 'Ordenador' : source === 'spotify' ? 'Spotify' : 'Helen'}
          </button>
        ))}{' '}
        <small>{view.spotify.premiumNote}</small>
      </p>
      {playback ? (
        <p>
          <strong>{playback.state === 'sonando' ? 'Suena' : 'En pausa'}:</strong> {playback.title}
          {playback.room ? ` en ${playback.room}` : ''}
          {playback.url ? (
            <>
              {' '}
              <audio ref={audio} controls src={playback.url} style={{ display: 'block', width: '100%', marginTop: 8 }} />
            </>
          ) : null}
        </p>
      ) : (
        <p className="empty">No suena nada. Dime «pon música tranquila» o elige una emisora.</p>
      )}

      <h2>Radio y pódcast</h2>
      {view.stations.length ? (
        <p>
          {view.stations.map((station) => (
            <button key={station.id} type="button" className="chip" style={big} onClick={() => void send({ action: 'stationPlay', name: station.name }, `Suena ${station.name}.`)}>
              {station.name}
            </button>
          ))}
        </p>
      ) : (
        <p className="empty">Sin emisoras ni pódcast: añade la dirección pública de un stream o de un RSS.</p>
      )}
      <p>
        <input aria-label="Nombre de la emisora" placeholder="Nombre" value={stationName} onChange={(event) => setStationName(event.target.value)} />{' '}
        <input aria-label="Dirección del stream o RSS" placeholder="https://…" value={stationUrl} onChange={(event) => setStationUrl(event.target.value)} />{' '}
        <select aria-label="Tipo" value={stationKind} onChange={(event) => setStationKind(event.target.value as 'radio' | 'podcast')}>
          <option value="radio">Radio</option>
          <option value="podcast">Pódcast</option>
        </select>{' '}
        <button
          type="button"
          className="chip"
          onClick={() => stationName.trim() && stationUrl.trim() && void send({ action: 'stationAdd', name: stationName.trim(), kind: stationKind, url: stationUrl.trim() }, 'Guardada.')}
        >
          Añadir
        </button>
      </p>

      <h2>Alarmas</h2>
      {view.alarms.length ? (
        <ul className="failures">
          {view.alarms.map((alarm) => (
            <li key={alarm.id}>
              <p>
                <strong>{alarm.label}</strong> · {alarmSays(alarm, now)}
              </p>
              <p>
                {alarm.state === 'pendiente' ? null : (
                  <>
                    <button type="button" className="chip" style={big} onClick={() => void send({ action: 'alarmSnooze', id: alarm.id }, 'Pospuesta.')}>
                      Posponer {alarm.snoozeMinutes} min
                    </button>{' '}
                    <button type="button" className="chip" style={big} onClick={() => void send({ action: 'alarmStop', id: alarm.id }, 'Alarma parada.')}>
                      Ya estoy
                    </button>{' '}
                  </>
                )}
                <button type="button" className="chip" style={big} aria-label={`Quitar la alarma ${alarm.label}`} onClick={() => void send({ action: 'alarmDrop', id: alarm.id }, 'Alarma quitada.')}>
                  Quitar
                </button>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Sin alarmas. La que no puede fallar va en el reloj del móvil; estas suenan por avisos y ordenadores.</p>
      )}
      <p>
        <label className="switch">
          <span className="auto__name">Avisarme si va a llover</span>
          <input type="checkbox" checked={view.rainWatch} onChange={(event) => void send({ action: 'rainWatch', on: event.target.checked }, event.target.checked ? 'Aviso de lluvia encendido.' : 'Aviso de lluvia apagado.')} />
        </label>
      </p>

      <h2>Habitaciones e intercomunicador</h2>
      {view.devices.length ? (
        <ul className="plain">
          {view.devices.map((device) => (
            <li key={device.id}>
              <strong>{device.name}</strong> · {device.room} · {device.kind}
              {device.kiosk ? ' · pantalla fija' : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Sin aparatos registrados: sin un aparato en la habitación no hay altavoz que suene. La tablet fija vive en /tablet, abierta y enchufada.</p>
      )}
      <p>
        <input aria-label="Nombre del aparato" placeholder="Tablet cocina" value={deviceName} onChange={(event) => setDeviceName(event.target.value)} />{' '}
        <input aria-label="Habitación" placeholder="Cocina" value={room} onChange={(event) => setRoom(event.target.value)} />{' '}
        <button
          type="button"
          className="chip"
          onClick={() => deviceName.trim() && room.trim() && void send({ action: 'deviceRegister', name: deviceName.trim(), room: room.trim(), kind: 'tablet', kiosk: true }, 'Aparato registrado.')}
        >
          Registrar tablet
        </button>
      </p>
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

      <h2>Para dormir</h2>
      <p>
        {view.sleepSounds.map((sound) => (
          <button key={sound.id} type="button" className="chip" style={big} aria-pressed={sleeping === sound.name} onClick={() => playSleep(sound.id)}>
            {sound.name}
          </button>
        ))}{' '}
        {sleeping ? (
          <button type="button" className="chip" style={big} onClick={stopSleep}>
            Parar {sleeping}
          </button>
        ) : null}
      </p>
      {view.books.length ? (
        <ul className="plain">
          {view.books.map((book) => (
            <li key={book.id}>
              <strong>{book.title}</strong> · {book.kind}
              {book.author ? ` · ${book.author}` : ''} · vas por el segundo {book.positionSec}
              {book.url ? <audio controls src={book.url} style={{ display: 'block', width: '100%', marginTop: 6 }} onPause={(event) => void send({ action: 'bookPosition', id: book.id, positionSec: Math.floor(event.currentTarget.currentTime) }, 'Posición guardada.')} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Sin audiolibros ni cuentos guardados: dime «añade el audiolibro X con esta dirección».</p>
      )}

      <h2>Reservas</h2>
      {view.bookings.length ? (
        <ul className="plain">
          {view.bookings.map((booking) => (
            <li key={booking.id}>
              <strong>{booking.what}</strong>
              {booking.where ? ` · ${booking.where}` : ''}
              {booking.when ? ` · ${booking.when}` : ''} · {booking.status} · pagar nunca sola
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Sin reservas preparadas. Helen propone, tú confirmas, y pagar nunca lo hace sola.</p>
      )}

      <h2>Quién habla</h2>
      <p>
        {view.voiceProfiles.length ? `Perfiles con consentimiento: ${view.voiceProfiles.map(({ name }) => name).join(', ')}.` : 'Sin perfiles de voz.'} Es opt-in y local: en el servidor no se guarda ninguna huella de voz; si no está claro quién habla, pregunta.
      </p>

      <h2>Permisos por niveles</h2>
      <ul className="plain">
        {permisos.functions.map((rule) => (
          <li key={rule.id}>
            <strong>{rule.name}</strong> <small>{rule.does}</small>{' '}
            {(['sola', 'consultando', 'nunca'] as const).map((level) => (
              <button key={level} type="button" className="chip" aria-pressed={rule.level === level} onClick={() => void send({ action: 'level', id: rule.id, level }, `${rule.name}: ${level}.`)}>
                {level}
              </button>
            ))}
          </li>
        ))}
      </ul>
      <p>
        <small>Gastar, pagar, reservar y llamar preguntan siempre, también en «sola».</small>
      </p>

      <h2>Hoy y gasto</h2>
      <p>
        Hoy: {permisos.spend.todayTokens.toLocaleString('es-ES')} tokens
        {permisos.spend.todayEuros !== null ? `, unos ${String(permisos.spend.todayEuros).replace('.', ',')} € según tu precio` : ''}. Mes: {permisos.spend.monthTokens.toLocaleString('es-ES')}
        {permisos.spend.capTokens ? ` de ${permisos.spend.capTokens.toLocaleString('es-ES')} de tu tope` : ' tokens, sin tope'}.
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
        <input aria-label="Tope mensual en tokens" inputMode="numeric" placeholder="Tope mensual en tokens (0 = sin tope)" value={cap} onChange={(event) => setCap(event.target.value)} />{' '}
        <button type="button" className="chip" onClick={() => cap.trim() && void send({ action: 'spendCap', capTokens: Number(cap) || 0 }, 'Tope guardado.')}>
          Guardar tope
        </button>
      </p>

      <h2>Parar todo, con calma</h2>
      <p>
        {permisos.paused ? (
          <>
            En pausa amable desde {new Date(permisos.paused.at).toLocaleString('es-ES')}.{' '}
            <button type="button" className="chip" style={big} onClick={() => void send({ action: 'resumeAll' }, 'Reanudado todo.')}>
              Reanudar todo
            </button>
          </>
        ) : (
          <button type="button" className="chip" style={big} onClick={() => void send({ action: 'pauseAll' }, 'Parado todo con calma.')}>
            Parar todo
          </button>
        )}{' '}
        <small>Pausa reversible sin contraseña; el cierre de seguridad sigue en Ajustes.</small>
      </p>

      <h2>Pendientes con Helen</h2>
      <p>
        {permisos.pending.length ? `${permisos.pending.length} pendientes: ${permisos.pending.map(({ code }) => code).join(', ')}.` : 'Sin fallos ni sugerencias pendientes.'}{' '}
        {permisos.pending.length ? (
          <button type="button" className="chip" onClick={() => void send({ action: 'handoffPending' }, 'Pendientes en la cola de Helen.')}>
            Pasárselos a Helen
          </button>
        ) : null}
      </p>
      <p>
        <small>{permisos.coach.note}</small>
      </p>

      <h2>Límites, claros</h2>
      <ul className="plain">
        {view.limits.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </section>
  );
}
