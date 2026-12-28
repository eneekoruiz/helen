/**
 * His AI conversations as somebody who is not at the computer needs them: which of his devices can be looked at, how each
 * conversation is and what it asks, word by word. Nothing is guessed: a device without her program says so, and a computer
 * that has gone silent does not pretend to know. What an outside agent wants to answer or begin waits for his yes.
 */
import type { AgentName, AgentSession, Approval, PcState, SessionDo } from '../lib/contract.ts';
import { heartbeat, type Heartbeat } from '../lib/bunker.ts';
import { AGENTS, canAnswer, canMove, how, inTurn, moves, progress, turnOf, yours } from '../lib/sessions.ts';
import { readAlta } from './altavoz.ts';
import { ask, type Asker } from './approvals.ts';
import { capError } from './capabilities.ts';
import type { Context } from './context.ts';
import { placeFor, type MoveTo } from './sessions.ts';
import { presence, readSpots } from './spots.ts';
import { MINUTE, sayWhen } from './time.ts';

export type SessionState = 'pensando' | 'esperando' | 'terminada' | 'a_medias' | 'error' | 'sin_senal';
const stateOf = ({ state, why, sent }: AgentSession): SessionState =>
  why === 'disconnected' || why === 'unclear' ? 'sin_senal' : sent || state === 'working' ? 'pensando' : why === 'done' ? 'terminada' : why === 'failed' ? 'error' : why === 'half' || why === 'stopped' || why === 'quota' || state === 'stopped' ? 'a_medias' : 'esperando';

export interface DeviceView {
  id: string;
  name: string;
  kind: 'sobremesa' | 'portatil' | 'movil' | 'tablet' | 'altavoz' | 'pc';
  /** Her program is there and tells how its conversations are. */
  observable: boolean;
  /** Why not. */
  why?: string;
  heartbeat: Heartbeat | 'sin_programa';
  lastSeen: string | null;
  /** Where it is, only when it is known. */
  where?: 'casa' | 'fuera';
  sessions: number;
  waiting: number;
}

export interface SessionView {
  id: string;
  device: { id: string; name: string };
  ai: string;
  project: string;
  title: string;
  state: SessionState;
  /** The same in words: «te pregunta», «se quedó sin cupo». */
  says: string;
  /** Exactly what it asks him, or what went wrong. */
  question?: string;
  options?: string[];
  /** The beginning of the last thing it said. */
  summary: string;
  progress?: string;
  resumesAt?: string;
  lastActivity: string;
  /** What it has been on for a while. */
  doing?: string;
  /** Its computer does not tell when Claude Code asks for permission: what it has been on may be that. */
  mayAsk?: true;
  /** What can be asked for with it from outside. Empty: only at the computer. */
  can: Array<Exclude<SessionDo, 'cerrar'>>;
  /** It goes back with the answer: if the conversation has moved on since, nothing is sent. */
  turn: string;
}

const viewOf = (device: PcState, session: AgentSession): SessionView => ({
  id: session.id,
  device: { id: device.id, name: device.name },
  ai: AGENTS[session.agent],
  project: session.project,
  title: session.goal.slice(0, 200),
  state: stateOf(session),
  says: how(session),
  ...(session.ask ? { question: session.ask } : {}),
  ...(session.options?.length ? { options: session.options } : {}),
  summary: session.last.slice(0, 400),
  ...(progress(session) ? { progress: progress(session) } : {}),
  ...(session.resetsAt ? { resumesAt: session.resetsAt } : {}),
  lastActivity: session.updatedAt,
  ...(session.doing ? { doing: session.doing, ...(device.asks === false && session.agent === 'claude' ? { mayAsk: true as const } : {}) } : {}),
  can: [...new Set([...moves(session).map(({ do: what }) => what), ...(canAnswer(session) ? ['contestar' as const] : []), ...(canMove(session, device.online) ? ['mover' as const] : [])])].filter((what): what is Exclude<SessionDo, 'cerrar'> => what !== 'cerrar'),
  turn: turnOf(session),
});

