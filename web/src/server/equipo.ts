/**
 * The team as people, over the eight areas (phase 3). One model and one shared context underneath (`prompt.ts`):
 * personas are how each area presents, advises and is switched off, not eight separate AIs. Nutricionista and coach
 * share Cuerpo; the rest map one to one. Their names are the ones in `docs/config-helen/roles.json`, the same as in Muse.
 */
import { PAUSING, type Debate, type EquipoView, type LifeMode, type LifeModeKind, type Meeting, type OwnSpecialist, type Persona, type PersonaId, type QuarterGoal, type SpecialistProposal } from '../lib/equipo.ts';
import type { LogBook } from '../lib/contract.ts';
import { newId } from './crypto.ts';
import { modeOf } from './emergency.ts';
import { readLogs, saveLog } from './logs.ts';
import { isOff } from './switches.ts';
import { ownerOf } from './team.ts';
import { dayOf } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

export const PERSONAS: readonly Persona[] = [
  { id: 'nutricionista', name: 'Vera', role: 'nutricionista', area: 'cuerpo', personality: 'Clara y sin culpa: propone ajustes sobre el plan de la persona real, que manda; nunca diagnostica.', voice: { description: 'cálida y pausada', rate: 0.95, pitch: 1.05 } },
  { id: 'coach', name: 'Foco', role: 'coach', area: 'cuerpo', personality: 'Directo y breve: progresión pequeña y constante, sin machacar en un día malo.', voice: { description: 'firme y con energía', rate: 1.05, pitch: 0.9 } },
  { id: 'profesor', name: 'Sabia', role: 'profesora', area: 'estudio', personality: 'Paciente y socrática: pregunta antes de dar la respuesta y celebra el avance real.', voice: { description: 'clara, como explicando en una pizarra', rate: 0.95, pitch: 1.0 } },
  { id: 'correo', name: 'Clara', role: 'correo y Drive', area: 'correo', personality: 'Ordenada: resume en una línea y solo molesta con lo que pide decisión.', voice: { description: 'neutra y eficiente', rate: 1.0, pitch: 1.0 } },
  { id: 'gente', name: 'Leo', role: 'gente y citas', area: 'gente', personality: 'Cercano: recuerda a las personas y propone, nunca escribe por él sin su sí.', voice: { description: 'cercana y natural', rate: 1.0, pitch: 0.95 } },
  { id: 'casa', name: 'Brillo', role: 'casa', area: 'casa', personality: 'Práctica: lo imprescindible primero, sin listas imposibles.', voice: { description: 'tranquila y práctica', rate: 0.95, pitch: 1.0 } },
  { id: 'dinero', name: 'Iván', role: 'gerente', area: 'dinero', personality: 'Preciso con las cifras y sin sermones: enseña el número y la opción.', voice: { description: 'seria y precisa', rate: 0.95, pitch: 0.9 } },
  { id: 'calle', name: 'Lúa', role: 'calle y viajes', area: 'calle', personality: 'Previsora: avisa de la lluvia y de salir con tiempo, sin agobiar.', voice: { description: 'ligera y previsora', rate: 1.05, pitch: 1.05 } },
  { id: 'ordenadores', name: 'Pixel', role: 'informático', area: 'ordenadores', personality: 'Técnico y honesto: dice qué ha fallado y qué no sabe, sin humo.', voice: { description: 'técnica y directa', rate: 1.0, pitch: 0.9 } },
];

export interface EquipoDoc {
  personas?: Partial<Record<PersonaId, { name?: string; off?: true }>>;
  goals?: QuarterGoal[];
  mode?: LifeMode;
  meeting?: Meeting;
  debates?: Debate[];
  proposals?: SpecialistProposal[];
  own?: OwnSpecialist[];
  /** Topics he keeps bringing up, counted so a new specialist can be proposed (point 78). */
  topics?: Record<string, { count: number; last: string }>;
}
export const NO_EQUIPO: EquipoDoc = {};

