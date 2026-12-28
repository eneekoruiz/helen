/** What he eats, what his diet says and how the two compare. The model only guesses the kcal of a dish: every sum is done here. */
import type { Card, Diet, DietAuthorKind, DietMeal, Meal, MealState, Moment } from '../../lib/contract.ts';
import { allergenWarning, watchedIn, withHomeMeasures } from '../../lib/alimentos.ts';
import { calorieProposal, healthLimit, menuWeek, substitution } from '../../lib/cuerpo.ts';
import { about, away, capital, dish, eatenAt, either, lookAt, lookOne, MOMENTS, momentOf, ORDER, soFar, sumUp, tell, thousands, timeOf, WEEK, type DayLook, type Food } from '../../lib/diet.ts';
import { listed } from '../../lib/money.ts';
import { own } from '../context.ts';
import { newId } from '../crypto.ts';
import { addProposal, editCuerpo, proposeStart, readCuerpo, setPrefs, weightsOf } from '../cuerpo.ts';
import { activateDiet, deleteDiet, deleteMeal, readFood, saveDiet, saveMeals, type New } from '../diet.ts';
import { personaOf } from '../equipo.ts';
import { NO_CHAT } from '../docs.ts';
import { mentions } from '../extras/shared.ts';
import { herFolder, keepFile, put } from '../google/drive.ts';
import { RECIPES } from '../recipes.ts';
import { likeness } from '../tasks.ts';
import { addDays, dayOf, daysBetween, instant, mondayOf, sayDay, sayWhen } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { fold, understandSpan, understandWhen } from '../when.ts';

const DAYS = WEEK.map(fold);
const SPOKEN =
  /\b(?:com(?:er|ido|i|io|iendo|ida|idas|iste)|que (?:me )?com[oe]|desayun\w*|alm(?:ue|o)r[zc]\w*|mer(?:ie|e)nd\w*|cen(?:a|as|o|e|ar|ado|ando|aste)|picote\w*|picado|beb(?:er|ido|i)|tom(?:ado|e|ar|o)|zamp\w*|dieta|dietista|nutricion\w*|menu|kcal|cal|kilocal\w*|calorias?|proteinas?|racion(?:es)?|plato|hambre|huevos?|tostadas?|pizza|hamburguesa|boca(?:dillo|ta)|ensalada|pollo|arroz|pasta|lentejas|yogur|fruta|platano|manzana|cafe|cerveza|galletas?|tortilla|patatas)\b/;
/** Also when he is answering her: "me falta la cena", "unos macarrones". */
const eating = (ctx: ToolContext): boolean => Boolean(ctx.files) || mentions(ctx, SPOKEN) || SPOKEN.test(fold(ctx.docs.read('chat', NO_CHAT).turns.at(-1)?.text ?? ''));
/** A question with more to it than the summary: the model answers it with the figures. */
const finer = (said: string): boolean => /\b(?:proteinas?|cual(?:es)?|cuando|por que|que dias?|cuantos dias|cuantas veces|peor|mejor|que es lo que|compara\w* con|lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|finde\w*)\b/.test(fold(said));

const today = (ctx: ToolContext): string => eatenAt(ctx.now, ctx.timeZone).day;
/** The small hours are still yesterday, also when he says "hoy" or "esta semana". */
const around = (ctx: ToolContext) => ({ now: new Date(ctx.now.getTime() - 5 * 3_600_000), timeZone: ctx.timeZone });

/** The days he means, up to today, and what he calls them. */
function period(words: string, ctx: ToolContext): { days: DayLook[]; label: string } {
  const span = understandSpan(words, { ...around(ctx), past: true });
  const from = span && dayOf(span.from, ctx.timeZone);
  if (!span || !from || from > today(ctx)) throw new ToolError(`No se entiende el periodo «${words}». Prueba con «hoy», «esta semana» o «noviembre».`);
  const last = addDays(dayOf(span.to, ctx.timeZone), -1);
  const label = from === last ? sayDay(from, today(ctx)) : /^\p{L}+$/u.test(words) ? `en ${words}` : words;
  return { days: lookAt(from, last < today(ctx) ? last : today(ctx), readFood(ctx.docs), ctx.timeZone), label: capital(label) };
}

// ---------------------------------------------------------------- the diary

interface Said {
  que?: string;
  momento?: Moment;
  cuando?: string;
  kcal?: number;
  proteina_g?: number;
  segun_dieta?: boolean;
  estado?: MealState;
}
type Correction = Said & { cual?: string };

/** Words that say which meal it was inside a date: "ayer para cenar". */
const MEALTIME = /\b(?:(?:para|de|en|a|al|la|el|hora) )*(?:desayun\w*|media manana|com(?:er|ida)|mer(?:ie|e)nd\w*|cen(?:a|ar))\b/g;

function whenAte({ que = '', momento, cuando, kcal = 0 }: Said, ctx: ToolContext): { at: Date; moment: Moment } {
  const { now, timeZone, said } = ctx;
  const past = { now, timeZone, past: true };
  // "He comido un plátano" at six is not lunch, whatever the model makes of it.
  const lunch = momento !== 'comida' || kcal >= 300 || !said || /\b(?:para|de|a la hora de) comer\b|\b(?:la|de) comida\b|\bmediodia\b|alm(?:ue|o)r[zc]/.test(fold(said));
  const moment = lunch ? momento : undefined;
  const when = cuando ? (understandWhen(cuando, past) ?? understandWhen(fold(cuando).replace(MEALTIME, ''), past)) : null;
  if (cuando && !when && !moment) throw new ToolError(`No se entiende cuándo comió «${que}»: «${cuando}».`);
  const day = when?.allDay ? dayOf(when.at, timeZone) : undefined;
  const at = when && !when.allDay ? (when.at < now ? when.at : now) : day && day < dayOf(now, timeZone) ? timeOf(moment ?? 'comida', now, timeZone, day) : moment ? timeOf(moment, now, timeZone) : now;
  return { at, moment: moment ?? momentOf({ at: at.toISOString() }, timeZone) };
}

/** He has given the figure: it is not a guess. */
const his = (kcal: number | undefined, said: string): boolean => kcal !== undefined && new RegExp(`\\b${kcal} ?(?:kcal|cal|kilocal)`).test(fold(said).replace(/(\d)\.(\d{3})\b/g, '$1$2'));

/** The one he means of what his diet had: the only one, the one that sounds like it or "la segunda". */
function choose(options: DietMeal[], words = ''): DietMeal | undefined {
  const nth = ['primer', 'segund', 'tercer'].findIndex((word) => fold(words).includes(word));
  if (options.length < 2 || nth >= 0) return options[Math.max(nth, 0)];
  const [best] = options.map((option) => ({ option, score: words ? likeness(option.text, words) : 0 })).sort((a, b) => b.score - a.score);
  return best!.score >= 0.4 ? best!.option : undefined;
}

