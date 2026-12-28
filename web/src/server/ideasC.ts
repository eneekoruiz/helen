/**
 * Ideas C on the server (lote 9). One hidden document `ideasc`. Crosswords and the quiz are hers, made on the spot from her
 * own banks; the podcast is scripted from sourced headlines and read with her voice; a web he likes is read for its
 * structure and style only, and his AI builds his own version on his computer. Local news only ever shows with its source
 * and its day.
 */
import { spoken } from '../lib/dates.ts';
import {
  aboutTopic,
  addDaysTo,
  analyzeHtml,
  checkCrossword,
  clampFurniture,
  cleanText,
  CROSSWORD_THEMES,
  crosswordStreak,
  FURNITURE_KINDS,
  httpsUrl,
  isDay,
  localFeed,
  localKind,
  makeCrossword,
  normalizeWord,
  podcastDue,
  podcastScript,
  quizHistoryText,
  quizOfDay,
  quizResult,
  roomOverlaps,
  roomText,
  TOUR_STEPS,
  webProposal,
  type CrosswordProgress,
  type Furniture,
  type IdeasCView,
  type LocalItem,
  type LocalKind,
  type LocalSource,
  type PodcastEpisode,
  type PodcastShow,
  type PodcastSource,
  type QuizProfile,
  type QuizResult,
  type RoomPlan,
  type TourProgress,
  type WebClone,
} from '../lib/ideasC.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { pausing } from './equipo.ts';
import { headlines, readFeed, type Headline } from './extras/news.ts';
import { readPage } from './extras/page.ts';
import { newsQueue } from './hogar.ts';
import { featureGate } from './ideas.ts';
import { isOff } from './switches.ts';
import { plain } from '../lib/hogar.ts';
import { dayOf, wall } from './time.ts';
import { ToolError } from './tool.ts';

export { featureGate };

