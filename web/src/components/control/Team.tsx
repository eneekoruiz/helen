'use client';

import { useState } from 'react';

import { BookOpen, ChevronDown, Dumbbell, House, Laptop, Mail, MapPin, Plus, Users, WalletCards, type LucideIcon } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { OF_PERSONA } from '@/lib/cara';
import { MODE_NAMES, type LifeModeKind } from '@/lib/equipo';
import type { FeatureState, HelenState, HistoryLine, Specialist, Teammate } from '@/lib/contract';
import { ago, clock } from '@/lib/dates';
import { capital } from '@/lib/diet';

import Animal from '../Animal';
import { useData } from '../HelenProvider';
import Topic, { Topics } from '../Topic';

const ICONS: Record<Specialist, LucideIcon> = { correo: Mail, gente: Users, casa: House, cuerpo: Dumbbell, dinero: WalletCards, estudio: BookOpen, calle: MapPin, ordenadores: Laptop };

function Mate({ mate: { id, name, does, off, until, fail }, did }: { mate: Teammate; did: HistoryLine[] }) {
  const { act } = useData();
  const now = useNow();
  const Icon = ICONS[id];
  const set = (what: 'apagar' | 'encender' | 'probar') =>
    void act({ action: 'team', id, do: what }, (state) => ({
      ...state,
      team: state.team?.map((mate) => (mate.id === id ? { ...mate, off: what === 'apagar' ? true : undefined, until: undefined } : mate)),
    }));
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
        <p className={off || until || fail ? 'mate__how' : 'sr'}>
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
    <section>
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
      <p className="empty">Apagar una no borra nada. La contraseña, cerrar todo, el equipo, los fallos y deshacer están siempre.</p>
    </section>
  );
}

/** The specialists over the areas, each with its name, its role and its own switch. */
function Personas({ state }: { state: HelenState }) {
  const { act } = useData();
  const equipo = state.equipo;
  const [goal, setGoal] = useState('');
  if (!equipo) return null;
  const modes: LifeModeKind[] = ['normal', 'dia_malo', 'viaje', 'examenes', 'enfermo', 'vacaciones'];
  return (
    <>
      <section>
        <h2>Especialistas</h2>
        <p className="empty">Cada uno sabe de lo suyo y todos saben lo que sabe Helen. Apagar a uno no borra lo que sabe.</p>
        <ul className="plain" aria-label="Especialistas del equipo">
          {equipo.personas.map((persona) => (
            <li key={persona.id}>
              <Animal who={OF_PERSONA[persona.id]} still className="faces__small" />
              <span className="plain__two">
                {persona.name}, {persona.role}
                <small>{persona.personality}</small>
              </span>
              <span className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={persona.name}
                  checked={!persona.off}
                  onChange={(event) => void act({ action: 'persona', id: persona.id, off: !event.target.checked })}
                />
              </span>
            </li>
          ))}
          {equipo.own.map(({ id, topic, off }) => (
            <li key={id}>
              <span className="plain__two">
                {capital(topic)}
                <small>Apunta en su cuaderno lo que le cuentas y lo mira antes de contestarte.</small>
              </span>
              <span className="switch">
                <input type="checkbox" role="switch" aria-label={capital(topic)} checked={!off} onChange={(event) => void act({ action: 'persona', id, off: !event.target.checked })} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Objetivos de este trimestre</h2>
        <ul className="plain" aria-label="Objetivos trimestrales">
          {equipo.goals.map((one) => (
            <li key={one.id} data-undone={one.done ? true : undefined}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Hecho: ${one.text}`}
                  checked={Boolean(one.done)}
                  onChange={(event) => void act({ action: 'quarterGoal', do: event.target.checked ? 'hecho' : 'reabrir', id: one.id })}
                />
                <span className="plain__two">{one.text}</span>
              </label>
            </li>
          ))}
        </ul>
        <form
          className="quick"
          onSubmit={(event) => {
            event.preventDefault();
            if (goal.trim()) void act({ action: 'quarterGoal', do: 'apuntar', text: goal.trim() }).then(() => setGoal(''));
          }}
        >
          <input aria-label="Nuevo objetivo trimestral" placeholder="Aprobar todas" value={goal} maxLength={200} onChange={(event) => setGoal(event.target.value)} />
          <button type="submit" className="icon icon--send" aria-label="Añadir" disabled={!goal.trim()}>
            <Plus aria-hidden="true" />
          </button>
        </form>
      </section>

      <section>
        <h2>Cómo va la vida</h2>
        <p className="empty">En un día malo te pido menos. Con lo demás paro las rachas y los objetivos, sin que los pierdas.</p>
        <div className="chips">
          {modes.map((kind) => (
            <button key={kind} type="button" className="chip" aria-pressed={(equipo.mode?.kind ?? 'normal') === kind} onClick={() => void act({ action: 'lifeMode', kind })}>
              {MODE_NAMES[kind]}
            </button>
          ))}
        </div>
      </section>

      {equipo.proposals.length > 0 && (
        <section>
          <h2>Especialista nuevo</h2>
          <ul className="plain">
            {equipo.proposals.map((proposal) => (
              <li key={proposal.id}>
                <span className="plain__two">
                  ¿Alguien que sepa de {proposal.topic}?<small>Me lo has preguntado {proposal.count} veces</small>
                </span>
                <button type="button" className="chip" onClick={() => void act({ action: 'proposal', id: proposal.id, status: 'aceptada' })}>
                  Sí
                </button>
                <button type="button" className="chip" onClick={() => void act({ action: 'proposal', id: proposal.id, status: 'descartada' })}>
                  No
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {equipo.meeting && (
        <section>
          <h2>La reunión de la semana</h2>
          <p>{equipo.meeting.summary}</p>
          <ul className="plain">
            {equipo.meeting.lines.map((line) => (
              <li key={line.persona}>
                <span className="plain__two">
                  {line.name}
                  <small>{line.text}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {equipo.debates.length > 0 && (
        <Topics title="En qué no se ponen de acuerdo">
          {equipo.debates.slice(0, 3).map((debate) => (
            <Topic key={debate.id} title={debate.topic} text={debate.decision}>
              <ul className="plain">
                {debate.positions.map((position) => (
                  <li key={position.persona}>
                    <span className="plain__two">
                      {position.name}: {position.stance}
                      <small>{position.reason}</small>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="empty">{debate.agreement} Tú decides.</p>
            </Topic>
          ))}
        </Topics>
      )}
    </>
  );
}

/** Helen and the ones who work for her: how each one is, what it has done and what has gone wrong. */
export default function Team({ state }: { state: HelenState }) {
  const { team = [], history } = state;
  const features = state.features ?? [];
  const out = team.filter(({ off, until }) => off || until).map(({ name }) => name);
  return (
    <>
      <section>
        <div className="boss">
          <img src="/icons/icon-192x192.png" alt="" width={64} height={64} />
          <div>
            <h2>Helen</h2>
            <p>Habla contigo, reparte el trabajo y te pide permiso. Lleva las tareas, la compra, los avisos y la memoria.</p>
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
        <p className="empty">Si uno falla tres veces seguidas, lo aparta un rato y los demás siguen.</p>
      </section>
      <Personas state={state} />
      <Features features={features} />
    </>
  );
}