type Around = Pick<ToolContext, 'docs' | 'now' | 'timeZone'> & { store?: import('./recordatorios.ts').Store };
export const readEquipo = (docs: Docs): EquipoDoc => docs.read('equipo', NO_EQUIPO);

/** The personas. Their names are not his to change here: any old saved one is ignored, so Muse and she always say the same. */
export function readPersonas(ctx: { docs: Docs }): Persona[] {
  const saved = readEquipo(ctx.docs).personas ?? {};
  const allOff = isOff(ctx, 'equipo');
  return PERSONAS.map((persona) => {
    const mine = saved[persona.id];
    return { ...persona, ...(mine?.off || allOff ? { off: true as const } : {}) };
  });
}
export const personaOf = (ctx: { docs: Docs }, id: PersonaId): Persona => readPersonas(ctx).find((one) => one.id === id)!;

/** Whose each tool is. What he eats is the nutritionist's and the gym, the coach's. */
const personaBy = (tool: string): PersonaId | undefined => {
  const owner = ownerOf(tool);
  return owner === 'cuerpo' ? (tool === 'entreno' || tool === 'cuerpo' ? 'coach' : 'nutricionista') : owner === 'estudio' ? 'profesor' : owner;
};
/** Which of them answers when she uses those tools, the last one that is somebody's. Nobody, when he has turned that one off. */
export function speaks(ctx: { docs: Docs }, tools: string[]): { who?: PersonaId } {
  const who = tools.flatMap((tool) => personaBy(tool) ?? []).at(-1);
  return who && !personaOf(ctx, who).off ? { who } : {};
}

export async function setPersona(ctx: { docs: Docs }, id: string, change: { off?: boolean; name?: string }): Promise<Persona> {
  if (!PERSONAS.some((persona) => persona.id === id)) throw new ToolError('Esa especialista no existe.');
  const name = change.name?.trim().slice(0, 40);
  if (change.name !== undefined && !name) throw new ToolError('El nombre no puede quedar vacío.');
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => {
    const was = doc.personas?.[id as PersonaId] ?? {};
    const next = { ...(change.off === undefined ? (was.off ? { off: true as const } : {}) : change.off ? { off: true as const } : {}) };
    return { ...doc, personas: { ...doc.personas, [id]: next } };
  });
  return personaOf(ctx, id as PersonaId);
}

// ---------------------------------------------------------------- quarterly goals (80)

