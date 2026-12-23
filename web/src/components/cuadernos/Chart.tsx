'use client';

import { useState, type CSSProperties } from 'react';

import type { LogBook, LogField } from '@/lib/contract';
import { dayMonth, monthShort } from '@/lib/dates';
import { adds, amount, isNumber, mainField, measure, periodName, periods, rhythm, times, told, type Dated, type Per } from '@/lib/logs';

const SHOWN: Record<Per, number> = { day: 10, week: 8, month: 6 };
const TITLE: Record<Per, string> = { day: 'Día a día', week: 'Semana a semana', month: 'Mes a mes' };

/** One bar, or one point of the line. Everything in parts of a hundred. */
interface Mark {
  key: string;
  left: number;
  width: number;
  /** Of the point inside its band. */
  at: number;
  height: number;
  name: string;
  said: string;
  tick?: string;
  month?: string;
}

/** A round number to read the height of the bars by. */
function ceiling(most: number, minutes: boolean): number {
  const unit = minutes && most > 60 ? 60 : 1;
  const power = 10 ** Math.floor(Math.log10(most / unit));
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8].find((step) => step * power * unit >= most && Number.isInteger(step * power)) ?? 10) * power * unit;
}

/** What is added up, or how many times: a bar for each day, week or month. */
function bars(book: LogBook, field: LogField | undefined, entries: Dated[], today: string) {
  const goal = book.goal && mainField(book) === field ? book.goal : undefined;
  const per = goal?.per ?? rhythm({ ...book, goal: undefined }, entries);
  const all = periods(entries, per, today, SHOWN[per]).map((period) => ({ ...period, value: field ? (measure(field, period.entries)?.sum ?? 0) : period.entries.length }));
  const top = ceiling(Math.max(...all.map(({ value }) => value), goal?.amount ?? 0, 1), field?.type === 'minutos');
  const say = (value: number) => (field ? amount(field, value) : String(value));
  const width = 100 / all.length;
  const marks = all.map(({ value, ...period }, i): Mark => {
    const day = `${period.from}T12:00`;
    const said = !period.entries.length ? 'nada' : field ? `${told(field, value, book.fields)} en ${times(period.entries.length)}` : times(value);
    const fresh = i === 0 || all[i - 1]!.from.slice(0, 7) !== period.from.slice(0, 7);
    return { key: period.from, left: i * width, width, at: 50, height: (value / top) * 100, name: periodName(per, period, today), said, tick: per === 'month' ? monthShort(day) : String(Number(period.from.slice(8))), ...(per !== 'month' && fresh ? { month: monthShort(day) } : {}) };
  });
  return { title: TITLE[per], marks, high: say(top), low: '', goal: goal && { height: (goal.amount / top) * 100, name: `${goal.way === 'al_menos' ? 'Meta' : 'Tope'}, ${say(goal.amount)}` } };
}

/** What goes up and down: a line through the last times. */
function line(book: LogBook, field: LogField, entries: Dated[]) {
  const seen = entries.flatMap(({ id, at, values }) => (typeof values[field.key] === 'number' ? [{ id, at, value: values[field.key] as number }] : [])).slice(-20);
  const [from, to] = [Date.parse(seen[0]!.at), Date.parse(seen.at(-1)!.at)];
  const values = seen.map(({ value }) => value);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  // The ends keep away from the edge, so the first and the last can be touched too.
  const xs = seen.map(({ at }, i) => 4 + 92 * (to > from ? (Date.parse(at) - from) / (to - from) : seen.length > 1 ? i / (seen.length - 1) : 0.5));
  const marks = seen.map(({ id, at, value }, i): Mark => {
    const [left, right] = [i ? (xs[i - 1]! + xs[i]!) / 2 : 0, i < xs.length - 1 ? (xs[i]! + xs[i + 1]!) / 2 : 100];
    return { key: id, left, width: right - left, at: right > left ? ((xs[i]! - left) / (right - left)) * 100 : 50, height: max > min ? 8 + 84 * ((value - min) / (max - min)) : 50, name: `El ${dayMonth(at)}`, said: amount(field, value), ...(i === 0 || i === seen.length - 1 ? { tick: dayMonth(at) } : {}) };
  });
  return { title: 'Cómo ha ido', marks, high: max > min ? amount(field, max) : '', low: max > min ? amount(field, min) : '', goal: undefined, path: marks.map(({ height }, i) => `${xs[i]},${100 - height}`).join(' ') };
}

/** One colour, one measure at a time. The one he touches says what it is; at first, the last one. */
export default function Chart({ book, entries, today }: { book: LogBook; entries: Dated[]; today: string }) {
  const numbers = book.fields.filter((field) => isNumber(field) && measure(field, entries));
  const main = mainField(book);
  const [key, setKey] = useState((main ?? (book.goal ? undefined : numbers[0]))?.key ?? '');
  const [touched, setTouched] = useState<string | null>(null);
  const field = numbers.find((item) => item.key === key);
  const level = field && !adds(field);
  const { title, marks, high, low, goal, path } = { path: '', ...(level ? line(book, field, entries) : bars(book, field, entries, today)) };
  const chosen = marks.find((mark) => mark.key === touched) ?? marks.at(-1)!;
  const place = ({ left, width, at, height }: Mark) => ({ '--left': `${left}%`, '--width': `${width}%`, '--at': `${at}%`, '--height': height / 100 }) as CSSProperties;
  return (
    <section>
      <div className="headed">
        <h2>{title}</h2>
        {numbers.length > 0 && (numbers.length > 1 || !book.goal || !main) && (
          <label className="plot__what">
            <span className="sr">Qué ver en la gráfica</span>
            <select value={field?.key ?? ''} onChange={(event) => setKey(event.target.value)}>
              {numbers.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
              <option value="">Veces</option>
            </select>
          </label>
        )}
      </div>
      <p className="plot__said">
        <strong>{chosen.said}</strong>
        {chosen.name}
      </p>
      <div className="plot" data-line={level || undefined}>
        {high && <span className="plot__edge">{high}</span>}
        {low && (
          <span className="plot__edge plot__edge--low" data-right={marks[0]!.height < marks.at(-1)!.height || undefined}>
            {low}
          </span>
        )}
        {path && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={path} />
          </svg>
        )}
        {marks.map((mark) => (
          <button key={mark.key} type="button" className="plot__mark" style={place(mark)} aria-label={`${mark.name}: ${mark.said}`} aria-pressed={mark === chosen} onPointerEnter={() => setTouched(mark.key)} onFocus={() => setTouched(mark.key)} onClick={() => setTouched(mark.key)}>
            <span className="plot__value" data-none={mark.height === 0 || undefined} />
            {mark.tick && (
              <span className="plot__tick" aria-hidden="true">
                {mark.tick}
                {mark.month && <small>{mark.month}</small>}
              </span>
            )}
          </button>
        ))}
        {goal && (
          <span className="plot__goal" style={{ bottom: `${goal.height}%` }}>
            <span>{goal.name}</span>
          </span>
        )}
      </div>
    </section>
  );
}
