/**
 * la profesora, the teacher (phase 5): gaps with related topics, general-knowledge games, visual explanations as data,
 * confidence-aware repetition, role-play practice, missions and levels, habit strength, cautious correlations
 * and two-minute lessons. Pure sums and her own banks; the server keeps the documents. Nothing here is copied
 * from Loop (GPL) or DeepTutor: the scheduling is our own, from the public idea of spaced repetition.
 */

// ---------------------------------------------------------------- confidence and repetition (point 64)

/** How sure he sounded. `sin_decir` is not a confirmation: a lucky or hedged right answer does not count as known. */
export type Confidence = 'seguro' | 'dudando' | 'sin_decir';

/** Days until the next review, by step. A card is learnt only after the last one, with confident rights. */
export const INTERVALS = [1, 3, 7, 16];

export interface Schedule {
  step: number;
  /** Days until it comes back, or null when it is learnt and does not come back. */
  dueIn: number | null;
  confirmations: number;
  /** It counts as known now: right, sure of himself, and not the first time. */
  known: boolean;
}

/**
 * What an answer does to a card. Wrong or unsure: back to tomorrow, however far it had got. Right and sure the
 * first time: also tomorrow, to confirm it. Only confident rights on later rounds move it along, and it is
 * learnt after the last interval with at least two of them on different rounds.
 */
export function schedule(step: number | undefined, confirmations: number, right: boolean, confidence: Confidence): Schedule {
  if (!right) return { step: 0, dueIn: INTERVALS[0]!, confirmations: 0, known: false };
  if (confidence !== 'seguro') return { step: 0, dueIn: INTERVALS[0]!, confirmations, known: false };
  const sure = confirmations + 1;
  if (step === undefined) return { step: 0, dueIn: INTERVALS[0]!, confirmations: sure, known: false };
  const next = step + 1;
  if (next >= INTERVALS.length && sure >= 2) return { step: next, dueIn: null, confirmations: sure, known: true };
  const kept = Math.min(next, INTERVALS.length - 1);
  return { step: kept, dueIn: INTERVALS[kept]!, confirmations: sure, known: false };
}

// ---------------------------------------------------------------- gaps (point 7)

export type Priority = 'alta' | 'media' | 'baja';

export interface Gap {
  id: string;
  subject: string;
  topic: string;
  /** Topics that lean on this one or sit next to it: where a similar gap is suspected. */
  related: string[];
  fails: number;
  /** Right but unsure: he half knows it. */
  unsure: number;
  rights: number;
  /** `sospecha`: never tested, suspected because a related topic failed. It asks before believing it. */
  status: 'abierta' | 'sospecha' | 'cerrada';
  /** He or la profesora pinned the priority; without it, the score decides. */
  pinned?: Priority;
  firstAt: string;
  lastAt: string;
}

const fold = (text: string): string => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
export const sameTopic = (a: string, b: string): boolean => fold(a) === fold(b);

/** How much it presses: fails weigh most, unsure rights half, confident rights relieve it. */
export const gapScore = (gap: Gap): number =>
  gap.fails * 3 + gap.unsure * 2 - gap.rights + (gap.pinned === 'alta' ? 10 : gap.pinned === 'baja' ? -10 : 0);

export const gapPriority = (gap: Gap): Priority => gap.pinned ?? (gapScore(gap) >= 6 ? 'alta' : gapScore(gap) >= 3 ? 'media' : 'baja');

/** Open gaps first, the most pressing first. Suspected ones go apart: they are a question, not a fact. */
export const openGaps = (gaps: Gap[]): Gap[] =>
  gaps.filter(({ status }) => status === 'abierta').sort((a, b) => gapScore(b) - gapScore(a) || b.lastAt.localeCompare(a.lastAt));
export const suspectedGaps = (gaps: Gap[]): Gap[] => gaps.filter(({ status }) => status === 'sospecha');

/**
 * Notes what an answer says about a topic, and suspects the related ones nobody has tested yet.
 * A confident right on a suspected topic clears the suspicion; on an open gap it only relieves it,
 * and the gap closes when confident rights clearly outnumber the fails.
 */
export function noteGap(
  gaps: Gap[],
  made: { id: () => string; at: string; subject: string; topic: string; related?: string[] },
  outcome: 'fallo' | 'dudando' | 'seguro',
): Gap[] {
  const topic = made.topic.trim() || made.subject;
  const related = [...new Set((made.related ?? []).map((one) => one.trim()).filter((one) => one && !sameTopic(one, topic)))].slice(0, 8);
  let next = gaps.map((gap) => ({ ...gap, related: [...gap.related] }));
  let gap = next.find((one) => sameTopic(one.subject, made.subject) && sameTopic(one.topic, topic));
  if (!gap) {
    gap = { id: made.id(), subject: made.subject, topic, related: [], fails: 0, unsure: 0, rights: 0, status: 'abierta', firstAt: made.at, lastAt: made.at };
    next = [...next, gap];
  }
  gap.related = [...new Set([...gap.related, ...related])].slice(0, 8);
  gap.lastAt = made.at;
  if (outcome === 'fallo') gap.fails += 1;
  else if (outcome === 'dudando') gap.unsure += 1;
  else gap.rights += 1;
  if (outcome === 'seguro' && gap.status === 'sospecha' && !gap.fails && !gap.unsure) gap.status = 'cerrada';
  else if (outcome !== 'seguro') gap.status = 'abierta';
  else if (gap.rights >= gap.fails + gap.unsure + 2) gap.status = 'cerrada';
  // Related topics with no record at all are suspected, never asserted: they wait to be checked.
  if (outcome !== 'seguro') {
    for (const name of related) {
      if (!next.some((one) => sameTopic(one.subject, made.subject) && sameTopic(one.topic, name)))
        next = [...next, { id: made.id(), subject: made.subject, topic: name, related: [topic], fails: 0, unsure: 0, rights: 0, status: 'sospecha', firstAt: made.at, lastAt: made.at }];
    }
  }
  return next.slice(-300);
}

// ---------------------------------------------------------------- visual explanations as data (point 43)

/** A diagram, a table or a timeline as data the screen draws. Never an external image. */
export type Visual =
  | { kind: 'tabla'; title: string; columns: string[]; rows: string[][] }
  | { kind: 'diagrama'; title: string; nodes: Array<{ id: string; label: string; detail?: string }>; edges: Array<{ from: string; to: string; label?: string }> }
  | { kind: 'linea'; title: string; steps: Array<{ label: string; detail?: string }> }
  | { kind: 'comparacion'; title: string; left: { name: string; points: string[] }; right: { name: string; points: string[] } };

const text = (value: unknown, max = 160): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const texts = (value: unknown, max: number, each = 160): string[] =>
  (Array.isArray(value) ? value.map((one) => text(one, each)).filter(Boolean) : []).slice(0, max);

