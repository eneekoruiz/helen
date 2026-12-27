/**
 * Ideas C (lote 9): leisure, creation, home, web and local news. Daily themed
 * crosswords from her own word bank, a daily personality quiz (a game, never a
 * diagnosis), a recurring podcast on a topic scripted from sourced news, selfie
 * and Christmas games, generated-video templates, a year-in-Instagram summary,
 * a room photo turned into a rearrangeable 2D/3D plan, a web he likes rebuilt
 * as her own version, local news with sources, and an animated tour of what
 * Helen can do. Pure sums shared by server and screens: no network, no clock of
 * its own, nothing invented.
 *
 * Where Helen has no model or connector (video generation, Instagram, fetching
 * a public page), this only builds the flow, the data and the order for Helen's
 * queue, with his yes first. Photos and selfies are references he gives (local
 * or his Drive); they are never uploaded to a third party, and publishing or
 * spending never happens by herself. Written from scratch; no AGPL/GPL code
 * copied, and no third-party code, text, images or brands are cloned.
 */
import { spoken } from './dates.ts';
import { addDaysTo, daysBetweenDays, plain } from './hogar.ts';

export { addDaysTo, daysBetweenDays };
const clean = (text: unknown, max = 200): string =>
  String(text ?? '')
    .replace(/[\p{Cc}\p{Cf}<>]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const https = (url: unknown): string | undefined => {
  const text = clean(url, 1000);
  return /^https:\/\/[^\s]+$/.test(text) ? text : undefined;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (text: unknown): text is string => typeof text === 'string' && DAY.test(text) && !Number.isNaN(Date.parse(text));
export { clean as cleanText, https as httpsUrl };

/** Small deterministic seed, so «today's» puzzle and quiz are the same all day. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = <T,>(items: readonly T[], rand: () => number): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};
const dayNumber = (day: string): number => Math.floor(Date.parse(`${day}T12:00:00Z`) / 86_400_000);

// ---------------------------------------------------------------- daily themed crossword

export interface BankWord {
  word: string;
  clue: string;
}
export interface CrosswordTheme {
  id: string;
  name: string;
  words: BankWord[];
}

/** Her own bank: words and clues written for Helen, nothing copied. */
export const CROSSWORD_THEMES: CrosswordTheme[] = [
  {
    id: 'cocina',
    name: 'Cocina',
    words: [
      { word: 'SARTEN', clue: 'Donde se fríe un huevo' },
      { word: 'HORNO', clue: 'Asa y gratina con calor cerrado' },
      { word: 'CUCHILLO', clue: 'Corta, y conviene que esté afilado' },
      { word: 'ACEITE', clue: 'El de oliva, en casi todo' },
      { word: 'TOMATE', clue: 'Rojo, para ensalada o salsa' },
      { word: 'ARROZ', clue: 'Grano blanco de paella' },
      { word: 'SAL', clue: 'Una pizca realza; mucha, arruina' },
      { word: 'PIMIENTA', clue: 'Especia que pica un poco' },
      { word: 'CAZUELA', clue: 'Olla baja para guisos' },
      { word: 'QUESO', clue: 'Curado, tierno o de cabra' },
      { word: 'PAN', clue: 'Recién hecho huele a gloria' },
      { word: 'LECHE', clue: 'Blanca, para el café o el cacao' },
    ],
  },
  {
    id: 'espacio',
    name: 'Espacio',
    words: [
      { word: 'LUNA', clue: 'Satélite que manda en las mareas' },
      { word: 'MARTE', clue: 'Planeta rojo' },
      { word: 'ORBITA', clue: 'Camino que recorre un satélite' },
      { word: 'ESTRELLA', clue: 'Brilla con luz propia' },
      { word: 'COHETE', clue: 'Sube a pulso de combustible' },
      { word: 'SOL', clue: 'Nuestra estrella, sin ir más lejos' },
      { word: 'VENUS', clue: 'Lucero del alba' },
      { word: 'COMETA', clue: 'Hielo y polvo con cola luminosa' },
      { word: 'GALAXIA', clue: 'La Vía Láctea es la nuestra' },
      { word: 'ASTRONAUTA', clue: 'Trabaja fuera de la atmósfera' },
      { word: 'ECLIPSE', clue: 'Cuando un astro tapa a otro' },
      { word: 'SATURNO', clue: 'Planeta de los anillos' },
    ],
  },
  {
    id: 'musica',
    name: 'Música',
    words: [
      { word: 'PIANO', clue: 'Teclas blancas y negras' },
      { word: 'GUITARRA', clue: 'Seis cuerdas y caja de madera' },
      { word: 'RITMO', clue: 'Lo que marca el pie sin querer' },
      { word: 'CORO', clue: 'Muchas voces a la vez' },
      { word: 'NOTA', clue: 'Do, re, mi…' },
      { word: 'VIOLIN', clue: 'Se toca con arco, al hombro' },
      { word: 'TAMBOR', clue: 'Percusión que se golpea' },
      { word: 'MELODIA', clue: 'La parte que se te queda en la cabeza' },
      { word: 'CONCIERTO', clue: 'Música en directo ante público' },
      { word: 'FLAUTA', clue: 'Viento, fina y aguda' },
      { word: 'ACORDE', clue: 'Varias notas sonando juntas' },
      { word: 'BATERIA', clue: 'La que lleva el pulso de la banda' },
    ],
  },
  {
    id: 'naturaleza',
    name: 'Naturaleza',
    words: [
      { word: 'RIO', clue: 'Agua que baja buscando el mar' },
      { word: 'BOSQUE', clue: 'Muchos árboles juntos' },
      { word: 'MAR', clue: 'Salado y enorme' },
      { word: 'NUBE', clue: 'Agua suspendida en el cielo' },
      { word: 'FLOR', clue: 'La parte bonita de la planta' },
      { word: 'MONTE', clue: 'Subir cuesta; bajar, también' },
      { word: 'LLUVIA', clue: 'Cae y moja, a veces a cántaros' },
      { word: 'VIENTO', clue: 'Aire en movimiento' },
      { word: 'SEMILLA', clue: 'De ahí sale la planta' },
      { word: 'PLAYA', clue: 'Arena junto al agua' },
      { word: 'VALLE', clue: 'Terreno bajo entre montes' },
      { word: 'HOJA', clue: 'Verde en primavera, dorada en otoño' },
    ],
  },
  {
    id: 'deporte',
    name: 'Deporte',
    words: [
      { word: 'GOL', clue: 'Lo que se celebra en el fútbol' },
      { word: 'META', clue: 'Donde termina la carrera' },
      { word: 'EQUIPO', clue: 'Juegan juntos o no juegan' },
      { word: 'MEDALLA', clue: 'Oro, plata o bronce al cuello' },
      { word: 'ENTRENO', clue: 'Lo de cada día para mejorar' },
      { word: 'ARBITRO', clue: 'Pita y a veces se equivoca' },
      { word: 'CAMPEON', clue: 'El que gana el torneo' },
      { word: 'PELOTA', clue: 'Redonda, casi siempre' },
      { word: 'CARRERA', clue: 'A ver quién llega antes' },
      { word: 'SALTO', clue: 'De longitud o de altura' },
      { word: 'RED', clue: 'Divide la pista de tenis' },
      { word: 'RECORD', clue: 'La mejor marca hasta hoy' },
    ],
  },
  {
    id: 'tecnologia',
    name: 'Tecnología',
    words: [
      { word: 'ORDENADOR', clue: 'La máquina de trabajar y jugar' },
      { word: 'TECLADO', clue: 'Donde escribes en el ordenador' },
      { word: 'PANTALLA', clue: 'Donde se ve todo' },
      { word: 'RATON', clue: 'Se mueve con la mano, con cable o sin él' },
      { word: 'CODIGO', clue: 'Lo que escriben los programadores' },
      { word: 'RED', clue: 'Conecta máquinas entre sí' },
      { word: 'DATOS', clue: 'Información en bruto' },
      { word: 'MOVIL', clue: 'El teléfono que va en el bolsillo' },
      { word: 'BATERIA', clue: 'Se acaba siempre en el peor momento' },
      { word: 'SERVIDOR', clue: 'Ordenador que atiende a otros' },
      { word: 'ARCHIVO', clue: 'Un fichero guardado' },
      { word: 'CAMARA', clue: 'Hace fotos y vídeos' },
    ],
  },
];

export const normalizeWord = (text: unknown): string =>
  String(text ?? '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-ZÑ]/g, '');

export type Direction = 'h' | 'v';
export interface CrosswordEntry {
  id: string;
  number: number;
  dir: Direction;
  row: number;
  col: number;
  length: number;
  clue: string;
  /** Only on the server's copy; the view strips it until he asks for the solution. */
  answer: string;
}
export interface Crossword {
  day: string;
  theme: string;
  themeName: string;
  rows: number;
  cols: number;
  /** '#' blocked, '.' to fill. */
  grid: string[];
  entries: CrosswordEntry[];
}

interface Placed extends BankWord {
  row: number;
  col: number;
  dir: Direction;
}

/**
 * Her own generator: place words crossing on matching letters, never touching
 * side by side. Deterministic per day and theme, so it is the same puzzle all
 * day and tomorrow brings another.
 */
export function makeCrossword(day: string, themeId?: string): Crossword {
  const theme =
    CROSSWORD_THEMES.find(({ id }) => id === themeId) ??
    CROSSWORD_THEMES[Math.abs(dayNumber(day)) % CROSSWORD_THEMES.length]!;
  const rand = seeded(`crucigrama|${day}|${theme.id}`);
  const bank = shuffled(theme.words, rand).sort((a, b) => b.word.length - a.word.length);
  const cells = new Map<string, string>();
  const key = (row: number, col: number) => `${row},${col}`;
  const placed: Placed[] = [];

  const canPlace = (word: string, row: number, col: number, dir: Direction): number => {
    const dr = dir === 'v' ? 1 : 0;
    const dc = dir === 'h' ? 1 : 0;
    if (cells.has(key(row - dr, col - dc)) || cells.has(key(row + dr * word.length, col + dc * word.length))) return -1;
    let crosses = 0;
    for (let i = 0; i < word.length; i++) {
      const r = row + dr * i;
      const c = col + dc * i;
      const there = cells.get(key(r, c));
      if (there !== undefined) {
        if (there !== word[i]) return -1;
        crosses++;
      } else if (cells.has(key(r + dc, c + dr)) || cells.has(key(r - dc, c - dr))) {
        return -1; // would touch another word side by side
      }
    }
    return crosses;
  };
  const put = (entry: Placed) => {
    placed.push(entry);
    const dr = entry.dir === 'v' ? 1 : 0;
    const dc = entry.dir === 'h' ? 1 : 0;
    [...entry.word].forEach((letter, i) => cells.set(key(entry.row + dr * i, entry.col + dc * i), letter));
  };

  put({ ...bank[0]!, row: 0, col: 0, dir: 'h' });
  const pending = bank.slice(1);
  for (let pass = 0; pass < 4 && pending.length; pass++) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const candidate = pending[i]!;
      let best: { row: number; col: number; dir: Direction; score: number } | undefined;
      const rowsNow = placed.map((one) => one.row);
      const colsNow = placed.map((one) => one.col);
      const centreRow = rowsNow.reduce((a, b) => a + b, 0) / rowsNow.length;
      const centreCol = colsNow.reduce((a, b) => a + b, 0) / colsNow.length;
      for (const other of placed) {
        const odr = other.dir === 'v' ? 1 : 0;
        const odc = other.dir === 'h' ? 1 : 0;
        [...other.word].forEach((letter, at) => {
          [...candidate.word].forEach((mine, index) => {
            if (mine !== letter) return;
            const dir: Direction = other.dir === 'h' ? 'v' : 'h';
            const row = other.row + odr * at - (dir === 'v' ? index : 0);
            const col = other.col + odc * at - (dir === 'h' ? index : 0);
            const crosses = canPlace(candidate.word, row, col, dir);
            if (crosses < 1) return;
            // Crossings first, then compactness, so the grid stays playable on a phone.
            const midRow = row + (dir === 'v' ? candidate.word.length / 2 : 0);
            const midCol = col + (dir === 'h' ? candidate.word.length / 2 : 0);
            const score = crosses * 10 - Math.abs(midRow - centreRow) - Math.abs(midCol - centreCol) + rand() * 0.5;
            if (!best || score > best.score) best = { row, col, dir, score };
          });
        });
      }
      if (best) {
        put({ ...candidate, row: best.row, col: best.col, dir: best.dir });
        pending.splice(i, 1);
      }
    }
  }

  const minRow = Math.min(...placed.map(({ row }) => row));
  const minCol = Math.min(...placed.map(({ col }) => col));
  const norm = placed.map((one) => ({ ...one, row: one.row - minRow, col: one.col - minCol }));
  const rows = Math.max(...norm.map((one) => one.row + (one.dir === 'v' ? one.word.length : 1)));
  const cols = Math.max(...norm.map((one) => one.col + (one.dir === 'h' ? one.word.length : 1)));
  const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => '#'));
  for (const one of norm) {
    const dr = one.dir === 'v' ? 1 : 0;
    const dc = one.dir === 'h' ? 1 : 0;
    [...one.word].forEach((_, i) => (grid[one.row + dr * i]![one.col + dc * i] = '.'));
  }
  const numbers = new Map<string, number>();
  let next = 1;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      if (grid[r]![c] === '.' && norm.some((one) => one.row === r && one.col === c)) numbers.set(key(r, c), next++);
  const entries = norm
    .map((one) => ({
      id: `${one.dir}${numbers.get(key(one.row, one.col))}`,
      number: numbers.get(key(one.row, one.col))!,
      dir: one.dir,
      row: one.row,
      col: one.col,
      length: one.word.length,
      clue: one.clue,
      answer: one.word,
    }))
    .sort((a, b) => a.number - b.number || a.dir.localeCompare(b.dir));
  return { day, theme: theme.id, themeName: theme.name, rows, cols, grid: grid.map((row) => row.join('')), entries };
}

