/**
 * The series, films and books he is on: the library of Recordatorios, with how far he has got in each one. Watching
 * or reading something does not tick it off: it stays there with its stars, the way the app shows it.
 */
import { randomUUID } from 'node:crypto';
import type { Card } from '../../lib/contract.ts';
import { capital } from '../../lib/diet.ts';
import { listed } from '../../lib/money.ts';
import { own, type Context } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import { cleanTitle, listOf, stamps } from '../lists.ts';
import type { Raw } from '../recordatorios.ts';
import { likeness, tokens } from '../tasks.ts';
import { dayOf, sayDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { fold, understandSpan } from '../when.ts';
import { some } from '../words.ts';
import { dayThen } from './entreno.ts';

/** The type of the app, what its section or its list is called, and how each thing is said of one of them. */
const KINDS = {
  serie: { type: 'series', place: 'serie', one: 'serie', many: 'series', want: 'por ver', done: 'vista', left: 'dejada', it: 'la' },
  pelicula: { type: 'movie', place: 'pelicula', one: 'película', many: 'películas', want: 'por ver', done: 'vista', left: 'dejada', it: 'la' },
  libro: { type: 'book', place: 'libro', one: 'libro', many: 'libros', want: 'por leer', done: 'leído', left: 'dejado', it: 'lo' },
  musica: { type: 'music', place: 'musica', one: 'música', many: 'música', want: 'por escuchar', done: 'escuchada', left: 'dejada', it: 'la' },
  podcast: { type: 'podcast', place: 'podcast', one: 'podcast', many: 'podcasts', want: 'por escuchar', done: 'escuchado', left: 'dejado', it: 'lo' },
  otro: { type: 'other', place: 'recuerda', one: '', many: 'cosas', want: 'pendiente', done: 'visto', left: 'dejado', it: 'lo' },
} as const;
type Kind = keyof typeof KINDS;
const KEYS = Object.keys(KINDS) as Kind[];

const STATES = { pendiente: 'want_to_watch', a_medias: 'in_progress', terminado: 'completed', favorito: 'favorite', dejado: 'dropped' } as const;
type State = keyof typeof STATES;
const over = (state: State): boolean => state === 'terminado' || state === 'favorito';

/** The list the app makes by itself, for who does not have it yet. */
const HOME: Raw = { id: 'biblioteca_vida', name: 'Biblioteca de vida', color: '#ff2d55', icon: 'film', listType: 'library', autoEstimateDuration: false };

interface Work {
  titulo: string;
  tipo?: Kind;
  estado?: State;
  temporada?: number;
  capitulo?: number;
  pagina?: number;
  mas?: number;
  estrellas?: number;
  plataforma?: string;
  recomienda?: string;
  comentario?: string;
}
interface Args {
  hacer: 'apuntar' | 'ver';
  obras?: Work[];
  titulo?: string;
  tipo?: Kind;
  estado?: State;
  cuando?: string;
}

// ---------------------------------------------------------------- what there is

const works = (ctx: Context): Raw[] => [...ctx.store.data.tasks.values()].filter((raw) => !raw.deleted_at && !raw.parentId && cleanTitle(raw.title) && (raw.mediaType || ctx.tasks.kind(listOf(raw)) === 'library'));
const titleOf = (raw: Raw): string => cleanTitle(raw.title);
const stateOf = ({ mediaStatus, status }: Raw): State => (Object.keys(STATES) as State[]).find((key) => STATES[key] === mediaStatus) ?? (status === 'completed' ? 'terminado' : 'pendiente');

function kindOf(raw: Raw, { store: { data } }: Context): Kind {
  const place = fold(`${data.sections.get(raw.sectionId)?.name ?? ''} ${data.lists.get(listOf(raw))?.name ?? ''}`);
  return KEYS.find((key) => KINDS[key].type === raw.mediaType) ?? KEYS.find((key) => place.includes(KINDS[key].place)) ?? 'otro';
}

/** The ones he may mean, the best first. `exact`: "Dune" is not "Dune: parte dos" when he wants to add it. */
function named(said: string, raws: Raw[], exact = false): Raw[] {
  return raws
    .map((raw) => ({ raw, score: (exact ? Math.min : Math.max)(likeness(titleOf(raw), said), likeness(said, titleOf(raw))) }))
    .filter(({ score }) => score >= 1)
    .sort((a, b) => b.score - a.score)
    .map(({ raw }) => raw);
}

// ---------------------------------------------------------------- how far he has got

interface Mark {
  season?: number;
  part?: number;
  /** Pages of the book. */
  of?: number;
  page?: boolean;
}

/** "T2 E5", "2x05", "Pág. 140 / 350", "Cap. 7": as the app has it or he wrote it there. */
function readMark(text: unknown, book: boolean): Mark {
  const words = fold(String(text ?? ''));
  const [first, second] = (words.match(/\d+/g) ?? []).map(Number);
  if (first === undefined) return {};
  if (book) return { part: first, of: second, page: !/cap/.test(words) };
  return second === undefined ? (/^\W*t/.test(words) ? { season: first } : { part: first }) : { season: first, part: second };
}
const writeMark = ({ season, part, of, page }: Mark, book: boolean): string =>
  book ? (part ? `${page ? 'Pág.' : 'Cap.'} ${part}${of ? ` / ${of}` : ''}` : '') : [season && `T${season}`, part && `E${part}`].filter(Boolean).join(' ');

/** "el capítulo 5 de la temporada 2", "la página 120". '' when it is not known. */
function sayMark(raw: Raw, book: boolean): string {
  const { season, part, page } = readMark(raw.mediaSeasonEpisode, book);
  if (book && page && part) return `la página ${part}`;
  if (part) return `el capítulo ${part}${season ? ` de la temporada ${season}` : ''}`;
  return season ? `la temporada ${season}` : String(raw.mediaSeasonEpisode ?? '').trim();
}

function moved(raw: Raw, { temporada, capitulo, pagina, mas }: Work, book: boolean): Mark | null {
  if (!temporada && !capitulo && !pagina && !mas) return null;
  const was = readMark(raw.mediaSeasonEpisode, book);
  if (mas) return { ...was, page: was.part ? was.page : false, part: (was.part ?? 0) + mas };
  // A new season starts from its beginning; the pages of a book do not change.
  return { season: temporada ?? was.season, part: pagina ?? capitulo, of: pagina ? was.of : undefined, page: Boolean(pagina) };
}

// ---------------------------------------------------------------- saying it

const stars = ({ mediaRating }: Raw): string => (mediaRating > 0 ? `${mediaRating} ${mediaRating === 1 ? 'estrella' : 'estrellas'}` : '');
const word = (raw: Raw, ctx: Context): string => {
  const kind = KINDS[kindOf(raw, ctx)];
  const state = stateOf(raw);
  return state === 'pendiente' ? kind.want : state === 'a_medias' ? 'a medias' : state === 'dejado' ? kind.left : state === 'favorito' ? (kind.it === 'la' ? 'favorita' : 'favorito') : kind.done;
};
/** "Severance, por el capítulo 5 de la temporada 2", "Sapiens, leído, 4 estrellas". */
function tell(raw: Raw, ctx: Context): string {
  const at = stateOf(raw) === 'a_medias' && sayMark(raw, kindOf(raw, ctx) === 'libro');
  return [titleOf(raw), at ? `por ${at}` : word(raw, ctx), over(stateOf(raw)) && stars(raw)].filter(Boolean).join(', ');
}
const finishedAt = (raw: Raw): number => Math.max(0, ...stamps(raw.completionHistory));
/** "el 3 de marzo". '' when it is not over, or not known since when. */
const ended = (raw: Raw, ctx: Context): string => (over(stateOf(raw)) && finishedAt(raw) ? sayDay(dayOf(finishedAt(raw), ctx.timeZone), dayOf(ctx.now, ctx.timeZone)) : '');
/** Where he watches it and who told him about it. */
const about = (raw: Raw, ctx: Context): string[] => [raw.mediaPlatform && `en ${raw.mediaPlatform}`, raw.mediaRecommendedBy && `te ${KINDS[kindOf(raw, ctx)].it} recomendó ${raw.mediaRecommendedBy}`].filter(Boolean);

function line(raw: Raw, ctx: Context): { name: string; note: string; value?: string } {
  const state = stateOf(raw);
  const note = [KINDS[kindOf(raw, ctx)].one, [word(raw, ctx), ended(raw, ctx)].filter(Boolean).join(' '), ...about(raw, ctx), raw.mediaNotes].filter(Boolean).join(', ');
  const value = over(state) ? (raw.mediaRating > 0 ? '★'.repeat(Math.round(raw.mediaRating)) : '') : state === 'a_medias' ? String(raw.mediaSeasonEpisode ?? '') : '';
  return { name: titleOf(raw), note: capital(note), ...(value ? { value } : {}) };
}
const card = (title: string, raws: Raw[], ctx: Context): Card => ({ kind: 'lines', title, lines: raws.slice(0, 20).map((raw) => line(raw, ctx)), place: `lista:${raws[0] ? listOf(raws[0]) : HOME.id}` });

/** All of them, for who looks in everything of his at once. */
export const remembered = (ctx: Context): Array<{ at: string | null; text: string }> =>
  works(ctx).map((raw) => ({ at: ended(raw, ctx) ? new Date(finishedAt(raw)).toISOString() : null, text: [tell(raw, ctx), KINDS[kindOf(raw, ctx)].one, ...about(raw, ctx), raw.mediaNotes].filter(Boolean).join(', ') }));

// ---------------------------------------------------------------- noting it

/** Where a new one goes: a list of his only for that or, if there is none, the library of the app. */
function shelf(kind: Kind, { tasks, store: { data } }: Context): { categoryId: string; sectionId?: string } {
  const lists = tasks.lists().filter((list) => list.kind === 'library');
  const list = lists.find(({ name }) => fold(name).includes(KINDS[kind].place)) ?? lists.find(({ id }) => id === HOME.id) ?? lists[0] ?? HOME;
  const section = [...data.sections.values()].find((item) => !item.deleted_at && item.listId === list.id && fold(`${item.name ?? ''}`).includes(KINDS[kind].place));
  return { categoryId: list.id, ...(section ? { sectionId: section.id } : {}) };
}

function changed(raw: Raw, work: Work, at: string, ctx: Context): Raw {
  const kind = work.tipo ?? kindOf(raw, ctx);
  const was = stateOf(raw);
  const mark = moved(raw, work, kind === 'libro');
  const whole = mark?.page && mark.of && mark.part! >= mark.of;
  const state = work.estado ?? (whole ? 'terminado' : mark ? 'a_medias' : was);
  const history = stamps(raw.completionHistory);
  const today = dayOf(ctx.now, ctx.timeZone);
  const note = work.comentario?.trim();
  return {
    ...raw,
    mediaType: KINDS[kind].type,
    mediaStatus: STATES[state],
    ...(mark ? { mediaSeasonEpisode: writeMark(mark, kind === 'libro') } : {}),
    ...(work.estrellas ? { mediaRating: work.estrellas } : {}),
    ...(work.plataforma?.trim() ? { mediaPlatform: work.plataforma.trim() } : {}),
    ...(work.recomienda?.trim() ? { mediaRecommendedBy: work.recomienda.trim() } : {}),
    ...(note && !String(raw.mediaNotes ?? '').includes(note) ? { mediaNotes: [raw.mediaNotes, note].filter(Boolean).join('. ') } : {}),
    // When he finished it, without ticking it off. "No, todavía no la he acabado" takes back the one of today.
    ...(over(state) && !over(was) ? { completionHistory: [...history, Date.parse(at)] } : !over(state) && over(was) ? { completionHistory: history.filter((stamp) => dayOf(stamp, ctx.timeZone) !== today) } : {}),
  };
}

async function note({ obras = [], cuando }: Args, ctx: Context): Promise<ToolOutcome> {
  const wanted = obras.filter(({ titulo }) => titulo.trim());
  if (!wanted.length) throw new ToolError('Falta qué serie, película o libro es. Pregúntaselo.');
  const at = cuando ? dayThen(cuando, ctx) : ctx.now.toISOString();
  const all = works(ctx);
  const plan = wanted.map((work) => {
    const adding = !moved({ id: '' }, work, false) && (!work.estado || work.estado === 'pendiente') && !work.estrellas;
    const mine = named(work.titulo, all, adding).filter((raw) => !work.tipo || [work.tipo, 'otro'].includes(kindOf(raw, ctx)));
    // With several that fit, the one he is on.
    const old = mine.find((raw) => fold(titleOf(raw)) === fold(work.titulo)) ?? mine.find((raw) => stateOf(raw) === 'a_medias') ?? mine[0];
    const fresh: Raw = { id: randomUUID(), type: 'task', title: capital(work.titulo.trim()).slice(0, 300), status: 'pending', priority: 'none', disableDuration: true, created_at: ctx.now.toISOString(), ...shelf(work.tipo ?? 'otro', ctx) };
    return { work, id: old?.id ?? fresh.id, fresh: old ? null : fresh, was: old && JSON.stringify(old) };
  });
  const ids = new Set(plan.map(({ id }) => id));
  await ctx.tasks.through(
    () =>
      ctx.store.write(({ tasks, lists }) => {
        const rows = new Map<string, Raw>();
        for (const { work, id, fresh } of plan) {
          const raw = rows.get(id) ?? tasks.get(id) ?? fresh;
          if (!raw) continue;
          const next = changed(raw, work, at, ctx);
          if (JSON.stringify(next) !== JSON.stringify(tasks.get(id))) rows.set(id, next);
        }
        const homeless = [...rows.values()].some(({ categoryId }) => categoryId === HOME.id) && (!lists.get(HOME.id) || lists.get(HOME.id)!.deleted_at);
        return { tasks: [...rows.values()], ...(homeless ? { lists: [{ ...HOME, deleted_at: null }] } : {}) };
      }),
    (raw) => ids.has(raw.id),
  );
  const now = [...ids].flatMap((id) => ctx.store.data.tasks.get(id) ?? []);
  const same = plan.every(({ id, was }) => was && was === JSON.stringify(ctx.store.data.tasks.get(id)));
  const [first] = now;
  const done = same && first ? `${titleOf(first)} ya ${KINDS[kindOf(first, ctx)].it} tenías ${word(first, ctx)}.` : `Apuntado: ${now.map((raw) => tell(raw, ctx)).join('; ')}.`;
  return { result: { resumen: done, se_puede_deshacer: !same }, cards: [card(same ? 'Tu biblioteca' : 'Apuntado', now, ctx)], done };
}

// ---------------------------------------------------------------- looking at it

function look({ titulo, tipo, estado, cuando }: Args, ctx: Context): ToolOutcome {
  const all = works(ctx).filter((raw) => !tipo || kindOf(raw, ctx) === tipo);
  const { many } = KINDS[tipo ?? 'otro'];
  const recent = (raws: Raw[], by: (raw: Raw) => string | number) => [...raws].sort((a, b) => (by(a) < by(b) ? 1 : by(a) > by(b) ? -1 : 0));
  const on = recent(all.filter((raw) => stateOf(raw) === 'a_medias'), (raw) => String(raw.updated_at ?? ''));
  if (titulo?.trim()) {
    const [raw] = named(titulo, all);
    if (!raw) throw new ToolError(`En su biblioteca no hay nada que se parezca a «${titulo}».${on.length ? ` A medias tiene: ${on.slice(0, 10).map(titleOf).join(', ')}.` : ''} Díselo y ofrécele apuntarlo.`);
    const { it } = KINDS[kindOf(raw, ctx)];
    const mark = stateOf(raw) === 'a_medias' && sayMark(raw, kindOf(raw, ctx) === 'libro');
    const first = mark ? `De ${titleOf(raw)} vas por ${mark}` : ended(raw, ctx) ? `${titleOf(raw)} ${it} terminaste ${ended(raw, ctx)}` : `${titleOf(raw)} ${it} tienes ${word(raw, ctx)}`;
    const done = `${[first, over(stateOf(raw)) && stars(raw) && `con ${stars(raw)}`, ...about(raw, ctx)].filter(Boolean).join(', ')}.`;
    return { result: { resumen: done, ...line(raw, ctx) }, cards: [card(titleOf(raw), [raw], ctx)], done };
  }
  const span = cuando ? understandSpan(cuando, { now: ctx.now, timeZone: ctx.timeZone, past: true }) : null;
  if (cuando && !span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «este año» o «noviembre».`);
  const her = Boolean(tipo) && KINDS[tipo!].it === 'la';
  const none = (what: string): ToolOutcome => ({ result: { nada: what }, done: `No tienes ${tipo === 'musica' ? 'música' : tipo && KINDS[tipo].one ? `${her ? 'ninguna' : 'ningún'} ${KINDS[tipo].one}` : 'nada'} ${what}.` });
  if (span || (estado && over(estado))) {
    const inside = (raw: Raw) => !span || stamps(raw.completionHistory).some((at) => at >= span.from.getTime() && at < span.to.getTime());
    const read = recent(all.filter((raw) => (estado === 'favorito' ? stateOf(raw) === 'favorito' : over(stateOf(raw))) && inside(raw)), finishedAt);
    if (!read.length) return none([estado === 'favorito' ? 'entre lo favorito' : her ? 'terminada' : 'terminado', cuando].filter(Boolean).join(' '));
    const done = `${cuando ? `${capital(cuando)} has` : 'Has'} terminado ${read.length === 1 ? tell(read[0]!, ctx) : `${read.length}${tipo ? ` ${many}` : ''}: ${some(read.map(titleOf), 5)}`}.`;
    return { result: { resumen: done, terminado: read.slice(0, 20).map((raw) => tell(raw, ctx)) }, cards: [card('Terminado', read, ctx)], done };
  }
  const want = recent(all.filter((raw) => stateOf(raw) === (estado === 'dejado' ? 'dejado' : 'pendiente')), (raw) => String(raw.created_at ?? ''));
  const shown = estado === 'a_medias' ? on : estado ? want : [...on, ...want];
  const waiting = estado === 'dejado' ? KINDS[tipo ?? 'otro'].left : KINDS[tipo ?? 'otro'].want;
  if (!shown.length) return none(estado === 'a_medias' ? 'a medias' : estado ? waiting : 'en tu biblioteca');
  const current = shown.includes(on[0]!) ? on.slice(0, 5).map((raw) => ({ name: titleOf(raw), at: sayMark(raw, kindOf(raw, ctx) === 'libro') })) : [];
  const [known, unknown] = [current.filter(({ at }) => at), current.filter(({ at }) => !at)];
  const lines = [
    known.length ? `Vas ${listed(known.map(({ name, at }) => `por ${at} de ${name}`))}.` : '',
    unknown.length ? `A medias tienes ${known.length ? 'también ' : ''}${listed(unknown.map(({ name }) => name))}.` : '',
    want.length && shown.includes(want[0]!) ? `${capital(waiting)} ${want.length === 1 ? 'tienes' : `tienes ${want.length}${tipo ? '' : ' cosas'}:`} ${some(want.map(titleOf), 4)}.` : '',
  ];
  const done = lines.filter(Boolean).join(' ');
  return { result: { resumen: done, lista: shown.slice(0, 20).map((raw) => tell(raw, ctx)), ...(shown.length > 20 ? { hay_mas: shown.length - 20 } : {}) }, cards: [card(tipo ? capital(many) : 'Tu biblioteca', shown, ctx)], done };
}

// ---------------------------------------------------------------- the tool

const SPOKEN =
  /\bmi serie\b|\b(?:la|una|otra|que|las|unas) series?\b|\bpelis?\b|pelicula|\blibros?\b|\bnovelas?\b|\bcomics?\b|\bmangas?\b|\banime\b|documental|podcast|\bdiscos?\b|\balbum\b|\bcapitulos?\b|\btemporadas?\b|\bepisodios?\b|\bpaginas? \d|\bla pagina\b|netflix|\bhbo\b|disney|prime video|filmin|\bkindle\b|\bcine\b|\b(?:estoy|voy|sigo) (?:viendo|leyendo)\b|\b(?:he|hemos) (?:visto|leido)\b|\bme estoy (?:viendo|leyendo)\b|\b(?:quiero|puedo|podemos|para|que) (?:ver|leer)(?:me)?\b|\bbiblioteca\b|\bpor donde (?:iba|voy)\b/;
/** "Voy por el 6 de Severance": the name of one of his is enough, unless it is a word of every day. */
function hisWork(ctx: ToolContext): boolean {
  const said = new Set(tokens(ctx.said).filter((word) => word.length > 4));
  return said.size > 0 && works(own(ctx)).some((raw) => tokens(titleOf(raw)).some((name) => said.has(name)));
}

export const bibliotecaTools: HelenTool[] = [
  {
    name: 'biblioteca',
    description:
      'Sus series, películas, libros y podcasts: lo que quiere ver o leer, por dónde va, lo que ha terminado y qué le pareció. «Quiero ver Dune», «voy por el 5 de la segunda de Severance», «he acabado Sapiens, un 4», «¿qué series tengo a medias?». Para quitar una, borrar_tareas.',
    status: 'Con tu biblioteca',
    when: (ctx) => mentions(ctx, SPOKEN) || hisWork(ctx),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['apuntar', 'ver'] },
        obras: {
          type: 'array',
          maxItems: 20,
          description: 'Al apuntar, cada una que nombre',
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string', maxLength: 200, description: 'Solo el título, bien escrito: «La casa del dragón»' },
              tipo: { type: 'string', enum: KEYS, description: 'Lo que sea esa obra, aunque no lo diga' },
              estado: { type: 'string', enum: Object.keys(STATES), description: '«Quiero verla» es pendiente; «me ha encantado», favorito. Con capítulo o página no hace falta' },
              temporada: { type: 'integer', minimum: 1, maximum: 200 },
              capitulo: { type: 'integer', minimum: 1, maximum: 5000, description: 'El último que ha visto o leído' },
              pagina: { type: 'integer', minimum: 1, maximum: 20000 },
              mas: { type: 'integer', minimum: 1, maximum: 100, description: 'Solo si no dice cuál, sino cuántos más: «he visto dos capítulos» es 2' },
              estrellas: { type: 'number', minimum: 1, maximum: 5, description: 'Solo si le pone nota él. De 1 a 5: «un 8» es 4' },
              plataforma: { type: 'string', maxLength: 60, description: 'Dónde la ve, si lo dice: Netflix, HBO, Kindle' },
              recomienda: { type: 'string', maxLength: 80, description: 'Quién se la ha recomendado' },
              comentario: { type: 'string', maxLength: 500, description: 'Lo que le ha parecido, con sus palabras' },
            },
            required: ['titulo'],
          },
        },
        titulo: { type: 'string', maxLength: 200, description: 'Al ver: de cuál pregunta' },
        tipo: { type: 'string', enum: KEYS, description: 'Al ver: solo de estas' },
        estado: { type: 'string', enum: Object.keys(STATES), description: 'Al ver: solo las que estén así' },
        cuando: { type: 'string', maxLength: 80, description: 'Sus palabras: al apuntar, el día que la terminó si no es hoy; al ver, el periodo en que las terminó' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      return args.hacer === 'apuntar' ? note(args, ctx) : look(args, ctx);
    },
  },
];