/** Whatever the model proposes, only a bounded, drawable visual gets through. Null when it does not hold up. */
export function cleanVisual(value: unknown): Visual | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const title = text(raw.title, 120) || 'Explicación';
  if (raw.kind === 'tabla') {
    const columns = texts(raw.columns, 6, 60);
    const rows = (Array.isArray(raw.rows) ? raw.rows : [])
      .map((row) => (Array.isArray(row) ? row.map((cell) => text(cell, 80)) : []))
      .filter((row) => row.length)
      .slice(0, 12)
      .map((row) => columns.map((_, i) => row[i] ?? ''));
    return columns.length >= 2 && rows.length ? { kind: 'tabla', title, columns, rows } : null;
  }
  if (raw.kind === 'diagrama') {
    const nodes = (Array.isArray(raw.nodes) ? raw.nodes : [])
      .flatMap((node) => {
        if (!node || typeof node !== 'object') return [];
        const { id, label, detail } = node as Record<string, unknown>;
        const clean = text(label, 60);
        return clean ? [{ id: text(id, 40) || clean, label: clean, ...(text(detail) ? { detail: text(detail) } : {}) }] : [];
      })
      .slice(0, 10);
    const ids = new Set(nodes.map(({ id }) => id));
    const edges = (Array.isArray(raw.edges) ? raw.edges : [])
      .flatMap((edge) => {
        if (!edge || typeof edge !== 'object') return [];
        const { from, to, label } = edge as Record<string, unknown>;
        return ids.has(text(from, 40)) && ids.has(text(to, 40)) && from !== to
          ? [{ from: text(from, 40), to: text(to, 40), ...(text(label, 60) ? { label: text(label, 60) } : {}) }]
          : [];
      })
      .slice(0, 16);
    return nodes.length >= 2 ? { kind: 'diagrama', title, nodes, edges } : null;
  }
  if (raw.kind === 'linea') {
    const steps = (Array.isArray(raw.steps) ? raw.steps : [])
      .flatMap((step) => {
        if (!step || typeof step !== 'object') return [];
        const { label, detail } = step as Record<string, unknown>;
        return text(label, 80) ? [{ label: text(label, 80), ...(text(detail) ? { detail: text(detail) } : {}) }] : [];
      })
      .slice(0, 10);
    return steps.length >= 2 ? { kind: 'linea', title, steps } : null;
  }
  if (raw.kind === 'comparacion') {
    const side = (value: unknown) => {
      if (!value || typeof value !== 'object') return null;
      const { name, points } = value as Record<string, unknown>;
      const clean = texts(points, 6);
      return text(name, 60) && clean.length ? { name: text(name, 60), points: clean } : null;
    };
    const [left, right] = [side(raw.left), side(raw.right)];
    return left && right ? { kind: 'comparacion', title, left, right } : null;
  }
  return null;
}

/** The same visual in words, for voice and channels without a screen. */
export function visualText(visual: Visual): string {
  if (visual.kind === 'tabla')
    return [`${visual.title}:`, visual.columns.join(' | '), ...visual.rows.map((row) => row.join(' | '))].join('\n');
  if (visual.kind === 'diagrama') {
    const label = new Map(visual.nodes.map(({ id, label: name }) => [id, name]));
    return [
      `${visual.title}:`,
      ...visual.nodes.map(({ label: name, detail }) => `- ${name}${detail ? `: ${detail}` : ''}`),
      ...visual.edges.map(({ from, to, label: why }) => `${label.get(from)} → ${label.get(to)}${why ? ` (${why})` : ''}`),
    ].join('\n');
  }
  if (visual.kind === 'linea')
    return [`${visual.title}:`, ...visual.steps.map(({ label, detail }, i) => `${i + 1}. ${label}${detail ? `: ${detail}` : ''}`)].join('\n');
  return [
    `${visual.title}:`,
    `${visual.left.name}: ${visual.left.points.join('; ')}.`,
    `${visual.right.name}: ${visual.right.points.join('; ')}.`,
  ].join('\n');
}

// ---------------------------------------------------------------- general-knowledge game (point 8)

export interface CultureQuestion {
  id: string;
  category: string;
  q: string;
  a: string;
  /** Other ways of saying it that also count. */
  aliases?: string[];
  why: string;
  level: 1 | 2 | 3;
}