export interface IdeasCDoc {
  crossword?: CrosswordProgress[];
  quiz?: QuizResult[];
  shows?: PodcastShow[];
  episodes?: PodcastEpisode[];
  rooms?: RoomPlan[];
  webs?: WebClone[];
  localArea?: string;
  localSources?: LocalSource[];
  localItems?: LocalItem[];
  localCheckedDay?: string;
  tour?: TourProgress;
  told?: string[];
}
export const NO_IDEASC: IdeasCDoc = {};
export const readIdeasC = (ctx: Pick<Context, 'docs'>): IdeasCDoc => ctx.docs.read('ideasc', NO_IDEASC);
const edit = (ctx: Pick<Context, 'docs'>, change: (doc: IdeasCDoc) => IdeasCDoc) => ctx.docs.update('ideasc', NO_IDEASC, change);
const need = (value: unknown, question: string, max = 200): string => {
  const text = cleanText(value, max);
  if (!text) throw new ToolError(question);
  return text;
};
const list = (value: unknown, max = 20, each = 120): string[] =>
  (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((one) => cleanText(one, each))
    .filter(Boolean)
    .slice(0, max);
const todayOf = (ctx: Context): string => dayOf(ctx.now, ctx.timeZone);

// ---------------------------------------------------------------- the view

export function ideasCView(ctx: Context): IdeasCView {
  const today = todayOf(ctx);
  const doc = readIdeasC(ctx);
  const puzzle = makeCrossword(today);
  const progress = (doc.crossword ?? []).find(({ day, theme }) => day === today && theme === puzzle.theme);
  const showAnswers = Boolean(progress?.doneAt || progress?.revealed);
  const quiz = quizOfDay(today);
  return {
    crossword: {
      puzzle: {
        ...puzzle,
        entries: puzzle.entries.map(({ answer, ...entry }) => ({ ...entry, ...(showAnswers ? { answer } : {}) })),
      },
      ...(progress ? { progress } : {}),
      streak: crosswordStreak((doc.crossword ?? []).filter(({ doneAt }) => doneAt).map(({ day }) => day), today),
      doneDays: new Set((doc.crossword ?? []).filter(({ doneAt }) => doneAt).map(({ day }) => day)).size,
      themes: CROSSWORD_THEMES.map(({ id, name }) => ({ id, name })),
    },
    quiz: {
      today: quiz,
      ...((doc.quiz ?? []).find(({ day }) => day === today) ? { result: (doc.quiz ?? []).find(({ day }) => day === today) } : {}),
      history: [...(doc.quiz ?? [])].slice(-30).reverse(),
      historyText: quizHistoryText(doc.quiz ?? []),
    },
    podcast: { shows: doc.shows ?? [], episodes: [...(doc.episodes ?? [])].slice(-20).reverse() },
    rooms: (doc.rooms ?? []).map((plan) => ({ plan, warnings: roomOverlaps(plan), text: roomText(plan) })),
    webs: [...(doc.webs ?? [])].slice(-10).reverse(),
    local: { ...(doc.localArea ? { area: doc.localArea } : {}), sources: doc.localSources ?? [], items: localFeed(doc.localItems ?? [], today) },
    tour: { steps: TOUR_STEPS, ...(doc.tour ? { progress: doc.tour } : {}) },
  };
}

// ---------------------------------------------------------------- crossword and quiz

/** Today's puzzle, optionally in another theme, answers hidden until done or revealed. */
export function makeCrosswordView(ctx: Context, themeId?: string) {
  const today = todayOf(ctx);
  const puzzle = makeCrossword(today, themeId);
  const doc = readIdeasC(ctx);
  const progress = (doc.crossword ?? []).find(({ day, theme }) => day === today && theme === puzzle.theme);
  const showAnswers = Boolean(progress?.doneAt || progress?.revealed);
  return {
    puzzle: {
      ...puzzle,
      entries: puzzle.entries.map(({ answer, ...entry }) => ({ ...entry, ...(showAnswers ? { answer } : {}) })),
    },
    ...(progress ? { progress } : {}),
    streak: crosswordStreak((doc.crossword ?? []).filter(({ doneAt }) => doneAt).map(({ day }) => day), today),
  };
}

export async function answerCrossword(
  ctx: Context,
  guesses: Record<string, string>,
  themeId?: string,
): Promise<{ right: string[]; wrong: string[]; done: boolean; total: number; streak: number }> {
  const today = todayOf(ctx);
  const puzzle = makeCrossword(today, themeId);
  const cleanGuesses = Object.fromEntries(
    Object.entries(guesses ?? {})
      .filter(([id]) => puzzle.entries.some((entry) => entry.id === id))
      .map(([id, guess]) => [id, normalizeWord(guess).slice(0, 20)])
      .filter(([, guess]) => guess),
  );
  if (!Object.keys(cleanGuesses).length) throw new ToolError('Dime alguna palabra del crucigrama, por ejemplo «la 1 horizontal es…».');
  const checked = checkCrossword(puzzle, cleanGuesses);
  let streak = 0;
  await edit(ctx, (doc) => {
    const all = [...(doc.crossword ?? [])];
    const at = all.findIndex(({ day, theme }) => day === today && theme === puzzle.theme);
    const before: CrosswordProgress = all[at] ?? { day: today, theme: puzzle.theme, guesses: {}, solved: [], attempts: 0 };
    const merged = { ...before.guesses, ...cleanGuesses };
    const again = checkCrossword(puzzle, merged);
    const next: CrosswordProgress = {
      ...before,
      guesses: merged,
      solved: again.right,
      attempts: before.attempts + 1,
      ...(again.done && !before.doneAt ? { doneAt: ctx.now.toISOString() } : {}),
    };
    if (at >= 0) all[at] = next;
    else all.push(next);
    streak = crosswordStreak(all.filter(({ doneAt }) => doneAt).map(({ day }) => day), today);
    return { ...doc, crossword: all.slice(-120) };
  });
  const progress = (readIdeasC(ctx).crossword ?? []).find(({ day, theme }) => day === today && theme === puzzle.theme);
  return { right: progress?.solved ?? checked.right, wrong: checked.wrong, done: Boolean(progress?.doneAt), total: puzzle.entries.length, streak };
}

export async function revealCrossword(ctx: Context, themeId?: string): Promise<ReturnType<typeof makeCrossword>> {
  const today = todayOf(ctx);
  const puzzle = makeCrossword(today, themeId);
  await edit(ctx, (doc) => {
    const all = [...(doc.crossword ?? [])];
    const at = all.findIndex(({ day, theme }) => day === today && theme === puzzle.theme);
    const before: CrosswordProgress = all[at] ?? { day: today, theme: puzzle.theme, guesses: {}, solved: [], attempts: 0 };
    const next = { ...before, revealed: true as const };
    if (at >= 0) all[at] = next;
    else all.push(next);
    return { ...doc, crossword: all.slice(-120) };
  });
  return puzzle;
}

export async function answerQuiz(ctx: Context, answers: Record<string, QuizProfile>): Promise<QuizResult> {
  const today = todayOf(ctx);
  const quiz = quizOfDay(today);
  const valid: Record<string, QuizProfile> = {};
  for (const question of quiz.questions) {
    const profile = answers?.[question.id];
    if (profile && question.options.some((option) => option.profile === profile)) valid[question.id] = profile;
  }
  if (Object.keys(valid).length < quiz.questions.length)
    throw new ToolError(`Faltan respuestas del quiz de hoy: van ${Object.keys(valid).length} de ${quiz.questions.length}.`);
  const result = quizResult(today, valid, ctx.now.toISOString());
  await edit(ctx, (doc) => ({
    ...doc,
    quiz: [...(doc.quiz ?? []).filter(({ day }) => day !== today), result].slice(-180),
  }));
  return result;
}

// ---------------------------------------------------------------- podcast

export async function addPodcastShow(
  ctx: Context,
  input: { topic: string; title?: string; cadenceDays?: number },
): Promise<PodcastShow> {
  const topic = need(input.topic, '¿De qué tema quieres el pódcast?', 80);
  const show: PodcastShow = {
    id: newId(),
    topic,
    title: cleanText(input.title, 80) || `Tu pódcast de ${topic}`,
    cadenceDays: Math.min(Math.max(Math.round(input.cadenceDays ?? 7), 1), 90),
    status: 'activo',
    nextDay: todayOf(ctx),
    createdAt: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, shows: [...(doc.shows ?? []), show].slice(-10) }));
  return show;
}

