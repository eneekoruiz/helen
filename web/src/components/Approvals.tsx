'use client';

import { useState } from 'react';

import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import { nextMorning, toApprove, waits, type Wait } from '@/lib/ahora';
import type { Approval, HelenState } from '@/lib/contract';
import { ago, clock } from '@/lib/dates';
import { needsHim } from '@/lib/greeting';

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

/** The card there already is for each of them. */
function Wanted({ one }: { one: Wait }) {
  if ('approval' in one) return <ApprovalCard approval={one.approval} />;
  if ('matter' in one) return <MatterCard matter={one.matter} />;
  if ('errand' in one) return <ErrandCard errand={one.errand} />;
  return <ul className="jobs">{'session' in one ? <SessionLine session={one.session} /> : <AgentLine task={one.task} />}</ul>;
}

/** Everything that waits for a decision of his, wherever it comes from: what expires first, and a few at a time. */
export function Waiting({ state }: { state: HelenState }) {
  const { act } = useData();
  const now = useNow();
  const [all, setAll] = useState(false);
  const [back, setBack] = useState(false);
  const { now: mine, later } = waits(state, now);
  const until = nextMorning(now).toISOString();
  const leave = ({ id }: Wait, to?: string) =>
    void act({ action: 'later', id, ...(to ? { until: to } : {}) }, (before) => ({ ...before, later: { ...before.later, [id]: to ?? '' } })).then((done) => done && to && toast('Te lo enseño otra vez a las ocho de la mañana'));
  const left = mine.length - MOST;
  return (
    <>
      {mine.length > 0 && (
        <section>
          <h2>Te toca a ti</h2>
          {(all ? mine : mine.slice(0, MOST)).map((one) => (
            <div key={one.id} className="wait">
              <Wanted one={one} />
              {/* What would be lost by then has no «later». */}
              {!('approval' in one && one.approval.until < until) && (
                <button type="button" className="link" onClick={() => leave(one, until)}>
                  Luego
                </button>
              )}
            </div>
          ))}
          {!all && left > 0 && (
            <button type="button" className="link" onClick={() => setAll(true)}>
              {left === 1 ? 'Queda otra' : `Quedan ${left} más`}
            </button>
          )}
        </section>
      )}
      {later.length > 0 && (
        <section>
          <button type="button" className="link" aria-expanded={back} onClick={() => setBack(!back)}>
            {later.length === 1 ? 'Has dejado una para luego' : `Has dejado ${later.length} para luego`}
          </button>
          {back &&
            later.map((one) => (
              <div key={one.id} className="wait">
                <Wanted one={one} />
                <button type="button" className="link" onClick={() => leave(one)}>
                  Mejor ahora
                </button>
              </div>
            ))}
        </section>
      )}
    </>
  );
}

/** Everything that waits for him, and how what he decided before has ended. */
export default function Approvals({ state }: { state: HelenState }) {
  const now = useNow();
  const waiting = toApprove(state, now);
  const before = (state.approvals ?? []).filter((one) => !waiting.includes(one)).slice(0, 12);
  return (
    <>
      {needsHim(state, now) === 0 && <p className="empty">Nada espera por ti. Lo que Muse quiera hacer y sea delicado, lo que te pregunten tus IA, las gestiones y los correos que no pueden esperar salen aquí, de cinco en cinco.</p>}
      <Waiting state={state} />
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