function build(said: Said, food: Food, ctx: ToolContext): New<Meal> {
  const when = whenAte(said, ctx);
  const { que = '', kcal, proteina_g } = said;
  if (said.segun_dieta) {
    const look = lookOne(eatenAt(when.at, ctx.timeZone).day, food, ctx.timeZone);
    if (!look.diet) throw new ToolError(`${food.diets.length ? 'Ese día no había ninguna dieta en marcha' : 'No tiene ninguna dieta guardada'}. Apunta lo que diga que ha comido.`);
    // "Lo que tocaba" said at five is about lunch, when his diet has nothing for the afternoon.
    const slot = look.slots.findLast(({ moment, options }) => options.length && ORDER.indexOf(moment) <= ORDER.indexOf(when.moment) && (said.momento === undefined || moment === when.moment));
    if (!slot) throw new ToolError(`Su dieta no tiene nada ${MOMENTS[when.moment].to} ese día. Pregúntale qué ha comido.`);
    const option = choose(slot.options, que);
    if (!option) throw new ToolError(`${capital(MOMENTS[slot.moment].to)} tenía varias opciones. Pregúntale cuál: ${either(slot.options)}.`);
    return { at: when.at.toISOString(), moment: slot.moment, text: option.text, kcal: said.estado === 'saltada' ? 0 : (option.kcal ?? kcal), protein: said.estado === 'saltada' ? 0 : (option.protein ?? proteina_g), about: true, planned: option.id, state: said.estado ?? 'segun_plan' };
  }
  if (!que.trim()) throw new ToolError('Falta qué ha comido. Pregúntaselo.');
  const recipe = RECIPES.find(({ name }) => likeness(name, que) >= 1.4);
  const exact = his(kcal, ctx.said);
  return { at: when.at.toISOString(), moment: when.moment, text: capital(que.trim()).slice(0, 300), kcal: said.estado === 'saltada' ? 0 : exact ? kcal : (recipe?.kcal ?? kcal), protein: said.estado === 'saltada' ? 0 : (recipe?.protein ?? proteina_g), ...(exact ? {} : { about: true as const }), ...(said.estado ? { state: said.estado } : {}) };
}

/** The one he means by some words of it, its moment or its day. Without them, the last one he noted. */
function find(meals: Meal[], words: string | undefined, ctx: ToolContext): Meal {
  const name = (meal: Meal) => `${meal.text} ${MOMENTS[momentOf(meal, ctx.timeZone)].name} ${sayDay(eatenAt(meal.at, ctx.timeZone).day, today(ctx))}`;
  const recent = [...meals].reverse();
  if (!words || /\bultim[oa]\b/.test(fold(words))) {
    if (!recent[0]) throw new ToolError('No hay ninguna comida apuntada.');
    return recent[0];
  }
  const [best] = recent.map((meal) => ({ meal, score: likeness(name(meal), words) })).sort((a, b) => b.score - a.score);
  if (!best || best.score < 0.6) throw new ToolError(`No hay ninguna comida que se parezca a «${words}».${recent.length ? ` Lo último: ${recent.slice(0, 4).map((meal) => meal.text).join('; ')}.` : ''}`);
  return best.meal;
}

function mend(old: Meal, change: Correction, ctx: ToolContext): Meal {
  const { que, kcal, proteina_g, momento, cuando } = change;
  const text = que?.trim() ? capital(que.trim()).slice(0, 300) : old.text;
  if (text !== old.text && kcal === undefined) throw new ToolError('Di también las kcal y la proteína de lo que era de verdad, calculadas por ti.');
  if (text === old.text && kcal === undefined && proteina_g === undefined && !momento && !cuando) throw new ToolError('Falta qué hay que cambiar.');
  const when = cuando ? whenAte({ que: text, momento: momento ?? old.moment, cuando }, ctx) : null;
  const { planned, about: _, ...rest } = old;
  return {
    ...rest,
    text,
    ...(when ? { at: when.at.toISOString() } : {}),
    moment: momento ?? when?.moment ?? old.moment,
    kcal: kcal ?? old.kcal,
    protein: proteina_g ?? old.protein,
    ...(planned && text === old.text ? { planned } : {}),
    ...(his(kcal, ctx.said) ? {} : { about: true as const }),
  };
}

/** What has just been noted and, with a diet, how the day goes. */
function report(meals: Meal[], word: string, ctx: ToolContext): string {
  const total = meals.reduce((sum, { kcal = 0 }) => sum + kcal, 0);
  const guess = meals.some((meal) => meal.about);
  const days = [...new Set(meals.map(({ at }) => eatenAt(at, ctx.timeZone).day))];
  const look = lookOne(days[0]!, readFood(ctx.docs), ctx.timeZone);
  const status = days.length > 1 || !look.plan ? '' : look.day === today(ctx) ? ` ${soFar(look)}` : ` ${capital(sayDay(look.day, today(ctx)))} sumaste ${about(look.ate.kcal)} de ${about(look.plan.kcal)}.`;
  return `${word}: ${listed(meals.map(({ text }) => dish(text, 90)))}${total ? `, ${guess ? 'unas ' : ''}${guess ? about(total) : thousands(total)} kcal${meals.length > 1 ? ' en total' : ''}` : ''}.${status}`;
}

const line = (meal: Meal, ctx: ToolContext) => ({
  que: meal.text,
  momento: MOMENTS[momentOf(meal, ctx.timeZone)].name.toLowerCase(),
  cuando: sayWhen(meal.at, false, ctx.now, ctx.timeZone),
  ...(meal.kcal === undefined ? {} : { kcal: meal.kcal, proteina_g: meal.protein }),
});
const card = (title: string, items: Meal[]): Card[] => (items.length ? [{ kind: 'meals', title, items }] : []);

async function diary({ apuntar = [], corregir, ver, borrar }: { apuntar?: Said[]; corregir?: Correction; ver?: string; borrar?: string }, ctx: ToolContext): Promise<ToolOutcome> {
  const { docs, now, timeZone } = ctx;
  const food = readFood(docs);
  if (borrar) {
    const gone = find(food.meals, borrar, ctx);
    await deleteMeal(docs, gone.id);
    return { result: { quitado: line(gone, ctx), se_puede_deshacer: true }, done: `Quitado de lo que has comido: ${dish(gone.text)}.` };
  }
  if (corregir) {
    const saved = await saveMeals(docs, [mend(find(food.meals, corregir.cual, ctx), corregir, ctx)], now);
    return { result: { queda: saved.map((meal) => line(meal, ctx)) }, cards: card('Cambiado', saved), done: report(saved, 'Cambiado', ctx) };
  }
  if (apuntar.length) {
    const built = apuntar.map((said) => build(said, food, ctx));
    const hits = built.flatMap((meal) => watchedIn(meal.text, readCuerpo(docs).allergens ?? []));
    const saved = await saveMeals(docs, built.map((meal) => ({ ...meal, ...(hits.length ? { allergens: [...new Set(hits.map(({ name }) => name))] } : {}) })), now);
    const warning = allergenWarning(hits);
    return { result: { apuntado: saved.map((meal) => line(meal, ctx)), ...(warning ? { ojo_alergenos: warning } : {}) }, cards: card('Apuntado', saved), done: `${report(saved, 'Apuntado', ctx)}${warning ? ` ${warning}` : ''}` };
  }
  const { days, label } = period(ver ?? 'hoy', ctx);
  const eaten = days.flatMap(({ slots }) => slots.flatMap((slot) => slot.eaten));
  const done = days.length === 1 && eaten.length ? `${label}: ${listed(eaten.map(({ text }) => dish(text, 50)))}. ${tell(days, label, now, timeZone)}` : tell(days, label, now, timeZone);
  return { result: { resumen: done, comidas: eaten.slice(-40).map((meal) => line(meal, ctx)), ...(eaten.length > 40 ? { hay: eaten.length } : {}) }, cards: card(label, eaten.slice(-30)), ...(finer(ctx.said) ? {} : { done }) };
}

