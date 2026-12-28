'use client';

import { useState } from 'react';

import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { dayMonth, monthName } from '@/lib/dates';
import { about, capital, eatenAt, lookAt, MOMENTS, sumUp, tell, WEEK, type Drift } from '@/lib/diet';
import { listed } from '@/lib/money';
import { addDays, addMonths, mondayOf } from '@/server/time';

import { useData } from '../HelenProvider';
import Bars, { longDay } from './Bars';
import { zone } from './MealForm';

const PERIODS = ['Semana', 'Mes'] as const;
const signed = (kcal: number) => (Math.abs(kcal) < 5 ? '0' : `${kcal > 0 ? '+' : '−'}${about(Math.abs(kcal))}`);

export default function Progress() {
  const { state } = useData();
  const now = useNow();
  const [kind, setKind] = useState<(typeof PERIODS)[number]>('Semana');
  /** Weeks or months before this one. */
  const [back, setBack] = useState(0);
  const { day: today } = eatenAt(now, zone());
  const week = kind === 'Semana';
  const from = week ? addDays(mondayOf(today), -7 * back) : addMonths(`${today.slice(0, 7)}-01`, -back);
  const to = addDays(week ? addDays(from, 7) : addMonths(from, 1), -1);
  const [year, month] = from.split('-').map(Number) as [number, number];
  const label = week
    ? (['Esta semana', 'La semana pasada'][back] ?? `La semana del ${dayMonth(`${from}T12:00`)}`)
    : back === 0
      ? 'Este mes'
      : `En ${monthName(month - 1).toLowerCase()}${year === now.getFullYear() ? '' : ` de ${year}`}`;
  const days = lookAt(from, to, state!, zone());
  const { noted, plan, ate, over, under, close, moments, weekdays, foods } = sumUp(days);

  const drunk = (state!.cuerpo?.water ?? []).filter(({ day, ml }) => ml > 0 && day >= from && day <= to);
  const goal = state!.cuerpo?.prefs.waterMl ?? 2000;
  const full = drunk.filter(({ ml }) => ml >= goal).length;

  const notable = ({ kcal, times }: Drift<unknown>, least: number) => Math.abs(kcal / times) >= least;
  // A day of the week says something from the second time on.
  const places = [
    ...moments.filter((drift) => notable(drift, 50)).map((drift) => ({ ...drift, name: MOMENTS[drift.what].often })),
    ...(week ? [] : weekdays.filter((drift) => drift.times > 1 && notable(drift, 100)).map((drift) => ({ ...drift, name: `los ${WEEK[drift.what - 1]}${drift.what > 5 ? 's' : ''}` }))),
  ]
    .map(({ name, kcal, times }) => ({ name: capital(name), each: kcal / times, times }))
    .sort((a, b) => Math.abs(b.each) - Math.abs(a.each));
  const sides = [
    { title: 'Dónde comes de más', list: places.filter(({ each }) => each > 0).slice(0, 4) },
    { title: 'Dónde comes de menos', list: places.filter(({ each }) => each < 0).slice(0, 4) },
  ];
  const count = [over && `${over} por encima`, under && `${under} por debajo`, close && `${close} en lo previsto`].filter((text): text is string => Boolean(text));

  return (
    <>
      <section>
        <div className="when">
          <div className="choice" role="group" aria-label="Periodo">
            {PERIODS.map((name) => (
              <label key={name}>
                <input
                  type="radio"
                  name="period"
                  checked={name === kind}
                  onChange={() => {
                    setKind(name);
                    setBack(0);
                  }}
                />
                {name}
              </label>
            ))}
          </div>
          <button type="button" className="icon" aria-label={week ? 'Semana anterior' : 'Mes anterior'} onClick={() => setBack(back + 1)}>
            <ChevronLeft aria-hidden="true" />
          </button>
          <button type="button" className="icon" aria-label={week ? 'Semana siguiente' : 'Mes siguiente'} disabled={back === 0} onClick={() => setBack(back - 1)}>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
        <p className="tally tally--text" aria-live="polite">
          {tell(days.filter(({ day }) => day <= today), label, now, zone())}
        </p>
        <Bars key={from + to} from={from} to={to} />
        {count.length > 0 && (
          <p className="empty">
            {over + under + close === 1 ? 'Un día comparado: ' : 'Días: '}
            {listed(count)}
            {plan && ate.protein > 0 && plan.protein > 0 ? `. De proteína, ${Math.round(ate.protein)} de ${Math.round(plan.protein)} g al día` : ''}.
          </p>
        )}
      </section>
      {drunk.length > 0 && (
        <section>
          <h2>Agua</h2>
          <p className="empty">
            {(drunk.reduce((sum, { ml }) => sum + ml, 0) / drunk.length / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} litros de media
            {drunk.length < days.length ? ` en ${drunk.length === 1 ? 'el día que has apuntado' : `los ${drunk.length} días apuntados`}` : ''}.{' '}
            {full === 0 ? 'Ninguno' : full === 1 ? 'Uno' : full} de {drunk.length} con tus {(goal / 1000).toLocaleString('es-ES')} litros.
          </p>
          <div className="drops" aria-hidden="true">
            {days.map(({ day }) => {
              const ml = drunk.find((one) => one.day === day)?.ml ?? 0;
              return <span key={day} data-full={ml >= goal || undefined} style={{ height: `${Math.min(100, (ml / goal) * 100)}%` }} />;
            })}
          </div>
        </section>
      )}
      {sides.map(({ title, list }) =>
        list.length ? (
          <section key={title}>
            <h2>{title}</h2>
            <ul className="plain">
              {list.map(({ name, each, times }) => (
                <li key={name}>
                  <span>{name}</span>
                  <span className="plain__side">
                    unas {about(Math.abs(each))} {each > 0 ? 'más' : 'menos'}
                    {times > 1 ? ' cada vez' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {foods.length > 0 && (
        <section>
          <h2>Lo que más suma</h2>
          <ul className="plain">
            {foods.slice(0, 5).map(({ what, times, kcal }) => (
              <li key={what}>
                <span className="plain__two">
                  {what}
                  {times > 1 && <small>{times} veces</small>}
                </span>
                <span>{signed(kcal)} kcal</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {noted > 0 && (
        <details className="fold">
          <summary>
            <h2>Día a día, en números</h2>
            <ChevronDown aria-hidden="true" />
          </summary>
          <table className="months numbers">
            <thead>
              <tr>
                <th scope="col">Día</th>
                <th scope="col">Comido</th>
                <th scope="col">Previsto</th>
                <th scope="col">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {days
                .filter((day) => day.noted)
                .map(({ day, ate: eaten, fair }) => (
                  <tr key={day}>
                    <th scope="row">{longDay(day).replace(/ de \p{L}+$/u, '')}</th>
                    <td>{about(eaten.kcal)}</td>
                    <td>{fair ? about(fair.plan.kcal) : ''}</td>
                    <td>{fair ? signed(fair.ate.kcal - fair.plan.kcal) : ''}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {days.some(({ whole, fair }) => fair && !whole) && <p className="empty">En los días a medias, lo previsto es solo de lo que has apuntado.</p>}
        </details>
      )}
    </>
  );
}