export interface CrosswordProgress {
  day: string;
  theme: string;
  guesses: Record<string, string>;
  solved: string[];
  attempts: number;
  doneAt?: string;
  revealed?: true;
}

/** Check his guesses entry by entry; accents and case do not matter. */
export function checkCrossword(puzzle: Crossword, guesses: Record<string, string>): { right: string[]; wrong: string[]; done: boolean } {
  const right: string[] = [];
  const wrong: string[] = [];
  for (const entry of puzzle.entries) {
    const guess = normalizeWord(guesses[entry.id] ?? '');
    if (!guess) continue;
    (guess === entry.answer ? right : wrong).push(entry.id);
  }
  return { right, wrong, done: right.length === puzzle.entries.length };
}

/** Consecutive days finished, counting back from today (or yesterday, if today is still open). */
export function crosswordStreak(doneDays: readonly string[], today: string): number {
  const done = new Set(doneDays);
  let cursor = done.has(today) ? today : addDaysTo(today, -1);
  let streak = 0;
  while (done.has(cursor)) {
    streak++;
    cursor = addDaysTo(cursor, -1);
  }
  return streak;
}

// ---------------------------------------------------------------- daily personality quiz

export type QuizProfile = 'explorador' | 'creador' | 'organizador' | 'conector';
export const QUIZ_PROFILES: Record<QuizProfile, { name: string; does: string }> = {
  explorador: { name: 'Explorador', does: 'Te tira lo nuevo: sitios, ideas y planes que no has probado.' },
  creador: { name: 'Creador', does: 'Te tira hacer cosas: construir, tocar, escribir, montar.' },
  organizador: { name: 'Organizador', does: 'Te tira el orden que funciona: listas, sistemas y cabos atados.' },
  conector: { name: 'Conector', does: 'Te tira la gente: planes con otros y echar una mano.' },
};
export interface QuizQuestion {
  id: string;
  ask: string;
  options: Array<{ text: string; profile: QuizProfile }>;
}
const q = (id: string, ask: string, explorador: string, creador: string, organizador: string, conector: string): QuizQuestion => ({
  id,
  ask,
  options: [
    { text: explorador, profile: 'explorador' },
    { text: creador, profile: 'creador' },
    { text: organizador, profile: 'organizador' },
    { text: conector, profile: 'conector' },
  ],
});
/** Her own questions. A game about tastes, never a diagnosis or a label that sticks. */
export const QUIZ_BANK: QuizQuestion[] = [
  q('sabado', 'Un sábado libre, ¿qué te apetece?', 'Perderme por un sitio nuevo', 'Montar o tocar algo mío', 'Dejar la semana ordenada', 'Quedar con gente'),
  q('viaje', 'En un viaje, tú eres de…', 'Improvisar sobre la marcha', 'Grabar, dibujar o escribir el viaje', 'Itinerario cerrado y reservas hechas', 'Conocer gente del sitio'),
  q('problema', 'Ante un problema raro…', 'Probar cosas hasta que salga', 'Inventar una solución propia', 'Dividirlo en pasos y tachar', 'Preguntar a quien sepa'),
  q('mesa', 'Tu mesa de trabajo suele estar…', 'Con cosas de mil proyectos', 'Con herramientas a mano', 'Despejada, cada cosa en su sitio', 'Con fotos o notas de gente'),
  q('regalo', 'El mejor regalo para ti sería…', 'Una experiencia que no he vivido', 'Material para crear algo', 'Algo práctico que me faltaba', 'Tiempo con alguien querido'),
  q('aprender', 'Para aprender algo nuevo prefieres…', 'Lanzarme y equivocarme', 'Hacer un proyecto con ello', 'Un temario paso a paso', 'Aprender con alguien'),
  q('casa', 'En casa te gustaría tener…', 'Un rincón que cambie cada mes', 'Un taller o estudio propio', 'Todo etiquetado y a mano', 'Un sofá grande para visitas'),
  q('musica', 'Tu música de fondo ideal…', 'Lo último que hayas descubierto', 'La que haces tú o tus maquetas', 'Tu lista de siempre, en orden', 'La que suena cuando hay gente'),
  q('compra', 'Comprando, te decides por…', 'Lo distinto, aunque arriesgue', 'Lo que puedo personalizar', 'La mejor relación calidad-precio', 'Lo que me han recomendado'),
  q('noche', 'Una noche perfecta termina…', 'Contando una aventura', 'Con algo terminado o avanzado', 'Con mañana ya preparado', 'Con una buena conversación'),
  q('equipo', 'En un equipo sueles ser…', 'El que propone ideas locas', 'El que construye la cosa', 'El que reparte y sigue tareas', 'El que mantiene el buen rollo'),
  q('tiempo', 'Si te sobra una hora…', 'Salgo a dar una vuelta sin rumbo', 'Sigo con mi proyecto', 'Adelanto pendientes', 'Llamo o escribo a alguien'),
  q('libro', 'Eliges un libro por…', 'Un tema que no conozco', 'Que me dé ideas para crear', 'Que me enseñe algo útil', 'Que me lo haya pasado alguien'),
  q('ciudad', 'En una ciudad nueva, primero…', 'Callejeo sin mapa', 'Busco tiendas de material o música', 'Miro el transporte y los horarios', 'Busco dónde se junta la gente'),
  q('error', 'Cuando algo sale mal…', 'Pruebo otra vía enseguida', 'Lo rehago a mi manera', 'Busco dónde falló el plan', 'Lo hablo con alguien'),
  q('fiesta', 'En una fiesta eres de…', 'Probar lo que haya, todo', 'Poner la música o animar', 'Ayudar a que todo funcione', 'Hablar con todo el mundo'),
  q('meta', 'Tu meta de este año suena a…', 'Vivir algo que no he vivido', 'Terminar algo mío y enseñarlo', 'Dejar mi vida en orden', 'Cuidar más a mi gente'),
  q('herramienta', 'Tu herramienta favorita es…', 'La que acabo de descubrir', 'La que me hice o adapté', 'La fiable de siempre', 'La que comparto con otros'),
  q('manana', 'Tu mañana ideal empieza…', 'Sin saber qué pasará hoy', 'Con una idea en la cabeza', 'Con la lista del día clara', 'Desayunando con alguien'),
  q('juego', 'En un juego prefieres…', 'Explorar el mapa entero', 'Construir tu base o tu personaje', 'Optimizar la estrategia', 'Jugar en cooperativo'),
];