const findShow = (ctx: Context, idOrTopic?: string): PodcastShow => {
  const shows = readIdeasC(ctx).shows ?? [];
  const found = idOrTopic
    ? shows.find(({ id, topic, title }) => id === idOrTopic || topic.toLowerCase().includes(idOrTopic.toLowerCase()) || title.toLowerCase().includes(idOrTopic.toLowerCase()))
    : shows.find(({ status }) => status === 'activo') ?? shows.at(-1);
  if (!found) throw new ToolError('Sin pódcast todavía. Dime un tema y cada cuánto lo quieres.');
  return found;
};

export const setPodcastStatus = async (ctx: Context, idOrTopic: string | undefined, status: PodcastShow['status']): Promise<PodcastShow> => {
  const show = findShow(ctx, idOrTopic);
  const next = { ...show, status, ...(status === 'activo' ? { nextDay: todayOf(ctx) } : {}) };
  await edit(ctx, (doc) => ({ ...doc, shows: (doc.shows ?? []).map((one) => (one.id === show.id ? next : one)) }));
  return next;
};

/** Pieces from her news queue that match the topic and carry a source. */
const newsPieces = (ctx: Context, topic: string): PodcastSource[] =>
  newsQueue(ctx)
    .filter((item) => item.source && aboutTopic(topic, `${item.topic ?? ''} ${item.headline} ${item.summary}`))
    .map((item) => ({
      headline: item.headline,
      summary: item.summary,
      source: item.source!,
      ...(item.url ? { url: item.url } : {}),
      day: item.at.slice(0, 10),
    }));

