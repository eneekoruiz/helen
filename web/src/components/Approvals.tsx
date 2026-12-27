'use client';

import { ShieldCheck } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { toApprove } from '@/lib/ahora';
import type { Approval, HelenState } from '@/lib/contract';
import { ago, clock } from '@/lib/dates';

import { useData } from './HelenProvider';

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

/** Everything that waits for his yes, and how what he decided before has ended. */
export default function Approvals({ state }: { state: HelenState }) {
  const now = useNow();
  const waiting = toApprove(state, now);
  const before = (state.approvals ?? []).filter((one) => !waiting.includes(one)).slice(0, 12);
  return (
    <>
      <section>
        {waiting.length ? waiting.map((approval) => <ApprovalCard key={approval.id} approval={approval} />) : <p className="empty">Nada espera tu sí. Cuando Muse u otro agente tuyo quiera hacer algo delicado, sale aquí con sus palabras exactas.</p>}
      </section>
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
