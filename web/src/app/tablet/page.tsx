'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';

import Link from 'next/link';

import { ChevronLeft } from 'lucide-react';

import { useData, useTalk } from '@/components/HelenProvider';
import { useNow } from '@/hooks/useNow';
import { alarmSays, type RoomDevice } from '@/lib/altavoz';
import { aloud } from '@/lib/client/aloud';
import { clock } from '@/lib/dates';
import { capital } from '@/lib/diet';
import { plain } from '@/lib/hogar';

const CALLED = /^(?:oye\s+|hey\s+|hola\s+)?(?:ellen|helen|elen)[, ]*(.*)$/i;

function Card({ name, children, keys }: { name: string; children: ReactNode; keys?: ReactNode }) {
  return (
    <section className="wall__card">
      <h2>{name}</h2>
      {children}
      {keys && <div className="wall__keys">{keys}</div>}
    </section>
  );
}

const MINE = 'helen:tablet';
const tellers = new Set<() => void>();
const onMine = (tell: () => void) => {
  tellers.add(tell);
  return () => void tellers.delete(tell);
};
const readMine = (): string | null => {
  try {
    return localStorage.getItem(MINE);
  } catch {
    return null;
  }
};
/** Which of his devices this one is. It is known only here, so it is kept here. */
function setMine(id: string): void {
  try {
    localStorage.setItem(MINE, id);
  } catch {
    // Without a place to keep it, it has to be said again next time.
  }
  for (const tell of tellers) tell();
}

/** Where it is, to say only what is for this room and to sound only when it is its turn. */
function Which({ devices, onNew }: { devices: RoomDevice[]; onNew(room: string): void }) {
  const [room, setRoom] = useState('');
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (room.trim()) onNew(room.trim());
  };
  return (
    <Card
      name="¿En qué habitación está?"
      keys={devices.map(({ id, room: where }) => (
        <button key={id} type="button" className="button" onClick={() => setMine(id)}>
          {capital(where)}
        </button>
      ))}
    >
      <p>Así te hablo solo cuando el mensaje es para aquí, y la música suena donde toca.</p>
      <form className="wall__keys" onSubmit={add}>
        <input aria-label="Otra habitación" placeholder="Otra: cocina, salón…" value={room} maxLength={40} onChange={(event) => setRoom(event.target.value)} />
        <button type="submit" className="button" disabled={!room.trim()}>
          Es esta
        </button>
      </form>
    </Card>
  );
}

/**
 * The tablet that stays at home, plugged in: a big clock, what sounds, the alarms and
 * the intercom, which it says aloud. It listens for «Helen» only while this page is open,
 * and says so. The screen stays on where the browser allows it.
 */