export interface QuizDay {
  day: string;
  questions: QuizQuestion[];
}
/** Five questions a day, the same all day, rotating through the bank. */
export function quizOfDay(day: string): QuizDay {
  const rand = seeded(`quiz|${day}`);
  const questions = shuffled(QUIZ_BANK, rand)
    .slice(0, 5)
    .map((question) => ({ ...question, options: shuffled(question.options, rand) }));
  return { day, questions };
}

export interface QuizResult {
  day: string;
  answers: Record<string, QuizProfile>;
  profile: QuizProfile;
  scores: Record<QuizProfile, number>;
  at: string;
}
export function quizResult(day: string, answers: Record<string, QuizProfile>, at: string): QuizResult {
  const scores: Record<QuizProfile, number> = { explorador: 0, creador: 0, organizador: 0, conector: 0 };
  for (const profile of Object.values(answers)) if (profile in scores) scores[profile]++;
  const order: QuizProfile[] = ['explorador', 'creador', 'organizador', 'conector'];
  const profile = order.reduce((best, one) => (scores[one] > scores[best] ? one : best), order[0]!);
  return { day, answers, profile, scores, at };
}
export const quizText = (result: QuizResult): string =>
  `Hoy te ha salido ${QUIZ_PROFILES[result.profile].name.toLowerCase()}: ${QUIZ_PROFILES[result.profile].does} Es un juego de gustos, no un diagnóstico ni una etiqueta: mañana puede salir otra cosa.`;

