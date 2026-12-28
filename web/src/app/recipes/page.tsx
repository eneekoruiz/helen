'use client';

import { useEffect, useState } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ChevronLeft, ShoppingBasket } from 'lucide-react';
import { toast } from 'sonner';

import { RecipeCard } from '@/components/Cards';
import { zone } from '@/components/comida/MealForm';
import Plan from '@/components/comida/Plan';
import Progress from '@/components/comida/Progress';
import Attach from '@/components/comida/Attach';
import Entreno from '@/components/comida/Entreno';
import Today from '@/components/comida/Today';
import { useData, useTalk } from '@/components/HelenProvider';
import QuickAdd from '@/components/QuickAdd';
import TaskSheet from '@/components/TaskSheet';
import { save } from '@/lib/client/ledger';
import type { RecipeSummary } from '@/lib/contract';
import { eatenAt } from '@/lib/diet';
import { dietSheets } from '@/lib/dietBook';
import { toXlsx } from '@/lib/xlsx';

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

const TABS = ['Hoy', 'Cómo voy', 'Mi dieta', 'Entreno', 'Compra', 'Recetas'] as const;

export default function FoodPage() {
  const { state, act } = useData();
  const { send } = useTalk();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Hoy');
  // A notice opens the one it is about: «/recipes#entreno».
  useEffect(() => {
    const asked = TABS.find((name) => `#${name.toLowerCase().replaceAll(' ', '-')}` === decodeURIComponent(window.location.hash));
    if (asked) setTab(asked);
  }, []);
  const ready = state !== null;
  // It gives back a promise in the newest browsers, and React would take it for a way to undo it.
  useEffect(() => void document.getElementById(`tab-${tab}`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }), [tab, ready]);
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  const drop = async ({ id, name }: RecipeSummary) => {
    const reply = await act({ action: 'deleteRecipe', id });
    if (reply) toast(`Quitada: ${name}`, reply.undo ? { action: { label: 'Deshacer', onClick: () => void act({ action: 'undo', id: reply.undo! }) } } : undefined);
  };
  const download = async () => {
    const now = new Date();
    await save(await toXlsx(dietSheets(state, now, zone())), `Dieta y comidas ${eatenAt(now, zone()).day}.xlsx`);
  };

  return (
    <div className="page">
      <Link className="control__back" href="/control">
        <ChevronLeft aria-hidden="true" /> <span className="sr">Volver a </span>Control
      </Link>
      <h1>Comida</h1>
      <div className="tabs tabs--snug" role="tablist" aria-label="Apartados de Comida">
        {TABS.map((name) => (
          <button key={name} type="button" role="tab" id={`tab-${name}`} aria-selected={name === tab} aria-controls="panel" onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      <div id="panel" className="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Hoy' && <Today onPlan={() => setTab('Mi dieta')} />}
        {tab === 'Cómo voy' && <Progress />}
        {tab === 'Mi dieta' && <Plan onDownload={() => void download()} />}
        {tab === 'Entreno' && <Entreno />}
        {tab === 'Compra' && (
          <section>
            {state.shopping.length > 0 ? <TaskSheet tasks={state.shopping} showList={false} max={20} /> : <p className="empty">No te falta nada por comprar.</p>}
            <QuickAdd label="Añadir a la compra" placeholder="Leche, huevos y algo de fruta" say={(text) => `Añade a la compra: ${text}`} />
            {state.shopping.length > 0 && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  router.push('/');
                  void send({ text: 'Llena el carro de Mercadona con la lista de la compra' });
                }}
              >
                <ShoppingBasket aria-hidden="true" /> Llenar el carro de Mercadona
              </button>
            )}
          </section>
        )}
        {tab === 'Recetas' && (
          <section>
            <QuickAdd label="Guardar una receta" placeholder="Pega el enlace o cuéntame qué lleva" say={(text) => `Guarda esta receta en mi recetario: ${text}`} />
            <Attach label="Con una foto de la receta" say="Guarda esta receta en mi recetario" />
            {(state.cuerpo?.recipes ?? []).length > 0 && <h2>Guardadas por ti</h2>}
            {(state.cuerpo?.recipes ?? []).map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} open={false} onDelete={() => void drop(recipe)} />
            ))}
            <h2>Del recetario</h2>
            {RECIPES.map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} open={false} />
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
