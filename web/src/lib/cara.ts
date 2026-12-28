/**
 * Which face she has: her own, or one of her animals for what he is on and what they are talking about. Pure, so that
 * the server tells Muse the same one that the screen draws.
 */
import type { SpotType } from './contract.ts';
import type { PersonaId } from './equipo.ts';

export const ANIMALS = ['pulpo', 'despertador', 'zorro', 'mapache', 'nocturno', 'buho', 'paloma', 'pinguino', 'conejo'] as const;
export type Animal = (typeof ANIMALS)[number];
export const MOMENT_IDS = ['despertar', 'gimnasio', 'calle', 'noche', 'estudio', 'especialista'] as const;
export type Moment = (typeof MOMENT_IDS)[number];
export const FACES = ['muchas', 'normal', 'pocas'] as const;

/** How he wants her. */
export interface Look {
  /** momento: an animal for each moment. helen: her own face, always. Or one of them, always. */
  who: 'momento' | 'helen' | Animal;
  /** muchas: she also reacts to what he tells her. pocas: only whether she listens, thinks or talks. */
  faces: (typeof FACES)[number];
  /** The moments that do not change her. */
  off: Moment[];
}
export const LOOK: Look = { who: 'momento', faces: 'normal', off: [] };

export const ANIMAL_NAMES: Record<Animal, string> = {
  pulpo: 'Pulpo',
  despertador: 'Despertador',
  zorro: 'Zorro con cascos',
  mapache: 'Mapache',
  nocturno: 'Zorro de noche',
  buho: 'Búho',
  paloma: 'Paloma',
  pinguino: 'Pingüino',
  conejo: 'Conejo',
};
export const MOMENTS: ReadonlyArray<{ id: Moment; name: string; does: string; animal?: Animal }> = [
  { id: 'despertar', name: 'Al despertarte', does: 'Un despertador, un rato, la primera vez que te mueves por la mañana.', animal: 'despertador' },
  { id: 'gimnasio', name: 'En el gimnasio', does: 'Un zorro con cascos mientras estás allí.', animal: 'zorro' },
  { id: 'estudio', name: 'Estudiando', does: 'Un búho con gafas en la biblioteca o en clase.', animal: 'buho' },
  { id: 'calle', name: 'En la calle', does: 'Un mapache con su bandolera cuando no estás en casa.', animal: 'mapache' },
  { id: 'noche', name: 'De noche', does: 'Un zorro oscuro de once a seis, y menos caras.', animal: 'nocturno' },
  { id: 'especialista', name: 'Cuando contesta un especialista', does: 'El suyo, mientras habláis de lo suyo.' },
];

/** The animal of each specialist, for as long as it is the one talking. */
export const OF_PERSONA: Record<PersonaId, Animal> = { nutricionista: 'conejo', coach: 'zorro', profesor: 'buho', correo: 'pulpo', gente: 'paloma', casa: 'pulpo', dinero: 'pinguino', calle: 'mapache', ordenadores: 'pulpo' };

export interface Around {
  /** What the clock says where he is. */
  hour: number;
  /** The kind of place where he is, «fuera» if it is none of his, nothing if it is not known. */
  at?: SpotType | 'fuera';
  /** Minutes since he woke up. */
  awake?: number;
  /** Who has just answered him. */
  speaker?: PersonaId;
}
/** Out of presence, where he is. */
export const placeOfHim = ({ where, type }: { where: 'casa' | 'fuera' | 'desconocida'; type?: SpotType }): Around['at'] => (where === 'desconocida' ? undefined : (type ?? where));
/** How long the alarm clock stays. */
const AWAKE = 30;

export function faceFor({ who, off }: Look, { hour, at, awake, speaker }: Around): { who: Animal | 'helen'; why?: Moment } {
  if (who !== 'momento') return { who };
  const is = (moment: Moment, when: boolean, animal: Animal) => (when && !off.includes(moment) ? [{ who: animal, why: moment }] : []);
  return [
    ...(speaker ? is('especialista', true, OF_PERSONA[speaker]) : []),
    ...is('despertar', awake !== undefined && awake >= 0 && awake < AWAKE, 'despertador'),
    ...is('gimnasio', at === 'deporte', 'zorro'),
    ...is('estudio', at === 'estudio' || at === 'clase', 'buho'),
    ...is('noche', isLate(hour), 'nocturno'),
    ...is('calle', at !== undefined && at !== 'casa' && at !== 'trabajo', 'mapache'),
    // Nothing asks for an animal: she is herself.
    { who: 'helen' as const },
  ][0]!;
}

/** She has fewer faces while he sleeps or should. */
export const isLate = (hour: number): boolean => hour >= 23 || hour < 6;

// ---------------------------------------------------------------- how she takes what he says

export type Feeling = 'happy' | 'concerned' | 'surprised';
export type Mood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'sleeping' | 'tired' | Feeling;
export interface Going {
  /** What she is doing: that always shows. */
  phase: 'idle' | 'listening' | 'thinking' | 'speaking';
  /** Nobody is in. */
  shut?: boolean;
  /** Something has gone wrong, or waits for him since long ago. */
  wrong?: boolean;
  /** Something has just gone well. */
  pleased?: boolean;
  /** What he has just told her. */
  feeling?: Feeling | null;
  /** Minutes he has been sitting. */
  still?: number | null;
}
/** Two hours sitting: she is tired of it before he is. */
const LONG = 120;
export function moodOf({ faces }: Look, hour: number, { phase, shut, wrong, pleased, feeling, still }: Going): Mood {
  // How many of them she leaves out.
  const less = FACES.indexOf(faces) + (isLate(hour) ? 1 : 0);
  // Before the words, the face: she does not wait to have the answer.
  if (less === 0 && feeling && (phase === 'idle' || phase === 'thinking')) return feeling;
  if (phase !== 'idle') return phase;
  if (shut) return 'sleeping';
  if (less <= 1 && wrong) return 'concerned';
  if (less <= 1 && pleased) return 'happy';
  return less === 0 && (still ?? 0) >= LONG ? 'tired' : 'idle';
}

const plain = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const WORRY = /\b(?:me duele|dolor|triste|agobi\w+|ansiedad|estres\w*|no puedo mas|he suspendido|suspenso|fatal|mal dia|preocupad\w+|miedo|enferm[oa]|fiebre|llor\w+|lesion\w*|me he caido|ha muerto|murio|me ha dejado|harto|harta)\b/;
const JOY = /\b(?:he aprobado|aprobad[oa]|aprobe|lo he conseguido|lo consegui|hemos ganado|he ganado|genial|que bien|me encanta|estoy (?:muy )?(?:feliz|content[oa])|por fin|enhorabuena|mejor marca|gracias)\b|\bja(?:ja)+/;
const WOW = /\b(?:en serio|no me lo creo|madre mia|que fuerte|ostras|hostia|flipo|alucino)\b/;
/** Null when nothing in it asks for a face: most of what he says does not. What worries goes first, and «no me duele» does not worry. */
export function feel(said: string): Feeling | null {
  const words = plain(said).replace(/\bno (?:me |estoy |tengo |hay )?(?:duele|triste|mal|fiebre|dolor|miedo|enfermo|enferma)\b/g, '');
  return WORRY.test(words) ? 'concerned' : JOY.test(words) ? 'happy' : WOW.test(words) ? 'surprised' : null;
}