/** What is told about a subject, from the last days, and nothing twice in the same podcast. */
async function piecesAbout(ctx: Context, show: PodcastShow): Promise<PodcastSource[]> {
  const from = addDaysTo(todayOf(ctx), -Math.max(show.cadenceDays, 7));
  const told = new Set((readIdeasC(ctx).episodes ?? []).filter(({ showId }) => showId === show.id).flatMap(({ sources }) => sources.map(({ headline }) => plain(headline))));
  const found: PodcastSource[] = [
    ...newsPieces(ctx, show.topic),
    ...(ctx.demo ? [] : (await headlines(show.topic, ctx.timeZone)).map(({ title, ...piece }) => ({ ...piece, headline: title }))),
  ];
  return found.filter(({ headline, day }) => day >= from && !told.has(plain(headline)));
}

export async function makeEpisode(ctx: Context, idOrTopic?: string, pieces?: PodcastSource[]): Promise<PodcastEpisode> {
  const show = findShow(ctx, idOrTopic);
  const today = todayOf(ctx);
  const usable = (pieces?.length ? pieces : await piecesAbout(ctx, show)).filter((piece) => cleanText(piece.headline) && cleanText(piece.source) && isDay(piece.day));
  if (!usable.length) throw new ToolError(`Hoy no encuentro nada nuevo de ${show.topic} con su fuente, así que no hay episodio.`);
  const built = podcastScript(show, usable, today);
  const episode: PodcastEpisode = {
    id: newId(),
    showId: show.id,
    day: today,
    title: built.title,
    script: built.script,
    sources: built.sources,
    status: 'guion',
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({
    ...doc,
    episodes: [...(doc.episodes ?? []), episode].slice(-60),
    shows: (doc.shows ?? []).map((one) => (one.id === show.id ? { ...one, nextDay: addDaysTo(today, one.cadenceDays) } : one)),
  }));
  return episode;
}

export const markEpisodeListened = async (ctx: Context, id?: string): Promise<PodcastEpisode> => {
  const episodes = readIdeasC(ctx).episodes ?? [];
  const found = id ? episodes.find((one) => one.id === id) : episodes.at(-1);
  if (!found) throw new ToolError('Sin episodios todavía.');
  const next = { ...found, status: 'escuchado' as const };
  await edit(ctx, (doc) => ({ ...doc, episodes: (doc.episodes ?? []).map((one) => (one.id === found.id ? next : one)) }));
  return next;
};

// ---------------------------------------------------------------- room plan

export async function saveRoom(
  ctx: Context,
  input: { id?: string; name: string; widthM: number; depthM: number },
): Promise<RoomPlan> {
  const [widthM, depthM] = [Number(input.widthM), Number(input.depthM)];
  if (!(widthM >= 1 && widthM <= 30 && depthM >= 1 && depthM <= 30)) throw new ToolError('Dime cuánto mide la habitación, en metros: ancho y fondo.');
  const before = input.id ? (readIdeasC(ctx).rooms ?? []).find(({ id }) => id === input.id) : undefined;
  const plan: RoomPlan = {
    id: before?.id ?? newId(),
    name: need(input.name, '¿Qué habitación es?', 60),
    widthM,
    depthM,
    furniture: (before?.furniture ?? []).map((one) => clampFurniture({ widthM, depthM }, one)),
    updatedAt: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({
    ...doc,
    rooms: [...(doc.rooms ?? []).filter(({ id }) => id !== plan.id), plan].slice(-12),
  }));
  return plan;
}

const findRoom = (ctx: Context, idOrName?: string): RoomPlan => {
  const rooms = readIdeasC(ctx).rooms ?? [];
  const found = idOrName
    ? rooms.find(({ id, name }) => id === idOrName || name.toLowerCase().includes(idOrName.toLowerCase()))
    : rooms.at(-1);
  if (!found) throw new ToolError('Sin habitación todavía. Dime el nombre y cuánto mide.');
  return found;
};

const patchRoom = async (ctx: Context, plan: RoomPlan): Promise<RoomPlan> => {
  const next = { ...plan, furniture: plan.furniture.map((one) => clampFurniture(plan, one)), updatedAt: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, rooms: (doc.rooms ?? []).map((one) => (one.id === plan.id ? next : one)) }));
  return next;
};

