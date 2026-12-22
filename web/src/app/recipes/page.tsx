'use client';

import { useRouter } from 'next/navigation';

import { ShoppingBasket } from 'lucide-react';

import { RecipeCard } from '@/components/Cards';
import { useData, useTalk } from '@/components/HelenProvider';
import QuickAdd from '@/components/QuickAdd';
import TaskSheet from '@/components/TaskSheet';
import { useNow } from '@/hooks/useNow';
import type { RecipeSummary } from '@/lib/contract';
import { clock, daysFrom } from '@/lib/dates';

import data from '../../../data/recipes.json';

const RECIPES: RecipeSummary[] = data.map((recipe) => ({
  id: recipe.id,
  name: recipe.name,
  category: recipe.category,
  kcal: recipe.total_kcal,
  protein: recipe.total_protein,
  carbs: recipe.total_carbs,
  fats: recipe.total_fats,
  ingredients: recipe.ingredients,
  instructions: recipe.instructions,
  tags: recipe.tags,
}));

export default function FoodPage() {
  const { state } = useData();
  const { send } = useTalk();
  const router = useRouter();
  const now = useNow();
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  const eaten = state.meals.filter((meal) => daysFrom(meal.at, now) === 0);
  const ask = (text: string) => {
    router.push('/');
    void send({ text });
  };

  return (
    <div className="page">
      <h1>Comida</h1>
      <section>
        <h2>Hoy has comido</h2>
        {eaten.length > 0 && (
          <ul className="plain">
            {eaten.map((meal) => (
              <li key={meal.id}>
                <span>{meal.text}</span>
                <span className="plain__side">{clock(meal.at)}</span>
              </li>
            ))}
          </ul>
        )}
        <QuickAdd label="Apuntar una comida" placeholder="Dos huevos y una tostada" say={(text) => `He comido ${text}`} />
      </section>
      <section>
        <h2>Compra</h2>
        {state.shopping.length > 0 && <TaskSheet tasks={state.shopping} showList={false} />}
        <QuickAdd label="Añadir a la compra" placeholder="Leche, huevos y algo de fruta" say={(text) => `Añade a la compra: ${text}`} />
        {state.shopping.length > 0 && (
          <button type="button" className="button" onClick={() => ask('Llena el carro de Mercadona con la lista de la compra')}>
            <ShoppingBasket aria-hidden="true" /> Llenar el carro de Mercadona
          </button>
        )}
      </section>
      <section>
        <h2>Recetas</h2>
        {RECIPES.map((recipe) => (
          <RecipeCard key={recipe.id} recipe={recipe} open={false} />
        ))}
      </section>
    </div>
  );
}