// ---------------------------------------------------------------- the diet

interface Dish {
  dias?: string[];
  momento?: Moment;
  que?: string;
  kcal?: number;
  proteina_g?: number;
  en_vez_de?: string;
  otra_opcion?: boolean;
}
interface SwapSide {
  que?: string;
  kcal?: number;
  proteina_g?: number;
  gramos?: number;
}
interface Args {
  hacer: 'guardar' | 'ver' | 'cambiar' | 'comparar' | 'quitar' | 'activar' | 'proponer' | 'menu_calendario' | 'sustituir' | 'ajuste_kcal';
  autor?: string;
  quien?: DietAuthorKind;
  activa?: boolean;
  no_se_lee?: string[];
  de?: SwapSide;
  por?: SwapSide;
  comidas?: Dish[];
  nombre?: string;
  desde?: string;
  hasta?: string;
  kcal_dia?: number;
  proteina_dia_g?: number;
  notas?: string;
  cuando?: string;
  momento?: Moment;
  cual?: string;
  altura_cm?: number;
  nacio?: number;
  sexo?: 'hombre' | 'mujer';
  actividad?: 'poca' | 'ligera' | 'media' | 'alta';
  peso_kg?: number;
  /** Only inside the signed confirmation: the original already kept, and where it came from. */
  _file?: { id: string; url: string };
  _source?: 'foto' | 'pdf';
}

const EVERY = [1, 2, 3, 4, 5, 6, 7];
/** Every day is written as none. */
const numbers = (days: string[] = []): number[] => (new Set(days).size > 6 ? [] : [...new Set(days.map((day) => DAYS.indexOf(day) + 1))].sort());
const common = (a: number[], b: number[]): number[] => (a.length ? a : EVERY).filter((day) => !b.length || b.includes(day));
const sayDays = (days: number[]): string => (days.length % 7 ? `los ${listed(days.map((day) => (day > 5 ? `${WEEK[day - 1]!}s` : WEEK[day - 1]!)))}` : 'todos los días');

const written = ({ dias, momento, que = '', kcal, proteina_g }: Dish): DietMeal => {
  if (!momento) throw new ToolError(`Falta en qué momento va «${que}».`);
  return { id: newId(), days: numbers(dias), moment: momento, text: capital(que.trim()).slice(0, 300), ...(kcal === undefined ? {} : { kcal }), ...(proteina_g === undefined ? {} : { protein: proteina_g }) };
};

/** The first or the last day of a diet. One that starts "en noviembre" started last November, not in ten months. */
function dayFor(words: string, ctx: ToolContext): string {
  const read = (past: boolean) => {
    const when = understandWhen(words, { ...around(ctx), past });
    return when && dayOf(when.at, ctx.timeZone);
  };
  const [next, last] = [read(false), read(true)];
  if (!next && !last) throw new ToolError(`No entiendo «${words}» como un día.`);
  const [ahead, behind] = [next ? daysBetween(today(ctx), next) : Infinity, last ? daysBetween(last, today(ctx)) : Infinity];
  const begun = /\b(?:llevo|empece|empezado|llevaba)\b/.test(fold(ctx.said));
  return last && behind >= 0 && (begun || (ahead > 31 && behind < ahead)) ? last : (next ?? last)!;
}

/** What each day of the week comes to, the ones that have lunch and dinner. */
const weekly = (meals: DietMeal[], field: 'kcal' | 'protein'): number => {
  const days = EVERY.map((day) => ORDER.map((moment) => meals.filter((meal) => meal.moment === moment && common(meal.days, [day]).length))).filter((moments) => moments[ORDER.indexOf('comida')]!.length && moments[ORDER.indexOf('cena')]!.length);
  const sum = (options: DietMeal[]) => (options.length ? options.reduce((total, option) => total + (option[field] ?? 0), 0) / options.length : 0);
  return days.reduce((total, moments) => total + moments.reduce((all, options) => all + sum(options), 0), 0) / (days.length || 1);
};
/** When the diet says how much a day is, the guesses for its dishes have to add up to that: otherwise, following it to the letter would be eating less. */
function fit(meals: DietMeal[], field: 'kcal' | 'protein', goal?: number): DietMeal[] {
  const ratio = goal ? goal / weekly(meals, field) : 1;
  // Close enough, or so far that something is missing.
  if (Math.abs(ratio - 1) <= 0.05 || ratio < 0.7 || ratio > 1.4) return meals;
  return meals.map((meal) => (meal[field] === undefined ? meal : { ...meal, [field]: Math.round(meal[field] * ratio) }));
}

