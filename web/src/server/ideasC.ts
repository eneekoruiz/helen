/**
 * Ideas C on the server (lote 9). One hidden document `ideasc`. Crosswords and
 * the quiz are hers, generated on the spot from her own banks; the podcast is
 * scripted from sourced news (hers or Helen's) and read with her existing
 * voice. Selfie and Christmas games, generated videos, the Instagram year,
 * the room photo and cloning a web end, where a model or an account is
 * missing, in an order in Helen's queue with his yes first: photos stay local
 * or in his Drive, nothing is uploaded to a third party, nothing is published
 * or paid for by herself, and no result is faked. Local news only ever shows
 * with its source and its day.
 */
import {
  aboutTopic,
  addDaysTo,
  analyzeHtml,
  checkCrossword,
  CHRISTMAS_GAMES,
  clampFurniture,
  cleanText,
  creationOrderText,
  CROSSWORD_THEMES,
  crosswordStreak,
  FURNITURE_KINDS,
  httpsUrl,
  isDay,
  localFeed,
  makeCrossword,
  normalizeWord,
  podcastDue,
  podcastRss,
  podcastScript,
  quizHistoryText,
  quizOfDay,
  quizResult,
  roomOverlaps,
  roomText,
  SELFIE_GAMES,
  templateOf,
  TOUR_STEPS,
  VIDEO_TEMPLATES,
  webProposal,
  yearProposal,
  type CreationKind,
  type CreationOrder,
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
  type YearSummary,
} from '../lib/ideasC.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { pausing } from './equipo.ts';
import { newsQueue } from './hogar.ts';
import { featureGate } from './ideas.ts';
import { delegateToHelen } from './permisos.ts';
import { isOff } from './switches.ts';
import { dayOf, wall } from './time.ts';
import { ToolError } from './tool.ts';

export { featureGate };

