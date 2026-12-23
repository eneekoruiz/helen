'use client';

import { useEffect, useRef, useState } from 'react';

import { ChevronLeft, Download, Pencil, SquarePen } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { save } from '@/lib/client/ledger';
import type { LogBook } from '@/lib/contract';
import { monthName } from '@/lib/dates';
import { around, comesTo, goalName, groupings, inOrder, mainField, periods, rhythm, shares, summary, tellEntry, times, told, toSheets, towards, within, type Dated } from '@/lib/logs';
import { toXlsx } from '@/lib/xlsx';

import QuickAdd from '../QuickAdd';
import BookForm from './BookForm';
import Chart from './Chart';
import { here } from './clock';
import Entries from './Entries';
import EntryForm from './EntryForm';

const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The hours of each subject, in the weeks or months of the chart. */
function Shares({ book, entries, today }: { book: LogBook; entries: Dated[]; today: string }) {
  const per = rhythm(book, entries);
  const seen = periods(entries, per, today, per === 'month' ? 6 : 8).flatMap((period) => period.entries);
  const main = mainField(book);
  return groupings(book, seen).slice(0, 2).map((field) => {
    const all = shares(book, field, seen);
    const most = all[0]!.value || 1;
    return (
      <section key={field.key}>
        <div className="headed">
          <h2>Por {field.name.toLowerCase()}</h2>
          <p>en {per === 'month' ? 'seis meses' : 'ocho semanas'}</p>
        </div>
        <ul className="shares">
          {all.slice(0, 8).map(({ name, value, times: count }) => (
            <li key={name}>
              <span>{name}</span>
              <span>{main ? told(main, value, book.fields) : times(count)}</span>
              <span className="shares__bar" style={{ width: `${(value / most) * 100}%` }} aria-hidden="true" />
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

export default function Notebook({ book, onClose }: { book: LogBook; onClose(): void }) {
  const clock = here(useNow());
  const { today } = clock;
  const [form, setForm] = useState<'entry' | 'book' | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  const entries = inOrder(book, clock);
  const [main, ...rest] = summary(book, entries, today);
  const last = entries.at(-1);
  const months = periods(entries, 'month', last && last.day > today ? last.day : today).filter((month) => month.entries.length).reverse();
  const goal = book.goal && towards(book, within(entries, around(book.goal.per, today)));
  return (
    <>
      <section>
        <button type="button" className="back" onClick={onClose}>
          <ChevronLeft aria-hidden="true" /> Cuadernos
        </button>
        <div className="headed">
          <h2 ref={title} tabIndex={-1} className="book__name">
            {book.name}
          </h2>
          <button type="button" className="chip" onClick={() => setForm('book')}>
            <Pencil aria-hidden="true" /> Cambiar
          </button>
        </div>
        <p className="tally">{last ? main : 'Nuevo y en blanco.'}</p>
        {book.goal && goal !== undefined && (
          <div className="goal" data-over={(book.goal.way === 'como_mucho' && goal > book.goal.amount) || undefined}>
            <div className="goal__bar" aria-hidden="true">
              <span style={{ width: `${Math.min(1, goal / book.goal.amount) * 100}%` }} />
            </div>
            <small>{goalName(book, book.goal)}</small>
          </div>
        )}
        {last && rest.length > 0 && <p className="empty">{rest.join(' ')}</p>}
        <QuickAdd label={`Apuntar en ${book.name}`} placeholder={last ? tellEntry(book, { values: last.values }) || 'Hoy, otra vez' : book.fields.map(({ name }) => name.toLowerCase()).join(', ') || 'Hoy, una vez'} say={(text) => `Apunta en mi cuaderno «${book.name}»: ${text}`} />
        <button type="button" className="chip chip--start" onClick={() => setForm('entry')}>
          <SquarePen aria-hidden="true" /> Apuntar a mano
        </button>
      </section>
      {last && <Chart key={book.fields.map(({ key }) => key).join()} book={book} entries={entries} today={today} />}
      {last && <Shares book={book} entries={entries} today={today} />}
      {months.map((month) => {
        const [year, number] = month.from.split('-').map(Number) as [number, number];
        const name = monthName(number - 1);
        return (
          <section key={month.from}>
            <div className="headed">
              <h2>
                {name} {today.startsWith(String(year)) ? '' : year}
              </h2>
              <p>{comesTo(book, month.entries)}</p>
            </div>
            <Entries book={book} entries={month.entries} max={12} label={`Apuntes de ${name.toLowerCase()}`} />
          </section>
        );
      })}
      {last && (
        <button type="button" className="button" onClick={() => void toXlsx(toSheets(book, clock)).then((file) => save(file, `${book.name.replace(/[\\/:*?"<>|]/g, ' ')}.xlsx`, EXCEL))}>
          <Download aria-hidden="true" /> Descargar en Excel
        </button>
      )}
      {form === 'entry' && <EntryForm book={book} onClose={() => setForm(null)} />}
      {form === 'book' && <BookForm book={book} onClose={() => setForm(null)} onDeleted={onClose} />}
    </>
  );
}
