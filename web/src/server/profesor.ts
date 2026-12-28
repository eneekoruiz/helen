/**
 * la profesora's own document and workings (phase 5): the culture game, two-minute lessons, missions and levels,
 * role-play practice, the last visual explanation, and what the screens show. Gaps live with the quiz cards
 * (`quiz.ts`); habit strength and correlations are read from his notebooks and his days, never stored twice.
 */
import type { LogBook } from '../lib/contract.ts';
import { lookAt } from '../lib/diet.ts';
import { inOrder, mainField, towards, type Dated } from '../lib/logs.ts';
import {
  cleanVisual,
  correlations,
  CULTURE,
  gameRight,
  gameStats,
  gapPriority,
  habitStrength,
  habitWord,
  LESSONS,
  levelOf,
  missionsFor,
  nextLesson,
  noteGap,
  openGaps,
  pickGame,
  practiceSummary,
  routes,
  SCENARIOS,
  suspectedGaps,
  visualText,
  type GameAnswer,
  type Mission,
  type MissionKind,
  type PracticeError,
  type ProfesorView,
  type Scenario,
  type Series,
  type StudyEvent,
  type Visual,
} from '../lib/profesor.ts';
import { own } from './context.ts';
import { newId } from './crypto.ts';
import { readCuerpo } from './cuerpo.ts';
import { readFood } from './diet.ts';
import { lifeMode } from './equipo.ts';
import { everDone, sessions } from './gym.ts';
import { clockOf, readLogs } from './logs.ts';
import { dueCards, gapsOf, NO_QUIZ } from './quiz.ts';
import type { JournalEntry } from './recordatorios.ts';
import { readSpots } from './spots.ts';
import { addDays, dayOf, startOfDay } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
import { fold } from './when.ts';
import { PAUSING } from '../lib/equipo.ts';

export interface Practice {
  scenario: string;
  title: string;
  language: string;
  role: string;
  goal: string;
  focus: string[];
  turns: Array<{ who: 'leire' | 'eneko'; text: string }>;
  errors: PracticeError[];
  startedAt: string;
}

export interface ProfesorDoc {
  game: GameAnswer[];
  gameNow?: { queue: string[]; asked: number; right: number; at: string; category?: string };
  lessonsDone: string[];
  lessonNow?: string;
  missions: Mission[];
  events: StudyEvent[];
  practice?: Practice;
  visual?: Visual;
}
export const NO_PROFESOR: ProfesorDoc = { game: [], lessonsDone: [], missions: [], events: [] };

const read = (docs: Docs): ProfesorDoc => ({ ...NO_PROFESOR, ...docs.read('profesor', NO_PROFESOR) });
const save = (ctx: Pick<ToolContext, 'docs'>, how: (doc: ProfesorDoc) => ProfesorDoc) =>
  ctx.docs.update('profesor', NO_PROFESOR, (doc) => how({ ...NO_PROFESOR, ...doc }));
export const readProfesor = (ctx: Pick<ToolContext, 'docs'>): ProfesorDoc => read(ctx.docs);

/** Today's missions, made from what is pending the first time anyone looks. Old ones stay as history. */
export async function ensureMissions(ctx: ToolContext): Promise<Mission[]> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const doc = read(ctx.docs);
  if (doc.missions.some((mission) => mission.day === today)) return doc.missions.filter((mission) => mission.day === today);
  const stats = gameStats(doc.game);
  const made = missionsFor(today, {
    due: dueCards(ctx).length,
    gaps: openGaps(gapsOf(ctx)).length,
    weakCategory: stats.improve[0],
    nextLesson: nextLesson(doc.lessonsDone)?.title,
  });
  const after = await save(ctx, (old) => ({ ...old, missions: [...old.missions, ...made].slice(-90) }));
  return after.missions.filter((mission) => mission.day === today);
}

