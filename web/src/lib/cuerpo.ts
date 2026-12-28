/**
 * Nutritionist and coach, the sums: substitutions checked by arithmetic, plate
 * estimates, progression, alternatives, the muscle map, sleep debt, calorie proposals, the weekly menu,
 * recipes read from a page and the guided workout. Pure and shared by server and screens, so the guided
 * workout can run on the phone without connection and say the same as the server.
 *
 * Written from scratch for phase 4: no code from AGPL/GPL projects (openGym, NutriTrace, Mealie) was read.
 * The rule over all of it: the real person's plan rules. la nutricionista and el coach propose; nothing here applies a
 * change by itself, and illness, medication, allergies, injuries or odd symptoms go to the doctor.
 */
import type { BodyPrefs, Diet, GuidedExercise, GuidedSession, HealthDay, Meal, MealPart, Moment, RecipeSummary, UsualDish, WatchedAllergen } from './contract.ts';
import { allergenWarning, watchedIn } from './alimentos.ts';
import { MOMENTS, ORDER, weekday } from './diet.ts';

/** Lowercase without accents, for matching words however they were typed or dictated. */
export const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const has = (text: string, words: string[]): string | undefined => {
  const said = ` ${plain(text)} `;
  return words.find((word) => said.includes(` ${plain(word)} `) || said.includes(` ${plain(word)}s `));
};

// ---------------------------------------------------------------- health limit

/** What cannot wait: it is not a question of diets. */
const URGENT = /\b(?:dolor (?:en el |de )?pecho|me duele el pecho|(?:falta|no me llega) (?:de |el )?aire|no puedo respirar|me ahogo|(?:me he|me acabo de) (?:desmay|marear? y ca)|anafila|se me (?:hincha|esta hinchando|ha hinchado) (?:la |el )?(?:cara|labio|lengua|garganta|boca))/;
/** Eating almost nothing, or getting rid of what has been eaten, is not adjusted: it is looked after. */
const EATING = /\b(?:(?:no (?:he )?|sin )com(?:o|ido|er)(?: nada)? (?:desde hace|en|durante|hace) (?:\d+|dos|tres|cuatro|cinco|varios|muchos) dias|(?:\d+|dos|tres|cuatro|cinco|varios) dias (?:sin comer|de ayuno|en ayunas)|ayuno de (?:\d+|dos|tres|cuatro|cinco|varios) dias|(?:me provoco|provocarme) (?:el )?vomit|vomit\w* (?:lo que|despues de) com|laxantes? para (?:adelgazar|perder)|(?:me doy|tengo) atracones|perder (?:[3-9]|\d\d) (?:kilos|kg) (?:en|a la) (?:una |1 )?semana)/;
const HEALTH: Array<[RegExp, string]> = [
  [/\b(enferm|fiebre|infeccion|virus|gripe|covid|vomit|diarrea|mareo|mareado|desmay|palpitacion|sangr|hinchazon|erupcion|urticaria)/, 'síntomas'],
  [/\b(medicament|medicina|medicacion|pastilla|antibiotico|insulina|metformina|antidepresivo|ansiolitico|sintrom|anticoagulante|warfarina|corticoide|tratamiento medico)/, 'medicación'],
  [/\b(lesion|esguince|tendinitis|rotura|fractura|contractura|dolor (en|de) (la |el )?(rodilla|hombro|espalda|codo|muneca|tobillo|cadera|cuello)|me duele)/, 'una lesión o un dolor'],
  [/\b(alergia|alergico|alergica|celiac|intolerancia (grave|severa))/, 'una alergia'],
  [/\b(embaraz|lactancia|diabet|prediabet|hipertens|colesterol alto|tiroid|anemia|insuficiencia renal|problemas? de rinon|trastorno aliment|anorexi|bulimi|depresion)/, 'una condición de salud'],
];

/**
 * When adjusting diet or training would be practising medicine: she says it plainly and sends him to the
 * doctor instead. Watching an allergen he names is fine; changing his plan because of one is not.
 */
export function healthLimit(text: string): string | null {
  const said = plain(text);
  if (URGENT.test(said)) return 'Eso no es cosa de la dieta ni del entreno. Si te está pasando ahora, llama al 112.';
  if (EATING.test(said)) return 'Con eso no te ajusto nada: comer casi nada o echar lo que comes te hace daño, aunque ahora no lo notes. Cuéntaselo a alguien de confianza y a tu médico, y si hoy te encuentras mal, llama al 112. Si quieres, lo hablamos.';
  const found = HEALTH.find(([words]) => words.test(said));
  return found ? `Ahí hay ${found[1]} de por medio: no te ajusto la dieta ni el entreno por eso. Dilo claro a tu médico o a tu nutricionista y que lo decidan ellos; yo sigo llevando la cuenta de lo que me digas.` : null;
}

