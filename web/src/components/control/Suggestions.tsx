'use client';

import { useCallback, useEffect, useState } from 'react';

import { Trash } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { code, STATUS, STATUSES, type Suggestion, type SuggestionStatus } from '@/lib/suggestions';

import { useData } from '../HelenProvider';

type Request = { action: 'suggestions' } | { action: 'suggestion'; do: 'apuntar' | 'estado' | 'borrar'; id?: string; text?: string; status?: SuggestionStatus };

/** Ideas to make her better, his and hers: add one, say how each one is, or drop it. */
export default function Suggestions() {
  const { act } = useData();
  const now = useNow();
  const [list, setList] = useState<Suggestion[] | null>(null);
  const [only, setOnly] = useState<SuggestionStatus | ''>('');
  const [text, setText] = useState('');
  const send = useCallback(
    async (request: Request) => {
      const done = await act(request);
      const suggestions = done?.suggestions;
      if (suggestions) setList(suggestions);
      return done;
    },
    [act],
  );
  useEffect(() => {
    void send({ action: 'suggestions' });
  }, [send]);
  if (!list) return <p className="empty">Mirando las sugerencias.</p>;
  const pending = list.filter(({ status }) => status === 'pendiente').length;
  const shown = list.filter(({ status }) => !only || status === only).toSorted((a, b) => b.last.localeCompare(a.last));
  return (
    <section>
      <p>
        {pending === 1 ? '1 sugerencia pendiente' : `${pending} sugerencias pendientes`} de {list.length}. Aquí quedan las ideas de mejora, tuyas y mías, hasta que se hacen o se descartan.
      </p>
      <form
        className="failed__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          void send({ action: 'suggestion', do: 'apuntar', text: text.trim() }).then((done) => done && setText(''));
        }}
      >
        <input value={text} onChange={(event) => setText(event.target.value)} maxLength={400} placeholder="Una idea para mejorar…" aria-label="Nueva sugerencia" />
        <button type="submit" className="chip" disabled={!text.trim()}>
          Apuntar
        </button>
      </form>
      <div className="failures__tools">
        <label>
          <span className="sr">Ver por estado</span>
          <select value={only} onChange={(event) => setOnly(event.target.value as SuggestionStatus | '')}>
            <option value="">Todas</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS[status]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="empty">{list.length ? 'Ninguna con ese estado.' : 'Todavía ninguna. Apunta una idea aquí o dímela hablando.'}</p>
      ) : (
        <ul className="failures">
          {shown.map((one) => (
            <li key={one.id}>
              <div>{one.text}</div>
              <div>
                <small>
                  {code(one)} · de {one.from === 'eneko' ? 'Eneko' : 'Ellen'} · <strong data-status={one.status}>{STATUS[one.status]}</strong> · {ago(one.last, now)}
                  {one.count > 1 ? ` · ${one.count} veces` : ''}
                </small>
              </div>
              <div className="failures__tools">
                <label>
                  Estado
                  <select value={one.status} onChange={(event) => void send({ action: 'suggestion', do: 'estado', id: one.id, status: event.target.value as SuggestionStatus })}>
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {STATUS[status]}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="icon" aria-label={`Borrar ${code(one)}`} onClick={() => void send({ action: 'suggestion', do: 'borrar', id: one.id })}>
                  <Trash aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