export interface IdeasCDoc {
  crossword?: CrosswordProgress[];
  quiz?: QuizResult[];
  shows?: PodcastShow[];
  episodes?: PodcastEpisode[];
  creations?: CreationOrder[];
  year?: YearSummary;
  rooms?: RoomPlan[];
  webs?: WebClone[];
  localArea?: string;
  localSources?: LocalSource[];
  localItems?: LocalItem[];
  localAskedDay?: string;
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
  const missing: string[] = [
    'Vídeos, juegos con selfie y foto de la habitación: Ellen no tiene modelo de vídeo ni de imagen; prepara el encargo y lo genera Helen con tu sí. Tu foto no se sube a terceros.',
    'Resumen del año en Instagram: Ellen no tiene tu cuenta; los datos los traes tú o se los encargo a Helen, y publicar solo con tu sí.',
    'Clonar una web: Ellen no descarga webs ajenas sola; analiza el HTML que traigas tú o Helen y propone una versión propia, sin copiar código, textos ni marcas.',
  ];
  if (!(doc.localSources ?? []).length)
    missing.push('Novedades locales sin fuentes configuradas: se las encargo a Helen o me dices qué fuentes mirar; cada novedad llevará su fuente y su fecha.');
  if (!(doc.shows ?? []).length) missing.push('Pódcast: dime un tema y cada cuánto, y te preparo el guion con noticias con fuente.');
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
    creations: [...(doc.creations ?? [])].slice(-30).reverse(),
    templates: { selfie: SELFIE_GAMES, navidad: CHRISTMAS_GAMES, video: VIDEO_TEMPLATES },
    ...(doc.year ? { year: { summary: doc.year, proposal: yearProposal(doc.year) } } : {}),
    rooms: (doc.rooms ?? []).map((plan) => ({ plan, warnings: roomOverlaps(plan), text: roomText(plan) })),
    webs: [...(doc.webs ?? [])].slice(-10).reverse(),
    local: { ...(doc.localArea ? { area: doc.localArea } : {}), sources: doc.localSources ?? [], items: localFeed(doc.localItems ?? [], today) },
    tour: { steps: TOUR_STEPS, ...(doc.tour ? { progress: doc.tour } : {}) },
    missing,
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
  input: { topic: string; title?: string; cadenceDays?: number; minutes?: number; sources?: string[] },
): Promise<PodcastShow> {
  const topic = need(input.topic, '¿De qué tema quieres el pódcast?', 80);
  const show: PodcastShow = {
    id: newId(),
    topic,
    title: cleanText(input.title, 80) || `Tu pódcast de ${topic}`,
    cadenceDays: Math.min(Math.max(Math.round(input.cadenceDays ?? 7), 1), 90),
    minutes: Math.min(Math.max(Math.round(input.minutes ?? 5), 1), 60),
    status: 'activo',
    nextDay: todayOf(ctx),
    ...(list(input.sources).length ? { sources: list(input.sources) } : {}),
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

export async function makeEpisode(
  ctx: Context,
  idOrTopic?: string,
  pieces?: PodcastSource[],
): Promise<{ episode?: PodcastEpisode; delegated?: string }> {
  const show = findShow(ctx, idOrTopic);
  const today = todayOf(ctx);
  const usable = (pieces?.length ? pieces : newsPieces(ctx, show.topic)).filter(
    (piece) => cleanText(piece.headline) && cleanText(piece.source) && isDay(piece.day),
  );
  if (!usable.length) {
    await delegateToHelen(
      ctx,
      [
        `Reúne noticias recientes sobre «${show.topic}» para el pódcast «${show.title}» de Eneko (unos ${show.minutes} minutos).`,
        show.sources?.length ? `Fuentes que él nombró: ${show.sources.join('; ')}.` : 'Usa tus conectores y fuentes públicas.',
        'Trae cada pieza con titular, resumen corto, fuente, enlace y fecha. Sin fuente y fecha no vale: Ellen no se inventa el episodio. No publiques nada.',
      ].join('\n'),
    );
    return {
      delegated: `Hoy no tengo piezas con fuente sobre ${show.topic}, así que se lo he encargado a Helen. Cuando vuelvan, te preparo el guion y te lo leo con mi voz.`,
    };
  }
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
  return { episode };
}

/** An episode Helen or he brings back, audio included only when it is real. */
export async function addEpisode(
  ctx: Context,
  input: { show?: string; title?: string; script: string[]; sources?: PodcastSource[]; audioUrl?: string },
): Promise<PodcastEpisode> {
  const show = findShow(ctx, input.show);
  const script = list(input.script, 60, 600);
  if (!script.length) throw new ToolError('El episodio viene sin guion.');
  const episode: PodcastEpisode = {
    id: newId(),
    showId: show.id,
    day: todayOf(ctx),
    title: cleanText(input.title, 120) || `${show.title} · ${todayOf(ctx)}`,
    script,
    sources: (input.sources ?? []).filter((piece) => cleanText(piece.source) && isDay(piece.day)),
    status: 'guion',
    ...(httpsUrl(input.audioUrl) ? { audioUrl: httpsUrl(input.audioUrl) } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, episodes: [...(doc.episodes ?? []), episode].slice(-60) }));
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

export const podcastRssOf = (ctx: Context, idOrTopic?: string): { show: PodcastShow; rss: string } => {
  const show = findShow(ctx, idOrTopic);
  return { show, rss: podcastRss(show, readIdeasC(ctx).episodes ?? []) };
};

// ---------------------------------------------------------------- creation orders and gallery

export interface CreationInput {
  kind: CreationKind;
  template?: string;
  title?: string;
  prompt?: string;
  inputRef?: string;
  inputKind?: 'foto' | 'video';
  /** His yes to using that photo/video for this order. */
  consent?: boolean;
}

export async function createOrder(ctx: Context, input: CreationInput): Promise<CreationOrder> {
  const template = templateOf(input.kind, input.template);
  if (input.template && !template) throw new ToolError('Esa plantilla no existe. Pídeme la lista y te la digo.');
  const order: CreationOrder = {
    id: newId(),
    kind: input.kind,
    ...(template ? { template: template.id } : {}),
    title: cleanText(input.title, 120) || template?.name || need(input.prompt, '¿Qué quieres que prepare?', 120),
    prompt: cleanText(input.prompt, 600) || template?.skeleton || '',
    ...(cleanText(input.inputRef, 500) ? { inputRef: cleanText(input.inputRef, 500) } : {}),
    ...(input.inputKind ? { inputKind: input.inputKind } : template && template.needs !== 'nada' ? { inputKind: template.needs === 'video' ? 'video' : 'foto' } : {}),
    ...(input.consent ? { consentAt: ctx.now.toISOString() } : {}),
    status: 'borrador',
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, creations: [...(doc.creations ?? []), order].slice(-60) }));
  return order;
}

