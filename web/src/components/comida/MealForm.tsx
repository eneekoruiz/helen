'use client';

import { useState, type FormEvent } from 'react';

import { toast } from 'sonner';

import type { Meal, Moment } from '@/lib/contract';
import { MOMENTS, momentOf, ORDER } from '@/lib/diet';

import Over from '../finanzas/Over';
import { useData } from '../HelenProvider';

export const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** What a field for a number holds: nothing is not zero. */
export const numberIn = (form: FormData, name: string): number | undefined => {
  const text = String(form.get(name) ?? '').trim();
  return text ? Math.round(Number(text)) : undefined;
};
/** Local value for <input type="datetime-local">. */
const localValue = (date: Date): string => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function MomentField({ value }: { value: Moment }) {
  return (
    <label className="field">
      Momento
      <select name="moment" defaultValue={value}>
        {ORDER.map((moment) => (
          <option key={moment} value={moment}>
            {MOMENTS[moment].name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Numbers({ kcal, protein }: { kcal?: number; protein?: number }) {
  return (
    <div className="counts">
      <label className="field">
        Kcal
        <input name="kcal" type="number" inputMode="numeric" min={0} max={10_000} defaultValue={kcal} />
      </label>
      <label className="field">
        Proteína (g)
        <input name="protein" type="number" inputMode="numeric" min={0} max={1000} defaultValue={protein} />
      </label>
    </div>
  );
}

/** Something he ate, to change it or take it away. */
export default function MealForm({ meal, onClose }: { meal: Meal; onClose(): void }) {
  const { act } = useData();
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const at = new Date(meal.at);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [text, when, kcal] = [String(form.get('text')).trim(), String(form.get('at')), numberIn(form, 'kcal')];
    if (!text) return setProblem('Pon qué era.');
    const { about, planned, ...rest } = meal;
    const next: Meal = {
      ...rest,
      text,
      moment: form.get('moment') as Moment,
      at: when === localValue(at) ? meal.at : new Date(when).toISOString(),
      kcal,
      protein: numberIn(form, 'protein'),
      // A figure he writes himself is not a guess any more, and another dish is not the one of the diet.
      ...(about && kcal === meal.kcal ? { about } : {}),
      ...(planned && text === meal.text ? { planned } : {}),
    };
    setSaving(true);
    const done = await act({ action: 'saveMeal', meal: next }, (state) => ({ ...state, meals: state.meals.map((item) => (item.id === next.id ? next : item)) }), setProblem);
    setSaving(false);
    if (!done) return;
    onClose();
    toast('Cambiado');
  };
  const remove = async () => {
    if (!(await act({ action: 'deleteMeal', id: meal.id }, (state) => ({ ...state, meals: state.meals.filter(({ id }) => id !== meal.id) }), setProblem))) return;
    onClose();
    toast(`Quitado: ${meal.text}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveMeal', meal }) } });
  };

  return (
    <Over title="Cambiar" onClose={onClose}>
      <form className="over__form" onSubmit={(event) => void save(event)}>
        <div className="over__body">
          <label className="field">
            Qué has comido
            <textarea name="text" rows={2} maxLength={300} defaultValue={meal.text} required />
          </label>
          <Numbers kcal={meal.kcal} protein={meal.protein} />
          {meal.about && <p className="empty">Son aproximadas. Si las cambias, valen las tuyas.</p>}
          <MomentField value={momentOf(meal, zone())} />
          <label className="field">
            Día y hora
            <input name="at" type="datetime-local" max={localValue(new Date())} defaultValue={localValue(at)} required />
          </label>
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <div className="over__foot">
          <button type="submit" className="button button--main" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" className="button button--danger" onClick={() => void remove()}>
            Borrar
          </button>
        </div>
      </form>
    </Over>
  );
}
