/** Groceries and recipes. What he eats is in `dieta.ts`. */
import type { RecipeSummary, TaskItem } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { allergenWarning, watchedIn } from '../../lib/alimentos.ts';
import { recipeFromHtml } from '../../lib/cuerpo.ts';
import { deleteRecipe, readCuerpo, saveRecipe } from '../cuerpo.ts';
import { newId } from '../crypto.ts';
import { NO_MEALS } from '../docs.ts';
import { linksOf } from '../extras/link.ts';
import { mentions } from '../extras/shared.ts';
import { readPage } from '../extras/page.ts';
import { RECIPES } from '../recipes.ts';
import { likeness, tokens } from '../tasks.ts';
import { DAY } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { askToRemove, card } from './tareas.ts';

interface Kept {
  hacer: 'guardar' | 'quitar';
  nombre: string;
  ingredientes?: Array<{ nombre: string; cantidad?: number; unidad?: string }>;
  pasos?: string;
  momento?: string;
  raciones?: number;
  kcal?: number;
  proteina_g?: number;
  hidratos_g?: number;
  grasas_g?: number;
}

/** Into his recipe book, saying which of the allergens he watches it has. */
async function keepRecipe(ctx: ToolContext, recipe: RecipeSummary): Promise<ToolOutcome> {
  const hits = watchedIn(`${recipe.name} ${recipe.ingredients.map(({ name }) => name).join(' ')}`, readCuerpo(ctx.docs).allergens ?? []);
  const saved = await saveRecipe(ctx, { ...recipe, ...(hits.length ? { allergens: hits.map(({ name }) => name) } : {}) });
  const warning = allergenWarning(hits);
  const count = saved.ingredients.length;
  const done = `Guardada en tu recetario: ${saved.name.toLowerCase()}${saved.kcal ? `, unas ${saved.kcal} kcal` : ''}, con ${count === 1 ? 'un ingrediente' : `${count} ingredientes`}.${warning ? ` ${warning}` : ''}`;
  return { result: { guardada: saved.name, ingredientes: saved.ingredients.map((item) => `${item.name} (${item.amount || ''} ${item.unit})`.trim()), ...(warning ? { ojo_alergenos: warning } : {}) }, cards: [{ kind: 'recipe', recipe: saved }], done };
}

const WORDS = (description: string) => ({ type: 'array', maxItems: 40, items: { type: 'string' }, description });
/** "Huevos" and "huevo" are the same thing on the list; "leche" and "leche de avena" are not. */
const same = (name: string): string => tokens(name).map((word) => word.replace(/(?<=\w{3})(?:es|s|e)$/, '')).sort().join(' ');
const title = (name: string): string => name.trim().charAt(0).toUpperCase() + name.trim().slice(1);