async function keep(args: Args, food: Food, ctx: ToolContext, confirmed = false): Promise<ToolOutcome> {
  const { nombre, desde, hasta, kcal_dia, proteina_dia_g, notas } = args;
  const fresh = (args.comidas ?? []).filter(({ que }) => que?.trim()).map(written);
  if (!fresh.length && !kcal_dia) throw new ToolError(ctx.files ? 'No has leído ninguna comida. Léela entera y ponla en comidas, o dile que no se ve bien.' : 'Faltan las comidas o, por lo menos, cuántas kcal al día. Pregúntaselo o pídele una foto.');
  if (fresh.length > 200) throw new ToolError('Son demasiadas comidas para una dieta: une las que se repiten poniendo varios días.');
  const from = desde ? dayFor(desde, ctx) : today(ctx);
  // A diet read from a photo or a PDF in the conversation is learned only with his yes:
  // she says what she read, who gave it and what she could not read, and waits.
  if (ctx.files?.length && !confirmed) {
    let kept: { id: string; url: string } | undefined;
    for (const photo of ctx.files) kept ??= (await keepFile(own(ctx), 'Dieta', photo)) ?? undefined;
    const who = args.autor?.trim() ? `, la de ${args.autor.trim()}` : '';
    const daily = kcal_dia ? `, unas ${thousands(kcal_dia)} kcal al día` : '';
    const detail = `He leído tu dieta${who}: ${fresh.length} ${fresh.length === 1 ? 'comida' : 'comidas'}${daily}, desde ${from === today(ctx) ? 'hoy' : sayDay(from, today(ctx))}.${args.no_se_lee?.length ? ` No se leía bien ${listed(args.no_se_lee)}: eso no me lo invento.` : ''} Si me das el sí, pasa a ser tu plan base y la sigo desde la conversación.`;
    return {
      result: { propuesta: detail, comidas: fresh.length, ...(args.autor ? { autor: args.autor } : {}), falta_su_si: 'guardar la dieta leída de la foto como plan base' },
      ask: {
        question: '¿Me la aprendo así?',
        detail,
        confirm: 'Sí, guárdala',
        cancel: 'No, cámbiala',
        run: { tool: 'dieta_ok', args: { ...args, ...(kept ? { _file: kept } : {}), _source: ctx.files.some(({ mime }) => mime === 'application/pdf') ? 'pdf' : 'foto' } },
      },
      done: `${detail} ¿Me la aprendo así?`,
    };
  }
  // The other page of the same diet, sent right after, completes it. Anything else from that same day is written again.
  const same = food.diets.find((diet) => diet.from === from);
  const page = same && fresh.length && !fresh.some((a) => same.meals.some((b) => a.moment === b.moment && common(a.days, b.days).length)) ? same : undefined;
  let file = page?.file ?? args._file;
  for (const photo of ctx.files ?? []) {
    const kept = await keepFile(own(ctx), 'Dieta', photo);
    file ??= kept ?? undefined;
  }
  const [kcal, protein] = [kcal_dia || page?.kcal, proteina_dia_g || page?.protein];
  const meals = fit(fit([...(page?.meals ?? []), ...fresh], 'kcal', kcal), 'protein', protein);
  const saved = await saveDiet(ctx.docs, {
    ...(same ? { id: same.id } : {}),
    name: (nombre?.trim() || page?.name || 'Mi dieta').slice(0, 80),
    from,
    ...(hasta ? { until: dayFor(hasta, ctx) } : page?.until ? { until: page.until } : {}),
    ...(kcal ? { kcal } : {}),
    ...(protein ? { protein } : {}),
    meals,
    ...(notas?.trim() ? { notes: notas.trim().slice(0, 1000) } : page?.notes ? { notes: page.notes } : {}),
    ...(file ? { file } : {}),
    // Who gave it and when, and which one is in force, said out loud (9). A new one that has begun is it,
    // unless he says it is only to keep; a future one waits for its day.
    ...(args.autor?.trim() || page?.author ? { author: (args.autor?.trim() || page!.author!).slice(0, 80) } : {}),
    ...(args.quien || page?.authorKind ? { authorKind: args.quien ?? page!.authorKind } : {}),
    savedAt: page?.savedAt ?? ctx.now.toISOString(),
    source: args._source ?? (ctx.files?.some(({ mime }) => mime === 'application/pdf') ? 'pdf' : ctx.files?.length ? 'foto' : (page?.source ?? 'dictada')),
    ...(args.no_se_lee?.length ? { illegible: args.no_se_lee.map((one) => one.slice(0, 160)).slice(0, 20) } : page?.illegible ? { illegible: page.illegible } : {}),
  });
  const diet = args.activa === false || from > today(ctx) ? saved : await activateDiet(ctx.docs, saved.id);
  const empty = EVERY.filter((day) => !meals.some((meal) => common(meal.days, [day]).length));
  const each = weekly(meals, 'kcal');
  const daily = kcal ? thousands(kcal) : each ? `unas ${about(each)}` : '';
  const starts = from === today(ctx) ? 'desde hoy' : `${from > today(ctx) ? 'empieza' : 'desde'} ${sayDay(from, today(ctx))}`;
  const covers = !meals.length ? '' : empty.length ? `${7 - empty.length} días` : 'la semana entera';
  const done = [
    `Guardada tu dieta${diet.name === 'Mi dieta' ? '' : ` «${diet.name}»`}, ${starts}: ${[covers, daily && `${daily} kcal${protein ? ` y ${protein} g de proteína` : ''} al día`].filter(Boolean).join(', ')}.`,
    covers && empty.length ? `${empty.length === 1 ? `Del ${WEEK[empty[0]! - 1]}` : `De ${listed(empty.map((day) => WEEK[day - 1]!))}`} no pone nada.` : '',
    ctx.files && file ? `${ctx.files.length > 1 ? 'Los originales están' : 'El original está'} en tu Drive, en la carpeta Dieta.` : '',
    diet.active ? 'Es la que está en marcha.' : '',
    diet.author ? `Te la dio ${diet.author}.` : '',
    diet.illegible?.length ? `No se leía bien ${listed(diet.illegible)}: dime cuánto es y lo corrijo, no me lo invento.` : '',
    allergenWarning(watchedIn(meals.map(({ text }) => text).join(' '), readCuerpo(ctx.docs).allergens ?? [])),
  ];
  const first = from > today(ctx) ? from : today(ctx);
  return { result: { guardada: diet.name, comidas: meals.length, activa: Boolean(diet.active), ...(diet.author ? { autor: diet.author } : {}), ...(diet.illegible?.length ? { no_se_lee: diet.illegible, preguntale: true } : {}), resumen: done.filter(Boolean).join(' ') }, cards: [{ kind: 'diet', title: capital(sayDay(first, today(ctx))), from: first, to: first }], done: done.filter(Boolean).join(' ') };
}

/** Puts something in the place of what there was, only on the days he says. */
function swap(meals: DietMeal[], change: Dish, now: string[]): DietMeal[] {
  const days = numbers(change.dias);
  if (change.otra_opcion) return [...meals, written(change)];
  const hit = meals.filter((meal) => (!change.momento || meal.moment === change.momento) && common(meal.days, days).length && (!change.en_vez_de || likeness(meal.text, change.en_vez_de) >= 0.6));
  if (change.en_vez_de && !hit.length) throw new ToolError(`No veo «${change.en_vez_de}» en su dieta. Hay: ${now.join('; ')}.`);
  if (!hit.length || (!change.en_vez_de && change.que?.trim())) {
    // The whole moment changes: one new line, and what was there stays on the other days.
    return [...clear(meals, hit, days), ...(change.que?.trim() ? [written(change)] : [])];
  }
  // Each one in the place of the old one: its moment, and only the days that change.
  const next = hit.map((meal) => {
    const shared = common(meal.days, days);
    return { ...written({ ...change, momento: meal.moment }), days: shared.length === 7 ? [] : shared };
  });
  const once = next.filter(({ moment, days: on }, i) => next.findIndex((other) => other.moment === moment && other.days.join() === on.join()) === i);
  return [...clear(meals, hit, days), ...(change.que?.trim() ? once : [])];
}
const clear = (meals: DietMeal[], hit: DietMeal[], days: number[]): DietMeal[] =>
  meals.flatMap((meal) => {
    if (!hit.includes(meal)) return [meal];
    const rest = EVERY.filter((day) => common(meal.days, [day]).length && !common(days, [day]).length);
    return rest.length ? [{ ...meal, days: rest }] : [];
  });

/** The one in force or, when none is, the next one. */
const current = ({ diets }: Food, ctx: ToolContext): Diet | undefined => lookOne(today(ctx), { meals: [], diets }, ctx.timeZone).diet ?? [...diets].sort((a, b) => a.from.localeCompare(b.from)).find(({ from }) => from > today(ctx));
const NONE = 'No tiene ninguna dieta guardada: la puede mandar en una foto o un PDF, o dictarla. Si lo que quiere es saber qué comer, busca en recetas.';

