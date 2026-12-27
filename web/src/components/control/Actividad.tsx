'use client';

import { toast } from 'sonner';

import type { ActionRequest, HelenState } from '@/lib/contract';
import { permissionsWords } from '@/lib/iniciativa';

import { useData } from '../HelenProvider';

/**
 * Phase 6 panel (12): what she is doing right now, with a stop for each thing; plus the
 * generic watches, the «don't ask me again» rules, fact proposals and recurring tasks (102).
 */
export default function Actividad({ state }: { state: HelenState }) {
  const { act, refresh } = useData();
  const view = state.iniciativa;
  const send = async (request: ActionRequest, done: string) => {
    if (await act(request)) {
      toast(done);
      await refresh();
    }
  };
  if (!view) return <p className="empty">Sin datos de iniciativa todavía.</p>;
  return (
    <section>
      <h2>Qué estoy haciendo ahora</h2>
      {view.activity.length === 0 ? (
        <p className="empty">Nada en marcha. Cuando encargues algo, vigile una fuente o toque una tarea periódica, saldrá aquí con su botón de parar.</p>
      ) : (
        <ul className="failures">
          {view.activity.map((item) => (
            <li key={item.id}>
              <p>
                <strong>{item.title}</strong> · {item.status}
              </p>
              <p>
                <small>{item.detail}</small>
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

      <h2>Tareas periódicas a otra IA</h2>
      {view.recurring.length === 0 ? (
        <p className="empty">Ninguna. Dime «cada lunes a las 9 que Claude revise…» y la creo con permisos y cuota fijados, tras tu sí.</p>
      ) : (
        <ul className="failures">
          {view.recurring.map((task) => (
            <li key={task.id}>
              <p>
                <strong>{task.name}</strong> · {task.agent}
                {task.deviceName ? ` en ${task.deviceName}` : task.agent === 'helen' ? ' (cola de Helen)' : ''} · {task.at}
                {task.days.length ? ` · días ${task.days.join(', ')}` : task.monthDay ? ` · día ${task.monthDay}` : ' · cada día'}
              </p>
              <p>
                <small>
                  {task.what} Permisos: {permissionsWords(task.permissions)}. Cuota: {task.quotaPerRun} % por vez, {task.quotaPerWeek} % a la semana.
                  {task.last ? ` Última vez: ${task.last}.` : ''}
                </small>
              </p>
              <button type="button" className="chip" onClick={() => void send({ action: 'recurring', id: task.id, on: !task.on }, task.on ? 'Apagada.' : 'Encendida.')}>
                {task.on ? 'Apagar' : 'Encender'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {view.runs.length ? (
        <>
          <h3>Ejecuciones</h3>
          <ul className="failures">
            {view.runs.slice(0, 10).map((run) => (
              <li key={run.id}>
                <p>
                  {run.slot.slice(0, 16).replace('T', ' ')} · {run.status}
                </p>
                {run.result || run.question ? (
                  <p>
                    <small>{run.question ? `Pregunta pendiente: ${run.question}` : run.result}</small>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h2>Motor proactivo</h2>
      {(view.proactivas ?? []).length === 0 ? (
        <p className="empty">Ninguna tarea proactiva en curso. Sigo varias a la vez según hora, presencia, calendario y cuota; gastar, enviar, borrar o publicar nunca sin tu sí.</p>
      ) : (
        <ul className="failures">
          {(view.proactivas ?? []).map((task) => (
            <li key={task.id}>
              <p><strong>{task.title}</strong> · {task.state.replace('_', ' ')}</p>
              <p><small>{task.action}{task.last ? ` Último: ${task.last}` : ''}</small></p>
            </li>
          ))}
        </ul>
      )}
      {(view.auditoria ?? []).length ? (
        <ul className="failures">
          {(view.auditoria ?? []).slice(0, 5).map((audit) => (
            <li key={audit.id}><p><small>{audit.line}</small></p></li>
          ))}
        </ul>
      ) : null}

      <h2>Herramientas reutilizables</h2>
      {(view.herramientas ?? []).length === 0 ? (
        <p className="empty">Ninguna todavía. Cuando una tarea se repita, la convierto en herramienta probada y la reutilizo en vez de rehacerla.</p>
      ) : (
        <ul className="failures">
          {(view.herramientas ?? []).map((tool) => (
            <li key={tool.id}>
              <p><strong>{tool.name}</strong> · v{tool.version} · vista {tool.seen} veces, reutilizada {tool.reused}</p>
              <p><small>{tool.template}</small></p>
              <button type="button" className="chip" onClick={() => void send({ action: 'reusableTool', id: tool.id, on: !tool.on }, tool.on ? 'Apagada.' : 'Encendida.')}>
                {tool.on ? 'Apagar' : 'Encender'}
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2>Fuentes que vigilo</h2>
      {view.watches.length === 0 ? (
        <p className="empty">Ninguna fuente genérica. Las páginas de siempre siguen en Gestiones; aquí van texto, JSON y RSS, avisando solo si cambian.</p>
      ) : (
        <ul className="failures">
          {view.watches.map((watch) => (
            <li key={watch.id}>
              <p>
                <strong>{watch.name}</strong> · {watch.kind} · cada {watch.everyHours} h · {watch.on ? 'vigilando' : 'apagada'}
              </p>
              <p>
                <small>{watch.last ?? 'Sin mirar todavía'}</small>
              </p>
            </li>
          ))}
        </ul>
      )}

      <h2>«Esto no me lo preguntes más»</h2>
      {view.neverAsk.length === 0 ? (
        <p className="empty">Ninguna regla. Cuando me digas «esto no me lo preguntes más», quedará aquí y podrás revocarla.</p>
      ) : (
        <ul className="failures">
          {view.neverAsk.map((rule) => (
            <li key={rule.id}>
              <p>{rule.topic}</p>
              {rule.answer ? (
                <p>
                  <small>Asumo: {rule.answer}</small>
                </p>
              ) : null}
              <button type="button" className="chip" onClick={() => void send({ action: 'revokeNeverAsk', id: rule.id }, 'Revocada: vuelvo a preguntar.')}>
                Revocar
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2>Hechos que quizá ya no sirven</h2>
      {view.proposals.length === 0 ? (
        <p className="empty">Ninguna propuesta. Reviso lo que sé de ti cada semana y te propongo; nada se borra sin tu sí.</p>
      ) : (
        <ul className="failures">
          {view.proposals.map((proposal) => (
            <li key={proposal.id}>
              <p>«{proposal.text}»</p>
              <p>
                <small>
                  {proposal.reason}
                  {proposal.important ? ' · Es importante: no lo suelto sin que me lo digas.' : ''}
                </small>
              </p>
              <button type="button" className="chip" onClick={() => void send({ action: 'factProposal', id: proposal.id, do: 'aceptada' }, 'Olvidado.')}>
                Olvidarlo
              </button>{' '}
              <button type="button" className="chip" onClick={() => void send({ action: 'factProposal', id: proposal.id, do: 'sigue' }, 'Se queda.')}>
                Sigue sirviendo
              </button>
            </li>
          ))}
        </ul>
      )}

      <h2>Llamada de voz a ti</h2>
      <p>
        {view.callReady.ready
          ? 'Puedo llamarte por voz, siempre con tu sí de ese momento.'
          : `Todavía no puedo llamarte: ${view.callReady.missing ?? 'falta configuración'}. Mientras, te escribo por Telegram.`}
      </p>
      {view.patternToday ? (
        <p>
          <small>Hoy ya te he señalado un patrón; no habrá otro hasta mañana.</small>
        </p>
      ) : null}
    </section>
  );
}