/** One thing done. Completing today's mission of that kind is marked here, once. */
export async function recordEvent(ctx: ToolContext, kind: MissionKind, xp: number, why: string): Promise<{ levelUp: boolean; mission?: Mission }> {
  await ensureMissions(ctx);
  const today = dayOf(ctx.now, ctx.timeZone);
  const before = levelOf(totalXp(read(ctx.docs))).level;
  let completed: Mission | undefined;
  const after = await save(ctx, (doc) => {
    const events = [...doc.events, { id: newId(), at: ctx.now.toISOString(), kind, xp, why }].slice(-400);
    const progress = events.filter((event) => event.kind === kind && dayOf(new Date(event.at), ctx.timeZone) === today).length;
    const missions = doc.missions.map((mission) => {
      if (mission.day === today && mission.kind === kind && !mission.doneAt && progress >= mission.target) {
        completed = { ...mission, doneAt: ctx.now.toISOString() };
        return completed;
      }
      return mission;
    });
    return { ...doc, events, missions };
  });
  return { levelUp: levelOf(totalXp(after)).level > before, ...(completed ? { mission: completed } : {}) };
}

const totalXp = (doc: ProfesorDoc): number =>
  doc.events.reduce((sum, event) => sum + event.xp, 0) + doc.missions.filter(({ doneAt }) => doneAt).reduce((sum, mission) => sum + mission.xp, 0);

const celebration = (done: { levelUp: boolean; mission?: Mission }, doc: ProfesorDoc): string =>
  `${done.mission ? ` Misión cumplida: ${done.mission.title} (+${done.mission.xp} XP).` : ''}${done.levelUp ? ` ¡Nivel ${levelOf(totalXp(doc)).level}!` : ''}`;

// ---------------------------------------------------------------- culture game (point 8)

export async function startGame(ctx: ToolContext, category = '', count = 5): Promise<string> {
  const doc = read(ctx.docs);
  const picked = pickGame(doc.game, count, ctx.now.getTime(), category);
  if (!picked.length) throw new ToolError(category ? `No tengo preguntas de ${category} en mi banco. Categorías: ${[...new Set(CULTURE.map(({ category: name }) => name))].join(', ')}.` : 'Mi banco de cultura general está vacío.');
  await save(ctx, (old) => ({ ...old, gameNow: { queue: picked.map(({ id }) => id), asked: 0, right: 0, at: ctx.now.toISOString(), ...(category ? { category } : {}) } }));
  const first = picked[0]!;
  return `Cultura general, ${picked.length} preguntas${category ? ` de ${first.category}` : ''}. Pregunta 1 de ${picked.length} (${first.category}): ${first.q}`;
}

export async function answerGame(ctx: ToolContext, said: string): Promise<string> {
  const doc = read(ctx.docs);
  const now = doc.gameNow;
  const question = CULTURE.find(({ id }) => id === now?.queue[0]);
  if (!now || !question) throw new ToolError('No hay ninguna ronda de cultura general en marcha. Di «juego de cultura general» y empezamos.');
  const right = gameRight(question, said);
  const after = await save(ctx, (old) => ({
    ...old,
    game: [...old.game, { id: question.id, category: question.category, right, at: ctx.now.toISOString() }].slice(-500),
    gameNow: { ...now, queue: now.queue.slice(1), asked: now.asked + 1, right: now.right + Number(right), at: ctx.now.toISOString() },
  }));
  const verdict = right ? `Bien: ${question.a}. ${question.why}` : `No: era ${question.a}. ${question.why}`;
  const next = CULTURE.find(({ id }) => id === after.gameNow!.queue[0]);
  if (next) return `${verdict}\n\nPregunta ${after.gameNow!.asked + 1} de ${after.gameNow!.asked + after.gameNow!.queue.length} (${next.category}): ${next.q}`;
  const { asked, right: ok } = after.gameNow!;
  await save(ctx, (old) => ({ ...old, gameNow: undefined }));
  const done = await recordEvent(ctx, 'juego', 10 + ok * 2, `Ronda de cultura general: ${ok} de ${asked}`);
  const stats = gameStats(read(ctx.docs).game);
  const improve = stats.improve.length ? ` Punto de mejora: ${stats.improve[0]}. La próxima ronda cargará ahí.` : '';
  return `${verdict}\n\nRonda terminada: ${ok} de ${asked}. En total llevas ${stats.right} de ${stats.asked}.${improve}${celebration(done, read(ctx.docs))}`;
}

