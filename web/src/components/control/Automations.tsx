'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { X } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { Automation, HelenState, Timer } from '@/lib/contract';
import { ago, when } from '@/lib/dates';

import { useData } from '../HelenProvider';
import QuickAdd from '../QuickAdd';

const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];

function rhythm({ at, days, monthDay }: Pick<Automation, 'at' | 'days' | 'monthDay'>): string {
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
  const save = (change: Partial<Automation>) => {
    const { id, kind, name, what, on, at, monthDay } = { ...automation, ...change };
    const next = { id, kind, name, what, on, at, days: change.days ?? automation.days, ...(monthDay && !change.days?.length ? { monthDay } : {}) };
    return act({ action: 'saveAutomation', automation: next }, (state) => ({ ...state, automations: state.automations.map((item) => (item.id === id ? { ...item, ...change } : item)) }));
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save({ at: String(form.get('at')), days, ...(form.has('what') ? { what: String(form.get('what')).trim() } : {}) }).then((ok) => ok && toast('Guardado'));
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
          {automation.kind === 'orden' ? (
            <label className="field">
              Qué hace
              <textarea name="what" rows={2} defaultValue={automation.what} required />
            </label>
          ) : (
            <p className="empty">{automation.what}</p>
          )}
          <label className="field">
            Hora
            <input name="at" type="time" defaultValue={automation.at} required />
          </label>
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
      </div>
    </section>
  );
}

export default function Automations({ state }: { state: HelenState }) {
  return (
    <>
      <Timers timers={state.timers} />
      <section>
        <h2>Lo que hace sola</h2>
        <ul className="autos">
          {state.automations.map((automation) => (
            <AutomationRow key={automation.id} automation={automation} />
          ))}
        </ul>
        <QuickAdd label="Crear una automatización" placeholder="Los domingos a las 20:00 dime la semana" say={(text) => `Crea una automatización: ${text}`} />
      </section>
    </>
  );
}