async function change(args: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const diet = current(food, ctx);
  if (!diet) throw new ToolError(NONE);
  const { nombre, desde, hasta, kcal_dia, proteina_dia_g, notas, comidas = [] } = args;
  let meals = diet.meals;
  for (const item of comidas) meals = swap(meals, item, diet.meals.filter(({ moment }) => !item.momento || moment === item.momento).map(({ days, text }) => `${sayDays(days)}, ${text}`).slice(0, 14));
  const patch = {
    ...(nombre?.trim() ? { name: nombre.trim().slice(0, 80) } : {}),
    ...(desde ? { from: dayFor(desde, ctx) } : {}),
    ...(hasta ? { until: dayFor(hasta, ctx) } : {}),
    ...(kcal_dia ? { kcal: kcal_dia } : {}),
    ...(proteina_dia_g ? { protein: proteina_dia_g } : {}),
    ...(notas?.trim() ? { notes: notas.trim().slice(0, 1000) } : {}),
  };
  if (!comidas.length && !Object.keys(patch).length) throw new ToolError('Falta qué hay que cambiar de su dieta.');
  const saved = await saveDiet(ctx.docs, { ...diet, ...patch, meals });
  const parts = comidas.map(({ dias, momento, que, kcal, en_vez_de, otra_opcion }) => {
    const where = `${dias?.length || !en_vez_de ? sayDays(numbers(dias)) : ''}${momento ? ` ${MOMENTS[momento].to}` : ''}`.trim();
    if (!que?.trim()) return `fuera ${en_vez_de ? dish(en_vez_de) : (MOMENTS[momento!]?.the ?? 'eso')}${en_vez_de && where ? ` ${where}` : en_vez_de ? '' : ` ${sayDays(numbers(dias))}`}`;
    return `${where ? `${where}, ` : ''}${otra_opcion ? 'también ' : ''}${dish(que)}${en_vez_de ? ` en vez de ${dish(en_vez_de)}` : ''}${kcal ? `, unas ${about(kcal)} kcal` : ''}`;
  });
  if (kcal_dia || proteina_dia_g) parts.push(`${[kcal_dia && `${about(kcal_dia)} kcal`, proteina_dia_g && `${proteina_dia_g} g de proteína`].filter(Boolean).join(' y ')} al día`);
  if (desde) parts.push(`empieza ${sayDay(saved.from, today(ctx))}`);
  if (hasta) parts.push(`acaba ${sayDay(saved.until!, today(ctx))}`);
  if (nombre?.trim()) parts.push(`se llama «${saved.name}»`);
  const done = `Cambiado en tu dieta: ${parts.join('; ') || 'las notas'}.`;
  return { result: { resumen: done }, done };
}

/** What he is meant to eat a day and, if it is today, what he has left. */
function look({ cuando, momento }: Args, food: Food, ctx: ToolContext): ToolOutcome {
  if (!food.diets.length) throw new ToolError(NONE);
  const when = cuando ? understandWhen(cuando, around(ctx)) : null;
  if (cuando && !when) throw new ToolError(`No entiendo «${cuando}» como un día.`);
  const day = when ? dayOf(when.at, ctx.timeZone) : today(ctx);
  const [look, now] = [lookOne(day, food, ctx.timeZone), day === today(ctx)];
  const name = capital(sayDay(day, today(ctx)));
  const cards: Card[] = [{ kind: 'diet', title: name, from: day, to: day, ...(momento ? { moment: momento } : {}) }];
  const planned = look.slots.filter(({ options, moment }) => options.length && (!momento || moment === momento));
  const result = {
    dia: name,
    dieta: look.diet?.name, ...(look.diet?.author ? { autor: look.diet.author } : {}), ...(look.diet?.active ? { activa: true } : {}),
    toca: planned.map(({ moment, options, eaten }) => ({
      momento: MOMENTS[moment].name.toLowerCase(),
      opciones: options.map(({ text, kcal, protein }) => ({ que: withHomeMeasures(text, readCuerpo(ctx.docs).prefs), kcal, proteina_g: protein })),
      ...(eaten.length ? { ya_ha_comido: eaten.map(({ text }) => text) } : {}),
    })),
    ...(look.plan ? { previsto_kcal: Math.round(look.plan.kcal), previsto_proteina_g: Math.round(look.plan.protein), lleva_kcal: Math.round(look.ate.kcal), lleva_proteina_g: Math.round(look.ate.protein), ...(look.blank ? { comidas_sin_proteina_apuntada: look.blank } : {}) } : {}),
    ...(look.diet?.notes ? { notas: look.diet.notes } : {}),
  };
  const say = (done: string): ToolOutcome => ({ result: { resumen: done, ...result }, cards: planned.length ? cards : [], ...(finer(ctx.said.replace(cuando ?? '', '')) ? {} : { done }) });
  if (!look.diet) {
    const next = current(food, ctx);
    return say(next && next.from > day ? `Tu dieta «${next.name}» empieza ${sayDay(next.from, today(ctx))}.` : `${name} no hay ninguna dieta en marcha.`);
  }
  if (!planned.length) return say(`${name} tu dieta no tiene nada ${momento ? MOMENTS[momento].to : 'puesto'}.`);
  if (momento) {
    const [{ options, eaten }] = planned as [DayLook['slots'][number]];
    const [one] = options;
    const what = options.length > 1 ? `puedes elegir: ${either(options)}` : `te toca ${dish(one!.text, 200)}${one!.kcal ? `, unas ${about(one!.kcal)} kcal` : ''}`;
    return say(`${now ? '' : `${name}, `}${now ? capital(MOMENTS[momento].to) : MOMENTS[momento].to} ${what}.${now && eaten.length ? ` Ya has apuntado ${listed(eaten.map(({ text }) => dish(text, 50)))}.` : ''}`);
  }
  const left = now ? planned.filter(({ eaten }) => !eaten.length) : planned;
  if (!left.length) return say(`Ya has comido todo lo de hoy. ${soFar(look)}`);
  // On the screen the whole menu is below: lunch and dinner are what he is asking for.
  const main = left.filter(({ moment }) => ctx.channel !== 'web' || moment === 'comida' || moment === 'cena');
  const parts = (main.length ? main : left).map(({ moment, options }) => `${MOMENTS[moment].to}, ${either(options, true)}`);
  return say(`${now && left.length < planned.length ? 'Te queda' : `${name} te toca`}: ${parts.join('; ')}.${look.ate.kcal ? ` ${soFar(look)}` : ''}`);
}

const NO_DIET_YET = 'No tengo tu dieta para compararlo: mándame una foto o un PDF y la guardo.';

