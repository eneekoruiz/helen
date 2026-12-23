'use client';

import { useState } from 'react';

import type { LogBook, LogEntry } from '@/lib/contract';
import { dayKey, dayMonth, monthShort } from '@/lib/dates';
import { mainField, tellEntry, told } from '@/lib/logs';

import { useData } from '../HelenProvider';
import EntryForm from './EntryForm';

type Book = Omit<LogBook, 'entries'>;

/** What goes on the left, what goes on the right and the small print: "Redes", "1 h 30 min", "con Ane". */
function parts(book: Book, entry: LogEntry): { title: string; sum: string; note: string } {
  const main = mainField(book);
  const texts = book.fields.filter(({ key, type }) => type === 'texto' && entry.values[key] !== undefined);
  const amount = main && entry.values[main.key];
  if (!main || amount === undefined || !texts.length) return { title: tellEntry(book, { values: entry.values }) || 'Una vez', sum: '', note: entry.note ?? '' };
  const rest = { ...book, fields: book.fields.filter((field) => field !== main && !texts.includes(field)) };
  return { title: texts.map(({ key }) => entry.values[key]).join(', '), sum: told(main, amount, book.fields), note: tellEntry(rest, entry) };
}

/** A page of the notebook: the day in the margin and one thing per line, the newest first. A tap opens it to change it. */
export default function Entries({ book, entries, gone = [], label, max = 8 }: { book: Book; entries: LogEntry[]; gone?: string[]; label?: string; max?: number }) {
  const { act } = useData();
  const [open, setOpen] = useState<LogEntry | null>(null);
  const [whole, setWhole] = useState(false);
  const all = [...entries].sort((a, b) => b.at.localeCompare(a.at));
  const shown = whole || all.length <= max + 2 ? all : all.slice(0, max);
  return (
    <>
      <ul className="sheet ledger" aria-label={label}>
        {shown.map((entry, i) => {
          const { title, sum, note } = parts(book, entry);
          const first = i === 0 || dayKey(shown[i - 1]!.at) !== dayKey(entry.at);
          const out = gone.includes(entry.id);
          const words = (
            <>
              <span className="ledger__what">
                <span className="row__title">{out ? <s>{title}</s> : title}</span>
                {sum && <span className="ledger__sum">{sum}</span>}
              </span>
              {note && <span className="row__meta">{note}</span>}
            </>
          );
          return (
            <li key={entry.id} className="row">
              <time className="ledger__day" dateTime={entry.at}>
                <span className="sr">{dayMonth(entry.at)}</span>
                {first && (
                  <span aria-hidden="true">
                    {new Date(entry.at).getDate()}
                    <small>{monthShort(entry.at)}</small>
                  </span>
                )}
              </time>
              {out ? (
                <span className="row__body">
                  {words}
                  <button type="button" className="chip chip--start" onClick={() => void act({ action: 'saveEntry', book: book.id, entry })}>
                    Recuperar
                  </button>
                </span>
              ) : (
                <button type="button" className="row__body" onClick={() => setOpen(entry)}>
                  {words}
                </button>
              )}
            </li>
          );
        })}
        {shown.length < all.length && (
          <li className="row row--more">
            <button type="button" className="row__body" onClick={() => setWhole(true)}>
              Ver los otros {all.length - shown.length}
            </button>
          </li>
        )}
      </ul>
      {open && <EntryForm book={book} start={open} onClose={() => setOpen(null)} />}
    </>
  );
}