// ---------------------------------------------------------------- substitutions checked by arithmetic (98)

export interface Nutrients {
  kcal: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  grams?: number;
}
export interface Substitution {
  /** How much of the new one matches the old one's kcal. */
  grams?: number;
  kcal: number;
  protein?: number;
  /** True only when the sums say so: the same kcal and the protein within 20% (or 5 g). Without the protein of both, nobody knows. */
  equivalent: boolean;
  why: string;
}

/**
 * Changing one food for another is arithmetic, not an opinion: scale the new one to the old one's kcal
 * (by grams when both are known) and check the protein still lands near. Without figures it says so.
 */
export function substitution(from: Nutrients, to: Nutrients): Substitution {
  if (!from.kcal || !to.kcal) return { kcal: to.kcal || 0, equivalent: false, why: 'Sin las kcal de los dos no puedo comprobar que sean equivalentes: te lo dejo como idea, no como cambio hecho.' };
  const grams = from.grams && to.grams ? Math.round((to.grams * from.kcal) / to.kcal) : undefined;
  const protein = to.protein === undefined ? undefined : Math.round((to.protein * from.kcal) / to.kcal);
  const known = from.protein !== undefined && protein !== undefined;
  const equivalent = known && Math.abs(protein - from.protein!) <= Math.max(5, from.protein! * 0.2);
  const amount = grams ? `${grams} g` : 'la cantidad que sume lo mismo';
  const kcal = Math.round(from.kcal);
  return {
    ...(grams ? { grams } : {}),
    kcal,
    ...(protein === undefined ? {} : { protein }),
    equivalent,
    why: equivalent
      ? `Con ${amount} sumas unas ${kcal} kcal y ${protein} g de proteína, cerca de los ${from.protein} g de antes: equivalente según las cuentas.`
      : known
        ? `Para igualar las kcal harían falta ${amount}, pero la proteína quedaría en ${protein} g frente a ${from.protein} g: no es equivalente, es otro plato.`
        : `Con ${amount} sumas las mismas ${kcal} kcal, pero no sé la proteína de ${from.protein === undefined && protein === undefined ? 'ninguno de los dos' : from.protein === undefined ? 'lo de antes' : 'lo nuevo'}: no te digo que sea equivalente.`,
  };
}

// ---------------------------------------------------------------- plate estimate (101) and label (39)

export interface Estimate extends Nutrients {
  parts: MealPart[];
  /** Some of the parts do not say their protein: there is at least that much. */
  partial?: true;
  /** The honest range of an estimate by eye: ±15%. */
  low: number;
  high: number;
}

/** A plate broken down part by part, oil and sauces included when he says them. Always an estimate. */
export function estimate(parts: MealPart[]): Estimate {
  const sum = (field: 'kcal' | 'protein' | 'carbs' | 'fat') => Math.round(parts.reduce((total, part) => total + (part[field] ?? 0), 0));
  /** Not said is not zero. */
  const known = (field: 'protein' | 'carbs' | 'fat') => (parts.some((part) => part[field] !== undefined) ? { [field]: sum(field) } : {});
  const kcal = sum('kcal');
  const partial = parts.some((part) => part.kcal && part.protein === undefined);
  return { parts, kcal, ...known('protein'), ...known('carbs'), ...known('fat'), ...(partial ? { partial: true as const } : {}), low: Math.round(kcal * 0.85), high: Math.round(kcal * 1.15) };
}

/** What a label says per 100 g, for what he actually eats. The label is read by the model; the sum is here. */
export function fromLabel(per100: Nutrients, grams: number): Nutrients {
  const ratio = grams / 100;
  const scale = (value?: number) => (value === undefined ? undefined : Math.round(value * ratio));
  return { kcal: scale(per100.kcal) ?? 0, protein: scale(per100.protein), carbs: scale(per100.carbs), fat: scale(per100.fat), grams };
}

