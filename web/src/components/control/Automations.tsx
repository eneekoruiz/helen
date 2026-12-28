'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { Automation, HelenState, Timer, When } from '@/lib/contract';
import { ago, when } from '@/lib/dates';

import { useData } from '../HelenProvider';
import { RoutineForm, TimerForm, WHEN, WhenForm } from '../mano/forms';
import QuickAdd from '../QuickAdd';

const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];

function rhythm({ at, days, monthDay, wake }: Pick<Automation, 'at' | 'days' | 'monthDay' | 'wake'>): string {
  if (wake) return days.length && days.length < 7 ? `Cuando te despiertas, los ${days.map((day) => LONG[day - 1]!).join(', ')}` : 'Cuando te despiertas';
  if (monthDay) return `El día ${monthDay} de cada mes a las ${at}`;
  if (days.length === 0 || days.length === 7) return `Cada día a las ${at}`;
  if (days.join() === '1,2,3,4,5') return `De lunes a viernes a las ${at}`;
  const names = days.map((day) => LONG[day - 1]!);
  return `Los ${names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0]} a las ${at}`;
}

function AutomationRow({ automation }: { automation: Automation }) {
  const { act } = useData();
  const now = useNow();
  const [days, setDays] = useState(automation.days);
  const [wake, setWake] = useState(Boolean(automation.wake));
  const save = (change: Partial<Automation>) => {
    const { id, kind, name, what, on, at, wake = false, monthDay } = { ...automation, ...change };
    const next = { id, kind, name, what, on, at, wake, days: change.days ?? automation.days, ...(monthDay && !change.days?.length ? { monthDay } : {}) };
    return act({ action: 'saveAutomation', automation: next }, (state) => ({ ...state, automations: state.automations.map((item) => (item.id === id ? { ...item, ...change } : item)) }));
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ at: String(form.get('at') ?? automation.at), wake, days, ...(form.has('what') ? { what: String(form.get('what')).trim(), name: String(form.get('name')).trim() } : {}) }).then((ok) => ok && toast('Guardado'));
  };
  return (
    <li className="auto" data-on={automation.on}>
      <label className="switch">
        <span className="auto__name">
          {automation.name}
          <small>{rhythm(automation)}</small>
        </span>
        <input type="checkbox" role="switch" checked={automation.on} onChange={(event) => void save({ on: event.target.checked })} />
      </label>
      <details className="fold">
        <summary>{automation.last && automation.lastAt ? `${ago(automation.lastAt, now)}: ${automation.last}` : automation.on && automation.nextAt ? `Próxima vez, ${when(automation.nextAt, false, now)}` : 'Cambiar'}</summary>
        <form className="auto__form" onSubmit={submit}>
          {automation.kind === 'orden' && (
            <label className="field">
              Nombre
              <input name="name" defaultValue={automation.name} maxLength={40} required />
            </label>
          )}
          {automation.kind === 'orden' ? (
            <label className="field">
              Qué hace
              <textarea name="what" rows={2} defaultValue={automation.what} required />
            </label>
          ) : (
            <p className="empty">{automation.what}</p>
          )}
          <label className="switch">
            <span className="auto__name">
              Cuando me despierte
              <small>Con lo primero que hagas por la mañana: abrir Helen, hablarle o moverte con el móvil.</small>
            </span>
            <input type="checkbox" role="switch" checked={wake} onChange={(event) => setWake(event.target.checked)} />
          </label>
          {!wake && (
            <label className="field">
              Hora
              <input name="at" type="time" defaultValue={automation.at} required />
            </label>
          )}
          <fieldset className="days">
            <legend>Días</legend>
            {DAYS.map((letter, index) => {
              const day = index + 1;
              const chosen = days.length === 0 || days.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={chosen}
                  aria-label={LONG[index]}
                  onClick={() => {
                    const current = days.length === 0 ? [1, 2, 3, 4, 5, 6, 7] : days;
                    const next = chosen ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => a - b);
                    setDays(next.length === 0 ? days : next);
                  }}
                >
                  {letter}
                </button>
              );
            })}
          </fieldset>
          <div className="chips">
            <button type="submit" className="button">
              Guardar
            </button>
            <button type="button" className="button" onClick={() => void act({ action: 'runAutomation', id: automation.id }).then((ok) => ok && toast('En marcha'))}>
              Probar ahora
            </button>
            {automation.kind === 'orden' && (
              <button type="button" className="button button--danger" onClick={() => void act({ action: 'deleteAutomation', id: automation.id })}>
                Borrar
              </button>
            )}
          </div>
        </form>
      </details>
    </li>
  );
}