function compare({ cuando }: Args, food: Food, ctx: ToolContext): ToolOutcome {
  let { days, label } = period(cuando ?? 'esta semana', ctx);
  // On a Monday morning the week has nothing to tell yet.
  if (!cuando && !days.some(({ noted }) => noted)) ({ days, label } = period('la semana pasada', ctx));
  const { noted, whole, ate, plan, over, under, close, moments, weekdays, foods } = sumUp(days);
  const done = `${tell(days, label, ctx.now, ctx.timeZone)}${noted && days.length > 1 && !food.diets.length ? ` ${NO_DIET_YET}` : ''}`;
  const drift = (kcal: number, times: number) => `${kcal > 0 ? '+' : ''}${Math.round(kcal / times)} kcal de media, ${times} ${times === 1 ? 'vez' : 'veces'}`;
  const rounded = ({ kcal, protein }: { kcal: number; protein: number }) => ({ kcal: Math.round(kcal), ...(protein ? { proteina_g: Math.round(protein) } : {}) });
  const each = ({ day, ate: eaten, fair, missing, blank }: DayLook) => {
    const compared = fair ? `, ${away(fair.ate.kcal - fair.plan.kcal, '')}` : '';
    const lost = missing.length ? ` (falta ${listed(missing.map((moment) => MOMENTS[moment].the))})` : '';
    return `${sayDay(day, today(ctx))}: ${Math.round(eaten.kcal)} kcal y ${blank ? 'al menos ' : ''}${Math.round(eaten.protein)} g${compared}${lost}`;
  };
  return {
    result: {
      resumen: done,
      dias_con_algo: noted,
      dias_completos: whole.length,
      ...(noted ? { media_al_dia: rounded(ate) } : {}),
      ...(plan ? { previsto_al_dia: rounded(plan), dias: { por_encima: over, por_debajo: under, en_su_sitio: close } } : {}),
      ...(moments.length ? { por_momento: Object.fromEntries(moments.map(({ what, kcal, times }) => [MOMENTS[what].name, drift(kcal, times)])) } : {}),
      ...(weekdays.length && days.length > 7 ? { por_dia_de_la_semana: Object.fromEntries(weekdays.map(({ what, kcal, times }) => [WEEK[what - 1], drift(kcal, times)])) } : {}),
      ...(foods.length ? { lo_que_mas_suma: foods.slice(0, 5).map(({ what, times, kcal }) => ({ que: what, veces: times, kcal_de_mas: Math.round(kcal) })) } : {}),
      cada_dia: days.filter((day) => day.noted).slice(-31).map(each),
    },
    cards: noted ? [{ kind: 'diet', title: label, from: days[0]!.day, to: days.at(-1)!.day }] : [],
    ...(finer(ctx.said.replace(cuando ?? '', '')) ? {} : { done }),
  };
}


// ---------------------------------------------------------------- phase 4: proposals, menu, substitutions

async function activate(args: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const diet = args.cual ? [...food.diets].reverse().find(({ name }) => likeness(name, args.cual!) >= 0.6) : current(food, ctx);
  if (!diet) throw new ToolError(food.diets.length ? `¿Cuál? Tiene: ${food.diets.map(({ name }) => name).join('; ')}.` : NONE);
  const saved = await activateDiet(ctx.docs, diet.id);
  const done = `La dieta en marcha es «${saved.name}»${saved.author ? `, la de ${saved.author}` : ''}. Las demás se quedan guardadas.`;
  return { result: { resumen: done, activa: saved.name }, done };
}

/** A diet of the nutritionist of the team: written in her Drive folder and proposed. It never replaces the real plan alone. */
async function proposeDiet(args: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit) return { result: { limite_salud: limit }, done: limit };
  const meals = (args.comidas ?? []).filter(({ que }) => que?.trim()).map(written);
  if (!meals.length && !args.kcal_dia) throw new ToolError('Falta la dieta que propones: sus comidas o, por lo menos, las kcal al día.');
  const who = personaOf(ctx, 'nutricionista').name;
  const diet = await saveDiet(ctx.docs, {
    name: (args.nombre?.trim() || `Propuesta de ${who}`).slice(0, 80),
    from: today(ctx),
    ...(args.kcal_dia ? { kcal: args.kcal_dia } : {}),
    ...(args.proteina_dia_g ? { protein: args.proteina_dia_g } : {}),
    meals,
    ...(args.notas?.trim() ? { notes: args.notas.trim().slice(0, 1000) } : {}),
    author: who,
    authorKind: 'especialista',
    savedAt: ctx.now.toISOString(),
    source: 'propia',
  });
  // Her own folder in Drive: she creates and edits there freely; deleting or touching outside asks.
  let file: { id: string; url: string } | undefined;
  if (!own(ctx).demo && ctx.google === 'connected') {
    try {
      const folder = await herFolder(ctx.docs, 'Dieta');
      const text = [`${diet.name} — propuesta de ${who}, ${today(ctx)}`, diet.kcal ? `${diet.kcal} kcal al día` : '', ...meals.map((meal) => `${MOMENTS[meal.moment].name} (${sayDays(meal.days)}): ${meal.text}`), diet.notes ?? ''].filter(Boolean).join('\n');
      const saved = await put(ctx.docs, { name: `${today(ctx)} ${diet.name}.txt`, parents: [folder.id] }, { bytes: new TextEncoder().encode(text), type: 'text/plain' });
      file = { id: saved.id, url: saved.webViewLink };
      await saveDiet(ctx.docs, { ...diet, file });
    } catch {
      file = undefined;
    }
  }
  const base = current(food, ctx);
  const proposal = await addProposal(ctx, {
    kind: 'dieta',
    who,
    text: `Poner en marcha «${diet.name}»${diet.kcal ? ` (${thousands(diet.kcal)} kcal al día)` : ''} en vez de ${base ? `«${base.name}»${base.author ? `, la de ${base.author}` : ''}` : 'la de ahora'}.`,
    detail: 'Es una propuesta: el plan base manda hasta que digas que sí.',
    dietId: diet.id,
  });
  const done = `Te he preparado «${diet.name}»${file ? ' y está en tu Drive, en la carpeta Dieta' : ''}. No sustituye a ${base ? `«${base.name}»` : 'tu dieta'} hasta que me digas que sí: queda como propuesta.`;
  return { result: { propuesta: proposal.text, dieta: diet.name, ...(file ? { en_drive: file.url } : {}) }, done };
}

/** The weekly menu in his calendar, once: putting it again replaces the same week's entries. */
async function menuCalendar(args: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const diet = current(food, ctx);
  if (!diet) throw new ToolError(NONE);
  const nextWeek = /proxima|siguiente/.test(fold(args.cuando ?? ctx.said));
  const monday = addDays(mondayOf(today(ctx)), nextWeek ? 7 : 0);
  const events = menuWeek(diet, monday);
  if (!events.length) throw new ToolError('Esa semana tu dieta no tiene comidas puestas, así que no hay menú que poner en el calendario.');
  const before = readCuerpo(ctx.docs).menuSync;
  if (before?.dietId === diet.id && before.week === monday) for (const id of before.events) await own(ctx).calendar.remove(id).catch(() => undefined);
  const ids: string[] = [];
  for (const event of events) {
    const start = instant(event.day, event.hour, event.minute, ctx.timeZone);
    const made = await own(ctx).calendar.add({ title: event.title, start: start.toISOString(), end: new Date(start.getTime() + 30 * 60_000).toISOString(), notes: `Menú de tu dieta «${diet.name}»` });
    ids.push(made.id);
  }
  await editCuerpo(ctx, (doc) => ({ ...doc, menuSync: { dietId: diet.id, week: monday, events: ids, at: ctx.now.toISOString() } }));
  const done = `Puesto en tu calendario el menú de ${nextWeek ? 'la semana que viene' : 'esta semana'}: ${ids.length} comidas, de ${sayDay(monday, today(ctx))} al ${sayDay(addDays(monday, 6), today(ctx))}.`;
  return { result: { resumen: done, eventos: ids.length, semana: monday }, done };
}

