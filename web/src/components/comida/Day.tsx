'use client';

import { useNow } from '@/hooks/useNow';
import type { DietMeal, Meal, Moment } from '@/lib/contract';
import { withHomeMeasures } from '@/lib/alimentos';
import { about, eatenAt, lookOne, MOMENTS, timeOf, type Slot } from '@/lib/diet';

import { useData } from '../HelenProvider';
import Eaten, { Box, Facts } from './Eaten';
import { zone } from './MealForm';

/** One day by its moments: what his diet has and what he ate. In the diet, a tap is "me lo he comido". */
export default function Day({ day, only, heading: Heading = 'h3' }: { day: string; only?: Moment; heading?: 'h2' | 'h3' | 'h4' }) {
  const { state, act } = useData();
  const now = useNow();
  const timeZone = zone();
  if (!state) return null;
  const slots = lookOne(day, state, timeZone).slots.filter(({ moment }) => !only || moment === only);
  const ahead = day > eatenAt(now, timeZone).day;
  const eat = ({ id, text, kcal, protein }: DietMeal, moment: Moment) => {
    const meal: Meal = { id: crypto.randomUUID(), at: timeOf(moment, new Date(), timeZone, day).toISOString(), moment, text, kcal, protein, about: true, planned: id, state: 'segun_plan' };
    void act({ action: 'saveMeal', meal }, (before) => ({ ...before, meals: [...before.meals, meal] }));
  };
  /** What is left to choose. Once he has eaten one of them, the others have nothing to do there. */
  const left = ({ options, eaten }: Slot) => (options.some(({ id }) => eaten.some(({ planned }) => planned === id)) ? [] : options);
  const sum = ({ eaten, ate, plan, options }: Slot) => (eaten.length ? `${about(ate.kcal)}${plan?.kcal && Math.abs(ate.kcal - plan.kcal) >= 5 ? ` de ${about(plan.kcal)}` : ''} kcal` : options.length > 1 ? 'elige una' : '');
  return (
    <div className="plates">
      {slots.map((slot) => (
        <section key={slot.moment}>
          <div className="headed">
            <Heading>{MOMENTS[slot.moment].name}</Heading>
            <p>
              {slot.eaten.some(({ state }) => state === 'saltada')
                ? 'saltada'
                : slot.eaten.length && slot.eaten.every(({ planned, state }) => planned || state === 'segun_plan')
                  ? 'según el plan'
                  : slot.eaten.length
                    ? 'cambiada'
                    : sum(slot)}
            </p>
          </div>
          <Eaten meals={slot.eaten}>
            {left(slot).map((option) => (
              <li key={option.id} className="row" data-off={slot.eaten.length > 0 || undefined}>
                <button type="button" role="checkbox" aria-checked="false" aria-label={`Me lo he comido: ${option.text}`} className="plate" disabled={ahead} onClick={() => eat(option, slot.moment)}>
                  <span className="tick">{!ahead && <Box />}</span>
                  <span className="row__body">
                    <span className="row__title">{withHomeMeasures(option.text, state.cuerpo?.prefs)}</span>
                    <span className="row__meta"><Facts {...option} /></span>
                  </span>
                </button>
              </li>
            ))}
            {!slot.eaten.length && slot.options.length > 0 && !ahead && (
              <li className="row row--more">
                <button type="button" className="row__body" onClick={() => void act({ action: 'mealState', day, moment: slot.moment, state: 'saltada' })}>
                  Me la he saltado
                </button>
              </li>
            )}
          </Eaten>
        </section>
      ))}
    </div>
  );
}
