'use client';

import { useNow } from '@/hooks/useNow';
import { toApprove } from '@/lib/ahora';
import type { HelenState } from '@/lib/contract';
import { daysFrom } from '@/lib/dates';

import { ApprovalCard } from './Approvals';
import Errands from './Errands';
import { useData } from './HelenProvider';
import QuickAdd from './QuickAdd';
import TaskSheet from './TaskSheet';

/** What is left of his day, with a tick, and what comes next. */
export function DayList({ state }: { state: HelenState }) {
  const now = useNow();
  const events = state.events.filter(({ start }) => daysFrom(start, now) === 0);
  const tasks = [...state.overdue, ...state.today];
  const next = state.upcoming.slice(0, 5);
  return (
    <>
      <section>
        <h2>Hoy</h2>
        {tasks.length + events.length > 0 ? <TaskSheet tasks={tasks} events={events} label="Hoy" /> : <p className="empty">Hoy no tienes nada apuntado.</p>}
        <QuickAdd label="Apuntar algo" placeholder="El jueves, llamar al dentista" say={(text) => `Apunta: ${text}`} />
      </section>
      {next.length > 0 && (
        <section>
          <h2>Después</h2>
          <TaskSheet tasks={next} label="Después" />
        </section>
      )}
    </>
  );
}

/** On a wide screen, his day and what she has in hand stay in sight next to the conversation. */
export default function Today() {
  const { state } = useData();
  const now = useNow();
  if (!state) return <aside className="today" />;
  return (
    <aside className="today" aria-label="Tu día">
      {toApprove(state, now).map((approval) => (
        <ApprovalCard key={approval.id} approval={approval} />
      ))}
      <DayList state={state} />
      <Errands state={state} brief />
    </aside>
  );
}