const findOrder = (ctx: Context, id?: string): CreationOrder => {
  const orders = readIdeasC(ctx).creations ?? [];
  const found = id ? orders.find((one) => one.id === id) : [...orders].reverse().find(({ status }) => status === 'borrador') ?? orders.at(-1);
  if (!found) throw new ToolError('Sin encargos de creación todavía.');
  return found;
};

const patchOrder = async (ctx: Context, id: string, patch: Partial<CreationOrder>): Promise<CreationOrder> => {
  let next: CreationOrder | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    creations: (doc.creations ?? []).map((one) => {
      if (one.id !== id) return one;
      next = { ...one, ...patch, updatedAt: ctx.now.toISOString() };
      return next;
    }),
  }));
  if (!next) throw new ToolError('Ese encargo ya no existe.');
  return next;
};

/**
 * Delegate with his yes. A photo or video needs his consent for this order and
 * a reference he gave; without either, it stays a draft and says what is missing.
 */
export async function delegateCreation(ctx: Context, id?: string, consent?: boolean): Promise<{ order: CreationOrder; done: string }> {
  let order = findOrder(ctx, id);
  if (consent && !order.consentAt) order = await patchOrder(ctx, order.id, { consentAt: ctx.now.toISOString() });
  const template = templateOf(order.kind, order.template);
  const needsInput = template ? template.needs !== 'nada' : Boolean(order.inputRef);
  if (needsInput && !order.inputRef)
    throw new ToolError(
      `Para «${order.title}» falta tu ${template?.needs === 'video' ? 'vídeo' : 'foto'}: dime dónde está (en tu móvil, en tu Drive o un enlace tuyo). No la subo a ningún tercero.`,
    );
  if (order.inputRef && !order.consentAt)
    throw new ToolError('Antes de encargarlo necesito tu sí para usar esa foto/vídeo solo en este encargo. No se sube a terceros sin tu sí nombrando el servicio.');
  await delegateToHelen(ctx, creationOrderText(order));
  const next = await patchOrder(ctx, order.id, { status: 'encargado_helen' });
  return {
    order: next,
    done: `«${order.title}» está en la cola de Helen. Ellen no tiene modelo para generarlo; cuando esté, quedará en tu galería. Nada se publica ni se gasta sin tu sí.`,
  };
}

/** The result comes back from Helen or from him; only then is it «listo». */
export const recordCreationResult = (ctx: Context, id: string | undefined, result: { url?: string; note?: string }) =>
  patchOrder(ctx, findOrder(ctx, id).id, {
    status: 'listo',
    ...(httpsUrl(result.url) ? { resultUrl: httpsUrl(result.url) } : {}),
    ...(cleanText(result.note, 400) ? { resultNote: cleanText(result.note, 400) } : {}),
  });

export const discardCreation = (ctx: Context, id?: string) => patchOrder(ctx, findOrder(ctx, id).id, { status: 'descartado' });
export const markCreationPublished = (ctx: Context, id?: string) => patchOrder(ctx, findOrder(ctx, id).id, { status: 'publicado_por_el' });

// ---------------------------------------------------------------- year in Instagram

