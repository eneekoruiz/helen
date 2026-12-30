'use client';

import { useState } from 'react';

import { Check, Clock, Eye, LoaderCircle, MessageCircleQuestion, Send, ShieldCheck, TriangleAlert, Undo2, X, type LucideIcon } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState, Order } from '@/lib/contract';
import { ago } from '@/lib/dates';
import type { HelenQueueItem } from '@/lib/iniciativa';

/** A few at a time: what ended long ago is not what he comes for. */
const MOST = 5;

interface Line {
  id: string;
  Mark: LucideIcon;
  /** How the mark looks: turning, or in red when it is his turn. */
  look?: 'running' | 'yours' | 'failed';
  what: string;
  how: string;
  said?: string;
}

const MARKS: Record<Order['status'], Pick<Line, 'Mark' | 'look'>> = {
  running: { Mark: LoaderCircle, look: 'running' },
  queued: { Mark: Clock },
  needs_approval: { Mark: ShieldCheck, look: 'yours' },
  done: { Mark: Check },
  failed: { Mark: TriangleAlert, look: 'failed' },
  denied: { Mark: X },
  expired: { Mark: X },
  cancelled: { Mark: X },
  undone: { Mark: Undo2 },
};
const asked = ({ id, by, what, status, says, result, changedAt }: Order, now: Date): Line => ({ id, ...MARKS[status], what, how: `${by}, ${ago(changedAt, now)}. ${says}`, said: result });

/** How far Muse has got with something that was left for her. */
function left({ id, what, at, status, seenAt, takenAt, overAt, result, question }: HelenQueueItem, now: Date): Line {
  if (status === 'hecha') return { id, Mark: Check, what, how: `Hecho ${ago(overAt ?? at, now)}.`, said: result };
  if (status === 'pregunta') return { id, Mark: MessageCircleQuestion, look: 'yours', what, how: `Tiene una pregunta, ${ago(overAt ?? at, now)}.`, said: question };
  if (takenAt) return { id, Mark: LoaderCircle, look: 'running', what, how: `Se puso con ello ${ago(takenAt, now)}.` };
  return seenAt ? { id, Mark: Eye, what, how: `Lo vio ${ago(seenAt, now)}. Todavía no ha empezado.` } : { id, Mark: Send, what, how: `Se lo dejé ${ago(at, now)}. Todavía no lo ha visto.` };
}

function Lines({ title, note, lines }: { title: string; note?: string; lines: Line[] }) {
  const [all, setAll] = useState(false);
  return (
    <section>
      <h2>{title}</h2>
      {note && <p>{note}</p>}
      <ul className="jobs">
        {(all ? lines : lines.slice(0, MOST)).map(({ id, Mark, look, what, how, said }) => (
          <li key={id} className="job" data-status={look}>
            <Mark className="job__mark" aria-hidden="true" />
            <div className="job__body">
              <p className="job__goal">{what}</p>
              <p className="job__meta">{how}</p>
              {said && <p className="job__said">{said}</p>}
            </div>
          </li>
        ))}
      </ul>
      {!all && lines.length > MOST && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Ver {lines.length - MOST} más
        </button>
      )}
    </section>
  );
}

/** What goes both ways between her and his other assistants, like Muse, and how each thing is. */
export default function Orders({ state: { orders = [], iniciativa, muse } }: { state: HelenState }) {
  const now = useNow();
  const queue = iniciativa?.helenQueue ?? [];
  return (
    <>
      {orders.length > 0 && <Lines title="Lo que me piden tus asistentes" lines={orders.map((one) => asked(one, now))} />}
      {queue.length > 0 && <Lines title="Lo que le he dejado a Muse" note={muse?.seen ? `Vino por última vez ${ago(muse.seen, now)}.` : 'Todavía no se ha conectado conmigo.'} lines={queue.map((one) => left(one, now))} />}
    </>
  );
}
