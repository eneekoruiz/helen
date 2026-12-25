'use client';

import { useId, useState } from 'react';

import { CalendarDays, Pencil, Repeat, Trash } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { CalendarItem, TaskItem } from '@/lib/contract';
import { clock, dayAt, dayName, localValue, when } from '@/lib/dates';

import { Proposal } from './control/Loose';
import { useData } from './HelenProvider';
import { EventForm, TaskForm } from './mano/forms';

function TaskRow({ task, showList }: { task: TaskItem; showList: boolean }) {
  const { act, complete, state } = useData();
  const cabo = !task.done && state?.threads?.done.find((one) => one.task === task.id);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const now = useNow();
  const id = useId();
  const keepTime = (days: number) => {
    const from = task.due && !task.allDay ? new Date(task.due) : null;
    const day = new Date(dayAt(now, days, from?.getHours() ?? 0));
    if (from) day.setMinutes(from.getMinutes());
    return day.toISOString();
  };
  const move = (due: string | null) => {
    setOpen(false);
    void act({ action: 'move', id: task.id, due });
  };

  return (
    <li className="row" data-done={task.done || undefined} data-late={(task.overdue && !task.done) || undefined}>
      <button type="button" role="checkbox" aria-checked={task.done} className="tick" aria-label={task.title} onClick={() => complete(task)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12.5l4.6 4.8L19.5 6.5" pathLength="1" />
        </svg>
      </button>
      <button type="button" className="row__body" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="row__title">{task.title}</span>
        <span className="row__meta">
          {task.due && <span className="row__due">{when(task.due, task.allDay, now)}</span>}
          {task.repeats && <Repeat aria-label="Se repite" />}
          {showList && <span>{task.list}</span>}
        </span>
      </button>
      {cabo && (
        <div className="row__more">
          <p className="row__cabo">{cabo.said}</p>
          <Proposal one={cabo} />
        </div>
      )}
      {open && (
        <div className="row__more" id={id}>
          {task.notes && <p>{task.notes}</p>}
          <div className="chips">
            <button type="button" className="chip" onClick={() => move(keepTime(0))}>
              Hoy
            </button>
            <button type="button" className="chip" onClick={() => move(keepTime(1))}>
              Mañana
            </button>
            <button type="button" className="chip" onClick={() => move(keepTime(7))}>
              En una semana
            </button>
            <label className="chip chip--date">
              <CalendarDays aria-hidden="true" /> Otra fecha
              <input
                type="datetime-local"
                aria-label="Mover a otra fecha"
                defaultValue={task.due ? localValue(task.due) : undefined}
                onBlur={(event) => {
                  const value = event.currentTarget.value;
                  if (value && (!task.due || value !== localValue(task.due))) move(new Date(value).toISOString());
                }}
              />
            </label>
            <button type="button" className="chip" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" /> Editar
            </button>
            <button type="button" className="chip chip--danger" onClick={() => void act({ action: 'delete', id: task.id })}>
              <Trash aria-hidden="true" /> Borrar
            </button>
          </div>
          {editing && <TaskForm task={task} onClose={() => setEditing(false)} />}
        </div>
      )}
    </li>
  );
}

function EventRow({ event }: { event: CalendarItem }) {
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const words = (
    <>
      <span className="row__title">{event.title}</span>
      <span className="row__meta">
        <span className="row__due">
          {dayName(event.start, now) === 'hoy' ? '' : `${dayName(event.start, now)} `}
          {event.allDay ? 'todo el día' : `${clock(event.start)} a ${clock(event.end)}`}
        </span>
        {event.location && <span>{event.location}</span>}
      </span>
    </>
  );
  return (
    <li className="row row--event">
      <CalendarDays className="row__mark" aria-label="Cita" />
      {/* When Google does not answer there is a line that says so: that one cannot be changed. */}
      {event.id === 'google:error' ? (
        <span className="row__body">{words}</span>
      ) : (
        <button type="button" className="row__body" onClick={() => setEditing(true)}>
          {words}
        </button>
      )}
      {editing && <EventForm event={event} onClose={() => setEditing(false)} />}
    </li>
  );
}

/** A page of the notebook: ticks in the margin, one thing per line. Appointments go in their place by time. */
export default function TaskSheet({ tasks: all, events = [], showList = true, label, max = 8 }: { tasks: TaskItem[]; events?: CalendarItem[]; showList?: boolean; label?: string; max?: number }) {
  const [whole, setWhole] = useState(false);
  // One or two more are shown: the button would take the same room.
  const tasks = whole || all.length <= max + 2 ? all : all.slice(0, max);
  const lines = [
    ...events.map((event) => ({ at: event.allDay ? 0 : Date.parse(event.start), event, task: null })),
    ...tasks.map((task) => ({ at: task.due ? (task.allDay && !task.overdue ? Infinity : Date.parse(task.due)) : Infinity, event: null, task })),
  ];
  if (events.length > 0) lines.sort((a, b) => a.at - b.at);
  return (
    <ul className="sheet" aria-label={label}>
      {lines.map(({ event, task }) =>
        task ? (
          <TaskRow key={task.id} task={task} showList={showList} />
        ) : event ? (
          <EventRow key={event.id} event={event} />
        ) : null,
      )}
      {tasks.length < all.length && (
        <li className="row row--more">
          <button type="button" className="row__body" onClick={() => setWhole(true)}>
            Ver las otras {all.length - tasks.length}
          </button>
        </li>
      )}
    </ul>
  );
}