export async function saveYear(ctx: Context, input: Partial<YearSummary> & { year?: number }): Promise<YearSummary> {
  const before = readIdeasC(ctx).year;
  const num = (value: unknown): number | undefined => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  };
  const counted = (value: unknown, beforeValue?: number) => {
    const next = num(value) ?? beforeValue;
    return next === undefined ? {} : { value: next };
  };
  const posts = counted(input.posts, before?.posts).value;
  const stories = counted(input.stories, before?.stories).value;
  const reels = counted(input.reels, before?.reels).value;
  const followersStart = counted(input.followersStart, before?.followersStart).value;
  const followersEnd = counted(input.followersEnd, before?.followersEnd).value;
  const summary: YearSummary = {
    year: Math.min(Math.max(Math.round(input.year ?? before?.year ?? Number(todayOf(ctx).slice(0, 4))), 2000), 2100),
    ...(cleanText(input.account, 60) || before?.account ? { account: cleanText(input.account, 60) || before?.account } : {}),
    ...(posts !== undefined ? { posts } : {}),
    ...(stories !== undefined ? { stories } : {}),
    ...(reels !== undefined ? { reels } : {}),
    ...(followersStart !== undefined ? { followersStart } : {}),
    ...(followersEnd !== undefined ? { followersEnd } : {}),
    topMoments: list(input.topMoments).length ? list(input.topMoments) : (before?.topMoments ?? []),
    themes: list(input.themes).length ? list(input.themes) : (before?.themes ?? []),
    months: input.months?.length
      ? input.months.map(({ month, note }) => ({ month: cleanText(month, 30), note: cleanText(note, 160) })).filter(({ month, note }) => month && note).slice(0, 12)
      : (before?.months ?? []),
    from: input.from === 'helen' ? 'helen' : 'el',
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, year: summary }));
  return summary;
}

export async function delegateYearGather(ctx: Context, account?: string, year?: number): Promise<string> {
  const when = year ?? Number(todayOf(ctx).slice(0, 4));
  await delegateToHelen(
    ctx,
    [
      `Reúne el resumen del año ${when} en Instagram de Eneko${account ? ` (${cleanText(account, 60)})` : ''} con tus conectores.`,
      'Trae solo datos contados: publicaciones, reels e historias, seguidores al empezar y al acabar si constan, temas que se repiten y momentos destacados con su fecha. Lo que no conste, dilo: Ellen no se inventa cifras.',
      'No publiques nada: el resumen vuelve a Ellen como propuesta y Eneko decide si se publica.',
    ].join('\n'),
  );
  return `Resumen de ${when} encargado a Helen, que sí tiene Instagram. Volverá como propuesta; publicar, solo con tu sí.`;
}

/** Publishing only with his yes, and through Helen: Ellen never publishes alone. */
export async function delegateYearPublish(ctx: Context): Promise<{ order: CreationOrder; done: string }> {
  const summary = readIdeasC(ctx).year;
  if (!summary) throw new ToolError('Sin resumen del año todavía: tráeme los datos o se los encargo a Helen.');
  const proposal = yearProposal(summary);
  if (proposal.missing.length)
    throw new ToolError(`Antes de publicar falta: ${proposal.missing.join('; ')}. No publico un resumen a medias.`);
  const order = await createOrder(ctx, {
    kind: 'instagram',
    title: `Resumen de ${summary.year} en Instagram`,
    prompt: `Publica exactamente esta propuesta aprobada por Eneko.\nDiapositivas:\n${proposal.slides.map((slide, i) => `${i + 1}. ${slide}`).join('\n')}\nTexto:\n${proposal.caption}`,
    consent: true,
  });
  await delegateToHelen(ctx, creationOrderText(order));
  const next = await patchOrder(ctx, order.id, { status: 'encargado_helen' });
  return { order: next, done: 'Con tu sí, la publicación exacta está en la cola de Helen. Ellen no publica sola; cuando esté, lo apunto como publicado por ti.' };
}

// ---------------------------------------------------------------- room plan

