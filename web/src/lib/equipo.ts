/** The team as people (phase 3): personas over the eight functional areas, quarterly goals, life modes, the weekly
 * meeting, structured disagreement and proposals for a new specialist. Shared by server and screens. */
import type { Specialist } from './contract.ts';

export type PersonaId = 'nutricionista' | 'coach' | 'profesor' | 'correo' | 'gente' | 'casa' | 'dinero' | 'calle' | 'ordenadores';

/** A specialist as a person. The area underneath keeps its tools; two personas can share one (nutricionista and coach). */
export interface Persona {
  id: PersonaId;
  /** Role label shown to Eneko; specialists have no proper names. */
  name: string;
  role: string;
  area: Specialist;
  personality: string;
  /** How she sounds when she is the one talking: description plus speech rate/pitch multipliers. */
  voice: { description: string; rate: number; pitch: number };
  off?: true;
}

export interface QuarterGoal {
  id: string;
  text: string;
  /** "2026-T4". */
  quarter: string;
  at: string;
  done?: true;
}

export type LifeModeKind = 'normal' | 'viaje' | 'examenes' | 'enfermo' | 'vacaciones' | 'dia_malo';
export interface LifeMode {
  kind: Exclude<LifeModeKind, 'normal'>;
  since: string;
  until?: string;
}
/** Modes in which streaks and goals pause instead of breaking, and nobody insists. */
export const PAUSING: ReadonlySet<LifeModeKind> = new Set(['viaje', 'examenes', 'enfermo', 'vacaciones', 'dia_malo']);
export const MODE_NAMES: Record<LifeModeKind, string> = {
  normal: 'normal',
  viaje: 'viaje',
  examenes: 'exámenes',
  enfermo: 'enfermo',
  vacaciones: 'vacaciones',
  dia_malo: 'día malo',
};

export interface DebatePosition {
  persona: PersonaId;
  name: string;
  role: string;
  stance: string;
  reason: string;
}
/** Two personas disagreeing over the same shared context, kept so he can see the debate. */
export interface Debate {
  id: string;
  at: string;
  topic: string;
  positions: DebatePosition[];
  /** Where they agree, if anywhere. */
  agreement?: string;
  /** What Helen decided for now, and that he can overrule it. */
  decision?: string;
}

export interface MeetingLine {
  persona: PersonaId;
  name: string;
  role: string;
  text: string;
}
/** The weekly team meeting: one summary for him, with each persona's line underneath. */
export interface Meeting {
  id: string;
  at: string;
  /** Monday of that week, "2026-12-21". */
  week: string;
  summary: string;
  lines: MeetingLine[];
}

/** "This topic keeps coming up: shall I add a specialist for it?" */
export interface SpecialistProposal {
  id: string;
  topic: string;
  count: number;
  at: string;
  status: 'pendiente' | 'aceptada' | 'descartada';
}

/** One he has said yes to. It is as good as what he tells it: that goes in a notebook of its own and comes back when he talks about it. */
export interface OwnSpecialist {
  id: string;
  topic: string;
  /** The notebook, by its id. */
  book: string;
  at: string;
  off?: true;
}

export interface EquipoView {
  personas: Persona[];
  own: OwnSpecialist[];
  goals: QuarterGoal[];
  quarter: string;
  mode: LifeMode | null;
  meeting?: Meeting;
  debates: Debate[];
  proposals: SpecialistProposal[];
}
