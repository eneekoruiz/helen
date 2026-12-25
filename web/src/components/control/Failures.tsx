'use client';

import { useCallback, useEffect, useState } from 'react';

import { Copy, Trash } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { code, report, STATUS, STATUSES, type Failure, type FailureStatus } from '@/lib/failures';

import { useData } from '../HelenProvider';

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast('Informe copiado');
  } catch {
    toast.error('El navegador no deja copiar aquí.');
  }
};

/** Her own mistakes: what happened, how each one is and what he can do about it. */
const one = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

export default function Failures() {
  const { act } = useData();
  const now = useNow();
  const [list, setList] = useState<Failure[] | null>(null);
  const [only, setOnly] = useState<FailureStatus | ''>('');
  const [sure, setSure] = useState(false);
  const send = useCallback(
    async (request: ActionRequest) => {
      const done = await act(request);
      if (done?.failures) setList(done.failures);
      return done;
    },
    [act],
  );
  useEffect(() => {
    void send({ action: 'failures' });
  }, [send]);
  if (!list) return <p className="empty">Mirando mis fallos.</p>;
  if (!list.length) return <p className="empty">Aquí apunto lo que hago mal: cuando algo revienta, cuando me corriges o cuando me dices «has funcionado mal». De momento no hay nada.</p>;
  const month = now.toISOString().slice(0, 7);
  const count = (statuses: FailureStatus[]) => list.filter(({ status }) => statuses.includes(status)).length;
  const hand = async (id?: string) => {
    const done = await send({ action: 'failure', do: 'pasar', id });
    if (done?.count) toast(done.count === 1 ? 'Pasado a Claude' : `${done.count} pasados a Claude`);
  };
  return (
    <section>
      <p>
        {one(count(['abierto', 'vuelto', 'en_ello']), 'abierto')}, {count(['por_comprobar'])} por comprobar y {one(list.filter(({ status, since }) => status === 'arreglado' && since.startsWith(month)).length, 'arreglado')} este mes.
      </p>
      <div className="failures__tools">
        <label>
          <span className="sr">Ver por estado</span>
          <select value={only} onChange={(event) => setOnly(event.target.value as FailureStatus | '')}>
            <option value="">Todos</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS[status]}
              </option>
            ))}
          </select>
        </label>
        {count(['abierto', 'vuelto']) > 0 && (
          <button type="button" className="chip" onClick={() => void hand()}>
            Pasar los abiertos a Claude
          </button>
        )}
        {count(['abierto', 'vuelto', 'por_comprobar', 'en_ello']) > 0 && (
          <button type="button" className="chip" onClick={() => void copy(list.filter(({ status }) => status !== 'arreglado').map(report).join('\n\n'))}>
            Copiar los abiertos
          </button>
        )}
      </div>
      <ul className="failures">
        {list
          .filter(({ status }) => !only || status === only)
          .map((failure) => (
            <li key={failure.id}>
              <details>
                <summary>
                  <span>{failure.what}</span>
                  <small>
                    {code(failure)} · <strong data-status={failure.status}>{STATUS[failure.status]}</strong> · {ago(failure.last, now)}
                    {failure.count > 1 ? ` · ${failure.count} veces` : ''}
                  </small>
                </summary>
                <pre tabIndex={0}>{report(failure)}</pre>
                <div className="failures__tools">
                  <label>
                    Estado
                    <select value={failure.status} onChange={(event) => void send({ action: 'failure', do: 'estado', id: failure.id, status: event.target.value as FailureStatus })}>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {STATUS[status]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="chip" onClick={() => void hand(failure.id)}>
                    Pasárselo a Claude
                  </button>
                  <button type="button" className="chip" onClick={() => void copy(report(failure))}>
                    <Copy aria-hidden="true" /> Copiar informe
                  </button>
                  <button type="button" className="icon" aria-label={`Borrar ${code(failure)}`} onClick={() => void send({ action: 'failure', do: 'borrar', id: failure.id })}>
                    <Trash aria-hidden="true" />
                  </button>
                </div>
              </details>
            </li>
          ))}
      </ul>
      <button
        type="button"
        className="link"
        onClick={() => {
          if (sure) void send({ action: 'failure', do: 'borrar' });
          setSure(!sure);
        }}
      >
        {sure ? 'Toca otra vez para borrarlos todos' : 'Borrar todos'}
      </button>
    </section>
  );
}