const NO_PROGRAM: Record<string, string> = {
  movil: 'En el móvil no se puede mirar dentro de otras aplicaciones: lo que hables en la app de Claude o de ChatGPT no sale aquí.',
  tablet: 'Es una pantalla de Helen: ahí no hay conversaciones de tus IA que mirar.',
  altavoz: 'Es un altavoz: ahí no hay conversaciones de tus IA que mirar.',
  pc: 'Ese ordenador no tiene el programa de Helen, así que no sé qué hay abierto en él.',
};

/** Every device she knows about, also the ones she cannot see into. */
export function devicesView(ctx: Context): DeviceView[] {
  const computers = ctx.pc.state();
  const { where } = presence(ctx);
  const spots = readSpots(ctx);
  const phone = [...spots.visits.flatMap(({ in: from, out }) => (out ? [out] : [from])), ...spots.health.map(({ day }) => `${day}T00:00:00.000Z`)].sort().at(-1);
  return [
    ...computers.map(({ id, name, kind, at, sessions }): DeviceView => ({ id, name, kind, observable: true, heartbeat: heartbeat(at, ctx.now), lastSeen: at, ...(kind === 'sobremesa' ? { where: 'casa' as const } : {}), sessions: sessions.length, waiting: sessions.filter(yours).length })),
    ...(readAlta(ctx.docs).devices ?? [])
      .filter(({ kind, name }) => (kind === 'movil' ? !phone : kind !== 'pc' || !computers.some((computer) => computer.name.toLowerCase() === name.toLowerCase())))
      .map(({ id, name, kind, lastSeenAt }): DeviceView => ({ id, name, kind, observable: false, why: NO_PROGRAM[kind]!, heartbeat: 'sin_programa', lastSeen: lastSeenAt ?? null, sessions: 0, waiting: 0 })),
    ...(phone ? [{ id: 'movil', name: 'Tu móvil', kind: 'movil' as const, observable: false, why: NO_PROGRAM.movil!, heartbeat: 'sin_programa' as const, lastSeen: phone, ...(where === 'desconocida' ? {} : { where }), sessions: 0, waiting: 0 }] : []),
  ];
}

/** The ones that wait for him first. */
export function sessionsView(ctx: Context): SessionView[] {
  const devices = ctx.pc.state();
  const home = new Map(devices.flatMap((device) => device.sessions.map((session) => [session.id, device] as const)));
  return inTurn(devices.flatMap(({ sessions }) => sessions)).map((session) => viewOf(home.get(session.id)!, session));
}

const WORDS: Record<Exclude<SessionDo, 'cerrar'>, { question: (who: string) => string; confirm: string }> = {
  contestar: { question: (who) => `¿Le contesto esto a ${who}?`, confirm: 'Díselo' },
  seguir: { question: (who) => `¿Le digo a ${who} que siga?`, confirm: 'Que siga' },
  permitir: { question: (who) => `¿Le das permiso a ${who}?`, confirm: 'Permitir' },
  denegar: { question: (who) => `¿Le digo a ${who} que no?`, confirm: 'Que no' },
  mover: { question: (who) => `¿Sigo en otro sitio lo de ${who}?`, confirm: 'Sí, pásalo' },
};

/** The same place his yes will use, so that he reads where it goes on. */
function whereTo(ctx: Context, id: string, to: MoveTo) {
  const devices = ctx.pc.state();
  const from = devices.find(({ sessions }) => sessions.some((one) => one.id === id))!;
  return placeFor(devices, from, from.sessions.find((one) => one.id === id)!, to);
}

