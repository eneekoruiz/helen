/** What he eats and his diets: whoever writes them, a tool or a button, goes through here. */
import type { Diet, Meal } from '../lib/contract.ts';
import type { Food } from '../lib/diet.ts';
import { newId } from './crypto.ts';
import { NO_DIET, NO_MEALS } from './docs.ts';
import { DAY } from './time.ts';
import { ToolError, type Docs } from './tool.ts';

/** More than two years of five a day. After that, the oldest ones make room. */
const MEALS = 4000;

export const readFood = (docs: Docs): Food => ({ meals: docs.read('meals', NO_MEALS).meals, diets: docs.read('diet', NO_DIET).diets });

export type New<T extends { id: string }> = Omit<T, 'id'> & { id?: string };

/** Changes the ones that were there and leaves the new ones at the end. */
function put<T extends { id: string }>(list: T[], items: T[]): T[] {
  const fresh = new Map(items.map((item) => [item.id, item]));
  return [...list.map((item) => fresh.get(item.id) ?? item), ...items.filter(({ id }) => !list.some((item) => item.id === id))];
}

/** In the order he noted them, so "the last one" is the last he said. */
export async function saveMeals(docs: Docs, meals: Array<New<Meal>>, now: Date): Promise<Meal[]> {
  const saved = meals.map((meal): Meal => {
    const at = new Date(meal.at);
    if (Number.isNaN(at.getTime()) || at.getTime() > now.getTime() + DAY) throw new ToolError('Esa fecha no puede ser: tiene que ser de hoy o de antes.');
    return { ...meal, id: meal.id ?? newId(), at: at.toISOString() };
  });
  await docs.update('meals', NO_MEALS, (doc) => {
    const all = put(doc.meals, saved);
    const oldest = all.length > MEALS ? all.map(({ at }) => at).sort()[all.length - MEALS]! : '';
    return { meals: all.filter(({ at }) => at >= oldest) };
  });
  return saved;
}
export async function deleteMeal(docs: Docs, id: string): Promise<void> {
  await docs.update('meals', NO_MEALS, ({ meals }) => ({ meals: meals.filter((meal) => meal.id !== id) }));
}

export async function saveDiet(docs: Docs, diet: New<Diet>): Promise<Diet> {
  if (diet.until && diet.until < diet.from) throw new ToolError('Esa dieta acabaría antes de empezar.');
  if (!diet.meals.length && !diet.kcal) throw new ToolError('Una dieta necesita comidas o, por lo menos, cuántas kcal son al día.');
  const saved: Diet = { ...diet, id: diet.id ?? newId() };
  await docs.update('diet', NO_DIET, ({ diets }) => {
    const all = put(diets, [saved]);
    if (all.length > 40) throw new ToolError('Ya hay 40 dietas guardadas. Borra alguna de las viejas.');
    return { diets: all };
  });
  return saved;
}
export async function deleteDiet(docs: Docs, id: string): Promise<void> {
  await docs.update('diet', NO_DIET, ({ diets }) => ({ diets: diets.filter((diet) => diet.id !== id) }));
}

/** The one in force, explicitly: only one carries the mark (9). The rest stay kept. */
export async function activateDiet(docs: Docs, id: string): Promise<Diet> {
  let found: Diet | undefined;
  await docs.update('diet', NO_DIET, ({ diets }) => ({
    diets: diets.map((diet) => {
      const { active: _active, ...rest } = diet;
      const next = diet.id === id ? { ...rest, active: true as const } : rest;
      if (diet.id === id) found = next;
      return next;
    }),
  }));
  if (!found) throw new ToolError('Esa dieta ya no está guardada.');
  return found;
}
