'use client';

import { useEffect, useState } from 'react';

import { useRouter } from 'next/navigation';

import { advanceGuided, sayMinutes, sleepDebt, swapGuided } from '@/lib/cuerpo';
import type { GuidedSession, Lift } from '@/lib/contract';
import { dayMonth } from '@/lib/dates';

import { useData, useTalk } from '../HelenProvider';
import Topic, { Topics } from '../Topic';
import Attach from './Attach';

const figure = ({ kilos, reps }: Lift['days'][number]): string => (kilos ? `${kilos.toLocaleString('es-ES', { maximumFractionDigits: 1 })} kg${reps ? ` × ${reps}` : ''}` : `${reps} repeticiones`);

/** Its best of each day, at its distance in time. The figures are in the words around it and inside. */
function Climb({ days }: Lift) {
  const heavy = days.some(({ kilos }) => kilos > 0);
  const points = days.map(({ day, kilos, reps = 0 }) => ({ x: Date.parse(day), y: heavy ? kilos : reps }));
  const [from, to] = [points[0]!.x, points.at(-1)!.x];
  const [low, high] = [Math.min(...points.map(({ y }) => y)), Math.max(...points.map(({ y }) => y))];
  const spots = points.map(({ x, y }) => [5 + (62 * (x - from)) / (to - from), high === low ? 14 : 23 - (18 * (y - low)) / (high - low)] as const);
  const [x, y] = spots.at(-1)!;
  return (
    <svg className="climb" viewBox="0 0 72 28" aria-hidden="true">
      <polyline points={spots.map((spot) => spot.join(',')).join(' ')} />
      <circle cx={x} cy={y} r="4" />
    </svg>
  );
}

/**
 * The guided workout, exercise by exercise with rests. It runs from the state already on the phone,
 * so it works in the gym without connection: each set is queued and sent when the connection returns.
 */