/** A substitution checked by arithmetic, proposed before it touches the plan (98). */
async function substitute(args: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit) return { result: { limite_salud: limit }, done: limit };
  const diet = current(food, ctx);
  const from = args.de ?? {};
  const to = args.por ?? {};
  if (!from.que || !to.que) throw new ToolError('Falta qué se cambia y por qué: de.que y por.que, con sus kcal y proteína.');
  const inDiet = diet?.meals.find((meal) => likeness(meal.text, from.que!) >= 0.6);
  const checked = substitution(
    { kcal: from.kcal ?? inDiet?.kcal ?? 0, protein: from.proteina_g ?? inDiet?.protein, grams: from.gramos },
    { kcal: to.kcal ?? 0, protein: to.proteina_g, grams: to.gramos },
  );
  const hits = watchedIn(to.que, readCuerpo(ctx.docs).allergens ?? []);
  const warning = allergenWarning(hits);
  if (!checked.equivalent) return { result: { equivalente: false, por_que: checked.why, ...(warning ? { ojo_alergenos: warning } : {}) }, done: `${checked.why}${warning ? ` ${warning}` : ''}` };
  const who = personaOf(ctx, 'nutricionista').name;
  const text = `Cambiar ${from.que.toLowerCase()} por ${to.que.toLowerCase()}${checked.grams ? ` (${checked.grams} g)` : ''} en tu dieta.`;
  if (diet && inDiet)
    await addProposal(ctx, { kind: 'sustitucion', who, text, detail: checked.why, swap: { dietId: diet.id, from: inDiet.text, to: capital(to.que), kcal: checked.kcal, protein: checked.protein } });
  const done = `${checked.why} Te lo dejo como propuesta: tu dieta no cambia hasta que digas que sí.${warning ? ` ${warning}` : ''}`;
  return { result: { equivalente: true, propuesta: text, kcal: checked.kcal, ...(checked.protein === undefined ? {} : { proteina_g: checked.protein }), ...(warning ? { ojo_alergenos: warning } : {}) }, done };
}

/** Calories from how his weight really moves: a proposal with its reasons, never applied alone (39). */
async function calorieAdjust({ altura_cm, nacio, sexo, actividad, peso_kg }: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit) return { result: { limite_salud: limit }, done: limit };
  const who = personaOf(ctx, 'nutricionista').name;
  if (altura_cm || nacio || sexo || actividad) await setPrefs(ctx, { ...(altura_cm ? { heightCm: altura_cm } : {}), ...(nacio ? { born: nacio } : {}), ...(sexo ? { sex: sexo } : {}), ...(actividad ? { activity: actividad } : {}) });
  const diet = current(food, ctx);
  if (!diet?.kcal) {
    const done = await proposeStart(own(ctx), who, peso_kg);
    return { result: { por_donde_empezar: done }, done };
  }
  const days = lookAt(addDays(today(ctx), -27), today(ctx), food, ctx.timeZone);
  const whole = days.filter((day) => day.whole);
  const intake = whole.length ? whole.reduce((sum, day) => sum + day.ate.kcal, 0) / whole.length : 0;
  const weights = await weightsOf(own(ctx));
  const [first, last] = [weights.find(({ day }) => day >= addDays(today(ctx), -42)), weights.at(-1)];
  const proposal = calorieProposal({
    planKcal: diet.kcal,
    intakeKcal: intake,
    days: whole.length,
    weightFrom: first?.kg,
    weightTo: last?.kg,
    weightDays: first && last ? daysBetween(first.day, last.day) : 0,
    goal: readCuerpo(ctx.docs).prefs?.goal,
  });
  if (!proposal) {
    const done = `Con lo que hay no te propongo cambiar las ${thousands(diet.kcal)} kcal: hacen falta unas dos semanas de peso y diez días completos comiendo cerca del plan, y que el peso se mueva contra tu objetivo. Tu plan sigue como está.`;
    return { result: { propuesta: null, dias_completos: whole.length, pesos: weights.length }, done };
  }
  await addProposal(ctx, { kind: 'kcal', who, text: `Pasar de ${thousands(proposal.from)} a ${thousands(proposal.to)} kcal al día.`, detail: proposal.why, kcal: proposal.to });
  return { result: { propuesta: proposal.why, de_kcal: proposal.from, a_kcal: proposal.to }, done: proposal.why };
}

async function remove({ cual }: Args, food: Food, ctx: ToolContext): Promise<ToolOutcome> {
  const diet = cual ? [...food.diets].reverse().find(({ name }) => likeness(name, cual) >= 0.6) : current(food, ctx);
  if (!diet) throw new ToolError(food.diets.length ? `¿Cuál? Tiene: ${food.diets.map(({ name, from }) => `${name}, desde ${sayDay(from, today(ctx))}`).join('; ')}.` : 'No tiene ninguna dieta guardada.');
  await deleteDiet(ctx.docs, diet.id);
  const done = `Quitada la dieta «${diet.name}». Lo que has comido sigue apuntado.`;
  return { result: { resumen: done, se_puede_deshacer: true }, done };
}

// ---------------------------------------------------------------- the tools

const KCAL = { type: 'integer', minimum: 0, maximum: 10_000 };
const PROTEIN = { type: 'integer', minimum: 0, maximum: 1000 };
const MOMENT = { type: 'string', enum: ORDER };
const EATEN = {
  que: { type: 'string', description: 'Con las cantidades que diga' },
  momento: { ...MOMENT, description: 'Solo si dice cuál. «He comido» a secas no lo dice' },
  cuando: { type: 'string', description: 'Sus palabras, si no es de ahora: «ayer por la noche»' },
  kcal: { ...KCAL, description: 'Aproximadas, siempre: calcula tú una ración normal' },
  proteina_g: { ...PROTEIN, description: 'Igual' },
};