/** An outside agent wants to answer one of them. He sees what it asks and the exact words that would go out. */
export async function askToAnswer(ctx: Context, by: Asker, id: string, { do: what, text = '', turn, ...to }: { do: Exclude<SessionDo, 'cerrar'>; text?: string; turn: string } & MoveTo): Promise<Approval> {
  const found = sessionsView(ctx).find((session) => session.id === id);
  if (!found) throw capError(404, 'session_not_found', 'Esa conversación ya no está.');
  if (found.turn !== turn) throw capError(409, 'session_changed', 'Esa conversación ha cambiado desde que la miraste. Mírala otra vez antes de proponer nada.', { session: found });
  if (!found.can.includes(what)) throw capError(409, 'validation_failed', `Ahora mismo no se le puede hacer eso: ${found.says}.`, { can: found.can });
  if (what === 'contestar' && !text) throw capError(400, 'validation_failed', 'Falta qué se le contesta.');
  const who = `${found.ai}${found.project ? ` en ${found.project}` : ''} (${found.device.name})`;
  const place = what === 'mover' ? whereTo(ctx, id, to) : null;
  return ask(ctx, by, {
    question: WORDS[what].question(who),
    detail: [found.question ?? found.title, place && `Seguiría ${AGENTS[place.agent]} en ${place.target.name}.`, text ? `Le ${what === 'mover' ? 'diría' : 'contestaría'}: «${text}»` : what === 'seguir' ? found.progress : ''].filter(Boolean).join('\n'),
    confirm: WORDS[what].confirm,
    cancel: 'No',
    run: { tool: 'sesion_ia_ok', args: { id, hacer: what, turno: turn, ...(text ? { texto: text } : {}), ...(place ? { equipo: place.target.id, ia: place.agent } : {}) } },
    minutes: 12 * 60,
  });
}

/** And here, to begin a new one on one of his computers. */
export async function askToStart(ctx: Context, by: Asker, { ai, text, project, device, at }: { ai: Exclude<AgentName, 'antigravity'>; text: string; project?: string; device?: string; at?: string }): Promise<Approval> {
  const computers = ctx.pc.state();
  const where = device ? computers.find(({ id, name }) => id === device || name.toLowerCase() === device.toLowerCase()) : undefined;
  if (device && !where) throw capError(404, 'device_unknown', `No hay ningún ordenador «${device}» con el programa de Helen. Hay: ${computers.map(({ name }) => name).join(', ') || 'ninguno'}.`);
  if (!computers.length) throw capError(409, 'device_unknown', 'Ningún ordenador tiene el programa de Helen, así que no hay dónde empezar una conversación.');
  const among = where ? [where] : computers;
  const projects = [...new Set(among.flatMap(({ projects }) => projects))];
  const place = project && projects.find((name) => name.toLowerCase() === project.toLowerCase());
  if (project && !place) throw capError(404, 'validation_failed', `${where?.name ?? 'Ningún ordenador'}${where ? ' no' : ''} tiene el proyecto «${project}».`, { projects });
  if (!project && !projects.length) throw capError(409, 'validation_failed', 'Ese ordenador no me ha dicho ningún proyecto donde trabajar.');
  const later = at && Date.parse(at) > ctx.now.getTime() + MINUTE ? new Date(at) : null;
  const on = among.some(({ online }) => online);
  const when = later ? `Empieza ${sayWhen(later, false, ctx.now, ctx.timeZone)}` : on ? 'Empieza en cuanto digas que sí' : `Empieza cuando se encienda ${where?.name ?? 'un ordenador'}`;
  return ask(ctx, by, {
    question: `¿Empiezo una conversación con ${AGENTS[ai]}${place ? ` en ${place}` : ''}${where ? ` (${where.name})` : ''}?`,
    detail: `«${text}»\n${when}.`,
    confirm: 'Sí, empieza',
    cancel: 'No',
    run: { tool: 'encargar_ia_ok', args: { agente: ai, encargo: text, ...(place ? { proyecto: place } : {}), cuando: (later ?? ctx.now).toISOString(), ...(where ? { equipo: where.id } : {}) } },
    minutes: 12 * 60,
  });
}