export default function TabletPage() {
  const { state, act, refresh } = useData();
  const { send } = useTalk();
  const now = useNow();
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const recognition = useRef<{ stop(): void } | null>(null);
  const which = useSyncExternalStore(onMine, readMine, () => null);
  const said = useRef(new Set<string>());

  const { playback, alarms = [], inbox = [], devices = [] } = state?.altavoz ?? {};
  const mine = devices.find(({ id }) => id === which);
  const messages = inbox.filter(({ heardAt, toDeviceId }) => !heardAt && (!mine || toDeviceId === mine.id));
  // What comes for this room is said once, even if nobody taps on it.
  useEffect(() => {
    for (const { id, from, text } of mine ? messages : []) {
      if (said.current.has(id)) continue;
      said.current.add(id);
      aloud(from === 'Helen' ? text : `Mensaje de ${from}: ${text}`);
    }
  });

  useEffect(() => {
    const timer = setInterval(() => void refresh(), 30_000);
    navigator.wakeLock?.request('screen').catch(() => undefined);
    return () => {
      clearInterval(timer);
      recognition.current?.stop();
    };
  }, [refresh]);

  const listen = () => {
    const from = window as unknown as Record<string, (new () => any) | undefined>;
    const Recognition = from.SpeechRecognition ?? from.webkitSpeechRecognition;
    if (!Recognition) return setHeard('Este navegador no sabe escuchar solo. Prueba con Chrome.');
    const ear = new Recognition();
    ear.lang = 'es-ES';
    ear.continuous = true;
    ear.interimResults = false;
    ear.onresult = (event: any) => {
      const text = String(event.results[event.results.length - 1]?.[0]?.transcript ?? '').trim();
      setHeard(`He oído «${text}»`);
      const called = CALLED.exec(text);
      if (called) void send({ text: called[1]?.trim() || 'Hola, Helen' });
    };
    // The browser stops listening by itself every so often.
    ear.onend = () => {
      if (recognition.current !== ear) return;
      try {
        ear.start();
      } catch {
        setListening(false);
      }
    };
    recognition.current = ear;
    ear.start();
    setListening(true);
  };
  const deafen = () => {
    const ear = recognition.current;
    recognition.current = null;
    ear?.stop();
    setListening(false);
  };

  if (!state) return <div className="page page--wait" aria-busy="true" />;
  /** What is moved to another room goes on there, and here it stops. */
  const here = !playback?.room || !mine || plain(playback.room) === plain(mine.room);
  const join = (room: string) => {
    const id = crypto.randomUUID();
    void act({ action: 'deviceRegister', id, name: `Tablet ${room}`, room, kind: 'tablet', kiosk: true }).then(async (done) => {
      if (!done) return;
      setMine(id);
      await refresh();
    });
  };
  const then = (request: Parameters<typeof act>[0]) => void act(request).then(() => refresh());

  return (
    <div className="wall">
      <Link href="/control" className="back">
        <ChevronLeft aria-hidden="true" /> Control
      </Link>
      <h1 className="wall__time" aria-label={`Son las ${clock(now.toISOString())}`}>
        {clock(now.toISOString())}
      </h1>
      <p className="wall__day">{capital(now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      {!mine && <Which devices={devices.filter(({ kind }) => kind !== 'pc')} onNew={join} />}
      {playback && here && (
        <Card name={playback.state === 'sonando' ? 'Suena' : 'En pausa'}>
          <p>{playback.title}</p>
          {playback.url && (
            <audio
              key={`${playback.url} ${playback.state}`}
              controls
              autoPlay={playback.state === 'sonando'}
              src={playback.url}
              onLoadedMetadata={({ currentTarget: audio }) => {
                // The radio has no beginning to go back to.
                if (Number.isFinite(audio.duration) && playback.positionSec < audio.duration) audio.currentTime = playback.positionSec;
              }}
            />
          )}
        </Card>
      )}
      {alarms.map((alarm) => (
        <Card
          key={alarm.id}
          name={alarm.label}
          keys={
            alarm.state !== 'pendiente' && (
              <>
                <button type="button" className="button" onClick={() => then({ action: 'alarmSnooze', id: alarm.id })}>
                  {alarm.snoozeMinutes} minutos más
                </button>
                <button type="button" className="button button--main" onClick={() => then({ action: 'alarmStop', id: alarm.id })}>
                  Ya estoy
                </button>
              </>
            )
          }
        >
          <p>{capital(alarmSays(alarm, now))}</p>
        </Card>
      ))}
      {messages.map((message) => (
        <Card
          key={message.id}
          name={mine ? message.from : `Para ${message.toRoom}`}
          keys={
            <button type="button" className="button button--main" onClick={() => then({ action: 'intercomHeard', deviceId: message.toDeviceId })}>
              Oído
            </button>
          }
        >
          <p>{message.text}</p>
        </Card>
      ))}
      <div className="wall__keys">
        <button type="button" className="button" aria-pressed={listening} onClick={listening ? deafen : listen}>
          {listening ? 'Dejar de escuchar' : 'Escuchar «Helen»'}
        </button>
      </div>
      <p className="empty" aria-live="polite">
        {heard || (listening ? 'Di «Helen, ¿qué me queda para hoy?».' : 'Te oigo mientras esta página esté abierta y la tablet enchufada.')}
      </p>
      {mine && (
        <p className="empty">
          Está en {mine.room}.{!here && playback ? ` ${playback.title} suena en ${playback.room}.` : ''} Toca la pantalla una vez después de abrirla, que si no el navegador no me deja hablar.{' '}
          <button type="button" className="link" onClick={() => setMine('')}>
            Está en otra
          </button>
        </p>
      )}
    </div>
  );
}