/** How his results have gone, counted, so the history says something. */
export function quizHistoryText(results: readonly QuizResult[]): string {
  if (!results.length) return 'Sin quiz todavía. Cinco preguntas y te digo qué te tira hoy.';
  const counts = new Map<QuizProfile, number>();
  for (const { profile } of results) counts.set(profile, (counts.get(profile) ?? 0) + 1);
  const parts = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([profile, n]) => `${QUIZ_PROFILES[profile].name.toLowerCase()} ${n}`);
  return `${results.length} ${results.length === 1 ? 'quiz hecho' : 'quizzes hechos'}: ${parts.join(', ')}.`;
}

// ---------------------------------------------------------------- recurring topic podcast

export interface PodcastSource {
  headline: string;
  summary: string;
  source: string;
  url?: string;
  /** Day the piece was published or seen, YYYY-MM-DD. */
  day: string;
}
export interface PodcastShow {
  id: string;
  topic: string;
  title: string;
  cadenceDays: number;
  minutes: number;
  status: 'activo' | 'pausado';
  nextDay: string;
  /** Where Helen should look, when he names sources. No credentials, ever. */
  sources?: string[];
  createdAt: string;
}
export interface PodcastEpisode {
  id: string;
  showId: string;
  day: string;
  title: string;
  /** Lines to read aloud with her existing voice, in order. */
  script: string[];
  sources: PodcastSource[];
  status: 'guion' | 'escuchado';
  /** Only when Helen or he brings real audio; Helen never fakes a file. */
  audioUrl?: string;
  at: string;
}

/** Does a news piece belong to the topic? Word overlap on plain text. */
export const aboutTopic = (topic: string, text: string): boolean => {
  const haystack = ` ${plain(text)} `;
  return plain(topic)
    .split(' ')
    .filter((word) => word.length > 2)
    .some((word) => haystack.includes(` ${word}`));
};

/**
 * The script, from sourced pieces only: every claim names who says it and when.
 * With nothing sourced there is no episode, only an order to Helen to gather.
 */
export function podcastScript(show: Pick<PodcastShow, 'topic' | 'title' | 'minutes'>, pieces: PodcastSource[], day: string): { title: string; script: string[]; sources: PodcastSource[] } {
  const usable = pieces.filter((piece) => clean(piece.headline) && clean(piece.source) && isDay(piece.day)).slice(0, 8);
  const title = `${show.title}, ${spoken(day)}`;
  if (!usable.length)
    return {
      title,
      script: [`Hoy no tengo nada con fuente sobre ${show.topic}, así que no me invento el episodio. Se lo encargo a Helen y te lo traigo cuando haya piezas con su fuente y su fecha.`],
      sources: [],
    };
  const script = [
    `Hola, soy Helen. Esto es ${show.title}, tu pódcast de ${show.topic}, en unos ${show.minutes} minutos.`,
    `Hoy traigo ${usable.length} ${usable.length === 1 ? 'pieza' : 'piezas'}, cada una con su fuente.`,
    ...usable.flatMap((piece, index) => [
      `${index + 1}. ${clean(piece.headline, 200).replace(/[.!?…]+$/, '')}.`,
      clean(piece.summary, 600),
      `Lo cuenta ${clean(piece.source, 80)}, el ${spoken(piece.day)}.`,
    ]),
    'Y hasta aquí el episodio de hoy. Si quieres que siga algún hilo, dime cuál y lo meto en el siguiente.',
  ].filter(Boolean);
  return { title, script, sources: usable };
}

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Her own RSS, if he wants it in a podcast app. An episode only carries an
 * enclosure when there is real audio; script-only episodes travel as text and
 * say so, never as a faked audio file.
 */
