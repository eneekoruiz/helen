'use client';

import { useState, type FormEvent } from 'react';

import { Download, ExternalLink, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { useNow } from '@/hooks/useNow';
import type { Diet, DietMeal, Moment } from '@/lib/contract';
import { dayMonth, dayName } from '@/lib/dates';
import { about, dietOn, eatenAt, MOMENTS, ORDER, WEEK, weekday } from '@/lib/diet';

import Over from '../finanzas/Over';
import { useRouter } from 'next/navigation';

import { useData, useTalk } from '../HelenProvider';
import QuickAdd from '../QuickAdd';
import Attach from './Attach';
import { MomentField, numberIn, Numbers, zone } from './MealForm';

const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const EVERY = [1, 2, 3, 4, 5, 6, 7];
const NEW = 'Esta es mi dieta nueva, guárdala';
const day = (value: string) => `${value}T12:00`;

/** One dish of the diet, or a new one. */
function DishForm({ diet, dish, onClose }: { diet: Diet; dish: Omit<DietMeal, 'id'> & { id?: string }; onClose(): void }) {
  const { act } = useData();
  const [days, setDays] = useState(dish.days.length ? dish.days : EVERY);
  const [problem, setProblem] = useState('');
  const before = dish.days.length ? dish.days : EVERY;

  const store = async (meals: DietMeal[], done: string) => {
    if (!(await act({ action: 'saveDiet', diet: { ...diet, meals } }, (state) => ({ ...state, diets: state.diets.map((item) => (item.id === diet.id ? { ...diet, meals } : item)) }), setProblem))) return;
    onClose();
    toast(done, { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveDiet', diet }) } });
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = String(form.get('text')).trim();
    if (!text) return setProblem('Pon qué se come.');
    if (!days.length) return setProblem('Elige algún día.');
    // Another dish only for some of its days: the others keep the one they had.
    const kept = dish.id && text !== dish.text ? before.filter((item) => !days.includes(item)) : [];
    const next: DietMeal = { id: kept.length || !dish.id ? crypto.randomUUID() : dish.id, days: days.length === 7 ? [] : days, moment: form.get('moment') as Moment, text, kcal: numberIn(form, 'kcal'), protein: numberIn(form, 'protein') };
    void store(dish.id ? diet.meals.flatMap((meal) => (meal.id !== dish.id ? [meal] : kept.length ? [{ ...meal, days: kept }, next] : [next])) : [...diet.meals, next], 'Guardado en tu dieta');
  };

  return (
    <Over title={dish.id ? 'Cambiar' : 'Añadir a la dieta'} onClose={onClose}>
      <form className="over__form" onSubmit={save}>
        <div className="over__body">
          <label className="field">
            Qué se come
            <textarea name="text" rows={2} maxLength={300} defaultValue={dish.text} placeholder="Lentejas (80 g) con verduras" required />
          </label>
          <MomentField value={dish.moment} />
          <fieldset className="days">
            <legend>Qué días</legend>
            {LETTERS.map((letter, i) => (
              <button key={letter} type="button" aria-pressed={days.includes(i + 1)} aria-label={WEEK[i]} onClick={() => setDays(days.includes(i + 1) ? days.filter((item) => item !== i + 1) : [...days, i + 1].sort())}>
                {letter}
              </button>
            ))}
          </fieldset>
          {dish.id && before.length > 1 && <p className="empty">Si solo cambia un día, deja marcado ese: en los demás sigue lo de antes.</p>}
          <Numbers kcal={dish.kcal} protein={dish.protein} />
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <div className="over__foot">
          <button type="submit" className="button button--main">
            Guardar
          </button>
          {dish.id && (
            <button type="button" className="button button--danger" onClick={() => void store(diet.meals.filter(({ id }) => id !== dish.id), `Quitado: ${dish.text}`)}>
              Quitar
            </button>
          )}
        </div>
      </form>
    </Over>
  );
}

/** Everything of a diet that is not its dishes. */
function DietForm({ diet, onClose }: { diet: Diet; onClose(): void }) {
  const { act } = useData();
  const [problem, setProblem] = useState('');
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim() || undefined;
    const { until: _, notes: __, ...rest } = diet;
    const next: Diet = { ...rest, name: text('name') ?? diet.name, from: text('from') ?? diet.from, until: text('until'), kcal: numberIn(form, 'kcal') || undefined, protein: numberIn(form, 'protein') || undefined, notes: text('notes') };
    if (!(await act({ action: 'saveDiet', diet: next }, undefined, setProblem))) return;
    onClose();
    toast('Guardado');
  };
  const remove = async () => {
    if (!(await act({ action: 'deleteDiet', id: diet.id }, undefined, setProblem))) return;
    onClose();
    toast(`Borrada: ${diet.name}`, { action: { label: 'Deshacer', onClick: () => void act({ action: 'saveDiet', diet }) } });
  };
  return (
    <Over title="Tu dieta" onClose={onClose}>
      <form className="over__form" onSubmit={(event) => void save(event)}>
        <div className="over__body">
          <label className="field">
            Nombre
            <input name="name" maxLength={80} defaultValue={diet.name} required />
          </label>
          <div className="counts">
            <label className="field">
              Desde
              <input name="from" type="date" defaultValue={diet.from} required />
            </label>
            <label className="field">
              Hasta
              <input name="until" type="date" defaultValue={diet.until} />
            </label>
          </div>
          <Numbers kcal={diet.kcal} protein={diet.protein} />
          <p className="empty">Al día. Sin ellas, cuenta lo que suman sus comidas.</p>
          <label className="field">
            Notas
            <textarea name="notes" rows={2} maxLength={1000} defaultValue={diet.notes} />
          </label>
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </div>
        <div className="over__foot">
          <button type="submit" className="button button--main">
            Guardar
          </button>
          <button type="button" className="button button--danger" onClick={() => void remove()}>
            Borrar la dieta
          </button>
        </div>
      </form>
    </Over>
  );
}

export default function Plan({ onDownload }: { onDownload(): void }) {
  const { state, act } = useData();
  const { send } = useTalk();
  const router = useRouter();
  const ask = (text: string) => {
    router.push('/');
    void send({ text });
  };
  const now = useNow();
  const { day: today } = eatenAt(now, zone());
  const diets = [...state!.diets].sort((a, b) => b.from.localeCompare(a.from));
  const [chosen, setChosen] = useState<string | null>(null);
  const [on, setOn] = useState(weekday(today));
  const [dish, setDish] = useState<(Omit<DietMeal, 'id'> & { id?: string }) | null>(null);
  const [whole, setWhole] = useState(false);
  const diet = diets.find(({ id }) => id === chosen) ?? dietOn(diets, today) ?? diets.at(-1);

  if (!diet)
    return (
      <section>
        <p className="tally">Mándame tu dieta y me la aprendo</p>
        <p>Vale una foto de la hoja, el PDF que te hayan pasado o contármela, aquí o en la conversación normal con Helen. Con ella te digo qué toca cada día, y cuánto comes de más o de menos.</p>
        <Attach label="Mandar una foto o un PDF" say={NEW} pdf main />
        <QuickAdd label="Contar la dieta" placeholder="De desayuno, avena con plátano; de comida…" say={(text) => `Esta es mi dieta, guárdala: ${text}`} />
        <h2>¿No tienes ninguna?</h2>
        <p className="empty">Te calculo por dónde empezar con lo que mides, lo que pesas, tu edad y lo que te mueves. Si luego te lleva un nutricionista, manda lo suyo.</p>
        <button type="button" className="button" onClick={() => ask('Calcúlame cuántas kcal debería comer al día para empezar')}>
          Calcular por dónde empezar
        </button>
      </section>
    );

  const says = [diet.kcal && `${about(diet.kcal)} kcal`, diet.protein && `${diet.protein} g de proteína`].filter(Boolean).join(' y ');
  const when = diet.from > today ? `Empieza ${dayName(day(diet.from), now)}` : `Desde el ${dayMonth(day(diet.from))}`;
  const plates = ORDER.map((moment) => ({ moment, options: diet.meals.filter((meal) => meal.moment === moment && (!meal.days.length || meal.days.includes(on))) })).filter(({ options }) => options.length);
  return (
    <>
      <section>
        <div className="headed">
          <h2>{diet.name}</h2>
          <button type="button" className="link" onClick={() => setWhole(true)}>
            Cambiar
          </button>
        </div>
        <p>
          {when}
          {diet.until ? ` hasta el ${dayMonth(day(diet.until))}` : ''}
          {says ? `. ${says} al día` : ''}.
          {diet.author ? ` Te la dio ${diet.author}${diet.savedAt ? ` (guardada el ${dayMonth(day(diet.savedAt.slice(0, 10)))})` : ''}.` : ''}
          {diet.active ? ' Es la que está en marcha.' : ''}
        </p>
        {diet.illegible?.length ? <p className="error">No se leía bien: {diet.illegible.join('; ')}. Dime cuánto es y lo corrijo.</p> : null}
        <div className="chips">
          {!diet.active && (
            <button type="button" className="button button--main" onClick={() => void act({ action: 'activateDiet', id: diet.id })}>
              Poner esta en marcha
            </button>
          )}
          {diet.file && (
            <>
              <a className="button" href={diet.file.url} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" /> Ver el original
              </a>
              <a className="button" href={diet.file.url} target="_blank" rel="noreferrer">
                Abrir en Drive
              </a>
            </>
          )}
          <button type="button" className="button" onClick={() => ask('Pon el menú de esta semana en mi calendario')}>
            Menú semanal en el calendario
          </button>
          <button type="button" className="button" onClick={() => ask('¿Toca ajustar las kcal según cómo evoluciona mi peso?')}>
            Revisar las kcal
          </button>
        </div>
        {diet.notes && <p className="empty">{diet.notes}</p>}
        {diets.length > 1 && (
          <label className="field">
            Ver otra
            <select value={diet.id} onChange={(event) => setChosen(event.target.value)}>
              {diets.map(({ id, name, from }) => (
                <option key={id} value={id}>
                  {name}, desde el {dayMonth(day(from))}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      <section>
        <fieldset className="days">
          <legend className="sr">Día de la semana</legend>
          {LETTERS.map((letter, i) => (
            <button key={letter} type="button" aria-pressed={on === i + 1} aria-label={WEEK[i]} onClick={() => setOn(i + 1)}>
              {letter}
            </button>
          ))}
        </fieldset>
        {!plates.length && <p className="empty">Para ese día no hay nada puesto.</p>}
        <div className="plates">
          {plates.map(({ moment, options }) => (
            <section key={moment}>
              <div className="headed">
                <h3>{MOMENTS[moment].name}</h3>
                <p>{options.length > 1 ? 'a elegir' : ''}</p>
              </div>
              <ul className="sheet sheet--plain">
                {options.map((option) => (
                  <li key={option.id} className="row">
                    <button type="button" className="row__body" aria-label={`Cambiar ${option.text}`} onClick={() => setDish(option)}>
                      <span className="row__title">{option.text}</span>
                      <span className="row__meta">
                        {option.kcal !== undefined && <span>{option.kcal} kcal</span>}
                        {option.protein ? <span>{option.protein} g de proteína</span> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <button type="button" className="button" onClick={() => setDish({ days: [on], moment: 'comida', text: '' })}>
          <Plus aria-hidden="true" /> Añadir una comida
        </button>
      </section>
      <section>
        <h2>Alérgenos vigilados</h2>
        {(state!.cuerpo?.allergens ?? []).length ? (
          <ul className="sheet sheet--plain">
            {(state!.cuerpo?.allergens ?? []).map((allergen) => (
              <li key={allergen.id} className="row">
                <span className="row__body">
                  <span className="row__title">{allergen.name}</span>
                  <span className="row__meta">
                    <span>{allergen.by ? `te lo dijo ${allergen.by} · ` : ''}desde el {dayMonth(day(allergen.at.slice(0, 10)))}</span>
                  </span>
                </span>
                <button type="button" className="link" onClick={() => void act({ action: 'allergen', do: 'quitar', id: allergen.id })}>
                  Dejar de vigilar
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Ninguno. Si me dices uno, lo miro en tu dieta, tus recetas, lo que comes y las cartas.</p>
        )}
        <QuickAdd label="Vigilar un alérgeno" placeholder="Gluten, leche, frutos secos…" say={(text) => `Vigila este alérgeno: ${text}`} />
      </section>
      <section>
        <h2>¿Te han dado otra?</h2>
        <p className="empty">Mándamela y pasa a ser la de ahora. Esta se queda guardada, para comparar cada mes con la suya.</p>
        <div className="chips">
          <Attach label="Mandar una foto o un PDF" say={NEW} pdf />
          {diet.file && (
            <a className="button" href={diet.file.url} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden="true" /> Ver el original
            </a>
          )}
          <button type="button" className="button" onClick={onDownload}>
            <Download aria-hidden="true" /> Descargar en Excel
          </button>
        </div>
      </section>
      {dish && <DishForm diet={diet} dish={dish} onClose={() => setDish(null)} />}
      {whole && <DietForm diet={diet} onClose={() => setWhole(false)} />}
    </>
  );
}
