/**
 * A plate by photo, a label, a restaurant menu and his usual dishes (101, 39, 76).
 * Nothing from a photo is saved straight away: she breaks it down, asks about oil and sauces when she
 * cannot see them, shows the estimate as an estimate, and only his yes writes it and redoes the day.
 */
import type { Meal, MealPart, Moment } from '../../lib/contract.ts';
import { allergenWarning, watchedIn } from '../../lib/alimentos.ts';
import { estimate, fromLabel, healthLimit, learnUsual, recommendMenu, usualDishes } from '../../lib/cuerpo.ts';
import { about, eatenAt, lookOne, MOMENTS, soFar } from '../../lib/diet.ts';
import { listed } from '../../lib/money.ts';
import { own } from '../context.ts';
import { addProposal, editCuerpo, readCuerpo } from '../cuerpo.ts';
import { readFood, saveMeals } from '../diet.ts';
import { NO_CHAT } from '../docs.ts';
import { mentions } from '../extras/shared.ts';
import { newId } from '../crypto.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { fold } from '../when.ts';

interface Args {
  hacer: 'proponer' | 'etiqueta' | 'carta' | 'habituales' | 'habitual';
  que?: string;
  momento?: Moment;
  partes?: Array<{ nombre: string; cantidad?: string; kcal: number; proteina_g?: number; hidratos_g?: number; grasa_g?: number }>;
  /** What she cannot see in the photo. Missing means she has to ask, not guess. */
  aceite_salsas?: string;
  /** Label figures per 100 g and how much he eats (39). */
  etiqueta?: { kcal_100: number; proteina_100?: number; hidratos_100?: number; grasa_100?: number; gramos: number };
  /** The dishes of a menu, read from the photo (76). */
  carta?: Array<{ nombre: string; kcal?: number; proteina_g?: number }>;
}

const SPOKEN = /\b(platos?|foto de (la )?comida|etiqueta|carta|menu del restaurante|comer fuera|restaurante|habituales?|lo de siempre)\b/;
const when = (ctx: ToolContext): boolean => Boolean(ctx.files?.length) || mentions(ctx, SPOKEN) || SPOKEN.test(fold(ctx.docs.read('chat', NO_CHAT).turns.at(-1)?.text ?? ''));

const partsOf = (args: Args): MealPart[] =>
  (args.partes ?? []).filter(({ nombre }) => nombre.trim()).map(({ nombre, cantidad, kcal, proteina_g, hidratos_g, grasa_g }) => ({
    name: nombre.trim().slice(0, 120),
    ...(cantidad ? { amount: cantidad.slice(0, 60) } : {}),
    kcal: Math.max(0, Math.round(kcal)),
    ...(proteina_g === undefined ? {} : { protein: Math.round(proteina_g) }),
    ...(hidratos_g === undefined ? {} : { carbs: Math.round(hidratos_g) }),
    ...(grasa_g === undefined ? {} : { fat: Math.round(grasa_g) }),
  }));

/** The confirmation he taps or says yes to. The meal is inside the signed proposal, not yet saved. */
function confirm(meal: Omit<Meal, 'id'>, detail: string, ctx: ToolContext): ToolOutcome {
  const hits = watchedIn(`${meal.text} ${(meal.parts ?? []).map(({ name }) => name).join(' ')}`, readCuerpo(ctx.docs).allergens ?? []);
  const warning = allergenWarning(hits);
  return {
    result: { propuesta: detail, estimacion: true, ...(warning ? { ojo_alergenos: warning } : {}), falta_su_si: 'apuntar el plato tal como está desglosado' },
    ask: {
      question: '¿Lo apunto así?',
      detail: [detail, warning].filter(Boolean).join(' '),
      confirm: 'Sí, apúntalo',
      cancel: 'No, cámbialo',
      run: { tool: 'plato_ok', args: { meal: { ...meal, ...(hits.length ? { allergens: hits.map(({ name }) => name) } : {}) } } },
    },
    done: `${detail}${warning ? ` ${warning}` : ''} ¿Lo apunto así?`,
  };
}