export const comidaTools: HelenTool[] = [
  {
    name: 'compra',
    description: 'Su lista de la compra. poner: lo que falta. comprado: lo que ya tiene («todo» si es todo). quitar: lo que ya no quiere. Sin nada, la enseña.',
    status: 'Con la lista de la compra',
    parameters: { type: 'object', properties: { poner: WORDS('Cada producto por separado, con la cantidad si la dice: «2 kg de patatas»'), comprado: WORDS('Productos'), quitar: WORDS('Productos') } },
    async run({ poner = [], comprado = [], quitar = [] }: Record<'poner' | 'comprado' | 'quitar', string[] | undefined>, context) {
      const { tasks } = own(context);
      const list = () => tasks.all().filter((task) => tasks.kind(task.listId) === 'shopping');
      const cards: ToolOutcome['cards'] = [];
      const result: Record<string, unknown> = {};
      let ask: ToolOutcome['ask'];

      if (poner.length) {
        const there = new Map<string, TaskItem>();
        for (const item of list()) if (!there.has(same(item.title)) || !item.done) there.set(same(item.title), item);
        const wanted = [...new Map(poner.filter((name) => name.trim()).map((name) => [same(name), title(name)])).entries()];
        const again = wanted.flatMap(([key]) => (there.get(key)?.done ? [there.get(key)!.id] : []));
        const fresh = wanted.filter(([key]) => !there.has(key)).map(([, name]) => name);
        const listId = fresh.length ? await tasks.shoppingList() : '';
        const added = [...(again.length ? await tasks.setDone(again, false) : []), ...(fresh.length ? await tasks.add(fresh.map((name) => ({ title: name, list: listId }))) : [])];
        const already = wanted.filter(([key]) => there.get(key)?.done === false).map(([, name]) => name);
        if (added.length) cards.push(card('created', added, 'en la compra'));
        Object.assign(result, { puesto: added.map((item) => item.title), ...(already.length ? { ya_estaba: already } : {}) });
      }
      if (comprado.length) {
        const all = comprado.some((name) => /^tod[oa]s?$/i.test(name.trim()));
        const waiting = list().filter((item) => !item.done);
        // He may have bought something that was never on the list: there is nothing to tick, and nothing wrong.
        const there = comprado.filter((name) => tasks.search(name, waiting).length);
        const bought = all ? waiting : there.length ? tasks.find(there, { done: false, kind: 'shopping' }) : [];
        if (!all && there.length < comprado.length) result.no_estaba = comprado.filter((name) => !there.includes(name)).map((name) => name.trim());
        // A list that long is not one trip to the shop.
        if (all && bought.length > 15) throw new ToolError(`Tiene ${bought.length} cosas en la lista. Pregúntale cuáles ha comprado.`);
        if (bought.length) {
          cards.push(card('completed', await tasks.setDone(bought.map(({ id }) => id), true), 'comprado'));
          result.comprado = bought.map((item) => item.title);
        } else if (all) result.comprado = [];
      }
      if (quitar.length) {
        const out = tasks.find(quitar, { kind: 'shopping' });
        // What he buys every week comes back next week; the rest goes away.
        const weekly = out.filter((item) => item.repeats && !item.done);
        const once = out.filter((item) => !item.repeats);
        if (weekly.length) cards.push(card('completed', await tasks.setDone(weekly.map(({ id }) => id), true), 'por esta vez'));
        if (once.length > 1) {
          const question = askToRemove(once);
          ask = { ...question.ask, question: `¿Quito ${once.length} cosas de la compra?`, confirm: 'Sí, quítalas' };
          result.falta_su_si = question.result.falta_su_si;
        } else if (once.length) cards.push(card('deleted', await tasks.remove([once[0]!.id]), 'de la compra'));
        result.quitado = [...weekly, ...(once.length === 1 ? once : [])].map((item) => item.title);
      }
      const left = tasks.newest(list().filter((item) => !item.done));
      if (!poner.length && !comprado.length && !quitar.length && left.length) cards.push(card('found', left, 'La compra'));
      const names = new Intl.ListFormat('es');
      const said = [
        ...(result.puesto ? [`En la compra: ${names.format(result.puesto as string[])}.`] : []),
        ...((result.comprado as string[] | undefined)?.length ? [`Tachado: ${names.format(result.comprado as string[])}.`] : result.comprado ? ['No quedaba nada por comprar.'] : []),
        ...(result.no_estaba ? [`No estaba en la lista, así que no hay nada que tachar: ${names.format(result.no_estaba as string[])}.`] : []),
        ...(result.quitado ? [`Quitado: ${names.format(result.quitado as string[])}.`] : []),
      ];
      const simple = !ask && !result.ya_estaba && said.length > 0;
      return { result: { ...result, en_la_lista: left.slice(0, 40).map((item) => item.title), ...(left.length > 40 ? { y_otras: left.length - 40 } : {}) }, cards, ...(ask ? { ask } : {}), ...(simple ? { done: said.join(' ') } : {}) };
    },
  },
  {
    name: 'recetas',
    description: 'Su recetario, también las guardadas: busca recetas. guardar_enlace: guarda la del enlace que te ha pasado.',
    status: 'Buscando en el recetario',
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['buscar', 'guardar_enlace'] },
        buscar: { type: 'string' },
        momento: { type: 'string', enum: ['desayuno', 'almuerzo', 'cena', 'snack'] },
        enlace: { type: 'string', maxLength: 1000 },
      },
    },
    async run({ hacer, buscar, momento, enlace }: { hacer?: string; buscar?: string; momento?: string; enlace?: string }, ctx) {
      if (hacer === 'guardar_enlace') {
        const links = linksOf(ctx);
        const link = enlace && links.includes(enlace.replace(/\).*$/, '')) ? enlace : links[0];
        if (!link) throw new ToolError('No ha pasado ningún enlace de receta. Pídeselo.');
        const page = await readPage(link);
        const recipe = recipeFromHtml(page.html, page.url, newId());
        if (!recipe) throw new ToolError('En esa página no veo una receta que pueda guardar: ni datos estructurados ni lista de ingredientes. Dile que te mande una captura o te pegue el texto.');
        return keepRecipe(ctx, recipe);
      }
      const eaten = ctx.docs.read('meals', NO_MEALS).meals.filter((meal) => ctx.now.getTime() - Date.parse(meal.at) < 3 * DAY);
      const all = [...(readCuerpo(ctx.docs).recipes ?? []), ...RECIPES];
      const found = all
        .map((recipe) => ({
          recipe,
          score: (buscar ? likeness(`${recipe.name} ${recipe.ingredients.map(({ name }) => name).join(' ')} ${recipe.tags.join(' ')}`, buscar) : 1) - (eaten.some((meal) => likeness(meal.text, recipe.name) >= 1) ? 0.3 : 0),
        }))
        .filter(({ recipe, score }) => score >= 0.4 && (!momento || recipe.category.toLowerCase() === momento))
        .sort((a, b) => b.score - a.score)
        .map(({ recipe }) => recipe);
      if (!found.length) return { result: { recetas: [], otras: all.map(({ name }) => name) } };
      const warning = allergenWarning(watchedIn(`${found[0]!.name} ${found[0]!.ingredients.map(({ name }) => name).join(' ')}`, readCuerpo(ctx.docs).allergens ?? []));
      return {
        result: {
          recetas: found.slice(0, 3).map(({ name, kcal, protein, ingredients, sourceUrl }) => ({ nombre: name, ...(kcal ? { kcal, proteina_g: protein } : {}), ingredientes: ingredients.map((item) => `${item.name} (${item.amount || ''} ${item.unit})`), ...(sourceUrl ? { guardada_de: sourceUrl } : {}) })),
          se_ve_en_pantalla: found[0]!.name,
          otras: all.filter((recipe) => !found.slice(0, 3).includes(recipe)).map(({ name }) => name),
          ...(warning ? { ojo_alergenos: warning } : {}),
        },
        cards: [{ kind: 'recipe', recipe: found[0]! }],
        ...(warning ? { done: warning } : {}),
      };
    },
  },
  {
    name: 'mi_receta',
    description: 'Una receta suya. guardar: la que dicta, pega o manda en una foto; la del mismo nombre se sustituye. quitar: una de las que ha guardado.',
    status: 'Con tu recetario',
    when: (ctx) => mentions(ctx, /receta/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['guardar', 'quitar'] },
        nombre: { type: 'string', maxLength: 120 },
        ingredientes: {
          type: 'array',
          maxItems: 60,
          description: 'Al guardar, todos y con la cantidad que diga; sin ella, nada',
          items: { type: 'object', properties: { nombre: { type: 'string', maxLength: 120 }, cantidad: { type: 'number', minimum: 0, maximum: 100_000 }, unidad: { type: 'string', maxLength: 20 } }, required: ['nombre'] },
        },
        pasos: { type: 'string', maxLength: 4000 },
        momento: { type: 'string', enum: ['desayuno', 'almuerzo', 'cena', 'snack'] },
        raciones: { type: 'integer', minimum: 1, maximum: 50 },
        kcal: { type: 'integer', minimum: 0, maximum: 10_000, description: 'Por ración, como las tres siguientes: las que ponga o, si no, aproximadas' },
        proteina_g: { type: 'integer', minimum: 0, maximum: 1000 },
        hidratos_g: { type: 'integer', minimum: 0, maximum: 1000 },
        grasas_g: { type: 'integer', minimum: 0, maximum: 1000 },
      },
      required: ['hacer', 'nombre'],
    },
    async run({ hacer, nombre, ingredientes = [], pasos = '', momento = 'almuerzo', ...per }: Kept, ctx) {
      if (hacer === 'quitar') {
        const his = readCuerpo(ctx.docs).recipes ?? [];
        const gone = his.map((recipe) => ({ recipe, score: likeness(recipe.name, nombre) })).sort((a, b) => b.score - a.score)[0];
        if (!gone || gone.score < 0.6) throw new ToolError(his.length ? `¿Cuál? Guardadas por él: ${his.map(({ name }) => name).join(', ')}.` : 'No tiene ninguna receta guardada por él.');
        await deleteRecipe(ctx, gone.recipe.id);
        return { result: { quitada: gone.recipe.name, se_puede_deshacer: true }, done: `Quitada de tu recetario: ${gone.recipe.name.toLowerCase()}.` };
      }
      if (!nombre.trim() || !ingredientes.length) throw new ToolError('Falta cómo se llama o qué lleva. Pregúntaselo.');
      return keepRecipe(ctx, {
        id: newId(),
        name: title(nombre),
        category: title(momento),
        kcal: per.kcal ?? 0,
        protein: per.proteina_g ?? 0,
        carbs: per.hidratos_g ?? 0,
        fats: per.grasas_g ?? 0,
        ingredients: ingredientes.map(({ nombre: name, cantidad = 0, unidad = '' }) => ({ name: title(name), amount: cantidad, unit: unidad })),
        instructions: pasos.trim(),
        tags: [],
        ...(per.raciones ? { servings: per.raciones } : {}),
      });
    },
  },
];