/** Her own bank, written for Helen. No question bank copied from anywhere. */
export const CULTURE: CultureQuestion[] = [
  { id: 'h1', category: 'Historia', q: '¿En qué año cayó el Muro de Berlín?', a: '1989', why: 'Cayó el 9 de noviembre de 1989 y Alemania se reunificó al año siguiente.', level: 1 },
  { id: 'h2', category: 'Historia', q: '¿Qué civilización construyó Machu Picchu?', a: 'La inca', aliases: ['incas', 'los incas'], why: 'Lo levantaron los incas en el siglo XV, en los Andes peruanos.', level: 1 },
  { id: 'h3', category: 'Historia', q: '¿Quién fue el primer presidente de Estados Unidos?', a: 'George Washington', aliases: ['Washington'], why: 'Gobernó de 1789 a 1797, tras la guerra de independencia.', level: 1 },
  { id: 'h4', category: 'Historia', q: '¿En qué siglo se inventó la imprenta de tipos móviles en Europa?', a: 'En el siglo XV', aliases: ['siglo 15', 'xv', '15'], why: 'Gutenberg la puso en marcha hacia 1450 en Maguncia.', level: 2 },
  { id: 'h5', category: 'Historia', q: '¿Qué imperio cayó en 1453 con la toma de Constantinopla?', a: 'El bizantino', aliases: ['bizantino', 'imperio romano de oriente'], why: 'Los otomanos de Mehmed II tomaron la ciudad y acabaron con el Imperio bizantino.', level: 2 },
  { id: 'h6', category: 'Historia', q: '¿Qué tratado puso fin a la Primera Guerra Mundial?', a: 'El de Versalles', aliases: ['versalles', 'tratado de versalles'], why: 'Se firmó en 1919 y cargó a Alemania con reparaciones y pérdidas de territorio.', level: 2 },
  { id: 'h7', category: 'Historia', q: '¿En qué año llegó el ser humano a la Luna por primera vez?', a: '1969', why: 'El Apolo 11 alunizó el 20 de julio de 1969.', level: 1 },
  { id: 'h8', category: 'Historia', q: '¿Qué reina egipcia se alió con Julio César y Marco Antonio?', a: 'Cleopatra', why: 'Cleopatra VII gobernó Egipto y buscó el apoyo de Roma para mantener el trono.', level: 2 },
  { id: 'g1', category: 'Geografía', q: '¿Cuál es la capital de Australia?', a: 'Canberra', why: 'No es Sídney: Canberra se creó a propósito como capital.', level: 2 },
  { id: 'g2', category: 'Geografía', q: '¿Qué río atraviesa Egipto de sur a norte?', a: 'El Nilo', aliases: ['nilo'], why: 'El Nilo desemboca en el Mediterráneo formando un gran delta.', level: 1 },
  { id: 'g3', category: 'Geografía', q: '¿Cuál es el desierto cálido más grande del mundo?', a: 'El Sáhara', aliases: ['sahara'], why: 'Ocupa gran parte del norte de África, unos 9 millones de km².', level: 1 },
  { id: 'g4', category: 'Geografía', q: '¿Qué país tiene más habitantes del mundo?', a: 'La India', aliases: ['india'], why: 'Superó a China en 2023, con más de 1.400 millones de personas.', level: 2 },
  { id: 'g5', category: 'Geografía', q: '¿En qué país está el monte Kilimanjaro?', a: 'Tanzania', why: 'Es la montaña más alta de África, con 5.895 metros.', level: 2 },
  { id: 'g6', category: 'Geografía', q: '¿Qué estrecho separa España de Marruecos?', a: 'El de Gibraltar', aliases: ['gibraltar', 'estrecho de gibraltar'], why: 'En su punto más estrecho mide unos 14 kilómetros.', level: 1 },
  { id: 'g7', category: 'Geografía', q: '¿Cuál es el lago más profundo del mundo?', a: 'El Baikal', aliases: ['baikal'], why: 'Está en Siberia y guarda cerca de una quinta parte del agua dulce superficial del planeta.', level: 3 },
  { id: 'g8', category: 'Geografía', q: '¿Qué capital europea está atravesada por el río Danubio y fue capital de un imperio?', a: 'Viena', why: 'Viena fue la capital del Imperio austrohúngaro.', level: 2 },
  { id: 'c1', category: 'Ciencia', q: '¿Qué gas absorben las plantas para hacer la fotosíntesis?', a: 'Dióxido de carbono', aliases: ['co2', 'dioxido de carbono'], why: 'Lo convierten en azúcares y liberan oxígeno.', level: 1 },
  { id: 'c2', category: 'Ciencia', q: '¿Cuántos huesos tiene un adulto, más o menos?', a: '206', aliases: ['doscientos seis'], why: 'Un bebé nace con unos 300; muchos se fusionan al crecer.', level: 2 },
  { id: 'c3', category: 'Ciencia', q: '¿Qué planeta es el más cercano al Sol?', a: 'Mercurio', why: 'Aun así no es el más caliente: ese es Venus, por su atmósfera.', level: 1 },
  { id: 'c4', category: 'Ciencia', q: '¿Cuál es la unidad de la fuerza en el sistema internacional?', a: 'El newton', aliases: ['newton', 'n'], why: 'Un newton acelera un kilo a un metro por segundo al cuadrado.', level: 2 },
  { id: 'c5', category: 'Ciencia', q: '¿Qué parte de la célula guarda el ADN en los seres con núcleo?', a: 'El núcleo', aliases: ['nucleo'], why: 'Ahí están los cromosomas; las mitocondrias guardan un poco de ADN propio.', level: 1 },
  { id: 'c6', category: 'Ciencia', q: '¿A qué temperatura hierve el agua a nivel del mar?', a: 'A 100 grados', aliases: ['100', 'cien grados'], why: 'En la montaña hierve antes, porque hay menos presión.', level: 1 },
  { id: 'c7', category: 'Ciencia', q: '¿Qué científico formuló la teoría de la evolución por selección natural?', a: 'Charles Darwin', aliases: ['darwin'], why: 'La publicó en 1859 en «El origen de las especies».', level: 1 },
  { id: 'c8', category: 'Ciencia', q: '¿Qué partícula se conoce como la de Dios en los titulares?', a: 'El bosón de Higgs', aliases: ['higgs', 'boson de higgs'], why: 'Se detectó en el CERN en 2012 y explica cómo las partículas tienen masa.', level: 3 },
  { id: 'a1', category: 'Arte y letras', q: '¿Quién pintó «Las meninas»?', a: 'Velázquez', aliases: ['velazquez', 'diego velazquez'], why: 'Lo pintó en 1656 y se retrató a sí mismo trabajando.', level: 1 },
  { id: 'a2', category: 'Arte y letras', q: '¿Quién escribió «Cien años de soledad»?', a: 'Gabriel García Márquez', aliases: ['garcia marquez', 'gabo'], why: 'Se publicó en 1967 y es la novela emblemática del realismo mágico.', level: 1 },
  { id: 'a3', category: 'Arte y letras', q: '¿Qué instrumento tiene 88 teclas?', a: 'El piano', aliases: ['piano'], why: '52 blancas y 36 negras en un piano estándar.', level: 1 },
  { id: 'a4', category: 'Arte y letras', q: '¿En qué ciudad está el museo del Louvre?', a: 'París', aliases: ['paris'], why: 'Es el museo más visitado del mundo; guarda la Mona Lisa.', level: 1 },
  { id: 'a5', category: 'Arte y letras', q: '¿Quién compuso la Novena sinfonía, la del Himno a la alegría?', a: 'Beethoven', aliases: ['ludwig van beethoven'], why: 'La estrenó en 1824, ya completamente sordo.', level: 2 },
  { id: 'a6', category: 'Arte y letras', q: '¿Qué pintor se cortó parte de una oreja?', a: 'Van Gogh', aliases: ['vincent van gogh'], why: 'Ocurrió en Arlés en 1888, en plena crisis.', level: 1 },
  { id: 'a7', category: 'Arte y letras', q: '¿Quién escribió «Don Quijote de la Mancha»?', a: 'Miguel de Cervantes', aliases: ['cervantes'], why: 'La primera parte salió en 1605; la segunda, diez años después.', level: 1 },
  { id: 'a8', category: 'Arte y letras', q: '¿Qué arquitecto diseñó la Sagrada Familia de Barcelona?', a: 'Antoni Gaudí', aliases: ['gaudi'], why: 'La empezó en 1883 y aún se está terminando con sus planos y maquetas.', level: 2 },
  { id: 'd1', category: 'Deporte', q: '¿Cada cuántos años se celebran los Juegos Olímpicos de verano?', a: 'Cada cuatro', aliases: ['4', 'cuatro años', '4 años'], why: 'Los de invierno van en el ciclo contrario, también cada cuatro.', level: 1 },
  { id: 'd2', category: 'Deporte', q: '¿Cuántos jugadores de un equipo de fútbol hay en el campo?', a: 'Once', aliases: ['11'], why: 'Once por equipo, portero incluido.', level: 1 },
  { id: 'd3', category: 'Deporte', q: '¿En qué deporte se usa el término «mate» para ganar?', a: 'En el ajedrez', aliases: ['ajedrez'], why: 'El jaque mate deja al rey sin escapatoria.', level: 1 },
  { id: 'd4', category: 'Deporte', q: '¿Qué país ha ganado más Mundiales de fútbol?', a: 'Brasil', why: 'Lleva cinco, el último en 2002.', level: 2 },
  { id: 'd5', category: 'Deporte', q: '¿Cuánto mide un maratón, redondeando?', a: '42 kilómetros', aliases: ['42', '42 km', '42,195'], why: 'Son 42,195 km desde los Juegos de Londres de 1908.', level: 2 },
  { id: 'd6', category: 'Deporte', q: '¿En qué ciudad nacieron los Juegos Olímpicos antiguos?', a: 'En Olimpia', aliases: ['olimpia'], why: 'Se celebraban en Olimpia, en Grecia, en honor a Zeus.', level: 2 },
  { id: 'd7', category: 'Deporte', q: '¿Qué ciclista español ganó cinco Tours seguidos en los noventa?', a: 'Miguel Induráin', aliases: ['indurain'], why: 'Ganó el Tour de 1991 a 1995, cinco años seguidos.', level: 2 },
  { id: 'd8', category: 'Deporte', q: '¿Cuántos anillos tiene la bandera olímpica?', a: 'Cinco', aliases: ['5'], why: 'Representan los continentes habitados unidos por el deporte.', level: 1 },
  { id: 'l1', category: 'Lengua y mundo', q: '¿Qué idioma tiene más hablantes nativos?', a: 'El chino mandarín', aliases: ['chino', 'mandarin'], why: 'El inglés gana en hablantes totales contando a quienes lo aprenden.', level: 2 },
  { id: 'l2', category: 'Lengua y mundo', q: '¿Cómo se dice «gracias» en euskera?', a: 'Eskerrik asko', aliases: ['eskerrik asko', 'eskerrik'], why: 'Literalmente, «muchas gracias».', level: 2 },
  { id: 'l3', category: 'Lengua y mundo', q: '¿Qué moneda se usa en Japón?', a: 'El yen', aliases: ['yen'], why: 'Su símbolo es ¥ y no tiene céntimos en la práctica.', level: 1 },
  { id: 'l4', category: 'Lengua y mundo', q: '¿Cuántos lados tiene un hexágono?', a: 'Seis', aliases: ['6'], why: 'Es la forma de las celdas de un panal, porque aprovecha el espacio.', level: 1 },
  { id: 'l5', category: 'Lengua y mundo', q: '¿Qué significan las siglas ADN?', a: 'Ácido desoxirribonucleico', aliases: ['acido desoxirribonucleico'], why: 'Es la molécula que guarda las instrucciones de cada célula.', level: 2 },
  { id: 'l6', category: 'Lengua y mundo', q: '¿En qué país se inventó el papel?', a: 'En China', aliases: ['china'], why: 'Se le atribuye a Cai Lun, hacia el año 105.', level: 2 },
  { id: 'l7', category: 'Lengua y mundo', q: '¿Cuál es el océano más grande?', a: 'El Pacífico', aliases: ['pacifico'], why: 'Ocupa más superficie que toda la tierra firme junta.', level: 1 },
  { id: 'l8', category: 'Lengua y mundo', q: '¿Qué número es el romano XL?', a: '40', aliases: ['cuarenta'], why: 'X antes de L resta: 50 menos 10.', level: 2 },
];