/** The usual dishes, learnt from confirmed meals: the same name three times is one of his. */
export function learnUsual(usual: UsualDish[], meal: Pick<Meal, 'text' | 'kcal' | 'protein' | 'carbs' | 'fat' | 'at'>, id: string): UsualDish[] {
  if (!meal.kcal) return usual;
  const key = plain(meal.text);
  const there = usual.find((dish) => plain(dish.name) === key);
  const next: UsualDish = there
    ? { ...there, kcal: Math.round((there.kcal * there.times + meal.kcal) / (there.times + 1)), times: there.times + 1, lastAt: meal.at }
    : { id, name: meal.text, kcal: meal.kcal, protein: meal.protein, carbs: meal.carbs, fat: meal.fat, times: 1, lastAt: meal.at };
  return [...usual.filter((dish) => dish !== there), next].sort((a, b) => b.times - a.times).slice(0, 60);
}
export const usualDishes = (usual: UsualDish[]): UsualDish[] => usual.filter(({ times }) => times >= 3);

// ---------------------------------------------------------------- progression (35) and alternatives (57)

export interface SessionLike {
  day: string;
  /** `rir`: how many more he could have done. */
  sets: Array<{ kilos: number; reps?: number; rir?: number }>;
}
export interface Progression {
  exercise: string;
  from: number;
  to: number;
  why: string;
}

export interface Target {
  kilos: number;
  /** At least these, in every set with that weight. */
  reps: number;
  why: string;
  /** The weight changes. */
  goes?: 'sube' | 'baja';
}
/** He works between these repetitions. */
const [BOTTOM, TOP] = [8, 12];
/** What the plates and the machines let him add: little with little weight. */
const stepOf = (kilos: number): number => (kilos >= 80 ? 5 : kilos >= 10 ? 2.5 : 1);
const kg = (kilos: number): string => `${kilos.toLocaleString('es-ES', { maximumFractionDigits: 2 })} kg`;

/**
 * What to aim for next time, by double progression: first more repetitions with the same weight and, when every set gets
 * to the top without being at his limit, a little more weight. Two days below the bottom, a little less. It only advises.
 */
export function nextTarget([last, before]: SessionLike[]): Target | null {
  const heaviest = (session?: SessionLike) => {
    const sets = session?.sets.filter(({ reps }) => reps) ?? [];
    const kilos = Math.max(0, ...sets.map((set) => set.kilos));
    // The lighter ones before were to warm up.
    const work = sets.filter((set) => set.kilos === kilos);
    const spare = work.flatMap(({ rir }) => (rir === undefined ? [] : [rir]));
    return work.length ? { kilos, reps: Math.min(...work.map(({ reps }) => reps!)), spare: spare.length ? Math.min(...spare) : undefined } : null;
  };
  const [now, then] = [heaviest(last), heaviest(before)];
  if (!now) return null;
  const { kilos, reps, spare } = now;
  if (!kilos) return { kilos: 0, reps: reps + 1, why: `La última vez hiciste ${reps}: una más por serie.` };
  if (reps >= TOP) {
    if (spare === 0) return { kilos, reps: TOP, why: `Llegaste a ${reps} con ${kg(kilos)}, pero al límite. Repítelo y, si te sobra alguna, subes.` };
    return { kilos: kilos + stepOf(kilos), reps: BOTTOM, goes: 'sube', why: `Llegaste a ${reps} en todas con ${kg(kilos)}: toca subir a ${kg(kilos + stepOf(kilos))}, con ${BOTTOM} como mínimo.` };
  }
  if (reps < BOTTOM && then && then.kilos === kilos && then.reps < BOTTOM && reps <= then.reps) {
    const less = Math.max(stepOf(kilos), kilos - stepOf(kilos));
    return { kilos: less, reps: BOTTOM, goes: 'baja', why: `Dos días sin llegar a ${BOTTOM} con ${kg(kilos)}: baja a ${kg(less)} y vuelve a subir desde ahí.` };
  }
  return { kilos, reps: reps + 1, why: `La última vez hiciste ${reps} con ${kg(kilos)}: el mismo peso y una más.` };
}
/** «60 kg por 11 o más». */
export const sayTarget = ({ kilos, reps }: Pick<Target, 'kilos' | 'reps'>): string => `${kilos ? `${kg(kilos)} por ${reps}` : `${reps} repeticiones`} o más`;

/** When the next time is with more weight. He confirms it, and a bad day or an injury stops it. */
export function progression(exercise: string, sessions: SessionLike[]): Progression | null {
  const next = nextTarget(sessions);
  return next?.goes === 'sube' ? { exercise, from: Math.max(...sessions[0]!.sets.map(({ kilos }) => kilos)), to: next.kilos, why: `${exercise}. ${next.why}` } : null;
}

