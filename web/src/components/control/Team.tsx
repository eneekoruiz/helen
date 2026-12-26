'use client';

import { BookOpen, ChevronDown, Dumbbell, House, Laptop, Mail, MapPin, Users, WalletCards, type LucideIcon } from 'lucide-react';

import { useState } from 'react';

import { useNow } from '@/hooks/useNow';
import { MODE_NAMES, type LifeModeKind } from '@/lib/equipo';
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


/** The personas over the areas: name, role, personality, voice and their own switch. */
function Personas({ state }: { state: HelenState }) {
  const { act } = useData();
  const equipo = state.equipo;
  const [goal, setGoal] = useState('');
  if (!equipo) return null;
  const modes: LifeModeKind[] = ['normal', 'dia_malo', 'viaje', 'examenes', 'enfermo', 'vacaciones'];
  return (
    <>
      <h2>Especialistas</h2>
      <p className="empty">Personas sobre las áreas de siempre, con el mismo contexto compartido: habla Helen. Los nombres son propuestas; cámbialos tocando el nombre. Apagar a una no borra lo que sabe.</p>
      <ul className="plain" aria-label="Especialistas del equipo">
        {equipo.personas.map((persona) => (
          <li key={persona.id}>
            <label className="switch">
              <span className="auto__name">
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    const name = window.prompt(`Nombre para tu ${persona.role}`, persona.name)?.trim();
                    if (name) void act({ action: 'persona', id: persona.id, name });
                  }}
                >
                  {persona.name}
                </button>{' '}
                · {persona.role}
                <small>
                  {persona.personality} Voz: {persona.voice.description}.
                </small>
              </span>
              <input type="checkbox" role="switch" aria-label={`${persona.name}, ${persona.role}`} checked={!persona.off} onChange={(event) => void act({ action: 'persona', id: persona.id, off: !event.target.checked })} />
            </label>
          </li>
        ))}
      </ul>

      <h2>Objetivos del trimestre ({equipo.quarter})</h2>
      <ul className="plain" aria-label="Objetivos trimestrales">
        {equipo.goals.map((one) => (
          <li key={one.id}>
            <label className="switch">
              <span className="auto__name">
                {one.done ? <s>{one.text}</s> : one.text}
                <small>Guía a todo el equipo</small>
              </span>
              <input type="checkbox" aria-label={`Hecho: ${one.text}`} checked={Boolean(one.done)} onChange={(event) => void act({ action: 'quarterGoal', do: event.target.checked ? 'hecho' : 'reabrir', id: one.id })} />
            </label>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (goal.trim()) void act({ action: 'quarterGoal', do: 'apuntar', text: goal.trim() }).then(() => setGoal(''));
        }}
      >
        <input aria-label="Nuevo objetivo trimestral" placeholder="Objetivo de este trimestre" value={goal} maxLength={200} onChange={(event) => setGoal(event.target.value)} />
        <button type="submit" className="chip" disabled={!goal.trim()}>
          Añadir
        </button>
      </form>

      <h2>Modo de vida</h2>
      <p className="empty">Día malo baja hoy el ritmo de todo el equipo. Viaje, exámenes, enfermo y vacaciones pausan rachas y objetivos sin romperlos.</p>
      <div>
        {modes.map((kind) => (
          <button key={kind} type="button" className="chip" aria-pressed={(equipo.mode?.kind ?? 'normal') === kind} onClick={() => void act({ action: 'lifeMode', kind })}>
            {MODE_NAMES[kind]}
          </button>
        ))}
      </div>

      {equipo.proposals.length > 0 && (
        <>
          <h2>Especialista nuevo</h2>
          <ul className="plain">
            {equipo.proposals.map((proposal) => (
              <li key={proposal.id}>
                <span className="plain__two">
                  «{proposal.topic}» se repite ({proposal.count} veces). ¿Creamos un especialista de eso?
                  <small>Se prepara como propuesta; no se crea solo</small>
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
        </>
      )}

      {equipo.meeting && (
        <>
          <h2>Reunión semanal del equipo</h2>
          <p>{equipo.meeting.summary}</p>
          <ul className="plain">
            {equipo.meeting.lines.map((line) => (
              <li key={line.persona}>
                <span className="plain__two">
                  {line.name} ({line.role})
                  <small>{line.text}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {equipo.debates.length > 0 && (
        <>
          <h2>Debates del equipo</h2>
          {equipo.debates.slice(0, 3).map((debate) => (
            <details key={debate.id} className="fold">
              <summary>{debate.topic}</summary>
              <ul className="plain">
                {debate.positions.map((position) => (
                  <li key={position.persona}>
                    <span className="plain__two">
                      {position.name} ({position.role}): {position.stance}
                      <small>{position.reason}</small>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="empty">
                Acuerdo: {debate.agreement} Decisión por ahora: {debate.decision} Tú mandas.
              </p>
            </details>
          ))}
        </>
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
      <Personas state={state} />
      <Features features={features} />
    </section>
  );
}
