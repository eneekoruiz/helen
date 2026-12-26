'use client';

import { useState } from 'react';

import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';

import { useData } from '../HelenProvider';

/**
 * The security supervisor (lote 10): fixed rules first, the AI only for what
 * the rules call doubtful, and the audit of what each layer decided. The
 * switch here turns the AI layer off, never the fixed rules.
 */
export default function Supervisor({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const view = state.supervisor;
  const [euros, setEuros] = useState('');
  const [tokens, setTokens] = useState('');
  if (!view) return <p className="empty">Sin datos del supervisor todavía.</p>;

  const send = async (request: ActionRequest, done: string) => {
    const answer = await act(request);
    if (answer) {
      toast(done);
      await refresh();
    }
  };

  return (
    <section>
      <p>
        Cada acción de Ellen y de un agente externo se revisa antes de hacerse. Primero las <strong>reglas fijas</strong>: permisos por niveles, scopes,
        interruptores, límites de gasto y cuota, acciones prohibidas (pagar sola, borrar datos o repos, aprobarse a sí misma, tocar permisos, claves o
        pruebas), secretos en los argumentos y confirmaciones obligatorias para gastar, reservar, cancelar, publicar o llamar. Solo lo que las reglas
        dejan <strong>dudoso</strong> pasa a la revisión con IA, que puede permitir, denegar o preguntarte, y nunca aprueba lo que las reglas prohíben.
      </p>

      <h2>Capa de IA</h2>
      <p>
        {view.aiOn ? 'Encendida: revisa solo lo dudoso.' : 'Apagada: lo dudoso te lo pregunta a ti. Las reglas fijas siguen igual.'}{' '}
        <button
          type="button"
          className="chip"
          aria-pressed={view.aiOn}
          onClick={() => void send({ action: 'supervisor', ai: !view.aiOn }, view.aiOn ? 'Capa de IA apagada. Las reglas fijas siguen.' : 'Capa de IA encendida.')}
        >
          {view.aiOn ? 'Apagar la capa de IA' : 'Encender la capa de IA'}
        </button>
      </p>
      <p>
        <small>El interruptor apaga solo la capa de IA, nunca las reglas fijas. También está en Funciones, como «Supervisor de seguridad (capa IA)».</small>
      </p>

      <h2>Límites por acción</h2>
      <p>
        Gasto: {view.spendLimitEuros ? `${String(view.spendLimitEuros).replace('.', ',')} € por acción` : 'sin límite'}. Cuota:{' '}
        {view.tokenBudget ? `${view.tokenBudget.toLocaleString('es-ES')} tokens por acción` : 'sin límite'}.
      </p>
      <p>
        <input aria-label="Límite de gasto por acción en euros" inputMode="decimal" placeholder="Euros por acción (0 = sin límite)" value={euros} onChange={(event) => setEuros(event.target.value)} />{' '}
        <input aria-label="Límite de cuota por acción en tokens" inputMode="numeric" placeholder="Tokens por acción (0 = sin límite)" value={tokens} onChange={(event) => setTokens(event.target.value)} />{' '}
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
              'Límites del supervisor guardados.',
            )
          }
        >
          Guardar límites
        </button>
      </p>

      <h2>Qué ha decidido</h2>
      <p>
        {view.counts.permitir} permitidas, {view.counts.denegar} denegadas, {view.counts.preguntar} preguntadas
        {view.counts.ia ? `, ${view.counts.ia} revisadas por la IA` : ''}. Las lecturas permitidas sin más no se registran, para no inundar el registro;
        tampoco se guardan secretos ni textos sensibles completos, solo el nombre de los argumentos.
      </p>
      {view.audit.length ? (
        <ul className="plain">
          {view.audit.map((entry) => (
            <li key={entry.id}>
              <strong>{entry.tool}</strong> <small>
                {new Date(entry.at).toLocaleString('es-ES')} · {entry.actor}
                {entry.actorId ? ` (${entry.actorId})` : ''} · {entry.kind}
                {entry.approvedByEneko ? ' · con tu sí' : ''}
              </small>
              <br />
              Reglas: {entry.rules.decision} — {entry.rules.why}
              {entry.ai ? (
                <>
                  <br />
                  IA: {'off' in entry.ai ? 'apagada, escalado a ti' : 'failed' in entry.ai ? 'falló, escalado a ti' : `${entry.ai.decision} — ${entry.ai.why}`}
                </>
              ) : null}
              <br />
              <strong>Final: {entry.final}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Todavía no hay decisiones registradas.</p>
      )}

      <h2>Scopes de agentes externos</h2>
      <p>
        <small>{view.scopesNote}</small>
      </p>
    </section>
  );
}
