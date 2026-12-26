'use client';

import { useRouter } from 'next/navigation';

import { useNow } from '@/hooks/useNow';
import { usualDishes } from '@/lib/cuerpo';
import { about, eatenAt, lookOne } from '@/lib/diet';

import { useData, useTalk } from '../HelenProvider';
import QuickAdd from '../QuickAdd';
import Attach from './Attach';
import Day from './Day';
import { zone } from './MealForm';

export default function Today({ onPlan }: { onPlan(): void }) {
  const { state, act } = useData();
  const { send } = useTalk();
  const router = useRouter();
  const now = useNow();
  const { day } = eatenAt(now, zone());
  const { ate, plan, slots, noted } = lookOne(day, state!, zone());
  const full = Math.max(ate.kcal, plan?.kcal ?? 0);
  const cuerpo = state!.cuerpo;
  const water = cuerpo?.water.find((one) => one.day === day)?.ml ?? 0;
  const waterGoal = cuerpo?.prefs.waterMl ?? 2000;
  const proposals = (cuerpo?.proposals ?? []).filter(({ status }) => status === 'pendiente');
  const usual = usualDishes(cuerpo?.usual ?? []);
  const weight = cuerpo?.health.filter(({ weightKg }) => weightKg).at(-1);
  const setWater = (ml: number) =>
    void act({ action: 'water', day, ml }, (before) => ({
      ...before,
      cuerpo: before.cuerpo ? { ...before.cuerpo, water: [...before.cuerpo.water.filter((one) => one.day !== day), { day, ml }] } : before.cuerpo,
    }));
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
        <Attach label="Con una foto del plato" say="Esto me lo he comido: desglósalo, pregúntame por el aceite y las salsas si no se ven, y no lo apuntes hasta que te diga que sí" />
        <Attach label="Foto de una etiqueta" say="Lee esta etiqueta y dime cuánto suma lo que me como; no lo apuntes hasta que te diga que sí" />
        <Attach label="Foto de la carta" say="Esta es la carta: dime qué me entra mejor hoy, mirando mis alérgenos" />
        {usual.length > 0 && (
          <div className="chips">
            {usual.map((dish) => (
              <button
                key={dish.id}
                type="button"
                className="button"
                onClick={() => {
                  router.push('/');
                  void send({ text: `He comido mi habitual: ${dish.name}` });
                }}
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
            {water} de {waterGoal} ml
          </p>
        </div>
        <div className="chips">
          <button type="button" className="button" onClick={() => setWater(Math.min(10_000, water + 250))}>
            Un vaso (250 ml)
          </button>
          <button type="button" className="button" onClick={() => setWater(Math.max(0, water - 250))}>
            Quitar un vaso
          </button>
        </div>
        {(cuerpo?.measures?.length || weight) && (
          <p className="empty">
            {cuerpo?.measures?.length
              ? cuerpo.measures.map(({ name, value, unit, day: on }) => `${name} ${String(value).replace('.', ',')} ${unit} (${on})`).join(' · ')
              : `Último peso contado: ${weight!.weightKg} kg (${weight!.day})`}
            .
          </p>
        )}
      </section>
      {proposals.length > 0 && (
        <section>
          <h2>Propuestas esperando tu sí</h2>
          <p className="empty">Tu plan manda hasta que aceptes. Nada de esto está aplicado.</p>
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
