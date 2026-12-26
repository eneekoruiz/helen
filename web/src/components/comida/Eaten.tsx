'use client';

import { useState, type ReactNode } from 'react';

import { toast } from 'sonner';

import type { Meal } from '@/lib/contract';
import { clock } from '@/lib/dates';
import { thousands } from '@/lib/diet';

import { useData } from '../HelenProvider';
import MealForm from './MealForm';

export const Box = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12.5l4.6 4.8L19.5 6.5" pathLength="1" />
  </svg>
);
export const Facts = ({ kcal, protein }: { kcal?: number; protein?: number }) => (
  <>
    {kcal !== undefined && <span>{thousands(kcal)} kcal</span>}
    {protein ? <span>{protein} g de proteína</span> : null}
  </>
);

/** What he has eaten, ticked. Taking the tick away takes it out; a tap on the words opens it to change it. */
export default function Eaten({ meals, children }: { meals: Meal[]; children?: ReactNode }) {
  const { state, act } = useData();
  const [open, setOpen] = useState<Meal | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const remove = async (meal: Meal) => {
    const done = await act({ action: 'deleteMeal', id: meal.id }, (before) => ({ ...before, meals: before.meals.filter(({ id }) => id !== meal.id) }));
    if (!done) return;
    setGone((ids) => [...ids, meal.id]);
    // What his diet has goes back to its place, still to be ticked. The rest would be lost.
    if (!meal.planned) toast(`Quitado: ${meal.text}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveMeal', meal }).then(() => setGone((ids) => ids.filter((id) => id !== meal.id))) } });
  };
  return (
    <>
      <ul className="sheet">
        {meals
          .filter(({ id }) => !gone.includes(id))
          // In the conversation they come from when they were noted: today's figures are the good ones.
          .map((meal) => state?.meals.find(({ id }) => id === meal.id) ?? meal)
          .map((meal) => (
            <li key={meal.id} className="row">
              <button type="button" role="checkbox" aria-checked="true" className="tick" aria-label={`Comido: ${meal.text}`} onClick={() => void remove(meal)}>
                <Box />
              </button>
              <button type="button" className="row__body" onClick={() => setOpen(meal)}>
                <span className="row__title">{meal.text}</span>
                <span className="row__meta">
                  <span>{clock(meal.at)}</span>
                  <Facts {...meal} />
                  {meal.about && meal.kcal !== undefined && <span>estimación</span>}
                  {meal.state === 'saltada' && <span>saltada</span>}
                  {meal.state === 'cambiada' && <span>cambiada</span>}
                  {meal.allergens?.length ? <span>ojo: {meal.allergens.join(', ')}</span> : null}
                </span>
              </button>
            </li>
          ))}
        {children}
      </ul>
      {open && <MealForm meal={open} onClose={() => setOpen(null)} />}
    </>
  );
}