export async function saveRoom(
  ctx: Context,
  input: { id?: string; name: string; widthM: number; depthM: number; photoRef?: string; consent?: boolean },
): Promise<RoomPlan> {
  const widthM = Math.min(Math.max(Number(input.widthM) || 0, 1), 30);
  const depthM = Math.min(Math.max(Number(input.depthM) || 0, 1), 30);
  if (!widthM || !depthM) throw new ToolError('Dime cuánto mide la habitación, en metros: ancho y fondo.');
  const before = input.id ? (readIdeasC(ctx).rooms ?? []).find(({ id }) => id === input.id) : undefined;
  const plan: RoomPlan = {
    id: before?.id ?? newId(),
    name: need(input.name, '¿Qué habitación es?', 60),
    widthM,
    depthM,
    ...(cleanText(input.photoRef, 500) || before?.photoRef ? { photoRef: cleanText(input.photoRef, 500) || before?.photoRef } : {}),
    ...(input.consent ? { consentAt: ctx.now.toISOString() } : before?.consentAt ? { consentAt: before.consentAt } : {}),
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
  if (!found) throw new ToolError('Sin habitación todavía. Dime el nombre y cuánto mide, y si quieres pásame la foto.');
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
  move: { x?: number; y?: number; rot?: 0 | 90; remove?: boolean },
): Promise<RoomPlan> {
  const plan = findRoom(ctx, roomId);
  if (!plan.furniture.some(({ id, name }) => id === pieceId || name.toLowerCase() === pieceId.toLowerCase()))
    throw new ToolError('Ese mueble no está en el plano.');
  const furniture = move.remove
    ? plan.furniture.filter(({ id, name }) => id !== pieceId && name.toLowerCase() !== pieceId.toLowerCase())
    : plan.furniture.map((one) =>
        one.id === pieceId || one.name.toLowerCase() === pieceId.toLowerCase()
          ? { ...one, ...(move.x !== undefined ? { x: Number(move.x) } : {}), ...(move.y !== undefined ? { y: Number(move.y) } : {}), ...(move.rot !== undefined ? { rot: move.rot } : {}) }
          : one,
      );
  return patchRoom(ctx, { ...plan, furniture });
}

/** A photo of the new layout is an image-model job: Helen's queue, with his yes. */
export async function delegateRoomPhoto(ctx: Context, roomId?: string, consent?: boolean): Promise<{ order: CreationOrder; done: string }> {
  const plan = findRoom(ctx, roomId);
  if (!plan.furniture.length) throw new ToolError('El plano está vacío: coloca algún mueble y luego pedimos la foto.');
  const order = await createOrder(ctx, {
    kind: 'habitacion_foto',
    title: `Foto del nuevo diseño: ${plan.name}`,
    prompt: `Genera una foto realista de esta habitación reordenada así: ${roomText(plan)} ${roomOverlaps(plan).join(' ')} Respeta medidas y posiciones; es una propuesta visual, no una obra.`,
    inputRef: plan.photoRef,
    inputKind: 'foto',
    consent: Boolean(consent || plan.consentAt),
  });
  return delegateCreation(ctx, order.id, consent);
}

// ---------------------------------------------------------------- clone a web

export async function saveWebClone(ctx: Context, input: { url: string; goal?: string }): Promise<WebClone> {
  const url = httpsUrl(input.url);
  if (!url) throw new ToolError('Dime la dirección pública de la web que te gusta, empezando por https://.');
  const clone: WebClone = {
    id: newId(),
    url,
    ...(cleanText(input.goal, 160) ? { goal: cleanText(input.goal, 160) } : {}),
    status: 'borrador',
    createdAt: ctx.now.toISOString(),
    updatedAt: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, webs: [...(doc.webs ?? []), clone].slice(-20) }));
  return clone;
}

const findWeb = (ctx: Context, id?: string): WebClone => {
  const webs = readIdeasC(ctx).webs ?? [];
  const found = id ? webs.find((one) => one.id === id) : webs.at(-1);
  if (!found) throw new ToolError('Sin web para clonar todavía. Pégame la dirección que te gusta.');
  return found;
};

const patchWeb = async (ctx: Context, id: string, patch: Partial<WebClone>): Promise<WebClone> => {
  let next: WebClone | undefined;
  await edit(ctx, (doc) => ({
    ...doc,
    webs: (doc.webs ?? []).map((one) => {
      if (one.id !== id) return one;
      next = { ...one, ...patch, updatedAt: ctx.now.toISOString() };
      return next;
    }),
  }));
  if (!next) throw new ToolError('Esa web ya no está.');
  return next;
};

