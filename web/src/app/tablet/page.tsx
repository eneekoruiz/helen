'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import Link from 'next/link';

import { ChevronLeft } from 'lucide-react';

import { useData, useTalk } from '@/components/HelenProvider';
import { useNow } from '@/hooks/useNow';
import { alarmSays } from '@/lib/altavoz';
import { clock } from '@/lib/dates';
import { capital } from '@/lib/diet';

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

/**
 * The tablet that stays at home, plugged in: a big clock, what sounds, the alarms and
 * the intercom. It listens for «Helen» only while this page is open, and says so.
 * The screen stays on where the browser allows it.
 */
export default function TabletPage() {
  const { state, act, refresh } = useData();
  const { send } = useTalk();
  const now = useNow();
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const recognition = useRef<{ stop(): void } | null>(null);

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
  const { playback, alarms = [], inbox = [] } = state.altavoz ?? {};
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
      {playback && (
        <Card name={playback.state === 'sonando' ? 'Suena' : 'En pausa'}>
          <p>{playback.title}</p>
          {playback.url && <audio controls autoPlay={playback.state === 'sonando'} src={playback.url} />}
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
      {inbox
        .filter(({ heardAt }) => !heardAt)
        .map((message) => (
          <Card
            key={message.id}
            name={message.toRoom}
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
        {heard || (listening ? 'Di «Helen, pon música tranquila».' : 'Te oigo mientras esta página esté abierta y la tablet enchufada.')}
      </p>
    </div>
  );
}
