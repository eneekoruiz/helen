'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';

import { Bell, Brain, CircleUser, ContactRound, LockKeyhole, MapPin, MessageCircle, Plug, Smartphone, Smile, Volume2 } from 'lucide-react';
import { toast } from 'sonner';

import Cara from '@/components/Cara';
import Connections from '@/components/Connections';
import Contacts from '@/components/Contacts';
import Details from '@/components/Details';
import { useData, useTalk } from '@/components/HelenProvider';
import Facts from '@/components/mano/Facts';
import MobileApp from '@/components/MobileApp';
import Nudges from '@/components/Nudges';
import Quiet from '@/components/Quiet';
import Sections, { type Part } from '@/components/Sections';
import Security from '@/components/Security';
import Spots from '@/components/Spots';
import { ANIMAL_NAMES, LOOK } from '@/lib/cara';
import { api } from '@/lib/client/api';
import { CONNECTION_IDS } from '@/lib/conexiones';
import type { SessionInfo } from '@/lib/contract';
import { DETAILS } from '@/lib/details';
import { LiveSession } from '@/lib/live/session';
import { listed } from '@/lib/money';

const voicesChanged = (tick: () => void) => {
  if (!('speechSynthesis' in window)) return () => {};
  window.speechSynthesis.addEventListener('voiceschanged', tick);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', tick);
};
const spanishVoices = () =>
  'speechSynthesis' in window
    ? window.speechSynthesis
        .getVoices()
        .filter((voice) => /^es\b/i.test(voice.lang))
        .map((voice) => voice.name)
        .join('\n')
    : '';

const SAMPLE = 'Hola, soy Helen. Así voy a sonar.';

function VoiceSettings({ live }: { live: boolean }) {
  const { voice, setVoice } = useTalk();
  const trying = useRef<LiveSession | null>(null);
  const [sounding, setSounding] = useState(false);
  useEffect(() => () => trying.current?.close(), []);
  const names = useSyncExternalStore(voicesChanged, spanishVoices, () => '')
    .split('\n')
    .filter(Boolean);
  const [rate, setRate] = useState(voice.rate);
  const test = () => {
    if (live && voice.natural) {
      const session = new LiveSession({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, only: SAMPLE });
      session.on('state', (state) => setSounding(state !== 'closed'));
      session.on('error', ({ message }) => toast.error(message));
      trying.current = session;
      return void session.start();
    }
    window.speechSynthesis.cancel();
    const sample = new SpeechSynthesisUtterance(SAMPLE);
    sample.lang = 'es-ES';
    sample.rate = rate;
    const chosen = window.speechSynthesis.getVoices().find((item) => item.name === voice.name);
    if (chosen) sample.voice = chosen;
    window.speechSynthesis.speak(sample);
  };
  return (
    <section>
      <div className="plain">
        <label className="switch">
          Que hable en voz alta
          <input type="checkbox" role="switch" checked={voice.on} onChange={(event) => setVoice({ on: event.target.checked })} />
        </label>
        {live && (
          <label className="switch">
            <span className="auto__name">
              Conversación natural
              <small>Voz de Gemini en directo: contesta al momento y puedes cortarla. Tiene un tope de minutos al día.</small>
            </span>
            <input type="checkbox" role="switch" checked={voice.natural} onChange={(event) => setVoice({ natural: event.target.checked })} />
          </label>
        )}
      </div>
      {names.length > 0 && (
        <label className="field">
          Voz del dispositivo
          <select value={voice.name ?? ''} onChange={(event) => setVoice({ name: event.target.value || null })}>
            <option value="">La mejor de este dispositivo</option>
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        Velocidad
        <input
          type="range"
          min={0.8}
          max={1.5}
          step={0.05}
          value={rate}
          onChange={(event) => setRate(Number(event.target.value))}
          onPointerUp={() => setVoice({ rate })}
          onKeyUp={() => setVoice({ rate })}
        />
      </label>
      <button type="button" className="button" onClick={test} disabled={sounding}>
        {sounding ? 'Escúchala…' : 'Probar la voz'}
      </button>
    </section>
  );
}

function Account({ session }: { session: SessionInfo }) {
  const { signOut, act } = useData();
  const [sure, setSure] = useState(false);
  const [own, setOwn] = useState<{ seeded: boolean; fromServer: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!session.demo) api<{ seeded: boolean; fromServer: boolean }>('/api/session/password').then(setOwn, () => setOwn(null));
  }, [session.demo]);
  const keep = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    try {
      await api('/api/session/password', { password: String(new FormData(form).get('password') ?? '') });
      form.reset();
      setOwn({ seeded: true, fromServer: false });
      toast.success('Contraseña de Helen guardada: ya entras sin Recordatorios.');
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : 'No se ha podido guardar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <p>{session.demo ? 'Modo de prueba, sin cuenta.' : `Entras con ${session.email}.`}</p>
      {!session.demo && own && (
        <form className="login" onSubmit={(event) => void keep(event)}>
          <p>
            {own.fromServer
              ? 'La contraseña de Helen la manda el servidor.'
              : own.seeded
                ? 'Tu contraseña de Helen está guardada: entras aunque Recordatorios no responda. Escribe otra si quieres cambiarla.'
                : 'Tu identidad de Helen aún no está sembrada: sin esto, entrar depende de que Recordatorios responda. Guarda aquí tu contraseña de Helen y esta puerta será suya.'}
          </p>
          {!own.fromServer && (
            <>
              <label className="field">
                Contraseña de Helen
                <input name="password" type="password" autoComplete="new-password" minLength={8} required />
              </label>
              <button type="submit" className="button button--main" disabled={busy}>
                {busy ? 'Guardando…' : 'Guardar mi contraseña de Helen'}
              </button>
            </>
          )}
        </form>
      )}
      <div className="chips">
        {!session.demo && (
          <button type="button" className="button" onClick={() => void signOut()}>
            Salir
          </button>
        )}
        <button
          type="button"
          className="button button--danger"
          onClick={() => {
            if (!sure) return setSure(true);
            setSure(false);
            void act({ action: 'forgetChat' }).then((ok) => ok && toast('Conversación borrada'));
          }}
        >
          {sure ? 'Sí, borrarla entera' : 'Borrar la conversación'}
        </button>
      </div>
    </section>
  );
}

