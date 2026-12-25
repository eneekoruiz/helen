'use client';

import { BookOpen, ChevronDown, Dumbbell, House, Laptop, Mail, MapPin, Users, WalletCards, type LucideIcon } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { FeatureState, HelenState, HistoryLine, Specialist, Teammate } from '@/lib/contract';
import { ago, clock } from '@/lib/dates';
import { capital } from '@/lib/diet';

import { useData } from '../HelenProvider';

const ICONS: Record<Specialist, LucideIcon> = { correo: Mail, gente: Users, casa: House, cuerpo: Dumbbell, dinero: WalletCards, estudio: BookOpen, calle: MapPin, ordenadores: Laptop };

function Mate({ mate: { id, name, does, off, until, fail }, did }: { mate: Teammate; did: HistoryLine[] }) {
  const { act } = useData();
  const now = useNow();
  const Icon = ICONS[id];
  const set = (what: 'apagar' | 'encender' | 'probar') =>
    void act({ action: 'team', id, do: what }, (state) => ({ ...state, team: state.team?.map((mate) => (mate.id === id ? { ...mate, off: what === 'apagar' ? true : undefined, until: undefined } : mate)) }));
  const [last, ...before] = did.map(({ id: key, at, what }) => ({ key, text: `${capital(ago(at, now))}: ${what}` }));
  return (
    <li className="mate" data-how={off ? 'off' : until ? 'rest' : undefined}>
      <Icon aria-hidden="true" />
      <div>
        <label className="switch">
          <span className="auto__name">
            {name}
            <small>{does}</small>
          </span>
          <input type="checkbox" role="switch" checked={!off} onChange={() => set(off ? 'encender' : 'apagar')} />
        </label>
        <p className="mate__how">
          {off ? 'Apagado' : until ? `Apartado hasta las ${clock(until)}: ${fail?.why ?? 'ha fallado'}` : fail ? `Bien. Falló ${ago(fail.at, now)}: ${fail.why}` : 'Bien'}
          {until && !off && (
            <button type="button" className="chip" aria-label={`Probar ya a ${name}`} onClick={() => set('probar')}>
              Probar ya
            </button>
          )}
        </p>
        {before.length > 0 ? (
          <details className="fold">
            <summary>
              {last!.text} <ChevronDown aria-hidden="true" />
            </summary>
            <ul>
              {before.map(({ key, text }) => (
                <li key={key}>{text}</li>
              ))}
            </ul>
          </details>
        ) : (
          last && <p className="mate__did">{last.text}</p>
        )}
      </div>
    </li>
  );
}

/** A whole feature he can turn off. */

function Features({ features }: { features: FeatureState[] }) {
  const { act } = useData();
  if (!features.length) return null;
  const set = (id: FeatureState['id'], on: boolean) =>
    void act({ action: 'feature', id, on }, (state) => ({ ...state, features: features.map((feature) => (feature.id === id ? { ...feature, off: !on } : feature)) }));
  return (
    <>
      <h2>Funciones</h2>
      <ul className="plain" aria-label="Funciones que puedes apagar">
        {features.map(({ id, name, does, off }) => (
          <li key={id}>
            <label className="switch">
              <span className="auto__name">
                {name}
                <small>{does}</small>
              </span>
              <input type="checkbox" role="switch" checked={!off} onChange={(event) => set(id, event.target.checked)} />
            </label>
          </li>
        ))}
      </ul>
      <p className="empty">
        Apagar una función no borra nada: deja de usarla hasta que la enciendas otra vez. Todo viene encendido, la compra también. La contraseña, cerrar todo, el equipo, los fallos y deshacer no se pueden
        apagar.
      </p>
    </>
  );
}

/** Helen and the ones who work for her: how each one is, what it has done and what has gone wrong. */
export default function Team({ state }: { state: HelenState }) {
  const { team = [], history } = state;
  const features = state.features ?? [];
  const out = team.filter(({ off, until }) => off || until).map(({ name }) => name);
  return (
    <section>
      <div className="boss">
        <img src="/icons/icon-192x192.png" alt="" width={64} height={64} />
        <div>
          <h2>Helen</h2>
          <p>Es la que habla contigo, reparte el trabajo y te pide permiso. Las tareas, la compra, los avisos y la memoria los lleva ella.</p>
        </div>
      </div>
      <p className="sr" role="status">
        {out.length ? `Ahora no están: ${out.join(', ')}` : 'Están todos bien'}
      </p>
      <ul className="mates" aria-label="Quién trabaja para Helen">
        {team.map((mate) => (
          <Mate key={mate.id} mate={mate} did={history.filter(({ who, undone }) => !undone && who?.includes(mate.id)).slice(0, 3)} />
        ))}
      </ul>
      <p className="empty">Si uno falla tres veces seguidas, descansa un rato y los demás siguen. Te avisa ella, y lo prueba otra vez sola.</p>
      <Features features={features} />
    </section>
  );
}
