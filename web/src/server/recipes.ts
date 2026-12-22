/** The recipes of the app, in the shape the browser shows. */
import recipes from '../../data/recipes.json' with { type: 'json' };
import type { RecipeSummary } from '../lib/contract.ts';

export const RECIPES: RecipeSummary[] = recipes.map((recipe) => ({
  id: recipe.id,
  name: recipe.name,
  category: recipe.category,
  kcal: recipe.total_kcal,
  protein: recipe.total_protein,
  carbs: recipe.total_carbs,
  fats: recipe.total_fats,
  ingredients: recipe.ingredients.map(({ name, amount, unit }) => ({ name, amount, unit })),
  instructions: recipe.instructions,
  tags: recipe.tags,
}));