export async function analyzeWeb(ctx: Context, id: string | undefined, html: string, from: 'el' | 'helen' = 'el'): Promise<WebClone> {
  const clone = findWeb(ctx, id);
  if (!cleanText(html, 50)) throw new ToolError('Sin HTML no analizo: pégamelo o se lo encargo a Helen.');
  const analysis = analyzeHtml(html, from, ctx.now.toISOString());
  return patchWeb(ctx, clone.id, { analysis, proposal: webProposal({ ...clone, analysis }), status: 'propuesta' });
}

export async function delegateWebAnalysis(ctx: Context, id?: string): Promise<WebClone> {
  const clone = findWeb(ctx, id);
  await delegateToHelen(
    ctx,
    [
      `Analiza la estructura y el estilo de esta web pública que le gusta a Eneko: ${clone.url}${clone.goal ? `. Quiere: ${clone.goal}` : ''}.`,
      'Trae solo estructura y estilo: secciones, navegación, paleta, tipografías y tono. No copies código, textos, imágenes, logotipos ni marcas; la versión de Ellen será propia.',
      'No publiques ni despliegues nada: el análisis vuelve a Ellen y Eneko decide.',
    ].join('\n'),
  );
  return patchWeb(ctx, clone.id, { status: 'analizando_helen' });
}

/** Building her own version is Helen's branch work, with his yes; never deployed alone. */
export async function delegateWebBuild(ctx: Context, id?: string): Promise<WebClone> {
  const clone = findWeb(ctx, id);
  const proposal = clone.proposal ?? webProposal(clone);
  await delegateToHelen(
    ctx,
    [
      `Construye una versión propia inspirada en la estructura de ${clone.url}, en una rama para que Eneko la revise.`,
      `Propuesta: ${proposal.name}. Secciones: ${proposal.sections.join('; ')}. Paleta: ${proposal.palette.join(', ')}. Tipografía: ${proposal.typography}.`,
      ...proposal.notes,
      'Nada de copiar código, textos, imágenes ni marcas de la web original. No despliegues ni publiques sin su sí.',
    ].join('\n'),
  );
  return patchWeb(ctx, clone.id, { proposal, status: 'encargada_helen' });
}

// ---------------------------------------------------------------- local news

export async function setLocalArea(ctx: Context, area: string): Promise<string> {
  const clean = need(area, '¿De qué zona quieres novedades?', 80);
  await edit(ctx, (doc) => ({ ...doc, localArea: clean }));
  return clean;
}

export async function addLocalSource(
  ctx: Context,
  input: { name: string; kind?: LocalKind | 'todo'; url?: string; area?: string },
): Promise<LocalSource> {
  const source: LocalSource = {
    id: newId(),
    name: need(input.name, '¿Qué fuente es?', 80),
    kind: input.kind ?? 'todo',
    ...(httpsUrl(input.url) ? { url: httpsUrl(input.url) } : {}),
    ...(cleanText(input.area, 80) ? { area: cleanText(input.area, 80) } : {}),
    at: ctx.now.toISOString(),
  };
  await edit(ctx, (doc) => ({ ...doc, localSources: [...(doc.localSources ?? []), source].slice(-20) }));
  return source;
}

