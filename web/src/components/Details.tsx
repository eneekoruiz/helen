'use client';

import { useState, type FormEvent } from 'react';

import { Trash } from 'lucide-react';

import type { DetailsView } from '@/lib/contract';
import { DETAIL_NAMES, DETAILS } from '@/lib/details';
import { capital } from '@/lib/diet';

import { useData } from './HelenProvider';

/** What she tells him without being asked, one switch each, and what she keeps of his home. */
export default function Details({ details }: { details: DetailsView }) {
  const { act } = useData();
  const { off, trashAt, sleepHours, holidays, house } = details;
  const [holiday, setHoliday] = useState({ date: '', what: '' });
  const change = (patch: Partial<DetailsView>, request: Parameters<typeof act>[0]) => void act(request, (state) => ({ ...state, details: { ...details, ...patch } }));
  const forget = (id: string) => change({ holidays: holidays.filter((one) => one.id !== id), house: house.filter((one) => one.id !== id) }, { action: 'forgetDetail', id });
  const add = (event: FormEvent) => {
    event.preventDefault();
    void act({ action: 'setDetails', holiday: { day: holiday.date.slice(5), what: holiday.what.trim() } });
    setHoliday({ date: '', what: '' });
  };
  const line = (id: string, text: string) => (
    <li key={id}>
      <span>{capital(text)}</span>
      <button type="button" className="icon" aria-label={`Borrar ${text}`} onClick={() => forget(id)}>
        <Trash aria-hidden="true" />
      </button>
    </li>
  );
  return (
    <>
      <section>
        <p className="empty">Cosas cortas que te digo sin que me las pidas, y solo una vez.</p>
        <div className="plain">
          {DETAILS.map((id) => (
            <label key={id} className="switch">
              {DETAIL_NAMES[id]}
              <input
                type="checkbox"
                role="switch"
                checked={!off.includes(id)}
                onChange={(event) => change({ off: event.target.checked ? off.filter((one) => one !== id) : [...off, id] }, { action: 'setDetails', toggle: { id, on: event.target.checked } })}
              />
            </label>
          ))}
        </div>
        <label className="field">
          Hora del aviso de la basura
          <input
            type="time"
            defaultValue={trashAt}
            onBlur={(event) => event.target.value && event.target.value !== trashAt && change({ trashAt: event.target.value }, { action: 'setDetails', trashAt: event.target.value })}
          />
        </label>
        <label className="field">
          Horas de sueño
          <select value={sleepHours} onChange={(event) => change({ sleepHours: Number(event.target.value) }, { action: 'setDetails', sleepHours: Number(event.target.value) })}>
            {[5, 6, 7, 8, 9, 10].map((hours) => (
              <option key={hours} value={hours}>
                {hours} horas
              </option>
            ))}
          </select>
        </label>
      </section>
      <section>
        <h2>Tus festivos</h2>
        <p className="empty">Los nacionales ya los sé. Añade los de tu ciudad y tu comunidad, que se repiten cada año.</p>
        {holidays.length > 0 && <ul className="plain">{holidays.map(({ id, day, what }) => line(id, `${day.split('-').reverse().join('/')}, ${what}`))}</ul>}
        <form className="details__add" onSubmit={add}>
          <label className="field">
            Día
            <input type="date" required value={holiday.date} onChange={(event) => setHoliday({ ...holiday, date: event.target.value })} />
          </label>
          <label className="field">
            Qué se celebra
            <input required maxLength={60} value={holiday.what} onChange={(event) => setHoliday({ ...holiday, what: event.target.value })} />
          </label>
          <button type="submit" className="button">
            Añadir festivo
          </button>
        </form>
      </section>
      <section>
        <h2>Lo que tengo apuntado de tu casa</h2>
        {house.length > 0 ? (
          <ul className="plain">{house.map(({ id, text }) => line(id, text))}</ul>
        ) : (
          <p className="empty">Nada todavía. Dime «he regado las plantas», «orgánico los lunes» o «le he dejado el taladro a Mikel».</p>
        )}
      </section>
    </>
  );
}
