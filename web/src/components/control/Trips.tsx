'use client';

import type { FormEvent } from 'react';

import { ChevronDown, Trash, X } from 'lucide-react';

import type { HelenState } from '@/lib/contract';
import { euros } from '@/lib/money';

import { useData } from '../HelenProvider';

const day = (date: string): string => new Date(`${date}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

function Trip({ trip }: { trip: NonNullable<HelenState['trips']>[number] }) {
  const { act } = useData();
  const pack = (change: { item?: string; text?: string; done?: boolean; remove?: boolean }) => act({ action: 'packing', id: trip.id, ...change });
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void pack({ text: String(new FormData(form).get('text')).trim() }).then((ok) => ok && form.reset());
  };
  return (
    <section>
      <h2>{trip.name}</h2>
      <p>
        Del {day(trip.from)} al {day(trip.to)}
        {trip.leave ? `. Sales a las ${trip.leave}` : ''}
        {trip.spent ? `. Gastado: ${euros(trip.spent)}` : ''}. {trip.hour}
      </p>
      {trip.away ? null : trip.sky.length > 0 ? (
        <ul className="plain" aria-label={`El tiempo en ${trip.name}`}>
          {trip.sky.map(({ date, min, max, rain }) => (
            <li key={date}>
              <span className="plain__two">
                {day(date)}
                <small>
                  De {min} a {max} grados{rain >= 45 ? ', lluvia' : ''}
                </small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">La previsión todavía no llega hasta esos días.</p>
      )}
      <h3>Maleta</h3>
      <ul className="plain">
        {trip.packing.map(({ id, name, done }) => (
          <li key={id}>
            <label className="packed">
              <input type="checkbox" checked={Boolean(done)} onChange={({ target }) => void pack({ item: id, done: target.checked })} />
              <span>{name}</span>
            </label>
            <button type="button" className="icon" aria-label={`Quitar ${name}`} onClick={() => void pack({ item: id, remove: true })}>
              <X aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <form className="auto__form" onSubmit={add}>
        <label className="field">
          Añadir a la maleta
          <input name="text" maxLength={60} required enterKeyHint="done" />
        </label>
      </form>
      {trip.bookings.length > 0 && (
        <>
          <h3>Reservas en tu correo</h3>
          <ul className="plain">
            {trip.bookings.map(({ id, name, url }) => (
              <li key={id}>
                <a href={url} target="_blank" rel="noreferrer">
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="chip chip--danger" onClick={() => void act({ action: 'deleteTrip', id: trip.id })}>
        <Trash aria-hidden="true" /> {trip.away ? 'Quitar este viaje' : `Quitar el viaje a ${trip.name}`}
      </button>
    </section>
  );
}

/** His trips, the next one first, and the way to add one or change its dates. */
export default function Trips({ state: { trips = [] } }: { state: HelenState }) {
  const { act } = useData();
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const [place, from, to, leave] = ['place', 'from', 'to', 'leave'].map((name) => String(new FormData(form).get(name)).trim()) as [string, string, string, string];
    void act({ action: 'saveTrip', trip: { place, from, to, ...(leave ? { leave } : {}) } }).then((ok) => ok && form.reset());
  };
  return (
    <>
      {trips.length === 0 && <p className="empty">Ningún viaje. Dime: «me voy a Lisboa del 3 al 6 de abril».</p>}
      {trips.map((trip) => (
        <Trip key={trip.id} trip={trip} />
      ))}
      <details className="fold">
        <summary>
          Añadir o cambiar un viaje <ChevronDown aria-hidden="true" />
        </summary>
        <form className="auto__form" onSubmit={save}>
          <label className="field">
            Adónde
            <input name="place" maxLength={60} required />
          </label>
          <label className="field">
            Ida
            <input name="from" type="date" required />
          </label>
          <label className="field">
            Vuelta
            <input name="to" type="date" required />
          </label>
          <label className="field">
            Hora de salir de casa
            <input name="leave" type="time" />
          </label>
          <button type="submit" className="button">
            Guardar
          </button>
        </form>
      </details>
    </>
  );
}
