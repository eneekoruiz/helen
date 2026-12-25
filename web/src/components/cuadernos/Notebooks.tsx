'use client';

import { useEffect, useState } from 'react';

import Link from 'next/link';

import { Plus } from 'lucide-react';

import { useAsk } from '@/hooks/useAsk';
import { useNow } from '@/hooks/useNow';
import type { HelenState, LogBook } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { around, inGoal, inOrder, tellEntry, towards, within } from '@/lib/logs';

import QuickAdd from '../QuickAdd';
import { here } from './clock';
import BookForm from './BookForm';
import Notebook from './Notebook';

const EXAMPLES = ['Las horas que estudio de cada asignatura', 'Cada vez que echo gasolina: litros y euros', 'Las veces que salgo a correr, al menos tres por semana'];

/** The notebook that is open goes in the address: the gesture to go back closes it, and a card can link to it. */
function useOpen(): [string | null, (id: string | null) => void] {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setOpen(new URLSearchParams(window.location.hash.slice(1)).get('cuaderno'));
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  return [
    open,
    (id) => {
      window.history.pushState(null, '', id ? `/control#cuaderno=${encodeURIComponent(id)}` : '/control#cuadernos');
      setOpen(id);
    },
  ];
}

function Row({ book, onOpen }: { book: LogBook; onOpen(): void }) {
  const now = useNow();
  const clock = here(now);
  const entries = inOrder(book, clock);
  const last = entries.at(-1);
  const { goal } = book;
  return (
    <li>
      <button type="button" className="book" onClick={onOpen}>
        <span className="book__cover" aria-hidden="true">
          {book.name.charAt(0).toUpperCase()}
        </span>
        <span className="book__about">
          <strong>{book.name}</strong>
          <small>{last ? [ago(last.at, now), tellEntry(book, last)].filter(Boolean).join(': ') : 'Todavía en blanco'}</small>
        </span>
        {goal && (
          <span className="book__goal">
            {inGoal(book, towards(book, within(entries, around(goal.per, clock.today))))}
            <small>de {inGoal(book, goal.amount)}</small>
          </span>
        )}
      </button>
    </li>
  );
}

/** Whatever he wants to keep track of. */
export default function Notebooks({ state }: { state: HelenState }) {
  const [open, setOpen] = useOpen();
  const [adding, setAdding] = useState(false);
  const ask = useAsk();
  const { logs } = state;
  const book = logs.find(({ id }) => id === open);
  if (book) return <Notebook key={book.id} book={book} onClose={() => setOpen(null)} />;

  const newest = ({ entries }: LogBook) => entries.reduce((last, { at }) => (at > last ? at : last), '');
  return (
    <>
      {logs.length > 0 && (
        <ul className="books" aria-label="Tus cuadernos">
          {[...logs].sort((a, b) => newest(b).localeCompare(newest(a))).map((item) => (
            <Row key={item.id} book={item} onOpen={() => setOpen(item.id)} />
          ))}
        </ul>
      )}
      <section>
        <div className="headed">
          <h2>¿Qué {logs.length ? 'más ' : ''}quieres llevar?</h2>
          <button type="button" className="chip" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" /> A mano
          </button>
        </div>
        {adding && <BookForm onClose={() => setAdding(false)} />}
        {logs.length === 0 && <p className="empty">Lo que sea: dime qué es y yo hago el cuaderno. Después me lo vas contando, lo apunto y te digo cómo vas.</p>}
        <QuickAdd label="Empezar un cuaderno" placeholder="Las horas que duermo" say={(text) => `Quiero llevar un cuaderno nuevo: ${text}`} />
        <div className="chips chips--wrap">
          {EXAMPLES.map((text) => (
            <button key={text} type="button" className="chip" onClick={() => ask(`Quiero llevar un cuaderno nuevo: ${text.charAt(0).toLowerCase()}${text.slice(1)}`)}>
              {text}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>Tus repasos</h2>
        <p className="empty">Lo que has hecho, gastado y comido, para mirarlo cuando te apetezca.</p>
        <div className="chips chips--wrap">
          {Object.entries({ semanal: 'Tu semana', mensual: 'Tu mes', anual: 'Tu año' }).map(([last, name]) => (
            <Link key={last} className="chip" href={`/repaso/${last}`}>
              {name}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
