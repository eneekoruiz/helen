'use client';

import { useState } from 'react';

import { ShieldCheck } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { toApprove } from '@/lib/ahora';
import type { Approval, HelenState } from '@/lib/contract';
import { ago, clock } from '@/lib/dates';
import { needsHim } from '@/lib/greeting';
import { pressing } from '@/lib/matters';
import { yours } from '@/lib/sessions';

import { ErrandCard } from './Cards';
import { AgentLine } from './DeviceCard';
import { useData } from './HelenProvider';
import MatterCard from './MatterCard';
import SessionLine from './SessionLine';

const ENDED: Record<Exclude<Approval['status'], 'pending'>, string> = { running: 'En ello', done: 'Hecho', failed: 'No ha salido', denied: 'Dijiste que no', expired: 'Se pasó la hora' };

/** On screen it is decided at once; the next look brings how it ended. */
const decided = (id: string, ok: boolean) => (state: HelenState): HelenState => ({ ...state, approvals: state.approvals?.map((one) => (one.id === id ? { ...one, status: ok ? 'running' : 'denied', decidedAt: new Date().toISOString() } : one)) });

/** What one of his agents wants to do, with its exact words. His tap here is the only permission there is. */
export function ApprovalCard({ approval: { id, by, question, detail, confirm, cancel, until } }: { approval: Approval }) {
  const { act } = useData();
  const answer = (ok: boolean) => void act({ action: 'approval', id, ok }, decided(id, ok));
  return (
    <section className="ok" aria-label={question}>
      <p className="ok__by">
        <ShieldCheck aria-hidden="true" /> {by} te pide permiso
      </p>
      <p className="ok__what">{question}</p>
      {detail && <p className="ok__detail">{detail}</p>}
      <div className="ok__answers">
        <button type="button" className="button button--main" onClick={() => answer(true)}>
          {confirm}
        </button>
        <button type="button" className="button" onClick={() => answer(false)}>
          {cancel}
        </button>
        <small>Hasta las {clock(until)}</small>
      </div>
    </section>
  );
}

/** With all of them in front at once he would decide none. */
const MOST = 5;

/** Everything that waits for a decision of his, wherever it comes from: what expires first, and a few at a time. */
export function Waiting({ state }: { state: HelenState }) {
  const now = useNow();
  const [all, setAll] = useState(false);
  const cards = [
    ...toApprove(state, now).map((approval) => <ApprovalCard key={approval.id} approval={approval} />),
    ...(state.inbox?.matters ?? []).filter((matter) => pressing(matter, now)).map((matter) => <MatterCard key={matter.id} matter={matter} />),
    ...state.errands.filter(({ status }) => status === 'needs_you').map((errand) => <ErrandCard key={errand.id} errand={errand} />),
  ];
  const lines = state.devices.flatMap(({ tasks, sessions }) => [
    ...sessions.filter(yours).map((session) => <SessionLine key={session.id} session={session} />),
    ...tasks.filter(({ status }) => status === 'blocked').map((task) => <AgentLine key={task.id} task={task} />),
  ]);
  const shown = all ? Infinity : MOST;
  const left = cards.length + lines.length - shown;
  if (!cards.length && !lines.length) return null;
  return (
    <section>
      <h2>Te toca a ti</h2>
      {cards.slice(0, shown)}
      {lines.length > 0 && shown > cards.length && <ul className="jobs">{lines.slice(0, shown - cards.length)}</ul>}
      {left > 0 && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          {left === 1 ? 'Queda otra' : `Quedan ${left} más`}
        </button>
      )}
    </section>
  );
}

/** Everything that waits for him, and how what he decided before has ended. */
export default function Approvals({ state }: { state: HelenState }) {
  const now = useNow();
  const waiting = toApprove(state, now);
  const before = (state.approvals ?? []).filter((one) => !waiting.includes(one)).slice(0, 12);
  return (
    <>
      {needsHim(state, now) ? <Waiting state={state} /> : <p className="empty">Nada espera por ti. Lo que Muse quiera hacer y sea delicado, lo que te pregunten tus IA, las gestiones y los correos que no pueden esperar salen aquí, de cinco en cinco.</p>}
      {before.length > 0 && (
        <section>
          <h2>Lo que has decidido</h2>
          <ul className="plain">
            {before.map(({ id, by, question, status, result, decidedAt, at }) => (
              <li key={id}>
                <span className="plain__two">
                  {question}
                  <small>
                    {status === 'pending' ? ENDED.expired : ENDED[status]}
                    {result ? `: ${result}` : ''} · {by}, {ago(decidedAt ?? at, now)}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