export const gameOpen = (ctx: Pick<ToolContext, 'docs'>): boolean => Boolean(read(ctx.docs).gameNow?.queue.length);

// ---------------------------------------------------------------- lessons (point 97)

export async function startLesson(ctx: ToolContext, route = '', id = ''): Promise<string> {
  const doc = read(ctx.docs);
  const lesson = id ? LESSONS.find((one) => one.id === id) : nextLesson(doc.lessonsDone, route);
  if (!lesson) throw new ToolError(route ? `Esa ruta está terminada o no existe. Rutas: ${routes().map(({ route: name }) => name).join(', ')}.` : 'Has terminado todas las lecciones que tengo. Pídeme profundizar en alguna o una ronda de juego.');
  await save(ctx, (old) => ({ ...old, lessonNow: lesson.id }));
  const questions = lesson.questions.map(({ q, options }, i) => `${i + 1}. ${q}\n${options.map((option, j) => `   ${'abc'[j]}) ${option}`).join('\n')}`).join('\n');
  return `Lección de 2 minutos, ruta ${lesson.route}: «${lesson.title}».\n\n${lesson.body}\n\nPara comprobar que ha quedado:\n${questions}\nContesta con las letras, por ejemplo «1b 2a».`;
}

export async function answerLesson(ctx: ToolContext, answers: number[]): Promise<string> {
  const doc = read(ctx.docs);
  const lesson = LESSONS.find(({ id }) => id === doc.lessonNow);
  if (!lesson) throw new ToolError('No hay ninguna lección esperando respuestas. Di «lección de 2 minutos» y te doy una.');
  if (answers.length < lesson.questions.length) throw new ToolError(`Faltan respuestas: son ${lesson.questions.length} preguntas.`);
  const marked = lesson.questions.map((question, i) => ({ ...question, ok: answers[i] === question.answer }));
  const ok = marked.filter(({ ok: right }) => right).length;
  const passed = ok >= Math.ceil(lesson.questions.length / 2);
  await save(ctx, (old) => ({
    ...old,
    lessonNow: undefined,
    lessonsDone: passed && !old.lessonsDone.includes(lesson.id) ? [...old.lessonsDone, lesson.id] : old.lessonsDone,
  }));
  const lines = marked.map(({ q, options, answer, why, ok: right }) => `${right ? 'Bien' : `No: ${'abc'[answer]}) ${options[answer]}`}. ${why} (${q})`);
  if (!passed) return `${lines.join('\n')}\n\n${ok} de ${lesson.questions.length}: esta lección se queda pendiente para otro día, sin prisa.`;
  const done = await recordEvent(ctx, 'leccion', 15, `Lección «${lesson.title}»`);
  const next = nextLesson(read(ctx.docs).lessonsDone, lesson.route) ?? nextLesson(read(ctx.docs).lessonsDone);
  return `${lines.join('\n')}\n\nLección hecha: «${lesson.title}».${next ? ` Siguiente en la ruta: «${next.title}» (${next.route}).` : ' Ruta terminada.'} Si quieres profundizar, dilo.${celebration(done, read(ctx.docs))}`;
}

export async function deepenLesson(ctx: ToolContext, id = ''): Promise<string> {
  const doc = read(ctx.docs);
  const lesson = LESSONS.find((one) => one.id === (id || doc.lessonsDone.at(-1) || doc.lessonNow));
  if (!lesson) throw new ToolError('Todavía no hay lección que profundizar. Empieza una de 2 minutos.');
  return `Para profundizar en «${lesson.title}»: ${lesson.deeper}`;
}

