'use client';

import { BookOpen, Minus, Plus, ScanBarcode, Utensils } from 'lucide-react';

import { useAsk } from '@/hooks/useAsk';
import { useNow } from '@/hooks/useNow';
import { usualDishes } from '@/lib/cuerpo';
import { dayName } from '@/lib/dates';
import { about, eatenAt, lookOne } from '@/lib/diet';

import { useData } from '../HelenProvider';
import QuickAdd from '../QuickAdd';
import Tally from '../Tally';
import Attach from './Attach';
import Day from './Day';
import { zone } from './MealForm';

/** What he drinks from. */
const GLASSES = [
  { ml: 250, name: 'Un vaso' },
  { ml: 500, name: 'Una botella' },
  { ml: 1000, name: 'Un litro' },
];

export default function Today({ onPlan }: { onPlan(): void }) {
  const { state, act } = useData();
  const ask = useAsk();
  const now = useNow();
  const { day } = eatenAt(now, zone());
  const { ate, plan, slots, noted, blank } = lookOne(day, state!, zone());
  const full = Math.max(ate.kcal, plan?.kcal ?? 0);
  const cuerpo = state!.cuerpo;
  const water = cuerpo?.water.find((one) => one.day === day)?.ml ?? 0;
  const waterGoal = cuerpo?.prefs.waterMl ?? 2000;
  const proposals = (cuerpo?.proposals ?? []).filter(({ status }) => status === 'pendiente');
  const usual = usualDishes(cuerpo?.usual ?? []);
  const weight = cuerpo?.health.filter(({ weightKg }) => weightKg).at(-1);
  const measures = cuerpo?.measures?.length ? cuerpo.measures : weight ? [{ name: 'Peso', value: weight.weightKg!, unit: 'kg', day: weight.day }] : [];
  const setWater = (ml: number) =>
    void act({ action: 'water', day, ml }, (before) => ({
      ...before,
      cuerpo: before.cuerpo ? { ...before.cuerpo, water: [...before.cuerpo.water.filter((one) => one.day !== day), { day, ml }] } : before.cuerpo,
    }));
  return (
    <>
      <section>
        <Tally text={plan ? (noted ? `Llevas ${about(ate.kcal)} de ${about(plan.kcal)} kcal` : `Hoy tocan ${about(plan.kcal)} kcal`) : noted ? `Hoy llevas unas ${about(ate.kcal)} kcal` : 'Dime qué comes y llevo yo la cuenta'} />
        {plan && (
          <div className="fill">
            <div className="fill__track" role="meter" aria-label="Kcal de hoy" aria-valuemin={0} aria-valuemax={Math.round(full)} aria-valuenow={Math.round(ate.kcal)} aria-valuetext={`${about(ate.kcal)} de ${about(plan.kcal)}`}>
              <span className="fill__bar" style={{ width: `${(ate.kcal / full) * 100}%` }} />
              {ate.kcal > plan.kcal && <span className="fill__mark" style={{ left: `${(plan.kcal / full) * 100}%` }} />}
            </div>
            {plan.protein > 0 && (
              <small>
                {Math.round(ate.protein)} de {Math.round(plan.protein)} g de proteína
                {blank > 0 && `, sin contar ${blank === 1 ? 'algo que no la tiene apuntada' : `${blank} cosas que no la tienen apuntada`}`}
              </small>
            )}
          </div>
        )}
        <QuickAdd label="Apuntar otra cosa que has comido" placeholder="Dos huevos y una tostada" say={(text) => `He comido ${text}`} />
        <div className="tiles">
          <Attach label="Con una foto del plato" tile={{ name: 'Foto del plato', Icon: Utensils }} say="Esto me lo he comido: desglósalo, pregúntame por el aceite y las salsas si no se ven, y no lo apuntes hasta que te diga que sí" />
          <Attach label="Foto de una etiqueta" tile={{ name: 'Una etiqueta', Icon: ScanBarcode }} say="Lee esta etiqueta y dime cuánto suma lo que me como; no lo apuntes hasta que te diga que sí" />
          <Attach label="Foto de la carta" tile={{ name: 'La carta', Icon: BookOpen }} say="Esta es la carta: dime qué me entra mejor hoy, mirando mis alérgenos" />
        </div>
        {usual.length > 0 && (
          <div className="chips">
            {usual.map((dish) => (
              <button
                key={dish.id}
                type="button"
                className="chip"
                onClick={() => ask(`He comido mi habitual: ${dish.name}`)}
              >
                {dish.name}
              </button>
            ))}
          </div>
        )}
      </section>
      <section>
        <div className="headed">
          <h2>Agua</h2>
          <p>
            {(water / 1000).toLocaleString('es-ES')} de {(waterGoal / 1000).toLocaleString('es-ES')} litros
          </p>
        </div>
        <div className="fill__track" aria-hidden="true">
          <span className="fill__bar" style={{ width: `${Math.min(100, (water / waterGoal) * 100)}%` }} />
        </div>
        <div className="chips">
          {GLASSES.map(({ ml, name }) => (
            <button key={ml} type="button" className="chip" onClick={() => setWater(Math.min(10_000, water + ml))}>
              <Plus aria-hidden="true" /> {name}
            </button>
          ))}
          <button type="button" className="chip" aria-label="Quitar un vaso" disabled={water === 0} onClick={() => setWater(Math.max(0, water - GLASSES[0]!.ml))}>
            <Minus aria-hidden="true" />
          </button>
        </div>
      </section>
      {measures.length > 0 && (
        <section>
          <h2>Tus medidas</h2>
          <ul className="plain">
            {measures.map(({ name, value, unit, day: on }) => (
              <li key={name}>
                <span className="plain__two">
                  {name}
                  <small>{dayName(`${on}T12:00:00`, now)}</small>
                </span>
                <button type="button" className="link" aria-label={`Cómo va: ${name}`} onClick={() => ask(`¿Cómo va mi ${name.toLowerCase()} desde hace un año?`)}>
                  {value.toLocaleString('es-ES')} {unit}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {proposals.length > 0 && (
        <section>
          <h2>Cambios que te proponen</h2>
          <p className="empty">Tu plan sigue igual hasta que digas que sí.</p>
          <ul className="sheet">
            {proposals.map((proposal) => (
              <li key={proposal.id} className="row">
                <span className="row__body">
                  <span className="row__title">
                    {proposal.who}: {proposal.text}
                  </span>
                  {proposal.detail && <span className="row__meta"><span>{proposal.detail}</span></span>}
                </span>
                <button type="button" className="button button--main" onClick={() => void act({ action: 'bodyProposal', id: proposal.id, do: 'aceptar' })}>
                  Sí
                </button>
                <button type="button" className="button" onClick={() => void act({ action: 'bodyProposal', id: proposal.id, do: 'descartar' })}>
                  No
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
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
