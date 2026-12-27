'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { ago } from '@/lib/dates';
import type { Decision } from '@/lib/supervisor';

import { useData } from '../HelenProvider';

const DECIDED: Record<Decision, string> = { permitir: 'Sí', denegar: 'No', preguntar: 'Te he preguntado', dudoso: 'Lo estoy pensando' };

/**
 * What she may do on her own: fixed rules first and an AI only for what they leave doubtful. The switch turns that
 * AI off, never the rules.
 */
export default function Supervisor({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const now = useNow();
  const view = state.supervisor;
  const [euros, setEuros] = useState('');
  const [tokens, setTokens] = useState('');
  if (!view) return null;

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
  };

  const { permitir, denegar, preguntar } = view.counts;
  const tally = `He dicho que sí a ${permitir}, que no a ${denegar} y te he preguntado ${preguntar === 1 ? 'una vez' : `${preguntar} veces`}.`;

  return (
    <>
      <section>
        <h2>Antes de hacer nada</h2>
        <p className="empty">
          Reviso cada cosa que voy a hacer, y lo que me pide otra IA. Pagar, reservar, cancelar, publicar o llamar te lo pregunto siempre. Borrarte datos o cambiar tus claves no lo hago nunca.
        </p>
        <div className="plain">
          <label className="switch">
            <span className="auto__name">
              Que una IA mire lo dudoso
              <small>{view.aiOn ? 'Solo te pregunto si ella tampoco lo tiene claro' : 'Te lo pregunto todo a ti'}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={view.aiOn}
              onChange={() => void send({ action: 'supervisor', ai: !view.aiOn }, view.aiOn ? 'Lo dudoso te lo pregunto a ti.' : 'Lo dudoso lo mira antes una IA.')}
            />
          </label>
        </div>
      </section>

      <section>
        <h2>Límites de cada cosa</h2>
        <p className="empty">
          {view.spendLimitEuros || view.tokenBudget
            ? `Como mucho ${[view.spendLimitEuros ? `${String(view.spendLimitEuros).replace('.', ',')} €` : '', view.tokenBudget ? `${view.tokenBudget.toLocaleString('es-ES')} tokens` : ''].filter(Boolean).join(' y ')}. Si se pasa, te pregunto.`
            : 'Ahora no hay ninguno.'}
        </p>
        <div className="asks">
          <label className="field">
            Euros
            <input inputMode="decimal" value={euros} onChange={(event) => setEuros(event.target.value)} />
          </label>
          <label className="field">
            Tokens de IA
            <input inputMode="numeric" value={tokens} onChange={(event) => setTokens(event.target.value)} />
          </label>
          <button
            type="button"
            className="chip"
            onClick={() =>
              void send(
                {
                  action: 'supervisor',
                  ...(euros.trim() ? { spendLimitEuros: Number(euros.replace(',', '.')) || 0 } : {}),
                  ...(tokens.trim() ? { tokenBudget: Number(tokens) || 0 } : {}),
                },
                'Límites guardados.',
              )
            }
          >
            Guardar
          </button>
        </div>
      </section>

      <section>
        <h2>Lo que he decidido</h2>
        <p className="empty">{view.audit.length ? tally : 'Todavía nada. Aquí verás a qué he dicho que sí, a qué que no y qué te he preguntado.'}</p>
        {view.audit.length > 0 && (
          <ul className="failures">
            {view.audit.map((entry) => (
              <li key={entry.id}>
                <p>
                  <strong>{DECIDED[entry.final]}</strong>, {entry.tool}
                  <small>
                    {entry.ai && 'why' in entry.ai ? entry.ai.why : entry.rules.why}. {ago(entry.at, now)}
                    {entry.approvedByEneko ? ', con tu sí' : ''}
                  </small>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