/** Our own exercise catalogue: muscle, equipment and what to do when the machine is busy (57, 58). */
export interface ExerciseInfo {
  name: string;
  muscles: string[];
  equipment: string;
  alternatives: string[];
  technique: string;
}
export const EXERCISES: ExerciseInfo[] = [
  { name: 'press banca', muscles: ['pecho', 'tríceps', 'hombro'], equipment: 'barra', alternatives: ['press con mancuernas', 'press en máquina', 'fondos', 'flexiones'], technique: 'Omóplatos juntos y pies firmes; la barra baja al pecho, no al cuello, y sube sin rebotar.' },
  { name: 'press inclinado', muscles: ['pecho', 'hombro', 'tríceps'], equipment: 'mancuernas', alternatives: ['press inclinado en máquina', 'press banca', 'flexiones con pies elevados'], technique: 'Banco a unos 30 grados; muñecas rectas sobre los codos.' },
  { name: 'press militar', muscles: ['hombro', 'tríceps'], equipment: 'barra', alternatives: ['press de hombro con mancuernas', 'press en máquina', 'elevaciones laterales'], technique: 'Glúteos apretados y costillas abajo; la barra pasa cerca de la cara.' },
  { name: 'elevaciones laterales', muscles: ['hombro'], equipment: 'mancuernas', alternatives: ['elevaciones en polea', 'remo al mentón suave'], technique: 'Codos un poco doblados y sube hasta la altura del hombro, sin balanceo.' },
  { name: 'jalón al pecho', muscles: ['espalda', 'bíceps'], equipment: 'polea', alternatives: ['dominadas', 'remo en máquina', 'remo con mancuerna'], technique: 'Pecho arriba y la barra al pecho, codos hacia abajo y atrás.' },
  { name: 'dominadas', muscles: ['espalda', 'bíceps'], equipment: 'barra fija', alternatives: ['jalón al pecho', 'remo invertido', 'dominadas asistidas'], technique: 'Desde colgado, pecho a la barra sin patadas; baja del todo.' },
  { name: 'remo', muscles: ['espalda', 'bíceps'], equipment: 'barra o máquina', alternatives: ['remo con mancuerna', 'remo en polea baja', 'jalón al pecho'], technique: 'Espalda recta y tira con los codos pegados, sin encoger los hombros.' },
  { name: 'peso muerto', muscles: ['glúteo', 'femoral', 'espalda'], equipment: 'barra', alternatives: ['peso muerto rumano', 'hip thrust', 'buenos días suave'], technique: 'Barra pegada a las piernas, espalda neutra y empuja el suelo; si duele la espalda, para.' },
  { name: 'sentadilla', muscles: ['cuádriceps', 'glúteo', 'femoral'], equipment: 'barra', alternatives: ['prensa', 'sentadilla goblet', 'zancadas', 'sentadilla en máquina'], technique: 'Rodillas en la dirección de los pies y pecho arriba; baja hasta donde mantengas la espalda neutra.' },
  { name: 'prensa', muscles: ['cuádriceps', 'glúteo'], equipment: 'máquina', alternatives: ['sentadilla goblet', 'zancadas', 'extensión de cuádriceps'], technique: 'Pies firmes en la plataforma y no bloquees las rodillas arriba.' },
  { name: 'zancadas', muscles: ['cuádriceps', 'glúteo'], equipment: 'mancuernas', alternatives: ['sentadilla búlgara', 'prensa', 'step-up'], technique: 'Paso largo y torso casi recto; la rodilla sigue al pie.' },
  { name: 'hip thrust', muscles: ['glúteo', 'femoral'], equipment: 'barra', alternatives: ['puente de glúteo', 'peso muerto rumano', 'patada en polea'], technique: 'Mentón abajo y aprieta el glúteo arriba un segundo.' },
  { name: 'curl de bíceps', muscles: ['bíceps'], equipment: 'mancuernas', alternatives: ['curl en polea', 'curl con barra', 'curl martillo'], technique: 'Codos quietos junto al cuerpo, sin balancear la espalda.' },
  { name: 'tríceps en polea', muscles: ['tríceps'], equipment: 'polea', alternatives: ['fondos', 'press cerrado', 'extensión con mancuerna'], technique: 'Codos pegados y solo se mueve el antebrazo.' },
  { name: 'fondos', muscles: ['pecho', 'tríceps', 'hombro'], equipment: 'paralelas', alternatives: ['press banca', 'flexiones', 'tríceps en polea'], technique: 'Baja hasta que el brazo quede paralelo al suelo, sin encoger el cuello.' },
  { name: 'gemelo', muscles: ['gemelo'], equipment: 'máquina', alternatives: ['gemelo de pie con mancuerna', 'gemelo en prensa'], technique: 'Pausa arriba y abajo, recorrido completo.' },
  { name: 'abdominales', muscles: ['abdomen'], equipment: 'suelo', alternatives: ['plancha', 'crunch en polea', 'elevación de piernas'], technique: 'Exhala al subir y no tires del cuello.' },
  { name: 'plancha', muscles: ['abdomen'], equipment: 'suelo', alternatives: ['abdominales', 'plancha lateral'], technique: 'Cuerpo en línea, glúteos apretados y respira.' },
  { name: 'flexiones', muscles: ['pecho', 'tríceps', 'hombro'], equipment: 'suelo', alternatives: ['press banca', 'press con mancuernas', 'fondos'], technique: 'Cuerpo recto y codos a unos 45 grados del torso.' },
];

