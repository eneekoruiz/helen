'use client';

import { useState } from 'react';

import type { Movement } from '@/lib/contract';
import { dayMonth, monthShort } from '@/lib/dates';
import { euros, tell } from '@/lib/money';

import { useData } from '../HelenProvider';
import LineForm from './LineForm';

const dayKey = (iso: string) => new Date(iso).toDateString();

/** A page of his accounts, like a ledger: the day in the margin and one thing per line. A tap opens it to change it. */
export default function Lines({ movements, gone = [], label, max = 8 }: { movements: Movement[]; gone?: string[]; label?: string; max?: number }) {
  const { act } = useData();
  const [open, setOpen] = useState<Movement | null>(null);
  const [whole, setWhole] = useState(false);
  const shown = whole || movements.length <= max + 2 ? movements : movements.slice(0, max);
  return (
    <>
      <ul className="sheet ledger" aria-label={label}>
        {shown.map((m, i) => {
          const { title, note, way } = tell(m);
          const first = i === 0 || dayKey(shown[i - 1]!.at) !== dayKey(m.at);
          const out = gone.includes(m.id);
          const words = (
            <>
              <span className="ledger__what">
                <span className="row__title">{out ? <s>{title}</s> : title}</span>
                {m.total !== 0 && (
                  <span className="ledger__sum" data-way={way}>
                    {way > 0 ? '+' : way < 0 ? '−' : ''}
                    {euros(Math.abs(m.total))}
                  </span>
                )}
              </span>
              {note && <span className="row__meta">{note}</span>}
            </>
          );
          return (
            <li key={m.id} className="row">
              <time className="ledger__day" dateTime={m.at}>
                <span className="sr">{dayMonth(m.at)}</span>
                {first && (
                  <span aria-hidden="true">
                    {new Date(m.at).getDate()}
                    <small>{monthShort(m.at)}</small>
                  </span>
                )}
              </time>
              {out ? (
                <span className="row__body">
                  {words}
                  <button type="button" className="chip" onClick={() => void act({ action: 'saveMovements', movements: [m] })}>
                    Recuperar
                  </button>
                </span>
              ) : (
                <button type="button" className="row__body" onClick={() => setOpen(m)}>
                  {words}
                </button>
              )}
            </li>
          );
        })}
        {shown.length < movements.length && (
          <li className="row row--more">
            <button type="button" className="row__body" onClick={() => setWhole(true)}>
              Ver los otros {movements.length - shown.length}
            </button>
          </li>
        )}
      </ul>
      {open && <LineForm start={open} onClose={() => setOpen(null)} />}
    </>
  );
}
