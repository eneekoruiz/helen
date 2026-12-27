'use client';

import type { HelenState } from '@/lib/contract';
import { capital } from '@/lib/diet';
import { sayCorrelation, type Visual } from '@/lib/profesor';

import Topic from '../Topic';

/** A visual explanation drawn from its data: a table, a diagram, a timeline or a comparison. No external images. */
function Drawn({ visual }: { visual: Visual }) {
  if (visual.kind === 'tabla')
    return (
      <div className="wide">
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

/** Leire: today's missions, what he is weak at, the game, the lessons, his habits and what goes with what. */
export default function Profesora({ state: { profesor } }: { state: HelenState }) {
  if (!profesor) return null;
  const { gaps, suspected, game, level, missions, lessons, habits, correlations, visual, practice } = profesor;
  const weak = gaps.length + suspected.length;
  return (
    <section>
      <h2>Leire, tu profesora</h2>
      <p className="empty">
        Vas por el nivel {level.level}. Te faltan {level.missing} puntos para el {level.level + 1}.
      </p>
      {missions.length > 0 && (
        <ul className="plain" aria-label="Misiones de hoy">
          {missions.map((mission) => (
            <li key={mission.id} data-undone={mission.doneAt ? true : undefined}>
              <span className="plain__two">
                {mission.title}
                <small>{mission.doneAt ? 'Hecha' : `${mission.progress} de ${mission.target}`}</small>
              </span>
              <span className="plain__side">+{mission.xp}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="topics">
        <Topic title="Lo que llevas flojo" text={weak ? [...gaps, ...suspected].map(({ topic }) => topic).join(', ') : 'Nada, de momento'}>
          {weak ? (
            <ul className="plain">
              {gaps.map((gap) => (
                <li key={gap.id}>
                  <span className="plain__two">
                    {gap.topic}
                    <small>
                      {gap.subject}, {gap.fails} {gap.fails === 1 ? 'fallo' : 'fallos'}
                      {gap.unsure ? ` y ${gap.unsure} con dudas` : ''}
                      {gap.related.length ? `. Tiene que ver con ${gap.related.join(', ')}` : ''}
                    </small>
                  </span>
                </li>
              ))}
              {suspected.map((gap) => (
                <li key={gap.id}>
                  <span className="plain__two">
                    {gap.topic}
                    <small>{gap.subject}. No estoy segura, dime «comprueba mis lagunas»</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Cuando falles o dudes en una ronda, el tema se queda aquí.</p>
          )}
        </Topic>
        <Topic title="Cultura general" text={game.asked ? `${game.right} de ${game.asked} acertadas` : 'Un juego de preguntas'}>
          <p className="empty">{game.improve.length ? `Repasa ${game.improve.join(', ')}.` : 'Dime «juego de cultura general» y empezamos.'}</p>
        </Topic>
        <Topic title="Lecciones de dos minutos" text={lessons.next ? `La siguiente, ${lessons.next.title}` : 'Las has hecho todas'}>
          <ul className="plain">
            {lessons.routes.map(({ route, done, total }) => (
              <li key={route}>
                <span className="plain__two">{route}</span>
                <span className="plain__side">
                  {done} de {total}
                </span>
              </li>
            ))}
          </ul>
        </Topic>
        {practice && (
          <Topic title="Práctica a medias" text={practice.title}>
            <p className="empty">
              En {practice.language}, {practice.turns} turnos. Dime «seguimos con la práctica».
            </p>
          </Topic>
        )}
        {habits.length > 0 && (
          <Topic title="Tus hábitos" text={habits.map(({ book, word }) => `${book}, ${word}`).join('; ')}>
            <ul className="plain">
              {habits.map(({ book, strength, word, streakNote }) => (
                <li key={book}>
                  <span className="plain__two">
                    {book}
                    <small>{capital(streakNote.startsWith('en pausa') ? streakNote : word)}</small>
                  </span>
                  <span className="plain__side">{Math.round(strength * 100)} de 100</span>
                </li>
              ))}
            </ul>
            <p className="empty">Un mal día apenas los mueve.</p>
          </Topic>
        )}
        {correlations.length > 0 && (
          <Topic title="Qué tiene que ver con qué" text={sayCorrelation(correlations[0]!)}>
            <ul className="plain">
              {correlations.slice(0, 4).map((reading) => (
                <li key={`${reading.a}-${reading.b}`}>{sayCorrelation(reading)}</li>
              ))}
            </ul>
          </Topic>
        )}
        {visual && (
          <Topic title="Lo último que te expliqué" text={visual.title}>
            <Drawn visual={visual} />
          </Topic>
        )}
      </div>
    </section>
  );
}