export interface GameAnswer {
  id: string;
  category: string;
  right: boolean;
  at: string;
}

/** Does what he said count? Forgiving with accents, articles and extra words, strict with the heart of it. */
export function gameRight(question: CultureQuestion, said: string): boolean {
  const clean = (value: string) => fold(value).replace(/[^a-z0-9 ]/g, ' ').replace(/\b(el|la|los|las|un|una|en|de|del|a)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const his = ` ${clean(said)} `;
  return [question.a, ...(question.aliases ?? [])].some((want) => {
    const core = clean(want);
    return core.length > 1 && his.includes(` ${core} `) || (core.length > 3 && clean(said) === core);
  });
}

/** A round from her bank: the ones he has not seen first, his weak categories a bit more often. Deterministic with a seed. */
export function pickGame(history: GameAnswer[], count: number, seed: number, category = ''): CultureQuestion[] {
  let state = seed >>> 0 || 1;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  const seen = new Map<string, number>();
  const byCategory = new Map<string, { asked: number; right: number }>();
  for (const answer of history) {
    seen.set(answer.id, (seen.get(answer.id) ?? 0) + 1);
    const so = byCategory.get(answer.category) ?? { asked: 0, right: 0 };
    byCategory.set(answer.category, { asked: so.asked + 1, right: so.right + Number(answer.right) });
  }
  const weak = (name: string): number => {
    const so = byCategory.get(name);
    return so && so.asked >= 3 ? 1 - so.right / so.asked : 0.3;
  };
  return CULTURE.filter((question) => !category || sameTopic(question.category, category))
    .map((question) => ({ question, score: (seen.get(question.id) ?? 0) * 2 - weak(question.category) + random() }))
    .sort((a, b) => a.score - b.score)
    .slice(0, Math.max(1, Math.min(count, 10)))
    .map(({ question }) => question);
}

export interface GameStats {
  asked: number;
  right: number;
  byCategory: Array<{ category: string; asked: number; right: number }>;
  /** Where he improves most: enough questions and the worst share of rights. */
  improve: string[];
}

export function gameStats(history: GameAnswer[]): GameStats {
  const byCategory = new Map<string, { asked: number; right: number }>();
  for (const answer of history) {
    const so = byCategory.get(answer.category) ?? { asked: 0, right: 0 };
    byCategory.set(answer.category, { asked: so.asked + 1, right: so.right + Number(answer.right) });
  }
  const rows = [...byCategory].map(([category, so]) => ({ category, ...so })).sort((a, b) => b.asked - a.asked);
  return {
    asked: history.length,
    right: history.filter(({ right }) => right).length,
    byCategory: rows,
    improve: rows.filter(({ asked, right }) => asked >= 3 && right / asked < 0.7).sort((a, b) => a.right / a.asked - b.right / b.asked).map(({ category }) => category),
  };
}

// ---------------------------------------------------------------- missions and levels (point 44)

export type MissionKind = 'repaso' | 'laguna' | 'juego' | 'leccion' | 'practica';

export interface Mission {
  id: string;
  day: string;
  kind: MissionKind;
  title: string;
  target: number;
  xp: number;
  doneAt?: string;
}

/** One small thing done: a round, a lesson, a practice. Missions count these; levels add their XP. */
export interface StudyEvent {
  id: string;
  at: string;
  kind: MissionKind;
  xp: number;
  why: string;
}

/** Today's missions from what is actually pending, never a generic list. At most three, so it stays doable. */
export function missionsFor(day: string, facts: { due: number; gaps: number; weakCategory?: string; nextLesson?: string }): Mission[] {
  const made: Mission[] = [];
  if (facts.due > 0) made.push({ id: `${day}-repaso`, day, kind: 'repaso', title: `Repasa ${Math.min(facts.due, 10)} ${facts.due === 1 ? 'pregunta pendiente' : 'preguntas pendientes'}`, target: 1, xp: 20 });
  if (facts.gaps > 0) made.push({ id: `${day}-laguna`, day, kind: 'laguna', title: 'Ataca tu laguna más urgente con una ronda corta', target: 1, xp: 20 });
  if (facts.nextLesson) made.push({ id: `${day}-leccion`, day, kind: 'leccion', title: `Lección de 2 minutos: ${facts.nextLesson}`, target: 1, xp: 15 });
  made.push({ id: `${day}-juego`, day, kind: 'juego', title: facts.weakCategory ? `Una ronda de cultura general, con ${facts.weakCategory} en el punto de mira` : 'Una ronda de cultura general', target: 1, xp: 15 });
  made.push({ id: `${day}-practica`, day, kind: 'practica', title: 'Cinco minutos de práctica: un idioma o una conversación difícil', target: 1, xp: 15 });
  return made.slice(0, 3);
}

/** XP to reach a level: each level asks a hundred more than the one before. */
export const xpForLevel = (level: number): number => 50 * level * (level - 1);
export function levelOf(xp: number): { level: number; xp: number; nextAt: number; missing: number } {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level += 1;
  const nextAt = xpForLevel(level + 1);
  return { level, xp, nextAt, missing: nextAt - xp };
}

// ---------------------------------------------------------------- habit strength (point 45)

/**
 * How strong a habit is, 0 to 1, with gradual decay: doing it builds faster than missing it erodes,
 * so one bad day after weeks barely moves it. Our own smoothing, not Loop's (GPL) formula.
 * `days` is oldest first; paused days are simply not in the list.
 */
export function habitStrength(days: boolean[]): number {
  let strength = 0;
  for (const done of days) strength += done ? (1 - strength) * 0.18 : -strength * 0.08;
  return Math.round(strength * 1000) / 1000;
}

export const habitWord = (strength: number): string =>
  strength >= 0.85 ? 'muy fuerte' : strength >= 0.6 ? 'fuerte' : strength >= 0.35 ? 'en marcha' : strength > 0 ? 'empezando' : 'sin empezar';

// ---------------------------------------------------------------- what influences what (point 46)

export interface Correlation {
  a: string;
  b: string;
  /** Days both variables have a value. */
  n: number;
  r: number;
  /** The second variable a day later, when that is the stronger reading. */
  lag?: 1;
}

const MIN_DAYS = 12;
/**
 * How far from chance, in standard errors. She compares dozens of pairs, so the usual two would find something every
 * time: with twelve days it takes a relation of 0.7 to be told, and with ninety, of 0.3.
 */
const SURE = 3;

/** Pearson over the days both have, or `a` today against `b` tomorrow. Null without enough days or variation. */
export function correlate(a: string, seriesA: Map<string, number>, b: string, seriesB: Map<string, number>, nextDay: (day: string) => string): Correlation | null {
  const readings: Correlation[] = [];
  for (const lag of [0, 1] as const) {
    const pairs: Array<[number, number]> = [];
    for (const [day, value] of seriesA) {
      const other = seriesB.get(lag ? nextDay(day) : day);
      if (other !== undefined && Number.isFinite(value) && Number.isFinite(other)) pairs.push([value, other]);
    }
    if (pairs.length < MIN_DAYS) continue;
    const mean = (at: 0 | 1) => pairs.reduce((sum, pair) => sum + pair[at], 0) / pairs.length;
    const [meanA, meanB] = [mean(0), mean(1)];
    let [both, varA, varB] = [0, 0, 0];
    for (const [x, y] of pairs) {
      both += (x - meanA) * (y - meanB);
      varA += (x - meanA) ** 2;
      varB += (y - meanB) ** 2;
    }
    if (!varA || !varB) continue;
    const r = Math.round((both / Math.sqrt(varA * varB)) * 100) / 100;
    if (Math.abs(r) >= 0.3 && Math.abs(r) * Math.sqrt(pairs.length - 2) >= SURE * Math.sqrt(1 - r * r)) readings.push({ a, b, n: pairs.length, r, ...(lag ? { lag } : {}) });
  }
  return readings.sort((x, y) => Math.abs(y.r) - Math.abs(x.r))[0] ?? null;
}

/** What is followed day by day. Two about the same thing (kcal and protein) are not compared: they go together by nature. */
export interface Series {
  name: string;
  about: string;
  days: Map<string, number>;
}

/** Every pair worth mentioning, strongest first. Wording never claims one thing causes the other. */
export function correlations(series: Series[], nextDay: (day: string) => string): Correlation[] {
  const found: Correlation[] = [];
  for (let i = 0; i < series.length; i++)
    for (let j = i + 1; j < series.length; j++) {
      if (series[i]!.about === series[j]!.about) continue;
      const reading = correlate(series[i]!.name, series[i]!.days, series[j]!.name, series[j]!.days, nextDay);
      if (reading) found.push(reading);
    }
  return found.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 8);
}