export const exerciseInfo = (name: string): ExerciseInfo | undefined => {
  const said = plain(name);
  return EXERCISES.find((info) => said.includes(plain(info.name)) || plain(info.name).includes(said)) ??
    EXERCISES.find((info) => info.muscles.some((muscle) => said.includes(plain(muscle))));
};

/** When the machine is busy: same muscle, whatever is free, in his routine first if it is there. */
export function alternative(name: string, inRoutine: string[] = []): { exercise: string; alternatives: string[]; why: string } {
  const info = exerciseInfo(name);
  if (!info) return { exercise: name, alternatives: [], why: `De «${name}» no tengo claro qué músculo trabaja: dime qué máquina era o qué querías trabajar y te busco otra cosa.` };
  const mine = inRoutine.filter((one) => plain(one) !== plain(name) && info.alternatives.some((alt) => plain(one).includes(plain(alt)) || plain(alt).includes(plain(one))));
  const alternatives = [...new Set([...mine, ...info.alternatives])].slice(0, 4);
  return { exercise: info.name, alternatives, why: `Para ${info.muscles[0]}, en vez de ${info.name}: ${alternatives.join(', ')}.${mine.length ? ' La primera la tienes en tu rutina.' : ''}` };
}

// ---------------------------------------------------------------- muscle map (58)

export interface MuscleState {
  muscle: string;
  lastDay?: string;
  daysAgo?: number;
  setsWeek: number;
  state: 'recuperado' | 'en recuperación' | 'olvidado' | 'sin datos';
}

/** Which muscles have worked, which are recovering and which he is forgetting. From his own sets. */
export function muscleMap(history: Array<{ exercise: string; sessions: SessionLike[] }>, today: string): MuscleState[] {
  const muscles = [...new Set(EXERCISES.flatMap(({ muscles }) => muscles))];
  const days = (from: string) => Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000);
  return muscles.map((muscle) => {
    let lastDay: string | undefined;
    let setsWeek = 0;
    for (const { exercise, sessions } of history) {
      if (!exerciseInfo(exercise)?.muscles.includes(muscle)) continue;
      for (const session of sessions) {
        if (!lastDay || session.day > lastDay) lastDay = session.day;
        if (days(session.day) < 7 && session.day <= today) setsWeek += session.sets.length;
      }
    }
    if (!lastDay) return { muscle, setsWeek: 0, state: 'sin datos' as const };
    const ago = days(lastDay);
    return { muscle, lastDay, daysAgo: ago, setsWeek, state: ago >= 10 ? ('olvidado' as const) : ago <= 1 ? ('en recuperación' as const) : ('recuperado' as const) };
  });
}

// ---------------------------------------------------------------- sleep debt (59)

export interface SleepDebt {
  nights: number;
  averageMinutes: number;
  debtMinutes: number;
  targetMinutes: number;
}

