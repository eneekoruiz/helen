'use client';

import { useNow } from '@/hooks/useNow';
import { about, eatenAt, lookOne } from '@/lib/diet';

import { useData } from '../HelenProvider';
import QuickAdd from '../QuickAdd';
import Attach from './Attach';
import Day from './Day';
import { zone } from './MealForm';

export default function Today({ onPlan }: { onPlan(): void }) {
  const { state } = useData();
  const now = useNow();
  const { day } = eatenAt(now, zone());
  const { ate, plan, slots, noted } = lookOne(day, state!, zone());
  const full = Math.max(ate.kcal, plan?.kcal ?? 0);
  return (
    <>
      <section>
        <p className="tally">{plan ? (noted ? `Llevas ${about(ate.kcal)} de ${about(plan.kcal)} kcal` : `Hoy tocan ${about(plan.kcal)} kcal`) : noted ? `Hoy llevas unas ${about(ate.kcal)} kcal` : 'Dime qué comes y llevo yo la cuenta'}</p>
        {plan && (
          <div className="fill">
            <div className="fill__track" role="meter" aria-label="Kcal de hoy" aria-valuemin={0} aria-valuemax={Math.round(full)} aria-valuenow={Math.round(ate.kcal)} aria-valuetext={`${about(ate.kcal)} de ${about(plan.kcal)}`}>
              <span className="fill__bar" style={{ width: `${(ate.kcal / full) * 100}%` }} />
              {ate.kcal > plan.kcal && <span className="fill__mark" style={{ left: `${(plan.kcal / full) * 100}%` }} />}
            </div>
            {plan.protein > 0 && (
              <small>
                {Math.round(ate.protein)} de {Math.round(plan.protein)} g de proteína
              </small>
            )}
          </div>
        )}
        <QuickAdd label="Apuntar otra cosa que has comido" placeholder="Dos huevos y una tostada" say={(text) => `He comido ${text}`} />
        <Attach label="Con una foto del plato" say="Apunta esto, que me lo he comido" />
      </section>
      {slots.length > 0 && <Day day={day} heading="h2" />}
      {state!.diets.length === 0 && (
        <p className="empty">
          Si sigues una dieta, mándamela en una foto: te digo qué toca cada día y cuánto te sales de ella.{' '}
          <button type="button" className="link" onClick={onPlan}>
            Poner mi dieta
          </button>
        </p>
      )}
    </>
  );
}
