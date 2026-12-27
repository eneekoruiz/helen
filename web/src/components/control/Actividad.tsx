'use client';

import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { ActionRequest, HelenState } from '@/lib/contract';
import { ago } from '@/lib/dates';
import { WEEK } from '@/lib/diet';
import { permissionsWords, type RunStatus } from '@/lib/iniciativa';
import { listed } from '@/lib/money';

import { useData } from '../HelenProvider';

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const RUNS: Record<RunStatus, string> = {
  esperando_ordenador: 'Espera a que enciendas el ordenador',
  esperando_cuota: 'Espera a que haya cuota',
  en_cola: 'En la cola',
  en_marcha: 'En marcha',
  para_helen: 'En la cola de Helen de Muse',
  hecha: 'Hecho',
  fallo: 'Ha fallado',
  pregunta: 'Te pregunta algo',
  cancelada: 'Cancelado',
};

/** What she is doing right now, with a stop for each thing, and what she has been told to do or not to ask again. */
export default function Actividad({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const now = useNow();
  const view = state.iniciativa;
  const send = async (request: ActionRequest, done: string) => {
    if (await act(request)) {
      toast(done);
      await refresh();
    }
  };
  if (!view) return null;
  return (
    <>
      <section>
        <h2>Ahora mismo</h2>
        {view.activity.length === 0 ? (
          <p className="empty">Nada en marcha. Lo que me encargues saldrá aquí, con su botón de parar.</p>
        ) : (
          <ul className="failures">
            {view.activity.map((item) => (
              <li key={item.id}>
                <p>
                  <strong>{item.title}</strong>
                  <small>
                    {item.status}. {item.detail}
                  </small>
                </p>
                {item.stop ? (
                  <button type="button" className="chip" onClick={() => void send({ action: 'stopActivity', id: item.id }, 'Parado.')}>
                    {item.stop}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {view.proposals.length > 0 && (
        <section>
          <h2>¿Lo olvido?</h2>
          <ul className="failures">
            {view.proposals.map((proposal) => (
              <li key={proposal.id}>
                <p>
                  <strong>{proposal.text}</strong>
                  <small>{proposal.reason}</small>
                </p>
                <div className="chips">
                  <button type="button" className="chip" onClick={() => void send({ action: 'factProposal', id: proposal.id, do: 'aceptada' }, 'Olvidado.')}>
                    Olvidarlo
                  </button>
                  <button type="button" className="chip" onClick={() => void send({ action: 'factProposal', id: proposal.id, do: 'sigue' }, 'Se queda.')}>
                    Sigue sirviendo
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Encargos que se repiten</h2>
        {view.recurring.length === 0 ? (
          <p className="empty">Dime algo como «cada lunes a las nueve, que Claude repase mis proyectos».</p>
        ) : (
          <div className="plain">
            {view.recurring.map((task) => (
              <label key={task.id} className="switch">
                <span className="auto__name">
                  {task.name}
                  <small>
                    {task.days.length ? capital(listed(task.days.map((day) => WEEK[day - 1]!))) : task.monthDay ? `El ${task.monthDay} de cada mes` : 'Cada día'} a las {task.at}
                    {task.deviceName ? `, en ${task.deviceName}` : ''}. Puede {permissionsWords(task.permissions)}.
                  </small>
                </span>
                <input type="checkbox" role="switch" checked={task.on} onChange={() => void send({ action: 'recurring', id: task.id, on: !task.on }, task.on ? 'Apagado.' : 'Encendido.')} />
              </label>
            ))}
          </div>
        )}
        {view.runs.length > 0 && (
          <ul className="plain">
            {view.runs.slice(0, 6).map((run) => (
              <li key={run.id}>
                <span className="plain__two">
                  {RUNS[run.status]}
                  <small>
                    {ago(run.slot, now)}
                    {run.question || run.result ? `. ${run.question ?? run.result}` : ''}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Páginas que miro por ti</h2>
        {view.watches.length === 0 ? (
          <p className="empty">Dime una dirección y te aviso cuando cambie.</p>
        ) : (
          <ul className="plain">
            {view.watches.map((watch) => (
              <li key={watch.id}>
                <span className="plain__two">
                  {watch.name}
                  <small>
                    {watch.on ? `Cada ${watch.everyHours} horas` : 'Apagada'}. {watch.last ?? 'Todavía no la he mirado'}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {view.neverAsk.length > 0 && (
        <section>
          <h2>Lo que ya no te pregunto</h2>
          <ul className="plain">
            {view.neverAsk.map((rule) => (
              <li key={rule.id}>
                <span className="plain__two">
                  {rule.topic}
                  {rule.answer && <small>{rule.answer}</small>}
                </span>
                <button type="button" className="chip" onClick={() => void send({ action: 'revokeNeverAsk', id: rule.id }, 'Te lo vuelvo a preguntar.')}>
                  Preguntar
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Llamarte</h2>
        <p className="empty">
          {view.callReady.ready
            ? 'Puedo llamarte por teléfono, si en ese momento me dices que sí.'
            : `Todavía no puedo llamarte por teléfono: ${view.callReady.missing ?? 'falta configurarlo'}. Mientras, te escribo.`}
        </p>
      </section>
    </>
  );
}
