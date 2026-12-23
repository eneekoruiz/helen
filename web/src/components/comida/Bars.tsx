'use client';

import { useState, type KeyboardEvent, type PointerEvent } from 'react';

import { useNow } from '@/hooks/useNow';
import { dayMonth } from '@/lib/dates';
import { about, away, capital, eatenAt, lookAt, MOMENTS, WEEK, weekday, type DayLook } from '@/lib/diet';
import { listed } from '@/lib/money';

import Over from '../finanzas/Over';
import { useData } from '../HelenProvider';
import Day from './Day';
import { zone } from './MealForm';

export const longDay = (day: string): string => `${capital(WEEK[weekday(day) - 1]!)} ${dayMonth(`${day}T12:00`)}`;

function read({ ate, noted, fair, missing }: DayLook, ahead: boolean): string {
  if (!noted) return ahead ? 'Todavía no ha llegado' : 'Nada apuntado';
  const lost = missing.length ? `, sin ${listed(missing.map((moment) => MOMENTS[moment].the))}` : '';
  return `${about(ate.kcal)} kcal${lost}${fair ? `, ${away(fair.ate.kcal - fair.plan.kcal, '')}` : ''}`;
}

/**
 * What he ate each day against what was planned. The whole drawing is one control: a finger lands on the nearest day,
 * the arrows move from one to the next, and the figures are always written below.
 */
export default function Bars({ from, to }: { from: string; to: string }) {
  const { state } = useData();
  const now = useNow();
  const [picked, setPicked] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!state) return null;
  const { day: today } = eatenAt(now, zone());
  const days = lookAt(from, to, state, zone());
  if (!days.some(({ noted }) => noted)) return null;

  const at = picked ?? days.findLastIndex(({ noted }) => noted);
  const one = days[at]!;
  const month = days.length > 7;
  const most = Math.max(...days.map(({ ate, plan }) => Math.max(ate.kcal, plan?.kcal ?? 0)));
  const step = most > 1500 ? 1000 : 500;
  const top = Math.ceil((most * 1.04) / 500) * 500;
  const goal = days.findLast(({ plan }) => plan)?.plan?.kcal;
  // Its own number is at the end of the line: another one touching it would only be in the way.
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).filter((value) => goal === undefined || Math.abs(value - goal) > top * 0.09);
  const line = days.map(({ plan }, i) => (plan ? `${days[i - 1]?.plan ? 'V' : `M${i} `}${100 - (plan.kcal / top) * 100}H${i + 1}` : '')).join('');

  const pick = ({ clientX, currentTarget }: PointerEvent<HTMLDivElement>) => {
    const { left, width } = currentTarget.getBoundingClientRect();
    setPicked(Math.min(days.length - 1, Math.max(0, Math.floor(((clientX - left) / width) * days.length))));
  };
  const onKey = (event: KeyboardEvent) => {
    const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: days.length - 1 }[event.key];
    if (next === undefined && event.key !== 'Enter') return;
    // Without this, the same Enter would press the button to close that gets the focus.
    event.preventDefault();
    if (next !== undefined) setPicked(Math.min(days.length - 1, Math.max(0, next)));
    else if (one.noted) setOpen(one.day);
  };

  return (
    <figure className="bars" data-month={month || undefined}>
      <figcaption className="bars__key">
        <span data-key="ate">Comido</span>
        {goal !== undefined && <span data-key="plan">Previsto</span>}
        {days.some(({ noted, whole }) => noted && !whole) && <span data-key="part">Falta algo</span>}
      </figcaption>
      <div className="bars__area">
        <ol className="bars__scale" aria-hidden="true">
          {ticks.map((value) => (
            <li key={value} style={{ bottom: `${(value / top) * 100}%` }}>
              <span>{about(value)}</span>
            </li>
          ))}
          {goal !== undefined && (
            <li data-goal style={{ bottom: `${(goal / top) * 100}%` }}>
              <span>{about(goal)}</span>
            </li>
          )}
        </ol>
        <div
          className="bars__plot"
          role="slider"
          tabIndex={0}
          aria-label="Día"
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={at + 1}
          aria-valuetext={`${longDay(one.day)}: ${read(one, one.day > today)}`}
          onPointerDown={pick}
          onPointerMove={(event) => event.pointerType === 'mouse' && pick(event)}
          onKeyDown={onKey}
        >
          {days.map(({ day, ate, whole }, i) => (
            <span key={day} className="bars__day" data-on={i === at || undefined}>
              <span className="bars__bar" data-part={!whole || undefined} style={{ height: `${(ate.kcal / top) * 100}%` }} />
            </span>
          ))}
          <svg className="bars__plan" viewBox={`0 0 ${days.length} 100`} preserveAspectRatio="none" aria-hidden="true">
            <path d={line} vectorEffect="non-scaling-stroke" />
            <path d={line} vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </div>
      <div className="bars__names" aria-hidden="true">
        {days.map(({ day }, i) => (
          <span key={day} data-on={i === at || undefined}>
            {!month ? WEEK[weekday(day) - 1]!.charAt(0).toUpperCase().replace('M', i === 2 ? 'X' : 'M') : i === 0 || (i + 1) % 5 === 0 ? i + 1 : ''}
          </span>
        ))}
      </div>
      <div className="bars__read">
        <p>
          <strong>{longDay(one.day)}</strong>
          <span>{read(one, one.day > today)}</span>
        </p>
        {one.noted && (
          <button type="button" className="chip" onClick={() => setOpen(one.day)}>
            Ver el día
          </button>
        )}
      </div>
      {open && (
        <Over title={longDay(open)} onClose={() => setOpen(null)}>
          <div className="over__body">
            <Day day={open} />
          </div>
        </Over>
      )}
    </figure>
  );
}