export const sayCorrelation = ({ a, b, n, r, lag }: Correlation): string =>
  `${a} y ${b}${lag ? ' al día siguiente' : ''} se mueven ${r > 0 ? 'a la vez' : 'al revés'} (${Math.abs(r) >= 0.6 ? 'relación fuerte' : Math.abs(r) >= 0.45 ? 'relación clara' : 'relación floja'}, ${n} días). Ojo: que vayan juntos no dice que uno cause el otro; puede haber una tercera cosa detrás.`;

// ---------------------------------------------------------------- two-minute lessons (point 97)

export interface Lesson {
  id: string;
  route: string;
  title: string;
  /** About two minutes read aloud. */
  body: string;
  questions: Array<{ q: string; options: string[]; answer: number; why: string }>;
  deeper: string;
}

/** Her own routes, written for Helen. Each lesson ends with questions and a way to go deeper. */
export const LESSONS: Lesson[] = [
  {
    id: 'ciencia-sueno', route: 'Ciencia cotidiana', title: 'Por qué dormimos en ciclos',
    body: 'Dormir no es un bloque uniforme: la noche se reparte en ciclos de unos noventa minutos. Cada ciclo baja del sueño ligero al profundo, donde el cuerpo repara tejidos y consolida lo aprendido con el cuerpo, y sube después al sueño REM, donde soñamos y el cerebro ordena emociones y recuerdos. Al principio de la noche manda el sueño profundo; hacia el amanecer, el REM se alarga. Por eso despertar en mitad del sueño profundo deja esa sensación de resaca, y despertar al final de un ciclo, aunque sea antes, se nota ligero. También por eso una siesta de veinte minutos refresca y una de una hora a veces deja peor: en veinte minutos no llegas a lo profundo. La deuda de sueño no se paga durmiendo el doble un domingo: el cuerpo recupera primero lo profundo y deja el resto para las noches siguientes. Dormir parecido cada día, también el fin de semana, es lo que mantiene el reloj interno en hora.',
    questions: [
      { q: '¿Cuánto dura más o menos un ciclo de sueño?', options: ['30 minutos', '90 minutos', '3 horas'], answer: 1, why: 'Unos noventa minutos, del ligero al profundo y al REM.' },
      { q: '¿Por qué una siesta de 20 minutos refresca más que una de una hora?', options: ['Porque no llegas al sueño profundo', 'Porque soñar cansa', 'Porque de día no hay REM'], answer: 0, why: 'Despertar desde lo profundo deja resaca; en 20 minutos no llegas ahí.' },
    ],
    deeper: 'Si quieres, miramos tu deuda de sueño de esta semana y qué hora de acostarte te deja despertar al final de un ciclo.',
  },
  {
    id: 'ciencia-cafe', route: 'Ciencia cotidiana', title: 'La cafeína no da energía: esconde el cansancio',
    body: 'La cafeína no aporta energía como un bocadillo. Lo que hace es bloquear la adenosina, la sustancia que se acumula mientras estás despierto y le dice al cerebro que toca dormir. Al tapar esa señal, te sientes despejado, pero la adenosina sigue acumulándose detrás. Cuando la cafeína se va, la señal llega de golpe: es el bajón de media tarde. La cafeína tarda unas cinco o seis horas en bajar a la mitad, así que un café a las cinco sigue a media fuerza a las once de la noche, aunque no lo notes: el sueño se hace más ligero y se rompe más. El truco de la siesta con café funciona por el orden: te tomas el café, duermes veinte minutos mientras empieza a actuar y despiertas justo cuando bloquea la adenosina que la siesta ha limpiado. Y si tomas café a diario, parte del efecto es solo quitar el mono de la noche sin cafeína.',
    questions: [
      { q: '¿Qué hace la cafeína en el cerebro?', options: ['Aporta glucosa', 'Bloquea la señal de cansancio', 'Produce adenosina'], answer: 1, why: 'Bloquea la adenosina; el cansancio sigue ahí, tapado.' },
      { q: 'Un café a las 17:00, ¿cuánto queda a las 23:00?', options: ['Nada', 'La mitad, más o menos', 'Todo'], answer: 1, why: 'Su vida media es de unas cinco o seis horas.' },
    ],
    deeper: 'Podemos mirar a qué hora tomas el último café y cruzarlo con cómo duermes esa noche.',
  },
  {
    id: 'ciencia-memoria', route: 'Ciencia cotidiana', title: 'Recordar es reconstruir, no reproducir',
    body: 'La memoria no guarda vídeos: guarda ingredientes y reconstruye la escena cada vez que la recuerdas. Por eso dos personas recuerdan la misma cena de forma distinta y ambas están seguras. Cada recuerdo recuperado se vuelve un poco maleable y se guarda otra vez con los retoques de hoy, así que recordar mucho algo puede ir deformándolo. La buena noticia es que recuperar es también la mejor forma de fijar: intentar recordar una respuesta, aunque falles, refuerza mucho más que releerla. Es el efecto del examen: practicar preguntas enseña más que subrayar. Y espaciar esos intentos, hoy, mañana, a la semana, le dice al cerebro que eso importa y no es un dato de usar y tirar. Dormir después de estudiar también cuenta: durante el sueño profundo el cerebro repasa lo del día y lo pasa a almacén duradero. Estudiar, dormir y volver a intentarlo gana a la maratón de la víspera.',
    questions: [
      { q: '¿Qué fija más un tema?', options: ['Releerlo tres veces', 'Intentar recordarlo con preguntas', 'Subrayarlo en colores'], answer: 1, why: 'Recuperar de memoria refuerza más que releer: es el efecto del examen.' },
      { q: '¿Por qué espaciar los repasos funciona?', options: ['Porque el cerebro marca como importante lo que vuelve', 'Porque se olvida todo entre medias', 'Porque cansa menos'], answer: 0, why: 'Lo que reaparece con días de por medio se guarda como duradero.' },
    ],
    deeper: 'Tus tarjetas de repaso ya van espaciadas; si quieres, convertimos un tema en preguntas y lo comprobamos.',
  },
  {
    id: 'historia-imprenta', route: 'Historia en breve', title: 'La imprenta abarató las ideas',
    body: 'Antes de Gutenberg, un libro era meses de trabajo de un copista y costaba como una casa. Hacia 1450, los tipos móviles de metal, la tinta grasa y la prensa de tornillo juntaron tres ideas conocidas en una máquina que imprimía cientos de copias iguales. En cincuenta años se imprimieron más libros en Europa que en los mil años anteriores. El precio cayó en picado y con él cayó el monopolio de quien sabía leer latín: llegaron biblias en lenguas del pueblo, panfletos, mapas iguales para todos los navegantes y errores iguales también, que se podían discutir porque todos veían el mismo texto. La ciencia despegó en parte por eso: una tabla astronómica impresa se puede comprobar y corregir en la siguiente edición. La imprenta no inventó las ideas, pero hizo que viajar costara casi nada. Cada vez que una tecnología abarata copiar, el poder de guardar información cambia de manos.',
    questions: [
      { q: '¿Qué juntó Gutenberg hacia 1450?', options: ['Papel, pluma y tinta', 'Tipos móviles, tinta grasa y prensa', 'Electricidad y rodillos'], answer: 1, why: 'Las tres piezas existían; juntas hicieron la máquina.' },
      { q: '¿Por qué ayudó la imprenta a la ciencia?', options: ['Porque los libros eran bonitos', 'Porque todos veían el mismo texto y podían corregirlo', 'Porque los científicos aprendieron latín'], answer: 1, why: 'Copias iguales se comprueban y se corrigen entre ediciones.' },
    ],
    deeper: 'La siguiente de la ruta sigue con otro abaratamiento: el del transporte y el telégrafo.',
  },
  {
    id: 'historia-ferrocarril', route: 'Historia en breve', title: 'El tren inventó la hora exacta',
    body: 'Hasta el siglo XIX, cada pueblo vivía con su hora solar: cuando el sol estaba arriba, era mediodía, y entre dos ciudades podía haber veinte minutos de diferencia sin que a nadie le importara. El ferrocarril lo rompió todo: un horario impreso con horas distintas en cada estación era una receta para choques y viajeros perdidos. Las compañías impusieron una hora única para toda la red, primero en Inglaterra con la hora de Greenwich, y los relojes de las estaciones empezaron a mandar sobre el sol. Después vinieron los husos horarios mundiales en 1884, para que el planeta entero compartiera un sistema. Vivimos todavía en ese invento: la hora que marca tu móvil es un acuerdo para coordinarnos, no una verdad del cielo. Y cada cambio de hora de primavera es un resto de otra época, cuando ahorrar luz de vela y carbón parecía buena idea.',
    questions: [
      { q: '¿Por qué nació la hora única?', options: ['Por los relojes de pulsera', 'Por los horarios del ferrocarril', 'Por la radio'], answer: 1, why: 'Un horario con horas distintas en cada estación era inviable.' },
      { q: '¿Qué es en el fondo la hora oficial?', options: ['La posición exacta del sol', 'Un acuerdo para coordinarnos', 'Lo que marca el reloj atómico'], answer: 1, why: 'Es una convención: los husos se acordaron en 1884.' },
    ],
    deeper: 'Si te apetece, vemos por qué España vive en la hora de Berlín y no en la de Londres.',
  },
  {
    id: 'historia-antibioticos', route: 'Historia en breve', title: 'El moho que cambió la medicina',
    body: 'En 1928, Alexander Fleming volvió de vacaciones y encontró una placa de bacterias contaminada por un moho: alrededor del moho, las bacterias habían muerto. El moho era Penicillium y la sustancia, la penicilina. Fleming publicó el hallazgo, pero convertirlo en medicina llevó diez años y el trabajo de Florey y Chain en Oxford, que aprendieron a producirla en cantidad justo cuando la Segunda Guerra Mundial la hizo urgente. Antes de los antibióticos, una neumonía o una herida infectada mataban a menudo a gente joven; después, enfermedades enteras pasaron a curarse con una pastilla. La otra cara llegó pronto: las bacterias evolucionan y cada uso innecesario selecciona a las que resisten. Por eso un antibiótico no se toma para un catarro, que es un virus, y se termina el tratamiento como se manda. Es una herramienta prestada por la evolución, y se gasta si se malgasta.',
    questions: [
      { q: '¿Qué vio Fleming en 1928?', options: ['Un virus nuevo', 'Un moho que mataba bacterias a su alrededor', 'Una vacuna'], answer: 1, why: 'El Penicillium había limpiado su zona de la placa.' },
      { q: '¿Por qué no vale un antibiótico para un catarro?', options: ['Porque es caro', 'Porque el catarro es un virus y además crea resistencias', 'Porque sabe mal'], answer: 1, why: 'Los antibióticos atacan bacterias, no virus.' },
    ],
    deeper: 'Podemos seguir con las vacunas: entrenar al sistema inmunitario sin pasar la enfermedad.',
  },
  {
    id: 'palabras-etimologia', route: 'Palabras e idiomas', title: 'Las palabras guardan fósiles',
    body: 'Muchas palabras llevan dentro una historia que ya no se ve. «Compañero» viene del latín cum panis, el que comparte el pan contigo. «Salario» era la sal que se pagaba a los soldados romanos, porque la sal conservaba la comida y valía como dinero. «Desastre» es estar bajo una mala estrella, de cuando el destino se leía en el cielo. En euskera, «astelehena», el lunes, es el primer día de la semana, y «ostirala», el viernes, guarda el cielo despejado. Conocer el fósil no es solo curiosidad: ayuda a recordar la palabra en otro idioma, porque las lenguas hermanas comparten raíces. Si sabes que «ventana» en inglés es window, ojo del viento en nórdico antiguo, ya no se te olvida. Aprender vocabulario por familias y historias gana a memorizar listas sueltas, igual que recordar una cara con su nombre y su historia gana a repetirlo diez veces.',
    questions: [
      { q: '¿De dónde viene «compañero»?', options: ['De compartir el pan', 'De ir en compañía a cazar', 'Del latín campana'], answer: 0, why: 'Cum panis: el que comparte el pan contigo.' },
      { q: '¿Por qué ayuda conocer el origen de una palabra?', options: ['Porque impresiona', 'Porque se recuerda mejor y conecta idiomas', 'Porque es obligatorio'], answer: 1, why: 'Las historias y las raíces fijan el vocabulario.' },
    ],
    deeper: 'En la práctica de idiomas podemos trabajar tu vocabulario por familias, no por listas.',
  },
  {
    id: 'palabras-escucha', route: 'Palabras e idiomas', title: 'Entender un idioma es predecir',
    body: 'Cuando escuchas tu idioma, no oyes cada sonido: tu cerebro predice la palabra siguiente y solo comprueba que encaja. Por eso entiendes a alguien con ruido de fondo y por eso una palabra mal pronunciada en una frase clara se entiende igual. En un idioma que aprendes, la predicción falla y todo suena a sopa de sonidos, aunque conozcas las palabras escritas. La salida no es solo más vocabulario: es escuchar mucho material un poco por encima de tu nivel, con subtítulos en ese idioma al principio, para que el cerebro aprenda qué sonidos anticipan qué palabras. Las series que ya conoces en español son oro: sabes lo que va a pasar y puedes dedicarte a cómo suena. Hablar también entrena el oído, porque al producir un sonido aprendes a distinguirlo. Y los errores al hablar no son el enemigo: son la señal de que estás usando el idioma de verdad, que es como se aprende.',
    questions: [
      { q: '¿Por qué un idioma nuevo suena a sopa de sonidos?', options: ['Porque hablan muy rápido siempre', 'Porque tu cerebro aún no puede predecir lo que viene', 'Porque falta vocabulario escrito'], answer: 1, why: 'Entender es predecir; sin predicción, todo es ruido.' },
      { q: '¿Qué material ayuda más a escuchar?', options: ['Noticias muy por encima de tu nivel', 'Series conocidas con subtítulos en ese idioma', 'Solo listas de palabras'], answer: 1, why: 'Sabes qué pasa y te concentras en cómo suena.' },
    ],
    deeper: 'Podemos practicar ahora: yo hago de camarera en inglés y tú pides sin miedo a fallar.',
  },
  {
    id: 'palabras-no', route: 'Palabras e idiomas', title: 'Decir que no sin romper nada',
    body: 'Decir que no cuesta porque mezclamos dos cosas: rechazar una petición y rechazar a una persona. Separarlas es la mitad del truco. La fórmula que funciona tiene tres piezas cortas: reconocer, decir que no con claridad y, si quieres, ofrecer una alternativa pequeña. «Me alegra que pienses en mí; esta semana no puedo; si quieres, lo miramos la que viene». Fíjate en lo que no hay: ni una disculpa larga, ni una excusa inventada que luego haya que sostener, ni un «quizá» que deje la puerta entornada y la cabeza ocupada. Un no claro y amable se respeta más que un sí a regañadientes, que se nota y sale caro después. Y si la otra persona insiste, repetir el mismo no con las mismas palabras, sin subir el tono, funciona mejor que buscar argumentos nuevos: cada argumento nuevo es una puerta para negociar. Practicarlo en voz alta, aunque sea en broma, hace que el día de verdad salga solo.',
    questions: [
      { q: '¿Qué tres piezas tiene un no que funciona?', options: ['Disculpa, excusa y quizá', 'Reconocer, decir no claro y alternativa pequeña si quieres', 'Silencio, huida y mensaje'], answer: 1, why: 'Reconocer a la persona, rechazar la petición, sin excusas inventadas.' },
      { q: 'Si insisten, ¿qué funciona mejor?', options: ['Argumentos nuevos cada vez', 'Repetir el mismo no con calma', 'Subir el tono'], answer: 1, why: 'Cada argumento nuevo abre una negociación.' },
    ],
    deeper: 'Lo ensayamos: yo te pido un favor imposible y tú me dices que no con la fórmula.',
  },
  {
    id: 'tecno-internet', route: 'Tecnología sin humo', title: 'Internet es una red de redes que se fía poco',
    body: 'Internet no es una cosa: es un acuerdo entre miles de redes para pasarse paquetes de datos. Cada mensaje se trocea en paquetes con la dirección de destino, y cada router decide por dónde mandarlos sin saber ni importarle qué llevan dentro. Si un camino se cae, los paquetes van por otro; la red se diseñó para sobrevivir a averías, no para ser rápida ni segura por defecto. La seguridad llegó después, con el cifrado: cuando ves el candado, tu navegador y la web negocian una clave y nadie en medio puede leer lo que pasa, aunque sí puede ver con qué web hablas. Tu casa se conecta con una dirección pública que compartís todos los aparatos, y el router reparte el correo interno como un portero. Entender esto explica casi todo lo demás: por qué una web va lenta si el camino está cargado, por qué el wifi no es internet y por qué apagar y encender el router arregla más de lo que debería.',
    questions: [
      { q: '¿Cómo viaja un mensaje por internet?', options: ['Entero por un cable dedicado', 'Troceado en paquetes que buscan su camino', 'Por satélite siempre'], answer: 1, why: 'Paquetes con dirección, y cada router decide el siguiente salto.' },
      { q: '¿Qué protege el candado del navegador?', options: ['Que nadie sepa qué web visitas', 'El contenido de lo que pasa entre tú y la web', 'El wifi de casa'], answer: 1, why: 'Cifra el contenido; el destino sigue siendo visible.' },
    ],
    deeper: 'Seguimos con las contraseñas: por qué una frase larga gana a un símbolo raro.',
  },
  {
    id: 'tecno-claves', route: 'Tecnología sin humo', title: 'Una frase larga gana a un símbolo raro',
    body: 'Una contraseña se rompe probando combinaciones, y lo que cuenta es cuántas hay. «P@ssw0rd!» parece dura y está en todas las listas de los atacantes, porque los humanos hacemos las mismas sustituciones. Una frase de cuatro palabras al azar, como «caballo grapadora luna río», tiene muchísimas más combinaciones y encima se recuerda. Mejor aún: un gestor de contraseñas que inventa una distinta para cada sitio y las guarda cifradas con una sola clave maestra, que es la frase que sí te aprendes. Distinta para cada sitio importa porque las webs filtran datos: si una cae, los atacantes prueban tu correo y esa contraseña en todas partes, y solo funciona si la repites. El segundo factor, el código del móvil, tapa el hueco que queda: aunque te roben la contraseña, les falta tu teléfono. Con gestor, frases largas y segundo factor, la inmensa mayoría de ataques se queda fuera.',
    questions: [
      { q: '¿Qué contraseña aguanta más?', options: ['P@ssw0rd!', 'Cuatro palabras al azar', 'Tu fecha de nacimiento con un símbolo'], answer: 1, why: 'Más combinaciones y encima se recuerda.' },
      { q: '¿Por qué una contraseña distinta en cada sitio?', options: ['Por orden', 'Porque si una web filtra datos, prueban esa clave en todas', 'Porque lo pide la ley'], answer: 1, why: 'Es el ataque de relleno de credenciales, el más común.' },
    ],
    deeper: 'Si quieres, revisamos qué cuentas tuyas tienen segundo factor y cuáles no.',
  },
  {
    id: 'tecno-ia', route: 'Tecnología sin humo', title: 'Un modelo de lenguaje predice, no recuerda',
    body: 'Un modelo de lenguaje como el que me mueve hace una sola cosa muy bien: dado un texto, predecir qué trozo viene después. Entrenado con cantidades enormes de texto, esa predicción aprende gramática, hechos frecuentes y formas de razonar, porque para predecir bien hay que modelar el mundo que el texto describe. Pero no tiene una base de datos de verdades ni sabe lo que no sabe: cuando le falta un dato, rellena con lo que suena plausible, y puede sonar segurísimo estando equivocado. Por eso las herramientas importan: mirar tu calendario o tus cuentas de verdad en vez de adivinarlos. También por eso conviene pedirle que enseñe de dónde sale algo importante y comprobarlo. Usado así, como un ayudante rápido que redacta, resume y propone, es potentísimo. Usado como oráculo que nunca duda, es una trampa. La regla práctica: cuanto más importante y concreto el dato, más hay que verificarlo fuera del modelo.',
    questions: [
      { q: '¿Qué hace en el fondo un modelo de lenguaje?', options: ['Busca en una base de verdades', 'Predice el siguiente trozo de texto', 'Recuerda conversaciones de otros'], answer: 1, why: 'Predecir bien obliga a modelar el mundo, pero no es consultar hechos.' },
      { q: '¿Cuándo hay que verificar lo que dice?', options: ['Nunca, si suena seguro', 'Cuanto más importante y concreto sea el dato', 'Solo si escribe en otro idioma'], answer: 1, why: 'Puede sonar segurísimo y estar equivocado.' },
    ],
    deeper: 'Te enseño cómo compruebo yo tus datos con herramientas en vez de adivinarlos.',
  },
];

