'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { ago } from '@/lib/dates';

import { useData } from '../HelenProvider';
import Topic from '../Topic';

/** What another AI knew about him: he pastes it and ticks what she keeps. */
export default function ImportMemory({ view, onSaved }: { view: NonNullable<HelenState['ideas']>; onSaved(): void }) {
  const { act, refresh } = useData();
  const now = useNow();
  const [importSource, setImportSource] = useState('ChatGPT');
  const [importText, setImportText] = useState('');
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const send = async (request: ActionRequest, done: string) => {
    if (!(await act(request))) return;
    toast(done);
    await refresh();
    onSaved();
  };
  const waitingImport = view.imports.find(({ status }) => status === 'esperando_eleccion');
  const isMarked = (id: string, fallback: boolean) => marked[id] ?? fallback;
  return (
    <div className="topics">
      <Topic title="Traer lo que sabe otra IA" text={waitingImport ? 'Falta que marques qué recuerdo' : 'ChatGPT, Gemini o la que uses'}>
        <p className="empty">Pregúntale a la otra IA «¿qué sabes de mí?» y pega aquí lo que te diga. Te hago una lista y marcas lo que quieres que recuerde. Las contraseñas no se guardan.</p>
        <p>
          <input aria-label="De qué IA viene" value={importSource} onChange={(event) => setImportSource(event.target.value)} />
        </p>
        <p>
          <textarea
            aria-label="Respuesta de la otra IA"
            rows={8}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
            placeholder="- Le gusta el café sin azúcar&#10;- Estudia ingeniería…"
          />
        </p>
        <p>
          <button
            type="button"
            className="chip"
            onClick={() => importText.trim() && void send({ action: 'ideasImport', source: importSource.trim() || 'otra IA', text: importText }, 'Lista preparada para marcar.')}
          >
            Preparar lista
          </button>
        </p>
        {waitingImport ? (
          <div>
            <h3>De {waitingImport.source}: marca qué recordar</h3>
            {waitingImport.secretsLeftOut ? (
              <p className="empty">He dejado fuera {waitingImport.secretsLeftOut === 1 ? 'una línea' : `${waitingImport.secretsLeftOut} líneas`} con pinta de contraseña.</p>
            ) : null}
            <ul className="plain">
              {waitingImport.candidates.map((candidate) => (
                <li key={candidate.id}>
                  <label>
                    <input type="checkbox" checked={isMarked(candidate.id, candidate.selected)} onChange={(event) => setMarked((before) => ({ ...before, [candidate.id]: event.target.checked }))} />
                    <span>
                      {candidate.text}
                      {candidate.why && <small>{candidate.why}</small>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p>
              <button
                type="button"
                className="chip"

                onClick={() =>
                  void send(
                    { action: 'ideasImportChoose', id: waitingImport.id, marked: waitingImport.candidates.filter((candidate) => isMarked(candidate.id, candidate.selected)).map(({ id }) => id) },
                    'Memoria guardada con autor y fecha.',
                  )
                }
              >
                Recordar lo marcado
              </button>
            </p>
          </div>
        ) : null}
        {view.imports
          .filter(({ status }) => status === 'guardada')
          .map((one) => (
            <p key={one.id}>
              De {one.source} recuerdo {one.factIds?.length ?? 0} cosas, {ago(one.at, now)}.
              <button type="button" className="chip" onClick={() => void send({ action: 'ideasImportUndo', id: one.id }, 'Ya no lo recuerdo.')}>
                Olvidarlo
              </button>
            </p>
          ))}
      </Topic>
    </div>
  );
}