async function propose(args: Args, ctx: ToolContext): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit && /ajust|cambi|dieta/.test(fold(ctx.said))) return { result: { limite_salud: limit }, done: limit };
  const parts = partsOf(args);
  if (!parts.length) throw new ToolError('Falta el desglose del plato: cada parte con su cantidad aproximada y sus kcal. Si no se ve, pregúntale qué es.');
  // Oil and sauces are where a photo lies most: ask before estimating, once.
  if (args.aceite_salsas === undefined && !/sin aceite|sin salsa|a la plancha|hervid|vapor/.test(fold(ctx.said))) {
    const question = `Veo ${listed(parts.map(({ name }) => name.toLowerCase()))}. Antes de apuntarlo: ¿llevaba aceite, mantequilla o alguna salsa? Es lo que más cambia las kcal y en la foto no se ve bien.`;
    return { result: { pregunta: question, partes: parts.map(({ name, amount }) => ({ que: name, cantidad: amount })) }, done: question };
  }
  const total = estimate(parts);
  const name = (args.que?.trim() || parts.map(({ name }) => name).join(' con ')).slice(0, 300);
  const meal: Omit<Meal, 'id'> = {
    at: ctx.now.toISOString(),
    ...(args.momento ? { moment: args.momento } : {}),
    text: name.charAt(0).toUpperCase() + name.slice(1),
    kcal: total.kcal,
    protein: total.protein,
    carbs: total.carbs,
    fat: total.fat,
    about: true,
    source: ctx.files?.length ? 'foto' : /^\s*$/.test(ctx.said) ? 'texto' : 'texto',
    parts,
  };
  const breakdown = parts.map((part) => `${part.name}${part.amount ? ` (${part.amount})` : ''}, unas ${about(part.kcal)} kcal`).join('; ');
  const detail = `Estimación, no cifra exacta: ${breakdown}. En total, unas ${about(total.kcal)} kcal (entre ${about(total.low)} y ${about(total.high)})${total.protein === undefined ? '' : ` y ${total.partial ? 'al menos ' : ''}${total.protein} g de proteína`}${args.aceite_salsas ? `, contando ${args.aceite_salsas}` : ''}.`;
  return confirm(meal, detail, ctx);
}

async function label(args: Args, ctx: ToolContext): Promise<ToolOutcome> {
  if (!args.etiqueta) throw new ToolError('Falta lo que pone la etiqueta por 100 g y cuántos gramos se come. Léelo de la foto o pregúntaselo.');
  const { kcal_100, proteina_100, hidratos_100, grasa_100, gramos } = args.etiqueta;
  const total = fromLabel({ kcal: kcal_100, protein: proteina_100, carbs: hidratos_100, fat: grasa_100 }, gramos);
  const name = (args.que?.trim() || 'Lo de la etiqueta').slice(0, 300);
  const meal: Omit<Meal, 'id'> = {
    at: ctx.now.toISOString(),
    ...(args.momento ? { moment: args.momento } : {}),
    text: name.charAt(0).toUpperCase() + name.slice(1),
    kcal: total.kcal,
    protein: total.protein,
    carbs: total.carbs,
    fat: total.fat,
    about: true,
    source: 'etiqueta',
    parts: [{ name, amount: `${gramos} g`, kcal: total.kcal, protein: total.protein, carbs: total.carbs, fat: total.fat }],
  };
  return confirm(meal, `De la etiqueta: ${kcal_100} kcal por 100 g, y ${gramos} g son unas ${about(total.kcal)} kcal${total.protein ? ` y ${total.protein} g de proteína` : ''}. Estimación según la cantidad.`, ctx);
}

