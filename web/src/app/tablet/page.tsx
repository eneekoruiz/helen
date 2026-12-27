'use client';

import { useEffect, useRef, useState } from 'react';

import { useData, useTalk } from '@/components/HelenProvider';
import { alarmSays } from '@/lib/altavoz';

/**
 * The fixed tablet (85, 90): big clock, what sounds, alarms and the intercom,
 * and listening for «Helen» while this page stays open and plugged in. With
 * the phone locked she cannot listen: that limit is written on the screen.
 * Wake lock keeps the screen on where the browser allows it.
 */
export default function TabletPage() {
  const { state, act, refresh } = useData();
  const { send } = useTalk();
  const [now, setNow] = useState(() => new Date());
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const recognition = useRef<{ stop(): void } | null>(null);
  const view = state?.altavoz;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    const refreshTimer = setInterval(() => void refresh(), 30_000);
    const lock = (navigator as Navigator & { wakeLock?: { request(kind: string): Promise<unknown> } }).wakeLock;
    lock?.request('screen').catch(() => undefined);
    return () => {
      clearInterval(timer);
      clearInterval(refreshTimer);
      recognition.current?.stop();
    };
  }, [refresh]);

  /** Continuous listening for the wake word, only while this page is open. */
  const listen = () => {
    const Recognition = (window as unknown as { webkitSpeechRecognition?: new () => any; SpeechRecognition?: new () => any }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!Recognition) {
      setHeard('Este navegador no escucha sin tocar: usa los botones grandes.');
      return;
    }
    const rec = new Recognition();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event: any) => {
      const text = String(event.results[event.results.length - 1]?.[0]?.transcript ?? '').trim();
      setHeard(text);
      const match = /^(?:oye\s+|hey\s+|hola\s+)?(?:ellen|helen|elen)[, ]*(.*)$/i.exec(text);
      if (match) void send({ text: match[1]?.trim() || 'Hola, Helen' });
    };
    rec.onend = () => {
      if (recognition.current === rec) {
        try {
          rec.start();
        } catch {
          setListening(false);
        }
      }
    };
    recognition.current = rec;
    rec.start();
    setListening(true);
  };
  const stopListening = () => {
    const rec = recognition.current;
    recognition.current = null;
    rec?.stop();
    setListening(false);
  };

  const big = { minHeight: 64, fontSize: '1.15rem', padding: '0.8rem 1.2rem' } as const;
  const playback = view?.playback;
  const inbox = (view?.inbox ?? []).filter((one) => !one.heardAt);

  return (
    <main className="page" style={{ maxWidth: 900, margin: '0 auto', padding: '1.5rem 1rem', textAlign: 'center' }}>
      <p style={{ fontSize: '4.5rem', margin: '0.5rem 0', fontWeight: 700 }} aria-label="Hora">
        {now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
      </p>
      <p>{now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}</p>

      {playback ? (
        <section>
          <h2>{playback.state === 'sonando' ? 'Suena' : 'En pausa'}: {playback.title}</h2>
          {playback.url ? <audio controls autoPlay={playback.state === 'sonando'} src={playback.url} style={{ width: '100%' }} /> : null}
        </section>
      ) : (
        <p className="empty">No suena nada. Di «Helen, pon música tranquila».</p>
      )}

      {view?.alarms.length ? (
        <section>
          <h2>Alarmas</h2>
          {view.alarms.map((alarm) => (
            <p key={alarm.id}>
              <strong>{alarm.label}</strong> · {alarmSays(alarm, now)}{' '}
              {alarm.state === 'pendiente' ? null : (
                <>
                  <button type="button" className="chip" style={big} onClick={() => void act({ action: 'alarmSnooze', id: alarm.id }).then(() => refresh())}>
                    Posponer {alarm.snoozeMinutes} min
                  </button>{' '}
                  <button type="button" className="chip" style={big} onClick={() => void act({ action: 'alarmStop', id: alarm.id }).then(() => refresh())}>
                    Ya estoy
                  </button>
                </>
              )}
            </p>
          ))}
        </section>
      ) : null}

      {inbox.length ? (
        <section>
          <h2>Intercomunicador</h2>
          {inbox.map((message) => (
            <p key={message.id} style={{ fontSize: '1.3rem' }}>
              <strong>{message.toRoom}:</strong> {message.text}{' '}
              <button type="button" className="chip" style={big} onClick={() => void act({ action: 'intercomHeard', deviceId: message.toDeviceId }).then(() => refresh())}>
                Oído
              </button>
            </p>
          ))}
        </section>
      ) : null}

      <p>
        {listening ? (
          <button type="button" className="chip" style={big} onClick={stopListening}>
            Dejar de escuchar
          </button>
        ) : (
          <button type="button" className="chip" style={big} onClick={listen}>
            Escuchar «Helen»
          </button>
        )}
      </p>
      {heard ? <p aria-live="polite">Oído: {heard}</p> : null}
      <p>
        <small>
          Escucha continua solo con esta página abierta y la tablet enchufada; con el móvil bloqueado no puede. Una alarma que no puede fallar va en el reloj del móvil.
        </small>
      </p>
    </main>
  );
}
