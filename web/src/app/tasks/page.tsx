'use client';

import { Eye, X } from 'lucide-react';

import { EmergencyCard, ErrandCard } from '@/components/Cards';
import { useData } from '@/components/HelenProvider';
import QuickAdd from '@/components/QuickAdd';
import TaskSheet from '@/components/TaskSheet';
import { useNow } from '@/hooks/useNow';
import type { CalendarItem, TaskItem } from '@/lib/contract';
import { ago, dayHeading, daysFrom } from '@/lib/dates';

interface Day {
  name: string;
  tasks: TaskItem[];
  events: CalendarItem[];
}

function byDay(tasks: TaskItem[], events: CalendarItem[], now: Date): Day[] {
  const days = new Map<number, Day>();
  const day = (iso: string) => {
    const key = daysFrom(iso, now);
    const found = days.get(key) ?? { name: dayHeading(iso, now), tasks: [], events: [] };
    days.set(key, found);
    return found;
  };
  for (const task of tasks) if (task.due) day(task.due).tasks.push(task);
  for (const event of events) if (daysFrom(event.start, now) > 0) day(event.start).events.push(event);
  return [...days].sort(([a], [b]) => a - b).map(([, value]) => value);
}

export default function TasksPage() {
  const { state, act } = useData();
  const now = useNow();
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  const today = state.events.filter((event) => daysFrom(event.start, now) === 0);
  const pressing = state.emergency && (state.emergency.active || state.emergency.stage === 2 || state.emergency.stage === 3) ? state.emergency : null;

  return (
    <div className="page">
      <h1>Tareas</h1>
      <QuickAdd label="Apuntar una tarea" placeholder="Llamar a mamá el jueves por la tarde" say={(text) => `Apunta esto: ${text}`} />
      {pressing && <EmergencyCard plan={pressing} />}
      {state.overdue.length > 0 && (
        <section>
          <h2>Se te han pasado</h2>
          <TaskSheet tasks={state.overdue} />
        </section>
      )}
      <section>
        <h2>Hoy</h2>
        {state.today.length + today.length > 0 ? (
          <TaskSheet tasks={state.today} events={today} />
        ) : (
          <p className="empty">{state.doneToday > 0 ? `Todo hecho: ${state.doneToday === 1 ? 'una cosa' : `${state.doneToday} cosas`} hoy.` : 'Nada apuntado para hoy.'}</p>
        )}
      </section>
      {byDay(state.upcoming, state.events, now).map((group) => (
        <section key={group.name}>
          <h2>{group.name}</h2>
          <TaskSheet tasks={group.tasks} events={group.events} />
        </section>
      ))}
      {state.undated.length > 0 && (
        <details className="fold">
          <summary>
            <h2>Sin fecha</h2> <span>{state.undated.length}</span>
          </summary>
          <TaskSheet tasks={state.undated} />
        </details>
      )}
      {state.errands.length > 0 && (
        <section>
          <h2>Lo que gestiona Helen</h2>
          {state.errands.map((errand) => (
            <ErrandCard key={errand.id} errand={errand} />
          ))}
        </section>
      )}
      {state.watches.length > 0 && (
        <section>
          <h2>Avisos de webs</h2>
          <ul className="plain">
            {state.watches.map((watch) => (
              <li key={watch.id}>
                <Eye aria-hidden="true" />
                <a href={watch.url} target="_blank" rel="noreferrer">
                  {watch.what}
                </a>
                <span className="plain__side">{watch.status === 'failing' ? 'no carga' : watch.checkedAt ? ago(watch.checkedAt, now) : 'sin mirar aún'}</span>
                <button type="button" className="icon" aria-label={`Dejar de vigilar ${watch.what}`} onClick={() => void act({ action: 'unwatch', id: watch.id })}>
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