function menu(args: Args, ctx: ToolContext): ToolOutcome {
  const options = (args.carta ?? []).filter(({ nombre }) => nombre.trim()).map(({ nombre, kcal, proteina_g }) => ({ name: nombre.trim().slice(0, 160), kcal: Math.round(kcal ?? 0), protein: proteina_g }));
  if (!options.length) throw new ToolError('Faltan los platos de la carta: léelos de la foto, con las kcal aproximadas de cada uno si puedes.');
  const food = readFood(ctx.docs);
  const look = lookOne(eatenAt(ctx.now, ctx.timeZone).day, food, ctx.timeZone);
  const leftKcal = look.plan ? Math.max(0, Math.round(look.plan.kcal - look.ate.kcal)) : undefined;
  const leftProtein = look.plan ? Math.max(0, Math.round(look.plan.protein - look.ate.protein)) : undefined;
  const ranked = recommendMenu(options, { leftKcal, leftProtein, watched: readCuerpo(ctx.docs).allergens ?? [] });
  const best = ranked.find(({ allergens }) => !allergens.length) ?? ranked[0]!;
  const done = `De esa carta, lo que mejor te entra hoy es ${best.name.toLowerCase()}: ${best.why}${ranked.length > 1 ? ` Después, ${ranked.filter((one) => one !== best).slice(0, 2).map(({ name }) => name.toLowerCase()).join(' y ')}.` : ''}`;
  return {
    result: { recomendacion: ranked.map(({ name, kcal, protein, why, allergens }) => ({ que: name, kcal, proteina_g: protein, por_que: why, ...(allergens.length ? { ojo_alergenos: allergens } : {}) })), ...(leftKcal === undefined ? {} : { le_quedan_kcal: leftKcal }) },
    cards: [{ kind: 'lines', title: 'De la carta', lines: ranked.slice(0, 6).map(({ name, why, allergens }) => ({ name, note: allergens.length ? `Ojo: ${allergens.join(', ')}` : why })) }],
    done,
  };
}

function usual(args: Args, ctx: ToolContext): ToolOutcome {
  const dishes = usualDishes(readCuerpo(ctx.docs).usual ?? []);
  if (args.hacer === 'habituales') {
    if (!dishes.length) return { result: { habituales: [] }, done: 'Todavía no tienes platos habituales: cuando confirmes el mismo plato tres veces, lo guardo para apuntarlo de una vez.' };
    return {
      result: { habituales: dishes.map(({ name, kcal, protein, times }) => ({ que: name, kcal, proteina_g: protein, veces: times })) },
      cards: [{ kind: 'lines', title: 'Tus platos habituales', lines: dishes.map(({ name, kcal, times }) => ({ name, note: `unas ${about(kcal)} kcal · ${times} veces` })) }],
      done: `Tus habituales: ${listed(dishes.map(({ name }) => name.toLowerCase()))}. Dime cuál y te lo propongo con sus cifras de siempre.`,
    };
  }
  const wanted = fold(args.que ?? '');
  const dish = dishes.find(({ name }) => fold(name).includes(wanted) || wanted.includes(fold(name))) ?? dishes[0];
  if (!dish) throw new ToolError('Todavía no hay platos habituales guardados.');
  const meal: Omit<Meal, 'id'> = {
    at: ctx.now.toISOString(),
    ...(args.momento ? { moment: args.momento } : {}),
    text: dish.name,
    kcal: dish.kcal,
    protein: dish.protein,
    carbs: dish.carbs,
    fat: dish.fat,
    about: true,
    source: 'texto',
  };
  return confirm(meal, `Tu habitual: ${dish.name.toLowerCase()}, unas ${about(dish.kcal)} kcal${dish.protein ? ` y ${dish.protein} g de proteína` : ''}, como las ${dish.times} veces anteriores. Estimación.`, ctx);
}

const PART = {
  type: 'object',
  properties: {
    nombre: { type: 'string', maxLength: 120 },
    cantidad: { type: 'string', maxLength: 60, description: '«150 g», «un puñado», «una cucharada»' },
    kcal: { type: 'integer', minimum: 0, maximum: 5000 },
    proteina_g: { type: 'integer', minimum: 0, maximum: 500 },
    hidratos_g: { type: 'integer', minimum: 0, maximum: 1000 },
    grasa_g: { type: 'integer', minimum: 0, maximum: 500 },
  },
  required: ['nombre', 'kcal'],
};