export const quarterOf = (day: string): string => `${day.slice(0, 4)}-T${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
/** This quarter's goals that are still open: what guides the team. */
export const currentGoals = (ctx: Around): QuarterGoal[] => {
  const quarter = quarterOf(dayOf(ctx.now, ctx.timeZone));
  return (readEquipo(ctx.docs).goals ?? []).filter((goal) => goal.quarter === quarter && !goal.done);
};

export async function addGoal(ctx: Around, text: string): Promise<QuarterGoal> {
  const clean = text.trim().slice(0, 200);
  if (clean.length < 3) throw new ToolError('El objetivo trimestral necesita una frase.');
  const goal: QuarterGoal = { id: newId(), text: clean, quarter: quarterOf(dayOf(ctx.now, ctx.timeZone)), at: ctx.now.toISOString() };
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({ ...doc, goals: [...(doc.goals ?? []), goal].slice(-40) }));
  return goal;
}
export async function setGoalDone(ctx: { docs: Docs }, id: string, done: boolean): Promise<void> {
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({
    ...doc,
    goals: (doc.goals ?? []).map((goal) => (goal.id === id ? { ...goal, ...(done ? { done: true as const } : { done: undefined }) } : goal)),
  }));
}
export async function dropGoal(ctx: { docs: Docs }, id: string): Promise<void> {
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({ ...doc, goals: (doc.goals ?? []).filter((goal) => goal.id !== id) }));
}

// ---------------------------------------------------------------- life modes (67, 77)

/** His mode now: the new one from here, or the legacy examenes/vacaciones of Recordatorios. Expired means normal. */
export function lifeMode(ctx: Around): LifeMode | null {
  if (isOff(ctx, 'modos')) return null;
  const mine = readEquipo(ctx.docs).mode;
  if (mine && (!mine.until || Date.parse(mine.until) > ctx.now.getTime())) return mine;
  if (ctx.store) {
    const legacy = modeOf(ctx.store, ctx.now);
    if (legacy.mode !== 'normal') return { kind: legacy.mode, since: ctx.now.toISOString(), ...(legacy.until ? { until: legacy.until } : {}) };
  }
  return null;
}
export const pausing = (ctx: Around): boolean => {
  const mode = lifeMode(ctx);
  return Boolean(mode && PAUSING.has(mode.kind));
};
/** A bad day lowers the whole team's pace today; it ends by itself tomorrow. */
export const badDay = (ctx: Around): boolean => lifeMode(ctx)?.kind === 'dia_malo';

export async function setLifeMode(ctx: Around, kind: LifeModeKind, until?: Date): Promise<LifeMode | null> {
  if (isOff(ctx, 'modos') && kind !== 'normal') throw new ToolError('Los modos están apagados. Puedes encenderlos en Control, en Funciones.');
  // A bad day is for today: until the end of his day, whatever was asked.
  const end = kind === 'dia_malo' ? new Date(ctx.now.getTime() + 18 * 3_600_000) : until;
  const mode: LifeMode | undefined = kind === 'normal' ? undefined : { kind, since: ctx.now.toISOString(), ...(end ? { until: end.toISOString() } : {}) };
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({ ...doc, mode }));
  return mode ?? null;
}

// ---------------------------------------------------------------- topics and proposals (78)

/** Words that are not a topic. */
const STOP = new Set('para con que los las una uno del por como cuando donde quiero quieres tengo tiene hacer hace dime decir puedo puedes hoy manana luego esto eso este esta sobre entre hasta desde tambien porque pero muy mas menos algo nada todo toda bien mal favor gracias helen ellen'.split(' '));
export function topicsOf(said: string): string[] {
  return [...new Set(fold(said).replace(/[^a-zñ0-9 ]/g, ' ').split(/\s+/).filter((word) => word.length >= 5 && !STOP.has(word)))].slice(0, 6);
}
const PROPOSE_AT = 5;
/** Counts what he talks about; the fifth time a topic comes up (and no persona covers it), one proposal is kept. */
export async function noteTopics(ctx: Around, said: string): Promise<SpecialistProposal | undefined> {
  if (isOff(ctx, 'equipo') || !said) return undefined;
  const covered = new Set([...PERSONAS.flatMap(({ role, personality }) => topicsOf(`${role} ${personality}`)), ...(readEquipo(ctx.docs).own ?? []).map(({ topic }) => fold(topic))]);
  /** As he writes it: «jardinería». */
  const written = (topic: string) => said.split(/[^\p{L}\d]+/u).find((word) => fold(word) === topic)?.toLowerCase() ?? topic;
  const fresh = topicsOf(said).filter((topic) => !covered.has(topic));
  if (!fresh.length) return undefined;
  let made: SpecialistProposal | undefined;
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => {
    const topics = { ...(doc.topics ?? {}) };
    for (const topic of fresh) topics[topic] = { count: (topics[topic]?.count ?? 0) + 1, last: ctx.now.toISOString() };
    // Only the recent ones are kept, so an old obsession does not propose itself forever.
    const kept = Object.fromEntries(Object.entries(topics).sort((a, b) => b[1].last.localeCompare(a[1].last)).slice(0, 60));
    const proposals = [...(doc.proposals ?? [])];
    for (const topic of fresh)
      // Once he has said yes or no, it is not asked again.
      if (kept[topic]!.count >= PROPOSE_AT && !proposals.some((one) => fold(one.topic) === topic)) {
        made = { id: newId(), topic: written(topic), count: kept[topic]!.count, at: ctx.now.toISOString(), status: 'pendiente' };
        proposals.push(made);
      }
    return { ...doc, topics: kept, proposals: proposals.slice(-20) };
  });
  return made;
}
/** His yes makes it: a notebook for what he tells about it, and from then on she notes it there and looks in it to answer. */
export async function setProposal(ctx: Around, id: string, status: SpecialistProposal['status']): Promise<OwnSpecialist | undefined> {
  const proposal = readEquipo(ctx.docs).proposals?.find((one) => one.id === id && one.status === 'pendiente');
  if (!proposal) throw new ToolError('Esa propuesta ya no está.');
  let made: OwnSpecialist | undefined;
  if (status === 'aceptada') {
    const name = proposal.topic.charAt(0).toUpperCase() + proposal.topic.slice(1);
    const book = readLogs(ctx.docs).find((one) => fold(one.name) === fold(name)) ?? (await saveLog(ctx.docs, ctx.now, null, { shape: { name, fields: [] } })).book;
    made = { id: newId(), topic: proposal.topic, book: book.id, at: ctx.now.toISOString() };
  }
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({
    ...doc,
    proposals: (doc.proposals ?? []).map((one) => (one.id === id ? { ...one, status } : one)),
    ...(made ? { own: [...(doc.own ?? []), made].slice(-12) } : {}),
  }));
  return made;
}

export const isOwn = ({ docs }: { docs: Docs }, id: string): boolean => Boolean(readEquipo(docs).own?.some((one) => one.id === id));
export const turnOwn = ({ docs }: { docs: Docs }, id: string, on: boolean): Promise<unknown> =>
  docs.update('equipo', NO_EQUIPO, (doc) => ({ ...doc, own: doc.own?.map((one) => (one.id === id ? { ...one, off: on ? undefined : (true as const) } : one)) }));

/** The ones he has said yes to. Without its notebook there is nothing left of one. */
export const readOwn = ({ docs }: { docs: Docs }): Array<OwnSpecialist & { notes: LogBook }> => {
  const books = readLogs(docs);
  return (readEquipo(docs).own ?? []).flatMap((one) => {
    const notes = books.find(({ id }) => id === one.book);
    return notes ? [{ ...one, notes }] : [];
  });
};

// ---------------------------------------------------------------- debates and meeting (79, 16)

export async function keepDebate(ctx: Around, debate: Omit<Debate, 'id' | 'at'>): Promise<Debate> {
  const kept: Debate = { ...debate, id: newId(), at: ctx.now.toISOString() };
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({ ...doc, debates: [...(doc.debates ?? []), kept].slice(-20) }));
  return kept;
}
export async function keepMeeting(ctx: Around, meeting: Omit<Meeting, 'id' | 'at'>): Promise<Meeting> {
  const kept: Meeting = { ...meeting, id: newId(), at: ctx.now.toISOString() };
  await ctx.docs.update('equipo', NO_EQUIPO, (doc) => ({ ...doc, meeting: kept }));
  return kept;
}

/** Everything Control, Equipo shows about the personas. */
export function equipoView(ctx: Around): EquipoView {
  const doc = readEquipo(ctx.docs);
  return {
    personas: readPersonas(ctx),
    own: readOwn(ctx).map(({ notes: _, ...one }) => one),
    goals: (doc.goals ?? []).filter((goal) => goal.quarter === quarterOf(dayOf(ctx.now, ctx.timeZone))),
    quarter: quarterOf(dayOf(ctx.now, ctx.timeZone)),
    mode: lifeMode(ctx),
    ...(doc.meeting ? { meeting: doc.meeting } : {}),
    debates: (doc.debates ?? []).toReversed(),
    proposals: (doc.proposals ?? []).filter(({ status }) => status === 'pendiente'),
  };
}