export const dietaTools: HelenTool[] = [
  {
    name: 'comidas',
    description: 'Lo que ha comido o bebido, también si manda la foto de un plato: lo apunta, lo corrige, lo borra y lo enseña. Ni le riñas ni le digas que coma menos.',
    status: 'Con lo que has comido',
    when: eating,
    parameters: {
      type: 'object',
      properties: {
        apuntar: { type: 'array', maxItems: 10, items: { type: 'object', properties: { ...EATEN, segun_dieta: { type: 'boolean', description: 'Ha comido lo que le tocaba: se copia de su dieta' }, estado: { type: 'string', enum: ['segun_plan', 'cambiada', 'saltada'], description: 'saltada: se la ha saltado; cambiada: comió otra cosa en su lugar' } }, required: ['kcal', 'proteina_g'] } },
        corregir: { type: 'object', description: 'Algo ya apuntado: «no, eran dos huevos». Solo lo que cambia', properties: { cual: { type: 'string', description: 'Palabras de la que es. Sin él, la última' }, ...EATEN } },
        ver: { type: 'string', description: 'Periodo con sus palabras: «hoy», «esta semana»' },
        borrar: { type: 'string', description: 'Palabras de la que sobra, o «la última»' },
      },
    },
    run: diary,
  },
  {
    name: 'dieta',
    description:
      'Su dieta: lo que le toca comer cada día y cómo va contra lo que ha comido. guardar: una nueva, de la foto o el PDF de un menú semanal o de lo que dicta, con su autor y la que está en marcha; si una cantidad no se lee, ponla en no_se_lee. El plan de la persona real manda: lo tuyo va como propuesta (proponer, sustituir, ajuste_kcal), nunca aplicado solo. Ni le riñas ni le digas que coma menos.',
    status: 'Con tu dieta',
    when: eating,
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['guardar', 'ver', 'cambiar', 'comparar', 'quitar', 'activar', 'proponer', 'menu_calendario', 'sustituir', 'ajuste_kcal'], description: 'cambiar: algo de la que tiene. activar: cuál está en marcha. proponer: una dieta tuya, como propuesta, nunca sustituyendo el plan base sola. menu_calendario: poner el menú semanal en su calendario, solo si lo pide. sustituir: comprobar por cálculo si un cambio es equivalente. ajuste_kcal: proponer cuántas kcal, según su evolución real o, si nadie se las ha puesto, por dónde empezar' },
        comidas: {
          type: 'array',
          description: 'Al guardar, todas, sin saltarte ninguna. Al cambiar, solo lo que cambia',
          items: {
            type: 'object',
            properties: {
              dias: { type: 'array', items: { type: 'string', enum: DAYS }, description: 'Vacío: todos' },
              momento: MOMENT,
              que: { type: 'string', description: 'El plato entero con sus cantidades. Otra línea solo si es otra opción. Al cambiar, vacío si se quita' },
              kcal: { ...KCAL, description: 'Las que ponga o, si no, aproximadas' },
              proteina_g: PROTEIN,
              en_vez_de: { type: 'string', description: 'Al cambiar: palabras de lo que sustituye. Sin él, todo lo de ese momento' },
              otra_opcion: { type: 'boolean', description: 'Al cambiar: se añade sin quitar nada' },
            },
          },
        },
        nombre: { type: 'string' },
        desde: { type: 'string', description: 'Sus palabras: «el lunes». Sin él, hoy' },
        hasta: { type: 'string' },
        kcal_dia: { ...KCAL, description: 'Solo si lo pone o lo dice' },
        proteina_dia_g: PROTEIN,
        notas: { type: 'string', description: 'Lo que diga aparte de las comidas: agua, suplementos, cosas a evitar' },
        cuando: { type: 'string', description: 'Al ver, el día; al comparar, el periodo. Sus palabras' },
        momento: { ...MOMENT, description: 'Al ver, si pregunta solo por uno: «qué ceno»' },
        cual: { type: 'string', description: 'Al quitar o activar una que no es la de ahora' },
        autor: { type: 'string', maxLength: 80, description: 'Quién le dio la dieta, si se sabe: «la nutricionista», «mi madre»' },
        quien: { type: 'string', enum: ['nutricionista', 'madre', 'otra', 'propia'], description: 'De quién viene, para la precedencia' },
        activa: { type: 'boolean', description: 'Solo false si es para guardarla sin ponerla en marcha' },
        no_se_lee: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 160 }, description: 'Cantidades que no se leen en la foto: se le pregunta, no se inventan' },
        altura_cm: { type: 'integer', minimum: 120, maximum: 230, description: 'En ajuste_kcal, esta y las cuatro siguientes, solo lo que diga él: «1,80» es 180' },
        nacio: { type: 'integer', minimum: 1920, maximum: 2020, description: 'El año' },
        sexo: { type: 'string', enum: ['hombre', 'mujer'] },
        actividad: { type: 'string', enum: ['poca', 'ligera', 'media', 'alta'], description: 'Ejercicio a la semana: casi nada, 1-3 días, 3-5 o más' },
        peso_kg: { type: 'number', minimum: 30, maximum: 300 },
        de: { type: 'object', description: 'Al sustituir: lo que hay ahora', properties: { que: { type: 'string', maxLength: 160 }, kcal: KCAL, proteina_g: PROTEIN, gramos: { type: 'number', minimum: 1, maximum: 5000 } } },
        por: { type: 'object', description: 'Al sustituir: lo nuevo, con sus cifras', properties: { que: { type: 'string', maxLength: 160 }, kcal: KCAL, proteina_g: PROTEIN, gramos: { type: 'number', minimum: 1, maximum: 5000 } } },
      },
      required: ['hacer'],
    },
    async run(args: Args, ctx) {
      const food = readFood(ctx.docs);
      if (args.hacer === 'guardar') return keep(args, food, ctx);
      if (args.hacer === 'cambiar') return change(args, food, ctx);
      if (args.hacer === 'quitar') return remove(args, food, ctx);
      if (args.hacer === 'activar') return activate(args, food, ctx);
      if (args.hacer === 'proponer') return proposeDiet(args, food, ctx);
      if (args.hacer === 'menu_calendario') return menuCalendar(args, food, ctx);
      if (args.hacer === 'sustituir') return substitute(args, food, ctx);
      if (args.hacer === 'ajuste_kcal') return calorieAdjust(args, food, ctx);
      return args.hacer === 'ver' ? look(args, food, ctx) : compare(args, food, ctx);
    },
  },
  {
    name: 'dieta_ok',
    description: 'Guarda la dieta leída de la foto que Eneko ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { hacer: { type: 'string' } } },
    async run(args: Args, ctx) {
      return keep({ ...args, hacer: 'guardar' }, readFood(ctx.docs), ctx, true);
    },
  },
];

// ---------------------------------------------------------------- what she says by herself

/** In the good morning: the main meals of the day. '' without a diet. */
export function dietMorning(ctx: ToolContext): string {
  const { slots } = lookOne(today(ctx), { meals: [], diets: readFood(ctx.docs).diets }, ctx.timeZone);
  const mains = slots.filter(({ moment }) => moment === 'comida' || moment === 'cena');
  return mains.length ? `${capital(mains.map(({ moment, options }) => `${MOMENTS[moment].to}, ${either(options, true)}`).join('; '))}.` : '';
}

/** At the end of the day: how it went, or what he has not said. Nothing to somebody who has stopped noting. */
export function dietNight(ctx: ToolContext): string {
  const days = lookAt(addDays(today(ctx), -3), today(ctx), readFood(ctx.docs), ctx.timeZone);
  const day = days.at(-1)!;
  if (!day.plan || !days.some(({ noted }) => noted)) return '';
  if (!day.noted) return 'Hoy no me has dicho qué has comido.';
  if (day.whole) return tell([day], 'Hoy', ctx.now, ctx.timeZone);
  return `Hoy llevas unas ${about(day.ate.kcal)} kcal de ${about(day.plan.kcal)}.${day.missing.length ? ` Me ${day.missing.length === 1 ? 'falta' : 'faltan'} ${listed(day.missing.map((moment) => MOMENTS[moment].the))}.` : ''}`;
}