// ---------------------------------------------------------------- role-play (point 65)

export async function startPractice(ctx: ToolContext, wanted: string): Promise<string> {
  const scenario: Scenario | undefined =
    SCENARIOS.find(({ id }) => id === wanted) ??
    SCENARIOS.find(({ title, language }) => fold(title).includes(fold(wanted)) || fold(language) === fold(wanted)) ??
    SCENARIOS.find(({ kind }) => (wanted === 'idioma' || wanted === 'dificil') && kind === wanted);
  if (!scenario)
    throw new ToolError(`¿Qué practicamos? Idiomas: ${SCENARIOS.filter(({ kind }) => kind === 'idioma').map(({ title }) => title).join('; ')}. Conversaciones difíciles: ${SCENARIOS.filter(({ kind }) => kind === 'dificil').map(({ title }) => title).join('; ')}.`);
  await save(ctx, (old) => ({
    ...old,
    practice: {
      scenario: scenario.id,
      title: scenario.title,
      language: scenario.language,
      role: scenario.role,
      goal: scenario.goal,
      focus: scenario.focus,
      turns: [{ who: 'leire', text: scenario.open }],
      errors: [],
      startedAt: ctx.now.toISOString(),
    },
  }));
  return `Práctica: ${scenario.title}. Yo hago de ${scenario.role}; tu objetivo: ${scenario.goal.toLowerCase()}. Te corrijo sobre la marcha, una cosa cada vez (${scenario.focus.join(', ')}), sin cortar la escena. Di «terminamos la práctica» cuando quieras el resumen.\n\n— ${scenario.open}`;
}

/** Records his turn and the correction the model spotted; the scene itself is talked in the chat or live voice. */
export async function practiceTurn(ctx: ToolContext, said: string, error?: PracticeError): Promise<string> {
  const doc = read(ctx.docs);
  if (!doc.practice) throw new ToolError('No hay ninguna práctica en marcha. Di qué quieres practicar: un idioma o una conversación difícil.');
  const after = await save(ctx, (old) => ({
    ...old,
    practice: old.practice
      ? {
          ...old.practice,
          turns: [...old.practice.turns, { who: 'eneko' as const, text: said.slice(0, 1000) }].slice(-60),
          errors: error?.said && error?.better ? [...old.practice.errors, { said: error.said.slice(0, 200), better: error.better.slice(0, 200), why: (error.why ?? '').slice(0, 200) }].slice(-30) : old.practice.errors,
        }
      : undefined,
  }));
  const practice = after.practice!;
  return `Turno ${practice.turns.filter(({ who }) => who === 'eneko').length} de la práctica (${practice.language}). Sigue en tu papel de ${practice.role}, en ${practice.language}, una o dos frases; corrige solo si hay un error de ${practice.focus.join(', ')}, en una línea breve antes de seguir la escena. Objetivo de Eneko: ${practice.goal}.`;
}

export async function endPractice(ctx: ToolContext): Promise<string> {
  const doc = read(ctx.docs);
  const practice = doc.practice;
  if (!practice) throw new ToolError('No hay ninguna práctica en marcha.');
  const turns = practice.turns.filter(({ who }) => who === 'eneko').length;
  await save(ctx, (old) => ({ ...old, practice: undefined }));
  // What he kept getting wrong becomes a gap with its topic, so it comes back in reviews.
  if (practice.errors.length) {
    const subject = practice.language === 'español' ? 'Conversaciones' : `Idiomas (${practice.language})`;
    await ctx.docs.update('quiz', NO_QUIZ, (quiz) => ({
      ...quiz,
      gaps: practice.errors.reduce(
        (gaps, error) => noteGap(gaps, { id: newId, at: ctx.now.toISOString(), subject, topic: practice.focus[0] ?? practice.title, related: practice.focus.slice(1) }, 'fallo'),
        quiz.gaps ?? [],
      ),
    }));
  }
  const done = turns ? await recordEvent(ctx, 'practica', 10 + Math.min(turns, 10), `Práctica: ${practice.title}`) : { levelUp: false };
  return `${practiceSummary(turns, practice.errors)}${practice.errors.length ? ' Lo que más se repitió queda apuntado como laguna para repasarlo.' : ''}${celebration(done, read(ctx.docs))}`;
}