export const platoTools: HelenTool[] = [
  {
    name: 'plato',
    description:
      'Un plato por foto, una etiqueta, la carta de un restaurante o un plato habitual. proponer: desglosa la foto parte a parte y NO lo apuntes tú: esta herramienta pregunta por el aceite y las salsas si no se ven, enseña la estimación y pide su sí antes de guardar. etiqueta: lo que pone por 100 g y cuántos gramos come. carta: los platos de la foto de la carta, para recomendar según lo que le queda hoy y sus alérgenos. habituales/habitual: sus platos de siempre. También vale dictado o escrito, sin foto.',
    status: 'Mirando el plato',
    when,
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['proponer', 'etiqueta', 'carta', 'habituales', 'habitual'] },
        que: { type: 'string', maxLength: 300, description: 'El plato, o el habitual que quiere' },
        momento: { type: 'string', enum: ['desayuno', 'media_manana', 'comida', 'merienda', 'cena', 'otro'] },
        partes: { type: 'array', maxItems: 20, items: PART, description: 'El desglose que ves, parte a parte, con cantidades aproximadas' },
        aceite_salsas: { type: 'string', maxLength: 200, description: 'Solo si se ve o lo ha dicho: «una cucharada de aceite», «sin salsa». Si no lo sabes, déjalo vacío y se le pregunta' },
        etiqueta: {
          type: 'object',
          properties: {
            kcal_100: { type: 'number', minimum: 0, maximum: 1000 },
            proteina_100: { type: 'number', minimum: 0, maximum: 100 },
            hidratos_100: { type: 'number', minimum: 0, maximum: 100 },
            grasa_100: { type: 'number', minimum: 0, maximum: 100 },
            gramos: { type: 'number', minimum: 1, maximum: 5000 },
          },
          required: ['kcal_100', 'gramos'],
        },
        carta: { type: 'array', maxItems: 40, items: { type: 'object', properties: { nombre: { type: 'string', maxLength: 160 }, kcal: { type: 'integer', minimum: 0, maximum: 5000 }, proteina_g: { type: 'integer', minimum: 0, maximum: 500 } }, required: ['nombre'] } },
      },
      required: ['hacer'],
    },
    async run(args: Args, ctx) {
      if (args.hacer === 'etiqueta') return label(args, ctx);
      if (args.hacer === 'carta') return menu(args, ctx);
      if (args.hacer === 'habituales' || args.hacer === 'habitual') return usual(args, ctx);
      return propose(args, ctx);
    },
  },
  {
    name: 'plato_ok',
    description: 'Apunta el plato que Eneko ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { meal: { type: 'object' } }, required: ['meal'] },
    async run({ meal }: { meal: Omit<Meal, 'id'> }, context) {
      const ctx = own(context);
      const [saved] = await saveMeals(ctx.docs, [meal], ctx.now);
      await editCuerpo(ctx, (doc) => ({ ...doc, usual: learnUsual(doc.usual ?? [], saved!, newId()) }));
      const look = lookOne(eatenAt(saved!.at, ctx.timeZone).day, readFood(ctx.docs), ctx.timeZone);
      const day = look.plan ? ` ${soFar(look)}` : ` Hoy llevas unas ${about(look.ate.kcal)} kcal.`;
      const done = `Apuntado: ${saved!.text.toLowerCase()}, unas ${about(saved!.kcal ?? 0)} kcal (estimación).${day}`;
      return {
        result: { apuntado: saved!.text, kcal: saved!.kcal, proteina_g: saved!.protein, estimacion: true, momento: MOMENTS[saved!.moment ?? 'otro'].name.toLowerCase(), se_puede_deshacer: true },
        cards: [{ kind: 'meals', title: 'Apuntado', items: [saved!] }],
        done,
      };
    },
  },
];

// Kept for the proposal list: a menu or a substitution la nutricionista wants him to decide on.
export const proposeBody = addProposal;
