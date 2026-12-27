'use client';

import { useState, type FormEvent } from 'react';

import { Check, CirclePause, Hourglass, LoaderCircle, MessageCircle, Send, ShieldQuestion, TriangleAlert, X, type LucideIcon } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { AgentSession, HelenState, SessionDo } from '@/lib/contract';
import { ago, when } from '@/lib/dates';
import { AGENTS, canAnswer, how, moves, progress, turnOf, yours } from '@/lib/sessions';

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
    sessions: device.sessions.flatMap((session) => (session.id !== id ? [session] : what === 'cerrar' ? [] : [{ ...session, sent: new Date().toISOString() }])),
  })),
});

/** A conversation with one of his AIs: what it waits for, and what he can say to it without going to the computer. */
export default function SessionLine({ session }: { session: AgentSession }) {
  const { act } = useData();
  const now = useNow();
  const [writing, setWriting] = useState(false);
  const { id, agent, project, goal, why, ask, last, state, sent, permission, resetsAt, updatedAt } = session;
  const Icon = iconOf(session);
  const does = (what: SessionDo, text?: string) => act({ action: 'session', id, do: what, turn: turnOf(session), ...(text ? { text } : {}) }, after(id, what));
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get('text')).trim();
    if (text) void does('contestar', text);
    setWriting(false);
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
        {why === 'quota' && resetsAt && <p className="job__meta">Vuelve {when(resetsAt, false, now)}</p>}
        {why === 'permission' && !permission && <p className="job__meta">Este permiso se da en el ordenador.</p>}
        {(all.length > 0 || canAnswer(session)) && !writing && (
          <div className="chips job__moves">
            {all.map((move) =>
              move.do === 'cerrar' ? null : (
                <button key={move.label} type="button" className="chip" onClick={() => void does(move.do, move.text)}>
                  {move.label}
                </button>
              ),
            )}
            {canAnswer(session) && (
              <button type="button" className="chip" onClick={() => setWriting(true)}>
                <MessageCircle aria-hidden="true" /> {why === 'question' ? 'Contestar' : 'Decirle algo'}
              </button>
            )}
          </div>
        )}
        {writing && (
          <form className="job__write" onSubmit={submit}>
            <textarea name="text" rows={2} autoFocus maxLength={1800} aria-label={`Qué le digo a ${AGENTS[agent]}`} placeholder={why === 'question' ? 'Tu respuesta' : 'Lo que quieres que haga'} required />
            <div className="chips">
              <button type="submit" className="chip">
                <Send aria-hidden="true" /> Enviar
              </button>
              <button type="button" className="chip" onClick={() => setWriting(false)}>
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
