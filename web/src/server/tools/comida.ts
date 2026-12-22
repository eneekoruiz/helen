/** Groceries, recipes and what he eats. */
import type { Meal, TaskItem } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { newId } from '../crypto.ts';
import { NO_MEALS } from '../docs.ts';
import { RECIPES } from '../recipes.ts';
import { likeness, tokens } from '../tasks.ts';
import { DAY, dayOf, sayWhen } from '../time.ts';
import { ToolError, type HelenTool, type ToolOutcome } from '../tool.ts';
import { understandSpan, understandWhen } from '../when.ts';
import { askToRemove, card } from './tareas.ts';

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
        const bought = all ? list().filter((item) => !item.done) : tasks.find(comprado, { done: false, kind: 'shopping' });
        // A list that long is not one trip to the shop.
        if (all && bought.length > 15) throw new ToolError(`Tiene ${bought.length} cosas en la lista. Pregúntale cuáles ha comprado.`);
        if (bought.length) cards.push(card('completed', await tasks.setDone(bought.map(({ id }) => id), true), 'comprado'));
        result.comprado = bought.map((item) => item.title);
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
        ...(result.comprado ? [`Tachado: ${names.format(result.comprado as string[])}.`] : []),
        ...(result.quitado ? [`Quitado: ${names.format(result.quitado as string[])}.`] : []),
      ];
      const simple = !ask && !result.ya_estaba && said.length > 0;
      return { result: { ...result, en_la_lista: left.slice(0, 40).map((item) => item.title), ...(left.length > 40 ? { y_otras: left.length - 40 } : {}) }, cards, ...(ask ? { ask } : {}), ...(simple ? { done: said.join(' ') } : {}) };
    },
  },
  {
    name: 'recetas',
    description: 'Busca recetas de su recetario por nombre, ingredientes o momento. Úsala cuando pregunte qué comer o cómo se hace una.',
    status: 'Buscando en el recetario',
    readOnly: true,
    parameters: { type: 'object', properties: { buscar: { type: 'string', description: 'Nombre o ingredientes que tiene' }, momento: { type: 'string', enum: ['desayuno', 'almuerzo', 'cena', 'snack'], description: 'almuerzo es la comida del mediodía' } } },
    async run({ buscar, momento }: { buscar?: string; momento?: string }, ctx) {
      const eaten = ctx.docs.read('meals', NO_MEALS).meals.filter((meal) => ctx.now.getTime() - Date.parse(meal.at) < 3 * DAY);
      const found = RECIPES.map((recipe) => ({
        recipe,
        score: (buscar ? likeness(`${recipe.name} ${recipe.ingredients.map(({ name }) => name).join(' ')} ${recipe.tags.join(' ')}`, buscar) : 1) - (eaten.some((meal) => likeness(meal.text, recipe.name) >= 1) ? 0.3 : 0),
      }))
        .filter(({ recipe, score }) => score >= 0.4 && (!momento || recipe.category.toLowerCase() === momento))
        .sort((a, b) => b.score - a.score)
        .map(({ recipe }) => recipe);
      if (!found.length) return { result: { recetas: [], otras: RECIPES.map(({ name }) => name) } };
      return {
        result: {
          recetas: found.slice(0, 3).map(({ name, kcal, protein, ingredients }) => ({ nombre: name, kcal, proteina_g: protein, ingredientes: ingredients.map((item) => `${item.name} (${item.amount} ${item.unit})`) })),
          se_ve_en_pantalla: found[0]!.name,
          otras: RECIPES.filter((recipe) => !found.slice(0, 3).includes(recipe)).map(({ name }) => name),
        },
        cards: [{ kind: 'recipe', recipe: found[0]! }],
      };
    },
  },
  {
    name: 'comidas',
    description: 'Su diario de comidas. apuntar: lo que ha comido. ver: un periodo. Las calorías, solo si las dice o las pide.',
    status: 'Con tu diario de comidas',
    parameters: {
      type: 'object',
      properties: {
        apuntar: {
          type: 'array',
          maxItems: 10,
          items: { type: 'object', properties: { que: { type: 'string' }, cuando: { type: 'string', description: 'Sus palabras: «ayer por la noche». Sin él, ahora' }, kcal: { type: 'integer', minimum: 0, maximum: 10000 }, proteina_g: { type: 'integer', minimum: 0, maximum: 1000 } }, required: ['que'] },
        },
        ver: { type: 'string', description: 'Periodo con sus palabras: «hoy», «esta semana»' },
        borrar: { type: 'string', description: 'Palabras de la que hay que quitar' },
      },
    },
    async run({ apuntar = [], ver, borrar }: { apuntar?: Array<{ que: string; cuando?: string; kcal?: number; proteina_g?: number }>; ver?: string; borrar?: string }, ctx) {
      const around = { now: ctx.now, timeZone: ctx.timeZone, past: true };
      const say = (meal: Meal) => ({ que: meal.text, cuando: sayWhen(meal.at, false, ctx.now, ctx.timeZone), ...(meal.kcal ? { kcal: meal.kcal, proteina_g: meal.protein } : {}) });
      if (borrar) {
        const { meals } = ctx.docs.read('meals', NO_MEALS);
        const gone = [...meals].reverse().find((meal) => likeness(meal.text, borrar) >= 1);
        if (!gone) throw new ToolError(`No hay ninguna comida que se parezca a «${borrar}».`);
        await ctx.docs.update('meals', NO_MEALS, (doc) => ({ meals: doc.meals.filter((meal) => meal.id !== gone.id) }));
        return { result: { quitado: say(gone) }, done: `Quitado del diario: ${gone.text}.` };
      }
      if (apuntar.length) {
        const fresh = apuntar.map(({ que, cuando, kcal, proteina_g }): Meal => {
          const when = cuando ? understandWhen(cuando, around) : null;
          if (cuando && !when) throw new ToolError(`No se entiende cuándo comió «${que}»: «${cuando}».`);
          const recipe = RECIPES.find(({ name }) => likeness(name, que) >= 1.4);
          const at = when && when.at < ctx.now ? when.at : ctx.now;
          return { id: newId(), at: at.toISOString(), text: title(que).slice(0, 300), ...((kcal ?? recipe?.kcal) ? { kcal: kcal ?? recipe?.kcal, protein: proteina_g ?? recipe?.protein } : {}) };
        });
        const oldest = new Date(ctx.now.getTime() - 120 * DAY).toISOString();
        await ctx.docs.update('meals', NO_MEALS, (doc) => ({ meals: [...doc.meals.filter((meal) => meal.at > oldest), ...fresh].sort((a, b) => a.at.localeCompare(b.at)) }));
        return { result: { apuntado: fresh.map(say) }, cards: [{ kind: 'meals', title: 'Apuntado', items: fresh }], done: `En tu diario: ${new Intl.ListFormat('es').format(fresh.map(({ text }) => text))}.` };
      }
      const span = understandSpan(ver ?? 'hoy', around);
      if (!span) throw new ToolError(`No se entiende el periodo «${ver}».`);
      const items = ctx.docs.read('meals', NO_MEALS).meals.filter((meal) => new Date(meal.at) >= span.from && new Date(meal.at) < span.to);
      const days = new Set(items.map((meal) => dayOf(meal.at, ctx.timeZone))).size;
      return { result: { comidas: items.slice(-30).map(say), dias_con_algo_apuntado: days }, cards: items.length ? [{ kind: 'meals', title: title(ver ?? 'hoy'), items: items.slice(-30) }] : [] };
    },
  },
];
