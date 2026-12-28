'use client';

import { useState, type FormEvent } from 'react';

import { ArrowLeftRight, Check, CirclePause, Hourglass, LoaderCircle, MessageCircle, Send, ShieldQuestion, TriangleAlert, X, type LucideIcon } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, AgentSession, HelenState, SessionDo } from '@/lib/contract';
import { ago, when } from '@/lib/dates';
import { AGENTS, canAnswer, how, moves, placesFor, progress, turnOf, yours } from '@/lib/sessions';

import { useData } from './HelenProvider';

function iconOf({ sent, why, state }: AgentSession): LucideIcon {
  if (sent) return Send;
  if (state === 'working') return LoaderCircle;
  if (why === 'permission') return ShieldQuestion;
  if (why === 'done') return Check;
  if (why === 'quota') return Hourglass;
  return why === 'failed' || state === 'waiting' ? TriangleAlert : CirclePause;
}

/** On screen it is already done: his next look brings what the computer says. */
const after = (id: string, what: SessionDo) => (state: HelenState): HelenState => ({
  ...state,
  devices: state.devices.map((device) => ({
    ...device,
    sessions: device.sessions.flatMap((session) => (session.id !== id ? [session] : what === 'cerrar' || what === 'mover' ? [] : [{ ...session, sent: new Date().toISOString() }])),
  })),
});

/** A conversation with one of his AIs: what it waits for, and what he can say to it without going to the computer. */
export default function SessionLine({ session }: { session: AgentSession }) {
  const { act, state: his } = useData();
  const now = useNow();
  const [writing, setWriting] = useState<'contestar' | 'mover' | null>(null);
  const { id, agent, project, goal, why, ask, last, state, sent, permission, resetsAt, updatedAt, doing } = session;
  const Icon = iconOf(session);
  const does = (what: SessionDo, text?: string, to?: Extract<ActionRequest, { action: 'session' }>['to']) => act({ action: 'session', id, do: what, turn: turnOf(session), ...(text ? { text } : {}), ...(to ? { to } : {}) }, after(id, what));
  const devices = his?.devices ?? [];
  const places = placesFor(devices, session);
  /** Its computer does not tell when Claude asks for permission: a long wait may be that. */
  const deaf = agent === 'claude' && devices.find(({ sessions }) => sessions.some((one) => one.id === id))?.asks === false;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = String(form.get('text')).trim();
    const place = places[Number(form.get('place'))];
    if (writing === 'mover') place && void does('mover', text, { device: place.device, agent: place.agent });
    else if (text) void does('contestar', text);
    setWriting(null);
  };
  const all = moves(session);
  return (
    <li className="job" data-status={yours(session) ? 'yours' : why === 'failed' && !sent ? 'failed' : sent ? 'sent' : state}>
      <Icon className="job__mark" aria-hidden="true" />
      <div className="job__body">
        <p className="job__goal">{goal}</p>
        <p className="job__meta">
          {AGENTS[agent]}
          {project ? ` en ${project}` : ''} {how(session)}, {ago(updatedAt, now)}
        </p>
        {why === 'permission' && !sent ? <p className="job__asks">{ask}</p> : (ask ?? last) && <p className="job__said">{ask && why !== 'done' ? ask : last}</p>}
        {(state === 'working' || why === 'half') && progress(session) && <p className="job__meta">{progress(session)}</p>}
        {state === 'working' && doing && (
          <>
            <p className="job__asks">{doing}</p>
            {deaf && <p className="job__meta">Lleva un rato con esto. Si es que pide permiso, solo se ve en el ordenador: repite allí helen conectar y di que sí a los avisos.</p>}
          </>
        )}
        {why === 'quota' && resetsAt && <p className="job__meta">Vuelve {when(resetsAt, false, now)}</p>}
        {why === 'permission' && !permission && <p className="job__meta">Este permiso se da en el ordenador.</p>}
        {(all.length > 0 || canAnswer(session) || places.length > 0) && !writing && (
          <div className="chips job__moves">
            {all.map((move) =>
              move.do === 'cerrar' ? null : (
                <button key={move.label} type="button" className="chip" onClick={() => void does(move.do, move.text)}>
                  {move.label}
                </button>
              ),
            )}
            {canAnswer(session) && (
              <button type="button" className="chip" onClick={() => setWriting('contestar')}>
                <MessageCircle aria-hidden="true" /> {why === 'question' ? 'Contestar' : 'Decirle algo'}
              </button>
            )}
            {places.length > 0 && (
              <button type="button" className="chip" onClick={() => setWriting('mover')}>
                <ArrowLeftRight aria-hidden="true" /> Seguir en otro sitio
              </button>
            )}
          </div>
        )}
        {writing && (
          <form className="job__write" onSubmit={submit}>
            {writing === 'mover' && (
              <label className="field">
                Dónde sigue
                <select name="place">
                  {places.map(({ label }, i) => (
                    <option key={label} value={i}>
                      {label}
                    </option>
                  ))}
                </select>
                <small>Allí solo estará lo que se haya subido al repositorio.</small>
              </label>
            )}
            <textarea
              name="text"
              rows={2}
              autoFocus={writing === 'contestar'}
              maxLength={writing === 'mover' ? 700 : 1800}
              aria-label={writing === 'mover' ? 'Qué le digo al que sigue' : `Qué le digo a ${AGENTS[agent]}`}
              placeholder={why === 'question' ? 'Tu respuesta' : writing === 'mover' ? 'Algo más que deba saber, si quieres' : 'Lo que quieres que haga'}
              required={writing === 'contestar'}
            />
            <div className="chips">
              <button type="submit" className="chip">
                <Send aria-hidden="true" /> {writing === 'mover' ? 'Pasarlo' : 'Enviar'}
              </button>
              <button type="button" className="chip" onClick={() => setWriting(null)}>
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>
      {all.some((move) => move.do === 'cerrar') && (
        <button type="button" className="icon" aria-label={`Cerrar: ${goal}`} onClick={() => void does('cerrar')}>
          <X aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
