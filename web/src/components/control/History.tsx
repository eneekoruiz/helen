'use client';

import { Undo2 } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { HelenState, HistoryLine } from '@/lib/contract';
import { clock, dayHeading, dayKey } from '@/lib/dates';

import { useData } from '../HelenProvider';

const BY: Record<HistoryLine['by'], string> = { voz: 'me lo pediste', boton: 'con un botón', sola: 'lo hice sola', agente: 'lo hizo un agente tuyo' };

/** What she has changed of his, by day, and the way back of each thing. */
export default function History({ state: { history } }: { state: HelenState }) {
  const { act } = useData();
  const now = useNow();
  const days = [...new Set(history.map(({ at }) => dayKey(at)))];
  if (!history.length) return <p className="empty">Aquí sale todo lo que cambio: lo que me pides, lo que tocas y lo que hago sola. Cada cosa se puede deshacer.</p>;
  return days.map((day) => (
    <section key={day}>
      <h2>{dayHeading(`${day}T12:00:00`, now)}</h2>
      <ul className="plain">
        {history.filter(({ at }) => dayKey(at) === day).map(({ id, at, by, what, said, can, undone }) => (
          <li key={id} data-undone={undone}>
            <span className="plain__two">
              {what}
              <small>
                {clock(at)}, {said ? `«${said}»` : BY[by]}
              </small>
            </span>
            {can && (
              <button type="button" className="icon" aria-label={`Deshacer: ${what}`} onClick={() => void act({ action: 'undo', id })}>
                <Undo2 aria-hidden="true" />
              </button>
            )}
            {undone && <small>Deshecho</small>}
          </li>
        ))}
      </ul>
    </section>
  ));
}