export const practiceOpen = (ctx: Pick<ToolContext, 'docs'>): Practice | undefined => read(ctx.docs).practice;

// ---------------------------------------------------------------- visual explanations (point 43)

export async function keepVisual(ctx: ToolContext, value: unknown): Promise<string> {
  const visual = cleanVisual(value);
  if (!visual) throw new ToolError('Esa explicación visual no se sostiene: hace falta una tabla con columnas y filas, un diagrama con nodos, una línea de pasos o una comparación de dos lados.');
  await save(ctx, (old) => ({ ...old, visual }));
  return `${visualText(visual)}\n(Queda en pantalla, en Control, Universidad, como datos que se dibujan; sin imágenes de fuera.)`;
}

// ---------------------------------------------------------------- habits and correlations (points 45, 46)

/** One variable per notebook: its main column added up by day, or how many times he noted it. Missing days are zero. */
function seriesOf(ctx: ToolContext, books: LogBook[]): Series[] {
  const today = dayOf(ctx.now, ctx.timeZone);
  const from = addDays(today, -89);
  const clock = clockOf(ctx);
  return books
    .flatMap((book) => {
      const entries = inOrder(book, clock).filter(({ day }) => day >= from && day <= today);
      if (entries.length < 8) return [];
      const field = mainField(book);
      const days = new Map<string, number>();
      for (let day = entries[0]!.day; day <= today; day = addDays(day, 1)) days.set(day, 0);
      for (const entry of entries) {
        const value = field ? entry.values[field.key] : undefined;
        days.set(entry.day, (days.get(entry.day) ?? 0) + (typeof value === 'number' ? value : field ? 0 : 1));
      }
      return [{ about: fold(book.name), name: field ? `${book.name} (${field.name.toLowerCase()})` : `${book.name} (veces)`, days }];
    })
    .slice(0, 12);
}

/** How he was, slept, moved, drank and ate each day: what he has told her and what his phone counts. Only days with a figure. */
function daysOf(ctx: ToolContext, moods: JournalEntry[]): Series[] {
  const { docs, timeZone } = ctx;
  const today = dayOf(ctx.now, timeZone);
  const from = addDays(today, -89);
  const { health } = readSpots(ctx);
  const food = lookAt(from, today, readFood(docs), timeZone).filter(({ whole }) => whole);
  const trained = new Set(sessions(everDone(own(ctx)), timeZone).map(({ day }) => day));
  const first = [...trained].sort().find((day) => day >= from);
  const gym: Array<[string, number]> = [];
  for (let day = first; day && day <= today; day = addDays(day, 1)) gym.push([day, Number(trained.has(day))]);
  const series: Array<[name: string, about: string, days: Array<[string, number | undefined]>]> = [
    ['Ánimo', 'animo', moods.map(({ data }) => [data.date, data.score])],
    ['Sueño', 'sueno', health.map(({ day, sleepMinutes }) => [day, sleepMinutes])],
    ['Pasos', 'pasos', health.map(({ day, steps }) => [day, steps])],
    ['Agua', 'agua', (readCuerpo(docs).water ?? []).map(({ day, ml }) => [day, ml])],
    ['Kcal', 'comida', food.map(({ day, ate }) => [day, ate.kcal])],
    ['Proteína', 'comida', food.filter(({ blank }) => !blank).map(({ day, ate }) => [day, ate.protein])],
    ['Gimnasio', 'gimnasio', gym],
  ];
  return series.map(([name, about, days]) => ({ name, about, days: new Map(days.filter((one): one is [string, number] => one[0] >= from && one[0] <= today && Number(one[1]) >= 0)) }));
}