export default function SettingsPage() {
  const { session, state } = useData();
  const { voice } = useTalk();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => '',
  );
  if (!session) return <div className="page page--wait" aria-busy="true" />;
  const { features, signedIn } = session;
  const app = signedIn ? window.HelenApp : undefined;
  const { quiet, details, people, places, balance } = state ?? {};
  const look = state?.look ?? LOOK;
  const spots = places?.spots.length ?? 0;
  const on = [features.google === 'connected' && 'Google', features.channels && 'Siri', features.telegram && 'Telegram', features.alexa && 'Echo', features.meross && 'Meross', features.philips && 'Philips Air+', state?.muse?.on && 'Muse'].filter((name): name is string => Boolean(name));
  const groups: Array<{ title: string; parts: Part[] }> = [
    {
      title: 'Cómo te habla',
      parts: [
        { id: 'cara', label: 'Su cara', Icon: Smile, tint: '#e25a4b', text: look.who === 'momento' ? 'Cambia según el momento' : look.who === 'helen' ? 'Helen en 3D' : ANIMAL_NAMES[look.who] },
        { id: 'voz', label: 'Voz', Icon: Volume2, tint: '#cf3d78', text: voice.on ? 'Habla en voz alta' : 'Solo escribe' },
        {
          id: 'avisos',
          label: 'Avisos',
          has: ['tranquilo', 'avisos-dinero'],
          Icon: Bell,
          tint: '#d9650a',
          text: quiet && quiet.from === quiet.to ? 'A cualquier hora' : `En silencio de ${quiet?.from ?? '23:00'} a ${quiet?.to ?? '08:00'}`,
        },
        ...(details ? [{ id: 'detalles', label: 'Detalles', Icon: MessageCircle, tint: '#a87000', text: `${DETAILS.length - details.off.length} de ${DETAILS.length} encendidos` }] : []),
      ],
    },
    {
      title: 'Lo que sabe de ti',
      parts: [
        { id: 'memoria', label: 'Lo que sé de ti', Icon: Brain, tint: '#7c4dd6', text: 'Míralo y corrígelo' },
        { id: 'contactos', label: 'Contactos', Icon: ContactRound, tint: '#268a45', text: people?.count ? `${people.count.toLocaleString('es-ES')} de tu móvil` : 'Tráelos de tu móvil' },
        ...(balance ? [{ id: 'sitios', label: 'Tus sitios', Icon: MapPin, tint: '#0a7fc2', text: spots ? `${spots === 1 ? 'Uno guardado' : `${spots} guardados`}` : 'Todavía ninguno' }] : []),
      ],
    },
    {
      title: 'Conexiones y seguridad',
      parts: [
        { id: 'conexiones', label: 'Conexiones', Icon: Plug, tint: '#3b55d9', text: on.length ? listed(on) : 'Falta conectar Google', has: [...CONNECTION_IDS, 'agente'] },
        ...(app ? [{ id: 'app', label: 'App del móvil', Icon: Smartphone, tint: '#5a6175', text: 'Lo que no puede hacer la web' }] : []),
        ...(signedIn ? [{ id: 'seguridad', label: 'Seguridad', Icon: LockKeyhole, tint: '#5a6175', text: 'Tu cara, el cifrado y dónde está abierta' }] : []),
        { id: 'cuenta', label: 'Cuenta', Icon: CircleUser, tint: '#5a6175', text: session.demo ? 'Modo de prueba' : session.email },
      ],
    },
  ];
  return (
    <Sections title="Ajustes" groups={groups}>
      {(id) => {
        if (id === 'cara') return <Cara />;
        if (id === 'voz') return <VoiceSettings live={features.live} />;
        if (id === 'avisos')
          return (
            <>
              <Quiet />
              <Nudges />
            </>
          );
        if (id === 'detalles') return details && <Details details={details} />;
        if (id === 'memoria') return <Facts />;
        if (id === 'contactos') return <Contacts />;
        if (id === 'sitios') return <Spots origin={origin} />;
        if (id === 'conexiones') return <Connections />;
        if (id === 'app') return app && <MobileApp app={app} />;
        if (id === 'seguridad') return <Security />;
        return <Account session={session} />;
      }}
    </Sections>
  );
}