/** Items he or Helen brings. Source and day are compulsory: no source, no item. */
export async function addLocalItems(
  ctx: Context,
  items: Array<Partial<LocalItem> & { title: string; source: string; day: string }>,
  from: 'el' | 'helen' = 'el',
): Promise<LocalItem[]> {
  const today = todayOf(ctx);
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
      from,
      at: ctx.now.toISOString(),
    }));
  if (!fresh.length) throw new ToolError('Sin fuente y fecha no apunto novedades: cada una lleva quién lo cuenta y cuándo.');
  await edit(ctx, (doc) => {
    const seen = new Set((doc.localItems ?? []).map(({ title, source }) => `${title}|${source}`.toLowerCase()));
    return { ...doc, localItems: [...fresh.filter((item) => !seen.has(`${item.title}|${item.source}`.toLowerCase())), ...(doc.localItems ?? [])].slice(0, 80) };
  });
  const alerts = fresh.filter(({ kind }) => kind === 'alerta' || kind === 'corte');
  for (const item of alerts)
    await ctx.notify({
      id: `local-${item.id}`,
      title: item.kind === 'alerta' ? 'Alerta cerca de ti' : 'Corte cerca de ti',
      text: `${item.title}. Lo cuenta ${item.source}, el ${item.day}.`,
      sensitive: true,
    });
  return localFeed(readIdeasC(ctx).localItems ?? [], today);
}

export async function delegateLocalSearch(ctx: Context, area?: string, kinds?: LocalKind[]): Promise<string> {
  const doc = readIdeasC(ctx);
  const where = cleanText(area, 80) || doc.localArea;
  if (!where) throw new ToolError('Dime de qué zona quieres novedades cerca de ti.');
  if (area) await setLocalArea(ctx, where);
  const sources = doc.localSources ?? [];
  await delegateToHelen(
    ctx,
    [
      `Busca novedades locales cerca de ${where} para Eneko: ${(kinds?.length ? kinds : ['restaurante', 'plan_gratis', 'corte', 'alerta']).join(', ')}.`,
      sources.length
        ? `Fuentes que él configuró: ${sources.map(({ name, url }) => `${name}${url ? ` (${url})` : ''}`).join('; ')}.`
        : 'Sin fuentes configuradas en Ellen: usa fuentes públicas locales.',
      'Trae cada novedad con título, detalle, fuente, enlace, fecha de publicación y fecha del plan o corte si la hay. Sin fuente y fecha no vale. No reserves ni compres nada.',
    ].join('\n'),
  );
  await edit(ctx, (stored) => ({ ...stored, localAskedDay: todayOf(ctx) }));
  return `Novedades de ${where} encargadas a Helen. Cada una vendrá con su fuente y su fecha; sin eso no te las enseño.`;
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

/**
 * Due podcast episodes are scripted from sourced news when there is any, and
 * otherwise gathered by Helen once per due day. Local news refreshes weekly
 * when he set an area. Nothing here publishes, spends or uploads a photo.
 */
export async function tickIdeasC(ctx: Context): Promise<boolean> {
  if (pausing(ctx)) return false;
  const today = todayOf(ctx);
  const doc = readIdeasC(ctx);
  let did = false;
  const told = new Set(doc.told ?? []);
  const markTold = async (keys: string[]) => {
    await edit(ctx, (stored) => ({ ...stored, told: [...(stored.told ?? []), ...keys].slice(-200) }));
    for (const key of keys) told.add(key);
  };

  if (!isOff(ctx, 'podcast_tema') && wall(ctx.now, ctx.timeZone).hh >= 7) {
    for (const show of doc.shows ?? []) {
      if (!podcastDue(show, today)) continue;
      const key = `podcast|${show.id}|${show.nextDay}`;
      if (told.has(key)) continue;
      await markTold([key]);
      const made = await makeEpisode(ctx, show.id);
      await ctx.notify({
        id: key,
        title: made.episode ? `Nuevo episodio: ${show.title}` : `Pódcast de ${show.topic} en marcha`,
        text: made.episode
          ? `Guion listo con ${made.episode.sources.length} piezas con fuente. Te lo leo con mi voz cuando quieras.`
          : (made.delegated ?? 'Se lo he encargado a Helen.'),
        sensitive: true,
      });
      did = true;
    }
  }

  if (!isOff(ctx, 'novedades_locales') && doc.localArea && wall(ctx.now, ctx.timeZone).hh >= 8) {
    const stale = !doc.localAskedDay || addDaysTo(doc.localAskedDay, 7) <= today;
    const key = `local|${today}`;
    if (stale && !told.has(key)) {
      await markTold([key]);
      await delegateLocalSearch(ctx, doc.localArea);
      did = true;
    }
  }
  return did;
}