export async function addFurniture(
  ctx: Context,
  roomId: string | undefined,
  input: { kind: string; name?: string; x?: number; y?: number; w?: number; d?: number },
): Promise<RoomPlan> {
  const plan = findRoom(ctx, roomId);
  const kind = FURNITURE_KINDS[input.kind] ? input.kind : 'mesa';
  const base = FURNITURE_KINDS[kind]!;
  const piece: Furniture = {
    id: newId(),
    name: cleanText(input.name, 60) || base.name,
    kind,
    x: Number(input.x) || 0,
    y: Number(input.y) || 0,
    w: Math.min(Math.max(Number(input.w) || base.w, 0.1), plan.widthM),
    d: Math.min(Math.max(Number(input.d) || base.d, 0.1), plan.depthM),
    rot: 0,
  };
  return patchRoom(ctx, { ...plan, furniture: [...plan.furniture, piece].slice(-40) });
}

export async function moveFurniture(
  ctx: Context,
  roomId: string | undefined,
  pieceId: string,
  move: { x?: number; y?: number; rot?: 0 | 90; turn?: boolean; remove?: boolean },
): Promise<RoomPlan> {
  const plan = findRoom(ctx, roomId);
  if (!plan.furniture.some(({ id, name }) => id === pieceId || name.toLowerCase() === pieceId.toLowerCase()))
    throw new ToolError('Ese mueble no está en el plano.');
  const furniture = move.remove
    ? plan.furniture.filter(({ id, name }) => id !== pieceId && name.toLowerCase() !== pieceId.toLowerCase())
    : plan.furniture.map((one) =>
        one.id === pieceId || one.name.toLowerCase() === pieceId.toLowerCase()
          ? { ...one, ...(move.x !== undefined ? { x: Number(move.x) } : {}), ...(move.y !== undefined ? { y: Number(move.y) } : {}), ...(move.turn ? { rot: one.rot === 90 ? (0 as const) : (90 as const) } : move.rot !== undefined ? { rot: move.rot } : {}) }
          : one,
      );
  return patchRoom(ctx, { ...plan, furniture });
}

// ---------------------------------------------------------------- clone a web

