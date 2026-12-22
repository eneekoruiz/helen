'use client';

import { useNow } from '@/hooks/useNow';
import { daysFrom } from '@/lib/dates';

import { useData } from './HelenProvider';
import TaskSheet from './TaskSheet';

/** On a wide screen the day stays in sight next to the conversation. */
export default function Today() {
  const { state } = useData();
  const now = useNow();
  if (!state) return null;
  const events = state.events.filter((event) => daysFrom(event.start, now) === 0);
  const next = state.upcoming.slice(0, 6);
  return (
    <aside className="today" aria-label="Tu día">
      {state.overdue.length > 0 && (
        <section>
          <h2>Se te ha pasado</h2>
          <TaskSheet tasks={state.overdue.slice(0, 6)} showList={false} />
        </section>
      )}
      <section>
        <h2>Hoy</h2>
        {state.today.length + events.length > 0 ? <TaskSheet tasks={state.today} events={events} showList={false} /> : <p className="empty">Nada apuntado para hoy.</p>}
      </section>
      {next.length > 0 && (
        <section>
          <h2>Después</h2>
          <TaskSheet tasks={next} showList={false} />
        </section>
      )}
    </aside>
  );
}