/** Against the hours he says he needs. Only counted nights count: a missing night is not a sleepless one. */
export function sleepDebt(health: HealthDay[], targetHours = 8, nights = 7): SleepDebt | null {
  const counted = health.filter(({ sleepMinutes }) => sleepMinutes !== undefined).slice(-nights);
  if (!counted.length) return null;
  const target = Math.round(targetHours * 60);
  const total = counted.reduce((sum, day) => sum + (day.sleepMinutes ?? 0), 0);
  return { nights: counted.length, averageMinutes: Math.round(total / counted.length), debtMinutes: Math.max(0, target * counted.length - total), targetMinutes: target };
}
export const sayMinutes = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`);

// ---------------------------------------------------------------- calories from real evolution (39)

export interface CalorieProposal {
  from: number;
  to: number;
  why: string;
}

/**
 * If he eats close to the plan and his weight still moves away from his goal, propose a small step the
 * other way. It needs weeks of both, it is clamped, and it is only a proposal: the plan base rules
 * until he (or his nutritionist) says yes.
 */
export function calorieProposal(input: { planKcal: number; intakeKcal: number; days: number; weightFrom?: number; weightTo?: number; weightDays?: number; goal?: BodyPrefs['goal'] }): CalorieProposal | null {
  const { planKcal, intakeKcal, days, weightFrom, weightTo, weightDays = 0, goal = 'mantener' } = input;
  if (!planKcal || days < 10 || weightFrom === undefined || weightTo === undefined || weightDays < 14) return null;
  if (Math.abs(intakeKcal - planKcal) > planKcal * 0.1) return null; // He is not eating the plan: adjusting it proves nothing.
  const perWeek = ((weightTo - weightFrom) / weightDays) * 7;
  const wanted = goal === 'perder' ? -0.4 : goal === 'ganar' ? 0.25 : 0;
  const off = perWeek - wanted;
  if (Math.abs(off) < 0.15) return null;
  // About 7,700 kcal per kilo: the daily step that would cancel the drift, kept small.
  const step = Math.max(100, Math.min(300, Math.round(Math.abs((off * 7700) / 7) / 50) * 50));
  const to = planKcal + (off > 0 ? -step : step);
  return {
    from: planKcal,
    to,
    why: `Llevas ${days} días comiendo cerca del plan (unas ${Math.round(intakeKcal)} kcal de ${planKcal}) y el peso se mueve ${perWeek > 0 ? '+' : ''}${perWeek.toFixed(2)} kg por semana, con objetivo de ${goal}. Te propongo ${to} kcal al día en vez de ${planKcal}. Es una propuesta: tu plan manda hasta que tú o tu nutricionista digáis que sí.`,
  };
}

// ---------------------------------------------------------------- where to start without a plan

/** What an ordinary week adds to what a body spends at rest. */
const MOVES: Record<NonNullable<BodyPrefs['activity']>, number> = { poca: 1.2, ligera: 1.375, media: 1.55, alta: 1.725 };
export interface Start {
  kcal: number;
  protein: number;
  why: string;
}

/**
 * A figure to start with when nobody has given him one: the Mifflin-St Jeor equation times how much he moves. It is an
 * average of adults, so it only starts: from the second week his own weight rules (`calorieProposal`). Never below what
 * he spends at rest. In words when it is not for her to say: a minor, or somebody thin who wants to lose.
 */
export function startingPoint(input: { sex: 'hombre' | 'mujer'; age: number; heightCm: number; weightKg: number; activity: NonNullable<BodyPrefs['activity']>; goal?: BodyPrefs['goal'] }): Start | string {
  const { sex, age, heightCm, weightKg, activity, goal = 'mantener' } = input;
  if (age < 18) return 'Con menos de 18 años esa cuenta no vale: lo que necesitas lo tiene que mirar tu médico.';
  if (goal === 'perder' && weightKg / (heightCm / 100) ** 2 < 18.5) return 'Con tu altura y lo que pesas no te propongo comer menos: háblalo antes con tu médico.';
  const rest = 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'hombre' ? 5 : -161);
  const spent = rest * MOVES[activity];
  const kcal = Math.round(Math.max(rest, spent * { mantener: 1, perder: 0.85, ganar: 1.1 }[goal]) / 50) * 50;
  const protein = Math.round((weightKg * (activity === 'poca' ? 1 : 1.6)) / 5) * 5;
  return {
    kcal,
    protein,
    why: `Para empezar, unas ${kcal} kcal y ${protein} g de proteína al día, con objetivo de ${goal}: en reposo gastas unas ${Math.round(rest / 50) * 50} y con lo que te mueves, unas ${Math.round(spent / 50) * 50}. Es la media de gente como tú (fórmula de Mifflin-St Jeor), no una medida tuya: en dos semanas lo ajusto con tu peso, y si te lleva un nutricionista, manda lo suyo.`,
  };
}

// ---------------------------------------------------------------- weekly menu in the calendar (41)

const MENU_AT: Partial<Record<Moment, [number, number]>> = { desayuno: [9, 0], media_manana: [11, 30], comida: [14, 30], merienda: [18, 0], cena: [21, 30] };
export interface MenuEvent {
  day: string;
  moment: Moment;
  title: string;
  hour: number;
  minute: number;
}

/** The week's menu as calendar entries, from the diet in force that week. Alternatives go together. */
export function menuWeek(diet: Diet, monday: string): MenuEvent[] {
  const events: MenuEvent[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date(Date.parse(monday) + offset * 86_400_000).toISOString().slice(0, 10);
    if (day < diet.from || (diet.until && day > diet.until)) continue;
    for (const moment of ORDER) {
      const at = MENU_AT[moment];
      if (!at) continue;
      const options = diet.meals.filter((meal) => meal.moment === moment && (!meal.days.length || meal.days.includes(weekday(day))));
      if (!options.length) continue;
      events.push({ day, moment, title: `${MOMENTS[moment].name}: ${options.map(({ text }) => text).join(' o ')}`.slice(0, 200), hour: at[0], minute: at[1] });
    }
  }
  return events;
}

// ---------------------------------------------------------------- eating out: the menu photo (76)

export interface MenuOption extends Nutrients {
  name: string;
}
export function recommendMenu(options: MenuOption[], input: { leftKcal?: number; leftProtein?: number; watched?: WatchedAllergen[] }): Array<MenuOption & { why: string; allergens: string[] }> {
  const watched = input.watched ?? [];
  return options
    .map((option) => {
      const hits = watchedIn(option.name, watched);
      const fits = input.leftKcal === undefined || option.kcal <= input.leftKcal * 1.15;
      const protein = option.protein ?? 0;
      const score = (hits.some(({ sure }) => sure) ? -1000 : hits.length ? -500 : 0) + (fits ? 100 : -Math.abs(option.kcal - (input.leftKcal ?? option.kcal)) / 10) + protein;
      const why = hits.length
        ? allergenWarning(hits)
        : `${option.kcal ? `Unas ${option.kcal} kcal` : 'Sin cifra clara'}${protein ? ` y ${protein} g de proteína` : ''}${input.leftKcal !== undefined ? (fits ? ', entra en lo que te queda hoy' : `, se pasa de las ${input.leftKcal} kcal que te quedan`) : ''}. Estimación de carta, no de báscula.`;
      return { ...option, why, allergens: hits.map(({ name }) => name), score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ score: _score, ...option }) => option);
}

// ---------------------------------------------------------------- recipes from a link (40), our own importer

const decode = (text: string): string =>
  text
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, name: string) => {
      if (!name.startsWith('#')) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[name.toLowerCase()] ?? all;
      const code = Number(name[1]?.toLowerCase() === 'x' ? `0${name.slice(1)}` : name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const numberIn = (value: unknown): number => {
  const match = /(\d+(?:[.,]\d+)?)/.exec(String(value ?? ''));
  return match ? Number(match[1]!.replace(',', '.')) : 0;
};

/** "200 g de arroz", "2 huevos", "una cucharada de aceite" as an ingredient line. */
export function parseIngredient(line: string): { name: string; amount: number; unit: string } {
  const text = decode(line);
  const match = /^(\d+(?:[.,]\d+)?|½|¼|¾|un|una|dos|tres|cuatro)\s*(g|gr|gramos|kg|ml|l|litros?|cucharadas?|cucharaditas?|vasos?|tazas?|puñados?|unidades?)?\s*(?:de\s+)?(.+)$/i.exec(text);
  if (!match) return { name: text.slice(0, 120), amount: 0, unit: '' };
  const words: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4 };
  return { name: match[3]!.slice(0, 120), amount: words[match[1]!.toLowerCase()] ?? Number(match[1]!.replace(',', '.')), unit: (match[2] ?? '').toLowerCase() };
}

function recipeNode(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return value.map(recipeNode).find(Boolean) ?? null;
  if (!value || typeof value !== 'object') return null;
  const node = value as Record<string, unknown>;
  const type = node['@type'];
  if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) return node;
  return recipeNode(node['@graph']);
}

const instructionsOf = (value: unknown): string => {
  if (typeof value === 'string') return decode(value);
  if (Array.isArray(value)) return value.map(instructionsOf).filter(Boolean).join('\n');
  if (value && typeof value === 'object') {
    const node = value as Record<string, unknown>;
    return decode(String(node.text ?? node.name ?? '')) || instructionsOf(node.itemListElement);
  }
  return '';
};

/**
 * A recipe from a page he passed on: the structured data pages publish for search engines first
 * (schema.org/Recipe), and a plain reading of title and lists after that. Written here, from the
 * public standard; nothing copied from recipe managers.
 */
export function recipeFromHtml(html: string, url: string, id: string): RecipeSummary | null {
  for (const block of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block[1]!.trim());
    } catch {
      continue;
    }
    const node = recipeNode(parsed);
    if (!node) continue;
    const nutrition = (node.nutrition ?? {}) as Record<string, unknown>;
    const ingredients = (Array.isArray(node.recipeIngredient) ? node.recipeIngredient : []).map((line) => parseIngredient(String(line))).filter(({ name }) => name);
    const name = decode(String(node.name ?? ''));
    if (!name || !ingredients.length) continue;
    return {
      id,
      name: name.slice(0, 120),
      category: decode(String(node.recipeCategory ?? 'receta')).slice(0, 40) || 'receta',
      kcal: Math.round(numberIn(nutrition.calories)),
      protein: Math.round(numberIn(nutrition.proteinContent)),
      carbs: Math.round(numberIn(nutrition.carbohydrateContent)),
      fats: Math.round(numberIn(nutrition.fatContent)),
      ingredients: ingredients.slice(0, 60),
      instructions: instructionsOf(node.recipeInstructions).slice(0, 6000),
      tags: decode(String(node.keywords ?? '')).split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
      sourceUrl: url,
      servings: numberIn(node.recipeYield) || undefined,
    };
  }
  // No structured data: the title and the lists that look like ingredients and steps.
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').split(/[|–-]/)[0]!.trim();
  const items = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((match) => decode(match[1]!)).filter((line) => line.length > 2 && line.length < 160);
  const ingredients = items.filter((line) => /^\d|^(un|una|dos|tres)\b/i.test(line)).map(parseIngredient);
  if (!title || ingredients.length < 2) return null;
  return { id, name: title.slice(0, 120), category: 'receta', kcal: 0, protein: 0, carbs: 0, fats: 0, ingredients: ingredients.slice(0, 60), instructions: items.filter((line) => line.length > 40).slice(0, 20).join('\n').slice(0, 6000), tags: [], sourceUrl: url };
}

// ---------------------------------------------------------------- guided workout (36, 70)

export function guidedFrom(name: string, day: string, exercises: Array<{ name: string; sets: number; kilos?: number; reps?: number }>, restSeconds = 90, id = 'guiado'): GuidedSession {
  return {
    id,
    day,
    name,
    exercises: exercises.map((exercise): GuidedExercise => ({
      name: exercise.name,
      sets: Array.from({ length: Math.max(1, Math.min(10, exercise.sets)) }, () => ({ ...(exercise.kilos ? { kilos: exercise.kilos } : {}), ...(exercise.reps ? { reps: exercise.reps } : {}) })),
      restSeconds,
      alternative: alternative(exercise.name).alternatives[0],
    })),
    at: { exercise: 0, set: 0 },
    updatedAt: new Date().toISOString(),
  };
}

/** One set done: rest, then the next. Pure, so the phone can do it with no connection and queue the result. */
export function advanceGuided(session: GuidedSession, done: { kilos?: number; reps?: number }, now = new Date()): GuidedSession {
  const exercises = session.exercises.map((exercise, i) =>
    i !== session.at.exercise ? exercise : { ...exercise, sets: exercise.sets.map((set, j) => (j === session.at.set ? { ...set, ...done, done: true as const } : set)) },
  );
  const current = exercises[session.at.exercise]!;
  const nextSet = session.at.set + 1;
  if (nextSet < current.sets.length)
    return { ...session, exercises, at: { exercise: session.at.exercise, set: nextSet }, restUntil: new Date(now.getTime() + current.restSeconds * 1000).toISOString(), updatedAt: now.toISOString() };
  const nextExercise = session.at.exercise + 1;
  if (nextExercise < exercises.length)
    return { ...session, exercises, at: { exercise: nextExercise, set: 0 }, restUntil: new Date(now.getTime() + current.restSeconds * 1000).toISOString(), updatedAt: now.toISOString() };
  const { restUntil: _rest, ...rest } = session;
  return { ...rest, exercises, done: true, updatedAt: now.toISOString() };
}

/** Machine busy mid-workout: swap this exercise for its alternative, keeping the sets. */
export function swapGuided(session: GuidedSession, now = new Date()): GuidedSession {
  const current = session.exercises[session.at.exercise];
  if (!current?.alternative) return session;
  const exercises = session.exercises.map((exercise, i) => (i === session.at.exercise ? { ...exercise, name: exercise.alternative!, alternative: exercise.name } : exercise));
  return { ...session, exercises, updatedAt: now.toISOString() };
}