export function podcastRss(show: PodcastShow, episodes: readonly PodcastEpisode[], baseUrl = ''): string {
  const items = episodes
    .filter(({ showId }) => showId === show.id)
    .map(
      (episode) => `    <item>
      <title>${escapeXml(episode.title)}</title>
      <guid isPermaLink="false">${escapeXml(episode.id)}</guid>
      <pubDate>${new Date(`${episode.day}T08:00:00Z`).toUTCString()}</pubDate>
      <description>${escapeXml(episode.script.join('\n'))}</description>${episode.audioUrl ? `\n      <enclosure url="${escapeXml(episode.audioUrl)}" type="audio/mpeg" length="0"/>` : '\n      <!-- sin audio: episodio en guion, para escuchar con la voz de Helen -->'}
    </item>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(show.title)}</title>
    <description>Pódcast de ${escapeXml(show.topic)} hecho por Helen, con fuentes en cada episodio.</description>
    <language>es</language>${baseUrl ? `\n    <link>${escapeXml(baseUrl)}</link>` : ''}
${items}
  </channel>
</rss>
`;
}

export const podcastDue = (show: PodcastShow, today: string): boolean => show.status === 'activo' && show.nextDay <= today;

// ---------------------------------------------------------------- creation orders: games, videos, photo, Instagram, web

export type CreationKind = 'juego_selfie' | 'juego_navidad' | 'video' | 'habitacion_foto' | 'instagram' | 'web';
export type CreationStatus = 'borrador' | 'encargado_helen' | 'listo' | 'descartado' | 'publicado_por_el';
export interface CreationOrder {
  id: string;
  kind: CreationKind;
  template?: string;
  title: string;
  /** What he wants, in his words, plus the template's skeleton. */
  prompt: string;
  /** Reference he gave: a local path, a Drive name or an https link of his. Never the photo itself. */
  inputRef?: string;
  inputKind?: 'foto' | 'video';
  /** His yes to using that photo/video for this order. Without it nothing is delegated. */
  consentAt?: string;
  status: CreationStatus;
  resultUrl?: string;
  resultNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreationTemplate {
  id: string;
  name: string;
  needs: 'foto' | 'video' | 'foto_o_video' | 'nada';
  seconds?: number;
  skeleton: string;
  note: string;
}

export const SELFIE_GAMES: CreationTemplate[] = [
  { id: 'personaje', name: '¿Qué personaje serías?', needs: 'foto', skeleton: 'Con su selfie, conviértele en un personaje de ficción inventado (sin copiar caras ni trajes de marcas) y di en una frase qué papel tendría.', note: 'Personaje inventado, nada de imitar a famosos.' },
  { id: 'portada', name: 'Portada de revista inventada', needs: 'foto', skeleton: 'Con su selfie, haz la portada de una revista inventada sobre él: titular grande, tres llamadas divertidas y su foto de protagonista.', note: 'Revista inventada, sin cabeceras reales.' },
  { id: 'otra_epoca', name: 'Tú en otra época', needs: 'foto', skeleton: 'Con su selfie, retrátale como si viviera en la época que elija, con ropa y fondo de entonces.', note: 'La época la elige él.' },
  { id: 'superheroe', name: 'Tu superpoder', needs: 'foto', skeleton: 'Con su selfie, invéntale un superpoder cotidiano y dibújale usándolo, con el nombre del poder en grande.', note: 'Poder inventado y cotidiano, sin franquicias.' },
];

export const CHRISTMAS_GAMES: CreationTemplate[] = [
  { id: 'postal', name: 'Postal navideña', needs: 'foto', skeleton: 'Con su foto, haz una postal de Navidad: nieve suave, luces cálidas y un saludo corto que él dicte.', note: 'Enviarla es cosa suya, con su sí.' },
  { id: 'elfo', name: 'Elfo del taller', needs: 'foto', skeleton: 'Con su selfie, conviértele en elfo del taller de juguetes, con gorro y herramientas, en tono de juego.', note: 'Sin personajes de películas.' },
  { id: 'arbol', name: 'Dentro del árbol', needs: 'foto', skeleton: 'Con su foto, colócale como adorno estrella del árbol de Navidad, con guirnaldas y bolas alrededor.', note: 'Foto solo para este juego.' },
  { id: 'villancico', name: 'Villancico con su nombre', needs: 'nada', skeleton: 'Escribe un villancico corto y propio con su nombre y dos cosas de su año, para leerlo o cantarlo en casa.', note: 'Letra propia, sin copiar villancicos con derechos.' },
];

/** The eight generated videos from Ideas, as order templates for Helen. */
export const VIDEO_TEMPLATES: CreationTemplate[] = [
  { id: 'baile', name: 'Vídeo bailando', needs: 'foto', seconds: 10, skeleton: 'Con su foto, un vídeo corto bailando con energía en un escenario sencillo, cámara fija y sonrisa.', note: 'Baile genérico, sin coreografías ni música con derechos.' },
  { id: 'ventisca', name: 'En plena ventisca', needs: 'foto', seconds: 8, skeleton: 'Con su foto, caminando contra una ventisca de nieve, bufanda al viento, tono épico y divertido.', note: 'Nieve de mentira, sin pasar frío.' },
  { id: 'pelicula90', name: 'Película casera años 90', needs: 'foto_o_video', seconds: 15, skeleton: 'Convierte su foto o vídeo en una película casera de los 90: fecha en la esquina, imagen con grano, zoom torpe y luz de salón.', note: 'Estética de cámara doméstica, sin marcas.' },
  { id: 'tomas_falsas', name: 'Tomas falsas', needs: 'video', seconds: 20, skeleton: 'Con su vídeo, monta unas tomas falsas: repeticiones, risas y cortes como los extras de una película.', note: 'Solo con vídeos suyos o con permiso de quien sale.' },
  { id: 'ballet', name: 'Ballet', needs: 'foto', seconds: 10, skeleton: 'Con su foto, un número de ballet elegante en un escenario vacío, giro final y reverencia.', note: 'Sin copiar coreografías conocidas.' },
  { id: 'regalo', name: 'Vídeo-regalo', needs: 'foto', seconds: 12, skeleton: 'Con su foto, un vídeo-regalo para quien él diga: saludo, confeti y el mensaje que dicte, listo para enviar él.', note: 'Enviarlo es cosa suya, con su sí.' },
  { id: 'rave', name: 'Rave', needs: 'foto', seconds: 10, skeleton: 'Con su foto, en una rave de luces de colores y láseres, bailando entre la multitud.', note: 'Música genérica o ninguna, sin temas con derechos.' },
  { id: 'rehacer', name: 'Rehacer un vídeo', needs: 'video', seconds: 15, skeleton: 'Rehaz su vídeo con el cambio que pida (otro fondo, otro estilo, otro final), manteniendo lo que le gusta del original.', note: 'Solo vídeos suyos o con permiso; nada de rehacer vídeos de terceros.' },
];

export const templateOf = (kind: CreationKind, id?: string): CreationTemplate | undefined =>
  (kind === 'juego_selfie' ? SELFIE_GAMES : kind === 'juego_navidad' ? CHRISTMAS_GAMES : kind === 'video' ? VIDEO_TEMPLATES : []).find((one) => one.id === id);

/**
 * The order as Helen receives it. Privacy travels inside the order: the photo
 * is his, it stays local or in his Drive, and no third party sees it without
 * his express yes naming the service. Nothing is published or paid for.
 */
export function creationOrderText(order: CreationOrder): string {
  const template = templateOf(order.kind, order.template);
  const lines = [
    `Encargo de creación para Helen (${order.kind}${template ? `: ${template.name}` : ''}): ${order.title}.`,
    order.prompt,
    template ? `Plantilla: ${template.skeleton}${template.seconds ? ` Unos ${template.seconds} segundos.` : ''} ${template.note}` : '',
    order.inputRef
      ? `Entrada (${order.inputKind ?? 'foto'} suya): ${order.inputRef}. Privacidad: es su foto/vídeo, con su sí del ${order.consentAt ?? 'sin registrar'} solo para este encargo. No lo subas a ningún tercero sin su sí expreso nombrando el servicio; si el generador lo exige, pregúntale antes.`
      : 'Sin foto de entrada.',
    'Helen no tiene modelo de vídeo ni cuenta para esto: genéralo tú y deja el resultado en su galería de Helen (enlace o nota). No publiques nada ni gastes dinero sin su sí; si cuesta, di cuánto antes.',
  ];
  return lines.filter(Boolean).join('\n');
}

// ---------------------------------------------------------------- year in Instagram

export interface YearSummary {
  year: number;
  account?: string;
  /** Only what he or Helen actually counted. Missing stays missing. */
  posts?: number;
  stories?: number;
  reels?: number;
  followersStart?: number;
  followersEnd?: number;
  topMoments: string[];
  themes: string[];
  months: Array<{ month: string; note: string }>;
  from: 'el' | 'helen';
  at: string;
}

/** What is still missing before a proposal can be honest. */
export function yearMissing(summary: YearSummary): string[] {
  const missing: string[] = [];
  if (summary.posts === undefined && summary.reels === undefined && summary.stories === undefined)
    missing.push('cuántas publicaciones, reels o historias hubo');
  if (!summary.topMoments.length) missing.push('los momentos que él recuerde del año');
  if (!summary.themes.length) missing.push('los temas que se repitieron');
  return missing;
}

/** A proposal to publish, built only from counted data. Publishing is his yes, via Helen. */
export function yearProposal(summary: YearSummary): { caption: string; slides: string[]; missing: string[] } {
  const missing = yearMissing(summary);
  const counted = [
    summary.posts !== undefined ? `${summary.posts} publicaciones` : '',
    summary.reels !== undefined ? `${summary.reels} reels` : '',
    summary.stories !== undefined ? `${summary.stories} historias` : '',
  ].filter(Boolean);
  const slides = [
    `Mi ${summary.year} en Instagram${summary.account ? ` (${summary.account})` : ''}`,
    ...(counted.length ? [`Este año: ${counted.join(', ')}.`] : []),
    ...summary.months.map(({ month, note }) => `${month}: ${note}`),
    ...(summary.topMoments.length ? [`Lo que más recuerdo: ${summary.topMoments.join('; ')}.`] : []),
    ...(summary.themes.length ? [`Temas del año: ${summary.themes.join(', ')}.`] : []),
    ...(summary.followersStart !== undefined && summary.followersEnd !== undefined
      ? [`De ${summary.followersStart} a ${summary.followersEnd} seguidores.`]
      : []),
  ];
  const caption = [
    `Mi ${summary.year}, resumido.`,
    counted.length ? `Este año: ${counted.join(', ')}.` : '',
    summary.topMoments.length ? `Me quedo con: ${summary.topMoments.slice(0, 3).join('; ')}.` : '',
    summary.themes.length ? `Temas que se repitieron: ${summary.themes.join(', ')}.` : '',
    'Gracias a quien estuvo. El año que viene, más.',
  ]
    .filter(Boolean)
    .join('\n');
  return { caption, slides, missing };
}

// ---------------------------------------------------------------- room: photo to rearrangeable plan

export interface Furniture {
  id: string;
  name: string;
  kind: string;
  /** Metres from the top-left corner of the room. */
  x: number;
  y: number;
  w: number;
  d: number;
  rot: 0 | 90;
}
export interface RoomPlan {
  id: string;
  name: string;
  widthM: number;
  depthM: number;
  /** Reference to his photo of the room, when he gives one. Never uploaded. */
  photoRef?: string;
  consentAt?: string;
  furniture: Furniture[];
  updatedAt: string;
}

export const FURNITURE_KINDS: Record<string, { name: string; w: number; d: number }> = {
  cama: { name: 'Cama', w: 1.5, d: 2 },
  sofa: { name: 'Sofá', w: 2, d: 0.9 },
  mesa: { name: 'Mesa', w: 1.4, d: 0.8 },
  escritorio: { name: 'Escritorio', w: 1.4, d: 0.7 },
  silla: { name: 'Silla', w: 0.45, d: 0.45 },
  armario: { name: 'Armario', w: 1.8, d: 0.6 },
  estanteria: { name: 'Estantería', w: 1, d: 0.35 },
  tv: { name: 'Mueble de TV', w: 1.6, d: 0.4 },
  lampara: { name: 'Lámpara', w: 0.35, d: 0.35 },
  planta: { name: 'Planta', w: 0.4, d: 0.4 },
  alfombra: { name: 'Alfombra', w: 2, d: 1.4 },
  comoda: { name: 'Cómoda', w: 1.2, d: 0.5 },
};

const sizeOf = (one: Furniture): { w: number; d: number } => (one.rot === 90 ? { w: one.d, d: one.w } : { w: one.w, d: one.d });
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Keep every piece inside the room; positions snap to 5 cm so dragging feels tidy. */
export function clampFurniture(plan: Pick<RoomPlan, 'widthM' | 'depthM'>, one: Furniture): Furniture {
  const { w, d } = sizeOf(one);
  const snap = (value: number) => Math.round(value / 0.05) * 0.05;
  return {
    ...one,
    x: round2(Math.min(Math.max(snap(one.x), 0), Math.max(plan.widthM - w, 0))),
    y: round2(Math.min(Math.max(snap(one.y), 0), Math.max(plan.depthM - d, 0))),
  };
}

/** Pieces that overlap, named in pairs. A rug under things does not count. */
export function roomOverlaps(plan: RoomPlan): string[] {
  const warnings: string[] = [];
  const solid = plan.furniture.filter(({ kind }) => kind !== 'alfombra');
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      const sa = sizeOf(a);
      const sb = sizeOf(b);
      if (a.x < b.x + sb.w && b.x < a.x + sa.w && a.y < b.y + sb.d && b.y < a.y + sa.d)
        warnings.push(`${a.name} y ${b.name} se solapan.`);
    }
  const used = solid.reduce((sum, one) => sum + sizeOf(one).w * sizeOf(one).d, 0);
  const area = plan.widthM * plan.depthM;
  if (area > 0 && used / area > 0.65) warnings.push(`La habitación va cargada: los muebles ocupan el ${Math.round((used / area) * 100)} % del suelo.`);
  return warnings;
}

/** Simple isometric projection for the client-side 3D-ish view. */
export const isoProject = (x: number, y: number, z: number): [number, number] => [
  round2((x - y) * 0.866),
  round2((x + y) * 0.5 - z),
];

/** The layout in words, for the photo order and for reading aloud. */
export function roomText(plan: RoomPlan): string {
  const pieces = plan.furniture.map((one) => {
    const { w, d } = sizeOf(one);
    return `${one.name} (${w}×${d} m) a ${one.x} m de la izquierda y ${one.y} m del fondo`;
  });
  return `Habitación «${plan.name}», ${plan.widthM}×${plan.depthM} m. ${pieces.length ? pieces.join('; ') + '.' : 'Sin muebles todavía.'}`;
}

// ---------------------------------------------------------------- a web he likes, rebuilt as her own

export interface WebAnalysis {
  title?: string;
  /** Structure only: landmarks and heading levels, never their text copied over. */
  structure: string[];
  headings: number;
  links: number;
  images: number;
  colors: string[];
  fonts: string[];
  dark?: boolean;
  from: 'el' | 'helen';
  at: string;
}
export interface WebClone {
  id: string;
  url: string;
  goal?: string;
  analysis?: WebAnalysis;
  proposal?: { name: string; sections: string[]; palette: string[]; typography: string; notes: string[] };
  status: 'borrador' | 'analizando_helen' | 'propuesta' | 'encargada_helen' | 'descartada';
  createdAt: string;
  updatedAt: string;
}

const stripTags = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Structure and style from HTML he or Helen brings (Helen does not fetch
 * arbitrary addresses herself). Counts and shapes only: no text, code, images
 * or brand assets are carried into her version.
 */
export function analyzeHtml(html: string, from: 'el' | 'helen', at: string): WebAnalysis {
  const text = String(html ?? '').slice(0, 400_000);
  const title = stripTags(text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').slice(0, 120) || undefined;
  const count = (pattern: RegExp): number => text.match(pattern)?.length ?? 0;
  const structure: string[] = [];
  const landmark = (tag: string, name: string) => {
    const n = count(new RegExp(`<${tag}[\\s>]`, 'gi'));
    if (n) structure.push(n > 1 ? `${name} ×${n}` : name);
  };
  landmark('header', 'cabecera');
  landmark('nav', 'navegación');
  landmark('main', 'contenido principal');
  landmark('section', 'secciones');
  landmark('article', 'artículos');
  landmark('aside', 'lateral');
  landmark('footer', 'pie');
  landmark('form', 'formularios');
  landmark('button', 'botones');
  const headings = count(/<h[1-6][\s>]/gi);
  if (headings) structure.push(`${headings} titulares`);
  const colorCount = new Map<string, number>();
  for (const match of text.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const color = match[0].toLowerCase();
    colorCount.set(color, (colorCount.get(color) ?? 0) + 1);
  }
  const colors = [...colorCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([color]) => color);
  const fonts = [
    ...new Set(
      [...text.matchAll(/font-family\s*:\s*([^;}"']+)/gi)]
        .map((match) => clean(match[1]!.split(',')[0], 40))
        .filter((font) => font && !/^(inherit|initial|unset|sans-serif|serif|monospace)$/i.test(font)),
    ),
  ].slice(0, 4);
  const dark = colors.some((color) => {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
    return r! + g! + b! < 140;
  });
  return {
    ...(title ? { title } : {}),
    structure,
    headings,
    links: count(/<a[\s>]/gi),
    images: count(/<img[\s>]/gi),
    colors,
    fonts,
    ...(dark ? { dark: true } : {}),
    from,
    at,
  };
}

/** Her own version: same kind of structure, her words, her palette, no third-party anything. */
export function webProposal(clone: Pick<WebClone, 'url' | 'goal' | 'analysis'>): NonNullable<WebClone['proposal']> {
  const analysis = clone.analysis;
  const sections = ['Portada con lo principal en una frase', 'Qué ofrece, en bloques cortos'];
  if (analysis?.structure.some((one) => one.startsWith('artículos'))) sections.push('Listado de artículos o proyectos, con tarjetas propias');
  if (analysis?.structure.some((one) => one.startsWith('formularios'))) sections.push('Formulario de contacto sencillo');
  sections.push('Sobre mí / quién lo hace', 'Pie con contacto y enlaces');
  return {
    name: clone.goal ? clean(clone.goal, 80) : 'Tu versión propia',
    sections,
    palette: analysis?.colors.length ? analysis.colors.slice(0, 4) : ['#1d4ed8', '#f8fafc', '#0f172a'],
    typography: analysis?.fonts.length
      ? `Inspirada en el aire de ${analysis.fonts[0]}, con una fuente libre parecida y licencia clara`
      : 'Una fuente libre con personalidad, elegida con él',
    notes: [
      `Referencia de estructura y estilo: ${clone.url}. No se copia código, textos, imágenes, logotipos ni marcas de esa web.`,
      'La versión es propia: textos suyos, imágenes suyas o libres, y nombre propio.',
      'Se prepara en una rama o como encargo a Helen; publicar o desplegar, solo con su sí.',
    ],
  };
}

// ---------------------------------------------------------------- local news with sources

export type LocalKind = 'restaurante' | 'plan_gratis' | 'corte' | 'alerta' | 'otro';
export const LOCAL_KINDS: Record<LocalKind, string> = {
  restaurante: 'restaurante nuevo',
  plan_gratis: 'plan gratis',
  corte: 'corte o obra',
  alerta: 'alerta',
  otro: 'novedad',
};
export interface LocalSource {
  id: string;
  name: string;
  kind: LocalKind | 'todo';
  url?: string;
  area?: string;
  at: string;
}
export interface LocalItem {
  id: string;
  kind: LocalKind;
  title: string;
  detail: string;
  /** Every item names its source and the day it was published or seen. No source, no item. */
  source: string;
  url?: string;
  day: string;
  eventDay?: string;
  area?: string;
  from: 'el' | 'helen';
  at: string;
}

/** Fresh first, alerts and cuts before plans; past events drop out. */
export function localFeed(items: readonly LocalItem[], today: string): LocalItem[] {
  const rank: Record<LocalKind, number> = { alerta: 0, corte: 1, restaurante: 2, plan_gratis: 3, otro: 4 };
  return items
    .filter((item) => clean(item.source) && isDay(item.day) && (!item.eventDay || item.eventDay >= today) && daysBetweenDays(item.day, today) <= 45)
    .sort((a, b) => rank[a.kind] - rank[b.kind] || b.day.localeCompare(a.day));
}

export const localItemText = (item: LocalItem): string =>
  `${LOCAL_KINDS[item.kind]}: ${item.title}${item.eventDay ? ` (${spoken(item.eventDay)})` : ''}. ${item.detail} Lo cuenta ${item.source}, el ${spoken(item.day)}${item.url ? `: ${item.url}` : ''}.`;

// ---------------------------------------------------------------- animated tour of her capacities

export interface TourStep {
  id: string;
  title: string;
  body: string;
  /** Face she shows while saying it; the client animates it with her voice. */
  face: 'hola' | 'piensa' | 'contenta' | 'seria' | 'guino';
  say: string;
  section: string;
}
export const TOUR_STEPS: TourStep[] = [
  { id: 'hola', title: 'Hola, soy Helen', body: 'Tu asistente local: te conozco, guardo tus cosas y trabajo con Helen, que es mi jefa y cubre lo de fuera.', face: 'hola', say: 'Hola, soy Helen. Te enseño lo que sé hacer, en un minuto.', section: 'ideas' },
  { id: 'dia', title: 'Tu día, ordenado', body: 'Panel cada mañana, periódico imprimible, correo importante separado del ruido y plan del día.', face: 'contenta', say: 'Cada mañana te dejo el panel y el periódico con tu día ordenado.', section: 'ideas' },
  { id: 'equipo', title: 'Mi equipo', body: 'Nutricionista, coach y profesora con nombre y voz propios, cada uno con su interruptor. El plan de la persona real manda.', face: 'piensa', say: 'Trabajo con un equipo de especialistas, y cada uno se puede apagar.', section: 'equipo' },
  { id: 'casa', title: 'Casa y compra', body: 'Despensa, lista que aprende tu recorrido, comparador con reseñas y vigilancia de bajadas de precio.', face: 'contenta', say: 'En casa llevo la despensa, la compra y los precios vigilados.', section: 'casa' },
  { id: 'dinero', title: 'Dinero sin sustos', body: 'Suscripciones olvidadas, objetivo de ahorro con recortes propuestos, factura de internet y seguro de coche comparados.', face: 'seria', say: 'Con el dinero comparo y propongo. Gastar, cancelar o contratar, solo con tu sí.', section: 'ideas' },
  { id: 'viajes', title: 'Viajes', body: 'Hoteles, vuelos y coche comparados por el total con tasas, itinerario guardado y seguimiento de vuelos.', face: 'guino', say: 'Para viajar comparo el total real y vigilo tu vuelo por si cambia.', section: 'viajes' },
  { id: 'ocio', title: 'Ocio y creación', body: 'Crucigrama y quiz diarios, pódcast de tu tema, juegos con tu selfie y vídeos generados por encargo a Helen.', face: 'contenta', say: 'Y también juego: crucigramas, quiz, pódcast y vídeos con tu foto, solo con tu sí.', section: 'ideas' },
  { id: 'local', title: 'Tu barrio', body: 'Novedades cerca de ti con su fuente y su fecha: restaurantes, planes gratis, cortes y alertas.', face: 'piensa', say: 'Te traigo novedades de cerca, siempre con su fuente y su fecha.', section: 'ideas' },
  { id: 'permisos', title: 'Tú mandas', body: 'Cada capacidad tiene interruptor y nivel de permiso. Publicar, gastar, reservar o cancelar nunca lo hago sola.', face: 'seria', say: 'Todo se puede apagar, y lo importante siempre te pregunta antes.', section: 'altavoz' },
  { id: 'fin', title: 'Eso es todo', body: 'Pídeme lo que sea por voz o por texto. Si no puedo, se lo dejo a Helen en su cola y te lo digo claro.', face: 'guino', say: 'Eso es todo. Pídeme lo que sea, y si no puedo, se lo paso a Helen.', section: 'ideas' },
];

export interface TourProgress {
  step: number;
  doneAt?: string;
  at: string;
}

// ---------------------------------------------------------------- the view

export interface IdeasCView {
  crossword: {
    puzzle: Omit<Crossword, 'entries'> & { entries: Array<Omit<CrosswordEntry, 'answer'> & { answer?: string }> };
    progress?: CrosswordProgress;
    streak: number;
    doneDays: number;
    themes: Array<{ id: string; name: string }>;
  };
  quiz: { today: QuizDay; result?: QuizResult; history: QuizResult[]; historyText: string };
  podcast: { shows: PodcastShow[]; episodes: PodcastEpisode[] };
  creations: CreationOrder[];
  templates: { selfie: CreationTemplate[]; navidad: CreationTemplate[]; video: CreationTemplate[] };
  year?: { summary: YearSummary; proposal: ReturnType<typeof yearProposal> };
  rooms: Array<{ plan: RoomPlan; warnings: string[]; text: string }>;
  webs: WebClone[];
  local: { area?: string; sources: LocalSource[]; items: LocalItem[] };
  tour: { steps: TourStep[]; progress?: TourProgress };
  missing: string[];
}