export default function Entreno() {
  const { state, act } = useData();
  const { send } = useTalk();
  const router = useRouter();
  const [session, setSession] = useState<GuidedSession | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const guided = state?.cuerpo?.guided;
  const health = state?.cuerpo?.health ?? [];
  const photos = state?.cuerpo?.photos ?? [];
  const lifts = state?.cuerpo?.lifts ?? [];
  const debt = sleepDebt(health, state?.details?.sleepHours ?? 8);
  const last = health.at(-1);

  useEffect(() => {
    if (guided && (!session || guided.updatedAt > session.updatedAt)) setSession(guided);
  }, [guided, session]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const keep = (next: GuidedSession) => {
    setSession(next);
    void act({ action: 'guided', session: next }, (before) => ({ ...before, cuerpo: before.cuerpo ? { ...before.cuerpo, guided: next } : before.cuerpo }));
  };
  const ask = (text: string) => {
    router.push('/');
    void send({ text });
  };

  const current = session && !session.done ? session.exercises[session.at.exercise] : undefined;
  const set = current?.sets[session!.at.set];
  const resting = session?.restUntil ? Math.max(0, Math.ceil((Date.parse(session.restUntil) - now) / 1000)) : 0;

  return (
    <>
      <section>
        <h2>Entreno guiado</h2>
        {!session && (
          <>
            <p className="empty">Te guío ejercicio a ejercicio, con los descansos contados. Funciona sin conexión: lo que marques en el gimnasio se envía solo cuando vuelva.</p>
            <button type="button" className="button button--main" onClick={() => ask('Guíame el entreno de hoy, ejercicio a ejercicio')}>
              Empezar el entreno de hoy
            </button>
          </>
        )}
        {session?.done && (
          <>
            <p className="tally">Entreno terminado: {session.name}</p>
            <button type="button" className="button" onClick={() => ask('Apunta el entreno guiado que acabo de terminar y dime si toca subir peso')}>
              Apuntarlo y ver si subo peso
            </button>
          </>
        )}
        {session && current && (
          <>
            <p className="tally">
              {current.name} · serie {session.at.set + 1} de {current.sets.length}
              {set?.kilos ? ` · ${set.kilos} kg` : ''}
              {set?.reps ? ` · ${set.reps} repeticiones` : ''}
            </p>
            {resting > 0 ? (
              <p aria-live="polite">Descanso: {resting} s. Siguiente serie cuando acabe.</p>
            ) : (
              <p>
                Ejercicio {session.at.exercise + 1} de {session.exercises.length}. Descanso entre series: {current.restSeconds} s.
              </p>
            )}
            <div className="chips">
              <button type="button" className="button button--main" onClick={() => keep(advanceGuided(session, { kilos: set?.kilos, reps: set?.reps }))}>
                Serie hecha
              </button>
              {current.alternative && (
                <button type="button" className="button" onClick={() => keep(swapGuided(session))}>
                  Máquina ocupada: {current.alternative}
                </button>
              )}
              <button type="button" className="button" onClick={() => ask(`Duda de técnica en ${current.name}`)}>
                Duda de técnica
              </button>
            </div>
            <ul className="sheet sheet--plain">
              {session.exercises.map((exercise, i) => (
                <li key={`${exercise.name}-${i}`} className="row" data-off={i < session.at.exercise || undefined}>
                  <span className="row__body">
                    <span className="row__title">{exercise.name}</span>
                    <span className="row__meta">
                      <span>
                        {exercise.sets.filter(({ done }) => done).length}/{exercise.sets.length} series
                      </span>
                      {exercise.alternative && <span>si está ocupada: {exercise.alternative}</span>}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {lifts.length > 0 && (
        <Topics title="Cómo subes">
          {lifts.map((lift) => (
            <Topic key={lift.name} title={lift.name} text={`${figure(lift.days.at(-1)!)}. Empezaste con ${figure(lift.days[0]!)}`} mark={<Climb {...lift} />}>
              <ul className="plain">
                {lift.days.toReversed().map((one) => (
                  <li key={one.day}>
                    <span>{dayMonth(`${one.day}T12:00`)}</span>
                    <span>{figure(one)}</span>
                  </li>
                ))}
              </ul>
            </Topic>
          ))}
        </Topics>
      )}
      <section>
        <h2>Sueño y reloj</h2>
        {debt ? (
          <p>
            Duermes {sayMinutes(debt.averageMinutes)} de media en {debt.nights} noches contadas. Deuda: {sayMinutes(debt.debtMinutes)} contra las {sayMinutes(debt.targetMinutes)} que quieres.
          </p>
        ) : (
          <p className="empty">Sin horas de sueño del reloj o del móvil no puedo contar la deuda. Se configuran en Ajustes.</p>
        )}
        {last && (
          <p className="empty">
            Último día contado ({last.day}):{' '}
            {[last.steps === undefined ? '' : `${last.steps.toLocaleString('es-ES')} pasos`, last.sleepMinutes === undefined ? '' : `dormido ${sayMinutes(last.sleepMinutes)}`, last.restingHeartRate === undefined ? '' : `reposo ${last.restingHeartRate}`, last.weightKg === undefined ? '' : `${last.weightKg} kg`]
              .filter(Boolean)
              .join(' · ')}
            .
          </p>
        )}
        <div className="chips">
          <button type="button" className="button" onClick={() => ask('Enséñame el mapa de músculos: qué está recuperado y qué estoy olvidando')}>
            Mapa de músculos
          </button>
          <button type="button" className="button" onClick={() => ask('¿Toca subir peso en algún ejercicio?')}>
            ¿Subo peso?
          </button>
        </div>
      </section>
      <section>
        <h2>Fotos de progreso</h2>
        <p className="empty">Privadas: van a tu Drive, a la carpeta Progreso, y no se comparten con nadie. {photos.length ? `Tienes ${photos.length} guardada${photos.length === 1 ? '' : 's'}.` : 'Todavía no hay ninguna.'}</p>
        <div className="chips">
          <Attach label="Guardar una foto de progreso" say="Guarda esta foto de progreso, en privado" />
          {photos.length > 1 && (
            <button type="button" className="button" onClick={() => ask('Compárame las fotos de progreso')}>
              Compararlas
            </button>
          )}
        </div>
        {photos.length > 0 && (
          <ul className="sheet sheet--plain">
            {photos.map((photo) => (
              <li key={photo.id} className="row">
                <span className="row__body">
                  <span className="row__title">{photo.at.slice(0, 10)}</span>
                  <span className="row__meta">
                    {photo.pose && <span>{photo.pose}</span>}
                    {photo.weightKg && <span>{photo.weightKg} kg</span>}
                  </span>
                </span>
                {photo.file && (
                  <a className="button" href={photo.file.url} target="_blank" rel="noreferrer">
                    Ver
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