/** His moods of the last three months, for what goes with what. Without them, the rest is compared all the same. */
export const recentMoods = (ctx: ToolContext): Promise<JournalEntry[]> =>
  own(ctx).store.journal.search({ kind: 'mood', from: startOfDay(addDays(dayOf(ctx.now, ctx.timeZone), -89), ctx.timeZone), limit: 200 }).catch(() => []);

export const whatGoesWithWhat = (ctx: ToolContext, moods: JournalEntry[]) => correlations([...daysOf(ctx, moods), ...seriesOf(ctx, readLogs(ctx.docs))], (day) => addDays(day, 1));

/** Whether the habit was kept that day: his goal if it is daily, otherwise that he noted something. */
function keptThatDay(book: LogBook, entries: Dated[], day: string): boolean {
  const ofDay = entries.filter((entry) => entry.day === day);
  if (book.goal?.per === 'day') {
    const value = towards(book, ofDay);
    return book.goal.way === 'al_menos' ? value >= book.goal.amount : ofDay.length > 0 && value <= book.goal.amount;
  }
  return ofDay.length > 0;
}

export function habitLines(ctx: ToolContext, books = readLogs(ctx.docs)): ProfesorView['habits'] {
  const today = dayOf(ctx.now, ctx.timeZone);
  const clock = clockOf(ctx);
  const mode = lifeMode(ctx);
  const pausedFrom = mode && PAUSING.has(mode.kind) ? dayOf(new Date(mode.since), ctx.timeZone) : undefined;
  return books
    .filter(({ entries }) => entries.length >= 5)
    .map((book) => {
      const entries = inOrder(book, clock);
      const first = entries[0]!.day;
      const days: boolean[] = [];
      for (let day = first; day <= today; day = addDays(day, 1)) {
        if (pausedFrom && day >= pausedFrom) continue; // viaje/exámenes/enfermo: the habit pauses, it does not decay
        if (day === today && !keptThatDay(book, entries, day)) continue; // today is not over yet
        days.push(keptThatDay(book, entries, day));
      }
      const strength = habitStrength(days.slice(-90));
      return {
        book: book.name,
        strength,
        word: habitWord(strength),
        streakNote: pausedFrom ? 'en pausa por tu modo: no decae' : 'un mal día apenas lo mueve',
      };
    })
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 8);
}

// ---------------------------------------------------------------- the view

export function profesorView(ctx: ToolContext, moods: JournalEntry[] = []): ProfesorView {
  const doc = read(ctx.docs);
  const gaps = gapsOf(ctx);
  const today = dayOf(ctx.now, ctx.timeZone);
  const missions = doc.missions
    .filter((mission) => mission.day === today)
    .map((mission) => ({
      ...mission,
      progress: doc.events.filter((event) => event.kind === mission.kind && dayOf(new Date(event.at), ctx.timeZone) === today).length,
    }));
  const next = nextLesson(doc.lessonsDone);
  return {
    gaps: openGaps(gaps).slice(0, 10).map((gap) => ({ ...gap, priority: gapPriority(gap) })),
    suspected: suspectedGaps(gaps).slice(0, 10),
    game: gameStats(doc.game),
    level: levelOf(totalXp(doc)),
    missions,
    lessons: {
      done: doc.lessonsDone.length,
      total: LESSONS.length,
      routes: routes().map(({ route, lessons }) => ({ route, done: lessons.filter(({ id }) => doc.lessonsDone.includes(id)).length, total: lessons.length })),
      ...(next ? { next: { id: next.id, route: next.route, title: next.title } } : {}),
    },
    habits: habitLines(ctx),
    correlations: whatGoesWithWhat(ctx, moods),
    ...(doc.visual ? { visual: doc.visual } : {}),
    ...(doc.practice ? { practice: { title: doc.practice.title, language: doc.practice.language, turns: doc.practice.turns.filter(({ who }) => who === 'eneko').length } } : {}),
  };
}