/** Reads the public page and its first style sheets, and proposes a version of his own. */
export async function analyzeWeb(ctx: Context, input: { url: string; goal?: string }): Promise<WebClone> {
  if (ctx.demo) throw new ToolError('En la demo no se abre ninguna web.');
  const page = await readPage(need(input.url, 'Dime la dirección de la web que te gusta, empezando por https://.', 1000));
  const sheets = [...page.html.matchAll(/<link\b[^<>]*>/gi)]
    .filter(([tag]) => /rel=["']?stylesheet/i.test(tag))
    .flatMap(([tag]) => /href=["']?([^"'\s>]+)/i.exec(tag)?.[1]?.replaceAll('&amp;', '&') ?? [])
    .filter((href) => URL.canParse(href, page.url));
  const css = await Promise.all(sheets.slice(0, 2).map((href) => readPage(new URL(href, page.url).href).then(({ html }) => html, () => '')));
  const goal = cleanText(input.goal, 160);
  const base = { url: page.url, ...(goal ? { goal } : {}), analysis: analyzeHtml([page.html.slice(0, 200_000), ...css.map((text) => text.slice(0, 100_000))].join('\n'), ctx.now.toISOString()) };
  const before = readIdeasC(ctx).webs?.find(({ url }) => url === page.url);
  const clone: WebClone = { id: before?.id ?? newId(), ...base, proposal: webProposal(base), createdAt: before?.createdAt ?? ctx.now.toISOString(), updatedAt: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, webs: [...(doc.webs ?? []).filter(({ id }) => id !== clone.id), clone].slice(-20) }));
  return clone;
}

/** What his AI is asked to build: his own version, in a new project, with nothing taken from the original. */
export function webOrder(ctx: Context, idOrUrl?: string): string {
  const webs = readIdeasC(ctx).webs ?? [];
  const clone = idOrUrl ? webs.find(({ id, url }) => id === idOrUrl || url.includes(idOrUrl.replace(/^https?:\/\//, ''))) : webs.at(-1);
  const proposal = clone?.proposal;
  if (!clone || !proposal) throw new ToolError('Antes tengo que mirar la web. Pásame la dirección.');
  return [
    `Crea en un proyecto nuevo una web propia inspirada en la estructura de ${clone.url}${clone.goal ? `, para: ${clone.goal}` : ''}.`,
    `Secciones: ${proposal.sections.join('; ')}. Paleta: ${proposal.palette.join(', ')}. Tipografía: ${proposal.typography}.`,
    'No copies código, textos, imágenes, logotipos ni marcas de la original. HTML y CSS sencillos, bien en el móvil, con tema claro y oscuro, y accesible.',
    'No publiques ni despliegues nada: déjala lista para verla en local y di cómo se abre.',
  ].join('\n');
}

// ---------------------------------------------------------------- local news

export async function setLocalArea(ctx: Context, area: string): Promise<string> {
  const clean = need(area, '¿De qué zona quieres novedades?', 80);
  await edit(ctx, (doc) => ({ ...doc, localArea: clean }));
  return clean;
}

export async function addLocalSource(ctx: Context, input: { name: string; url: string }): Promise<LocalSource> {
  const url = httpsUrl(input.url);
  if (!url) throw new ToolError('Falta la dirección de su RSS, empezando por https://. Los ayuntamientos y los periódicos suelen tener uno.');
  const name = need(input.name, '¿Qué fuente es?', 80);
  if (!ctx.demo && !(await readFeed(url, ctx.timeZone, name)).length) throw new ToolError('En esa dirección no hay un RSS con noticias fechadas. Busca en su web el enlace «RSS».');
  const source: LocalSource = { id: newId(), name, url, at: ctx.now.toISOString() };
  await edit(ctx, (doc) => ({ ...doc, localSources: [...(doc.localSources ?? []).filter((one) => one.url !== url), source].slice(-10) }));
  return source;
}

/** Source and day are compulsory: no source, no item. Returns only what was not there. */
export async function addLocalItems(
  ctx: Context,
  items: Array<Partial<LocalItem> & { title: string; source: string; day: string }>,
): Promise<LocalItem[]> {
  const key = ({ title, source }: { title: string; source: string }) => plain(`${title} ${source}`);
  const seen = new Set((readIdeasC(ctx).localItems ?? []).map(key));
  const fresh: LocalItem[] = items
    .filter((item) => cleanText(item.title) && cleanText(item.source) && isDay(item.day))
    .map((item) => ({
      id: newId(),
      kind: item.kind ?? 'otro',
      title: cleanText(item.title, 160),
      detail: cleanText(item.detail, 400),
      source: cleanText(item.source, 80),
      ...(httpsUrl(item.url) ? { url: httpsUrl(item.url) } : {}),
      day: item.day,
      ...(isDay(item.eventDay) ? { eventDay: item.eventDay } : {}),
      ...(cleanText(item.area, 80) ? { area: cleanText(item.area, 80) } : {}),
      at: ctx.now.toISOString(),
    }));
  if (items.length && !fresh.length) throw new ToolError('Sin fuente y fecha no apunto novedades: cada una lleva quién lo cuenta y cuándo.');
  const added = fresh.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
  if (added.length) await edit(ctx, (doc) => ({ ...doc, localItems: [...added, ...(doc.localItems ?? [])].slice(0, 80) }));
  return added;
}

const LOCAL_QUERIES = ['cortes obras tráfico', 'aviso alerta', 'planes gratis', 'nuevo restaurante'];

/** What the news and his own sources tell about where he lives: cuts, warnings, free plans and new places to eat. */
export async function searchLocal(ctx: Context, area?: string): Promise<LocalItem[]> {
  const where = area ? await setLocalArea(ctx, area) : readIdeasC(ctx).localArea;
  if (!where) throw new ToolError('Dime de qué zona quieres novedades.');
  if (ctx.demo) return [];
  const own = readIdeasC(ctx).localSources ?? [];
  const from = addDaysTo(todayOf(ctx), -10);
  const read = await Promise.allSettled([
    ...LOCAL_QUERIES.map((words) => headlines(`${where} ${words}`, ctx.timeZone)),
    ...own.map(({ url, name }) => readFeed(url, ctx.timeZone, name)),
  ]);
  if (read.every(({ status }) => status === 'rejected')) throw new ToolError('Ahora no puedo leer las noticias. Prueba en un rato.');
  const place = plain(where.split(',')[0]!);
  // What a general search finds only counts if it names the place; what his own sources say is already from there.
  const pieces = read.flatMap((one, at) => (one.status === 'fulfilled' ? one.value.filter((piece) => at >= LOCAL_QUERIES.length || plain(`${piece.title} ${piece.summary}`).includes(place)) : []));
  const items = pieces.flatMap((piece: Headline) => {
    const kind = localKind(`${piece.title} ${piece.summary}`);
    return kind && piece.day >= from ? [{ kind, title: piece.title, detail: piece.summary, source: piece.source, url: piece.url, day: piece.day }] : [];
  });
  await edit(ctx, (doc) => ({ ...doc, localCheckedDay: todayOf(ctx) }));
  return addLocalItems(ctx, items);
}

// ---------------------------------------------------------------- tour

export async function setTourStep(ctx: Context, step: number): Promise<TourProgress> {
  const clamped = Math.min(Math.max(Math.round(step) || 0, 0), TOUR_STEPS.length - 1);
  const progress: TourProgress = {
    step: clamped,
    ...(clamped >= TOUR_STEPS.length - 1 ? { doneAt: ctx.now.toISOString() } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, tour: progress }));
  return progress;
}

// ---------------------------------------------------------------- tick

/** Once a day: the podcasts that are due and what is new where he lives. Without anything new, nothing is said. */
export async function tickIdeasC(ctx: Context): Promise<boolean> {
  if (pausing(ctx)) return false;
  const today = todayOf(ctx);
  const doc = readIdeasC(ctx);
  const { hh } = wall(ctx.now, ctx.timeZone);
  let did = false;
  if (!isOff(ctx, 'podcast_tema') && hh >= 7)
    for (const show of (doc.shows ?? []).filter((one) => podcastDue(one, today))) {
      const episode = await makeEpisode(ctx, show.id).catch((error: unknown) => {
        if (!(error instanceof ToolError)) throw error;
        return null;
      });
      // Nothing with a source today: it is looked for again tomorrow, not every fifteen minutes.
      if (!episode) await edit(ctx, (stored) => ({ ...stored, shows: (stored.shows ?? []).map((one) => (one.id === show.id ? { ...one, nextDay: addDaysTo(today, 1) } : one)) }));
      else
        await ctx.notify({
          id: `podcast-${episode.id}`,
          title: `Nuevo episodio: ${show.title}`,
          text: `${episode.sources.length} ${episode.sources.length === 1 ? 'pieza' : 'piezas'} con su fuente. Dime «léeme el episodio» cuando quieras.`,
        });
      did = true;
    }

  if (!isOff(ctx, 'novedades_locales') && doc.localArea && hh >= 8 && doc.localCheckedDay !== today) {
    await edit(ctx, (stored) => ({ ...stored, localCheckedDay: today }));
    const news = await searchLocal(ctx).catch((error: unknown) => {
      if (!(error instanceof ToolError)) throw error;
      return [];
    });
    const urgent = news.filter(({ kind, day }) => (kind === 'alerta' || kind === 'corte') && day >= addDaysTo(today, -1)).slice(0, 3);
    if (urgent.length)
      await ctx.notify({ id: `local-${today}`, title: `Cerca de ${doc.localArea}`, text: urgent.map(({ title, source }) => `${title} (${source})`).join('\n'), sensitive: true });
    did = true;
  }
  return did;
}