export const routes = (): Array<{ route: string; lessons: Lesson[] }> =>
  [...new Set(LESSONS.map(({ route }) => route))].map((route) => ({ route, lessons: LESSONS.filter((lesson) => lesson.route === route) }));

/** The next lesson he has not done, route by route, so the path has an order. */
export const nextLesson = (done: string[], route = ''): Lesson | undefined =>
  LESSONS.find((lesson) => (!route || sameTopic(lesson.route, route)) && !done.includes(lesson.id));

// ---------------------------------------------------------------- role-play practice (point 65)

export interface Scenario {
  id: string;
  kind: 'idioma' | 'dificil';
  title: string;
  /** The language of the scene; Spanish for the hard conversations. */
  language: string;
  /** Who la profesora plays. */
  role: string;
  goal: string;
  /** Her first line, in the language of the scene. */
  open: string;
  /** What she corrects while it goes: gently, one thing at a time. */
  focus: string[];
}

export const SCENARIOS: Scenario[] = [
  { id: 'en-cafe', kind: 'idioma', title: 'Pedir en una cafetería en inglés', language: 'inglés', role: 'la camarera de una cafetería en Londres', goal: 'Pedir un café y algo de comer, pagar y dar las gracias', open: 'Hi there! What can I get for you today?', focus: ['pasado simple', 'artículos a/the', 'frases hechas de cortesía'] },
  { id: 'en-entrevista', kind: 'idioma', title: 'Entrevista de trabajo en inglés', language: 'inglés', role: 'la entrevistadora de una empresa de tecnología', goal: 'Presentarte, contar tu experiencia y hacer una pregunta al final', open: 'Thanks for coming in. Could you tell me a little about yourself?', focus: ['present perfect frente a pasado', 'orden de la frase', 'vocabulario de trabajo'] },
  { id: 'en-hotel', kind: 'idioma', title: 'Un problema en el hotel, en inglés', language: 'inglés', role: 'la recepcionista del hotel', goal: 'Explicar que la ducha no funciona y pedir otra habitación', open: 'Good evening, how can I help you?', focus: ['pedir con could/would', 'describir problemas', 'números y horas'] },
  { id: 'fr-mercado', kind: 'idioma', title: 'Comprar en un mercado en francés', language: 'francés', role: 'la vendedora de un puesto de fruta en Burdeos', goal: 'Pedir fruta, preguntar el precio y pagar', open: 'Bonjour ! Vous désirez ?', focus: ['je voudrais', 'cantidades', 'números'] },
  { id: 'eu-mercado', kind: 'idioma', title: 'En el mercado en euskera', language: 'euskera', role: 'la tendera de un mercado en Bilbao', goal: 'Saludar, pedir algo y despedirte en euskera', open: 'Kaixo! Zer nahi duzu?', focus: ['saludos', 'nahi dut', 'eskerrik asko'] },
  { id: 'no-favor', kind: 'dificil', title: 'Decir que no a un favor', language: 'español', role: 'un amigo que te pide ayuda con su mudanza el sábado', goal: 'Decir que no con claridad y sin excusas inventadas', open: 'Oye, ¿me ayudas el sábado con la mudanza? Es que sin ti no puedo.', focus: ['no claro y amable', 'sin disculpa larga', 'alternativa pequeña si quieres'] },
  { id: 'aumento', kind: 'dificil', title: 'Pedir un aumento', language: 'español', role: 'tu jefa en una reunión de revisión', goal: 'Pedir un aumento con hechos, no con quejas', open: 'Bueno, cuéntame cómo ves tu trabajo este año.', focus: ['hechos y cifras', 'pedir una cantidad concreta', 'escuchar sin interrumpir'] },
  { id: 'reclamacion', kind: 'dificil', title: 'Reclamar un cobro mal hecho', language: 'español', role: 'la atención al cliente de una compañía de teléfono', goal: 'Que te devuelvan un cobro que no corresponde', open: 'Buenas tardes, ¿en qué puedo ayudarle?', focus: ['datos concretos', 'pedir número de incidencia', 'calma y firmeza'] },
  { id: 'limite', kind: 'dificil', title: 'Poner un límite en casa', language: 'español', role: 'un familiar que entra en tu cuarto sin llamar', goal: 'Pedir que llame antes, sin que acabe en bronca', open: '¿Qué haces? Te traía esto, anda, muévete que entro.', focus: ['yo siento / yo necesito', 'petición concreta', 'sin reproches del pasado'] },
  { id: 'disculpa', kind: 'dificil', title: 'Pedir perdón bien', language: 'español', role: 'una amiga a la que dejaste plantada', goal: 'Disculparte sin justificarte y reparar', open: 'Ayer te estuve esperando media hora, ¿sabes?', focus: ['nombrar lo hecho', 'sin pero', 'reparación concreta'] },
];

export interface PracticeError {
  said: string;
  better: string;
  why: string;
}

/** The end of a practice: what went well, what to polish, and the errors worth turning into gaps. */
export function practiceSummary(turns: number, errors: PracticeError[]): string {
  if (!turns) return 'No ha habido práctica que resumir.';
  const head = `Has aguantado ${turns} ${turns === 1 ? 'turno' : 'turnos'} de conversación.`;
  if (!errors.length) return `${head} Sin errores apuntados: a por una escena más difícil.`;
  return `${head} Para pulir: ${errors.slice(0, 3).map(({ said, better }) => `«${said}» → «${better}»`).join('; ')}.`;
}

// ---------------------------------------------------------------- what the screens show

export interface ProfesorView {
  gaps: Array<Gap & { priority: Priority }>;
  suspected: Gap[];
  game: GameStats;
  level: { level: number; xp: number; nextAt: number; missing: number };
  missions: Array<Mission & { progress: number }>;
  lessons: { done: number; total: number; routes: Array<{ route: string; done: number; total: number }>; next?: { id: string; route: string; title: string } };
  habits: Array<{ book: string; strength: number; word: string; streakNote: string }>;
  correlations: Correlation[];
  visual?: Visual;
  practice?: { title: string; language: string; turns: number };
}
