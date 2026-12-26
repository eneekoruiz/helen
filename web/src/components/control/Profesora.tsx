'use client';

import type { HelenState } from '@/lib/contract';
import { sayCorrelation, type Visual } from '@/lib/profesor';

/** A visual explanation drawn from its data: a table, a diagram, a timeline or a comparison. No external images. */
function Drawn({ visual }: { visual: Visual }) {
  if (visual.kind === 'tabla')
    return (
      <div style={{ overflowX: 'auto' }}>
        <table>
          <caption>{visual.title}</caption>
          <thead>
            <tr>
              {visual.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visual.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  if (visual.kind === 'diagrama') {
    const label = new Map(visual.nodes.map(({ id, label: name }) => [id, name]));
    return (
      <>
        <p>{visual.title}</p>
        <ul className="plain">
          {visual.nodes.map(({ id, label: name, detail }) => (
            <li key={id}>
              <span className="plain__two">
                {name}
                {detail && <small>{detail}</small>}
              </span>
            </li>
          ))}
        </ul>
        <ul className="plain">
          {visual.edges.map(({ from, to, label: why }, i) => (
            <li key={i}>
              {label.get(from)} → {label.get(to)}
              {why ? ` (${why})` : ''}
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (visual.kind === 'linea')
    return (
      <>
        <p>{visual.title}</p>
        <ol className="plain">
          {visual.steps.map(({ label, detail }, i) => (
            <li key={i}>
              <span className="plain__two">
                {label}
                {detail && <small>{detail}</small>}
              </span>
            </li>
          ))}
        </ol>
      </>
    );
  return (
    <>
      <p>{visual.title}</p>
      {[visual.left, visual.right].map(({ name, points }) => (
        <p key={name}>
          <strong>{name}:</strong> {points.join('; ')}.
        </p>
      ))}
    </>
  );
}

/** Leire (phase 5): gaps, game, missions and level, lessons, habits and what influences what. */
export default function Profesora({ state: { profesor } }: { state: HelenState }) {
  if (!profesor) return null;
  const { gaps, suspected, game, level, missions, lessons, habits, correlations, visual, practice } = profesor;
  return (
    <section>
      <h2>Leire, tu profesora</h2>
      <p>
        Nivel {level.level} · {level.xp} XP · faltan {level.missing} para el nivel {level.level + 1}
      </p>
      {missions.length > 0 && (
        <>
          <h3>Misiones de hoy</h3>
          <ul className="plain">
            {missions.map((mission) => (
              <li key={mission.id}>
                <span className="plain__two">
                  {mission.title}
                  <small>{mission.doneAt ? `hecha · +${mission.xp} XP` : `${mission.progress} de ${mission.target} · +${mission.xp} XP`}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Lagunas</h3>
      {gaps.length === 0 && suspected.length === 0 && <p className="empty">Sin lagunas apuntadas. En cuanto falles o dudes en una ronda, quedan aquí con su tema.</p>}
      <ul className="plain">
        {gaps.map((gap) => (
          <li key={gap.id}>
            <span className="plain__two">
              {gap.topic} <small>({gap.subject})</small>
              <small>
                prioridad {gap.priority} · {gap.fails} {gap.fails === 1 ? 'fallo' : 'fallos'}
                {gap.unsure ? ` · ${gap.unsure} dudando` : ''}
                {gap.related.length ? ` · relacionado con ${gap.related.join(', ')}` : ''}
              </small>
            </span>
          </li>
        ))}
        {suspected.map((gap) => (
          <li key={gap.id}>
            <span className="plain__two">
              ¿{gap.topic}? <small>({gap.subject})</small>
              <small>sospecha sin comprobar: di «comprueba mis lagunas»</small>
            </span>
          </li>
        ))}
      </ul>
      <h3>Cultura general</h3>
      {game.asked === 0 ? (
        <p className="empty">Sin rondas todavía. Di «juego de cultura general» y empezamos.</p>
      ) : (
        <p>
          {game.right} de {game.asked} acertadas
          {game.improve.length ? ` · punto de mejora: ${game.improve.join(', ')}` : ''}
        </p>
      )}
      <h3>Lecciones de 2 minutos</h3>
      <p>
        {lessons.done} de {lessons.total} hechas
        {lessons.next ? ` · siguiente: «${lessons.next.title}» (${lessons.next.route})` : ' · rutas terminadas'}
      </p>
      <ul className="plain">
        {lessons.routes.map(({ route, done, total }) => (
          <li key={route}>
            <span className="plain__two">
              {route}
              <small>
                {done} de {total}
              </small>
            </span>
          </li>
        ))}
      </ul>
      {practice && (
        <p>
          Práctica en marcha: {practice.title} ({practice.language}), {practice.turns} turnos.
        </p>
      )}
      {habits.length > 0 && (
        <>
          <h3>Fuerza del hábito</h3>
          <ul className="plain">
            {habits.map(({ book, strength, word, streakNote }) => (
              <li key={book}>
                <span className="plain__two">
                  {book}: {Math.round(strength * 100)} de 100, {word}
                  <small>{streakNote}</small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {correlations.length > 0 && (
        <>
          <h3>Qué se mueve con qué</h3>
          <ul className="plain">
            {correlations.slice(0, 4).map((reading) => (
              <li key={`${reading.a}-${reading.b}`}>{sayCorrelation(reading)}</li>
            ))}
          </ul>
        </>
      )}
      {visual && (
        <>
          <h3>Última explicación visual</h3>
          <Drawn visual={visual} />
        </>
      )}
    </section>
  );
}