/** Counts down by itself: only this text changes every second. */
function Countdown({ endsAt }: { endsAt: string }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.round((Date.parse(endsAt) - Date.now()) / 1000)));
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [endsAt]);
  if (left === null) return <span className="timer__left">…</span>;
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(left / 3600);
  return (
    <span className="timer__left" role="timer">
      {hours > 0 && `${hours}:`}
      {pad(Math.floor((left % 3600) / 60))}:{pad(left % 60)}
    </span>
  );
}

function Timers({ timers }: { timers: Timer[] }) {
  const { act } = useData();
  const [other, setOther] = useState(false);
  const start = (minutes: number) => void act({ action: 'startTimer', minutes, label: minutes === 25 ? 'Estudiar' : `${minutes} minutos` });
  return (
    <section>
      <h2>Temporizadores</h2>
      {timers.length > 0 && (
        <ul className="plain">
          {timers.map((timer) => (
            <li key={timer.id}>
              <span>{timer.label}</span>
              <Countdown endsAt={timer.endsAt} />
              <button type="button" className="icon" aria-label={`Parar ${timer.label}`} onClick={() => void act({ action: 'stopTimer', id: timer.id })}>
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="chips">
        {[5, 10, 25, 50].map((minutes) => (
          <button key={minutes} type="button" className="chip" onClick={() => start(minutes)}>
            {minutes} min
          </button>
        ))}
        <button type="button" className="chip" onClick={() => setOther(true)}>
          Otro
        </button>
      </div>
      {other && <TimerForm onClose={() => setOther(false)} />}
    </section>
  );
}

/** What she will say on getting to a place, on talking about something, when an AI ends or when somebody writes. */
function Whens({ whens }: { whens: When[] }) {
  const [form, setForm] = useState<When | 'new' | null>(null);
  return (
    <section>
      <div className="headed">
        <h2>Cuando pase algo</h2>
        <button type="button" className="chip" onClick={() => setForm('new')}>
          <Plus aria-hidden="true" /> Añadir
        </button>
      </div>
      {whens.length === 0 && <p className="empty">Al llegar a un sitio, al hablar de algo, al terminar una IA o cuando alguien te escriba, te digo lo que me dejes aquí.</p>}
      <ul className="plain">
        {whens.map((item) => (
          <li key={item.id}>
            <button type="button" className="plain__two plain__open" onClick={() => setForm(item)}>
              {item.what}
              <small>
                {WHEN[item.on]} {item.about}
                {item.always ? ', siempre' : ''}
              </small>
            </button>
          </li>
        ))}
      </ul>
      {form && <WhenForm item={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </section>
  );
}

export default function Automations({ state }: { state: HelenState }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Timers timers={state.timers} />
      <section>
        <div className="headed">
          <h2>Lo que hace sola</h2>
          <button type="button" className="chip" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" /> Añadir
          </button>
        </div>
        {adding && <RoutineForm onClose={() => setAdding(false)} />}
        <ul className="autos">
          {state.automations.map((automation) => (
            <AutomationRow key={automation.id} automation={automation} />
          ))}
        </ul>
        <QuickAdd label="Crear una automatización" placeholder="Los domingos a las 20:00 dime la semana" say={(text) => `Crea una automatización: ${text}`} />
      </section>
      <Whens whens={state.whens} />
    </>
  );
}
