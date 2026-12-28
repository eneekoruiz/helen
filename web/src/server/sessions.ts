/**
 * His conversations with the AIs on his computers: what each one waits for, what he answers from here and when he
 * hears about it. The computer only tells how they are; what he has closed or answered is kept here.
 */
import type { AgentName, AgentSession, AgentTask, PcState, SessionDo, SessionWhy } from '../lib/contract.ts';
import { handover } from '../lib/bunker.ts';
import { canMove, moves, progress, turnOf, WHY } from '../lib/sessions.ts';
import { classifySession } from '../lib/permisos.ts';
import type { Context } from './context.ts';
import { AGENTS } from './devices.ts';
import { NO_PC, type PcDoc } from './docs.ts';
import { env } from './env.ts';
import { intervened } from './interventions.ts';
import { NO_NUDGES } from './notices.ts';
import { FACTORY } from './settings.ts';
import { DAY, HOUR, MINUTE, sayWhen } from './time.ts';
import { ToolError, type NewPcJob, type Notice } from './tool.ts';

type Notes = NonNullable<PcDoc['sessions']>;

/** The ones he has not put away, with what he has answered. One that goes on after that is again as the computer says. */
export const known = (sessions: AgentSession[] = [], notes: Notes = [], device?: { online: boolean; now: Date }): AgentSession[] =>
  sessions.flatMap((session) => {
    const note = notes.find(({ id }) => id === session.id);
    if (note?.closed && session.updatedAt <= note.closed) return [];
    const base = note?.sent && session.updatedAt <= note.sent ? { ...session, sent: note.sent } : session;
    if (!device || base.sent) return [base];
    // «Desconectado» and «no claro» (95): explicit signals only, never a guess.
    const classified = classifySession({
      deviceOnline: device.online,
      silentMs: device.now.getTime() - Date.parse(session.updatedAt),
      working: session.state === 'working',
      permission: session.why === 'permission',
      question: session.why === 'question',
      done: session.why === 'done',
      quota: session.why === 'quota',
      failed: session.why === 'failed',
      stoppedByHim: session.why === 'stopped',
      half: session.why === 'half',
    });
    return [{ ...base, state: classified.state, ...(classified.why ? { why: classified.why } : { why: undefined }) }];
  });

/** Since when each one works, to know if what has just ended was long. The same list when nothing changes: then nothing is written. */
export function followed(notes: Notes | undefined, before: AgentSession[] = [], now: AgentSession[] = [], at: Date): Notes | undefined {
  const starting = now.filter(({ id, state }) => state === 'working' && before.find((old) => old.id === id)?.state !== 'working');
  if (!starting.length) return notes;
  const since = at.toISOString();
  return [...(notes ?? []).filter(({ id, at: last }) => at.getTime() - Date.parse(last) < 30 * DAY && !starting.some((one) => one.id === id)), ...starting.map(({ id }) => ({ ...notes?.find((note) => note.id === id), id, at: since, since }))].slice(-80);
}

/** A conversation that she began: its task tells the same. */
export const ofTask = ({ agent, goal }: AgentSession, task: Pick<AgentTask, 'agent' | 'goal'>): boolean => agent === task.agent && goal.slice(0, 80) === task.goal.slice(0, 80);

const GO_ON = 'Sigue por donde lo dejaste hasta terminarlo. Si algo te impide seguir, dímelo al final.';
const LATE = 'Eso era de antes: ahora está en otra cosa. No le he dicho nada; míralo y contéstale otra vez.';

export interface MoveTo {
  /** Id or name. Without it, the same computer with another AI, or the first one that has the project. */
  device?: string;
  agent?: AgentName;
}

/** Where it can go on: a computer with that project, and not the same AI where it already is. */
export function placeFor(devices: PcState[], from: PcState, session: AgentSession, { device, agent = session.agent }: MoveTo): { target: PcState; project: string; agent: AgentName } {
  if (agent === 'antigravity') throw new ToolError('A Antigravity no se le puede pasar nada desde aquí: solo en el ordenador.');
  const has = ({ projects }: PcState) => projects.find((name) => name.toLowerCase() === session.project.toLowerCase());
  const other = agent !== session.agent;
  const target = device ? devices.find(({ id, name }) => id === device || name.toLowerCase() === device.toLowerCase()) : other && from.online ? from : devices.find((one) => one.id !== from.id && one.online && has(one));
  if (!target) throw new ToolError(device ? `No hay ningún ordenador «${device}» con el programa de Helen.` : `Ningún otro ordenador encendido tiene «${session.project}».`);
  if (target.id === from.id && !other) throw new ToolError(`Ya está en ${from.name} con esa misma IA: dile que siga.`);
  const project = has(target);
  if (!project) throw new ToolError(`${target.name} no tiene «${session.project || 'ese proyecto'}». Clónalo allí o elige otro ordenador.`);
  return { target, project, agent };
}

/**
 * What he says to one of them from a button, or with his words. `turn` is what he had in front of him (`turnOf`): a
 * button pressed late never approves or answers what it asks for now.
 */
export async function answerSession(ctx: Context, id: string, what: SessionDo, text = '', turn?: string, to: MoveTo = {}): Promise<AgentSession> {
  const devices = ctx.pc.state();
  const device = devices.find(({ sessions }) => sessions.some((session) => session.id === id));
  const session = device?.sessions.find((one) => one.id === id);
  if (!device || !session) throw new ToolError('Esa conversación ya no está.');
  const at = ctx.now.toISOString();
  /** Keeps it unless he has already answered this turn from somewhere else: then it is false. */
  const note = async (change: Partial<Notes[number]>): Promise<boolean> => {
    let first = true;
    await ctx.docs.update('pc', NO_PC, (doc) => {
      const old = doc.sessions?.find((one) => one.id === id);
      first = !(change.sent && old?.sent && session.updatedAt <= old.sent);
      return first ? { ...doc, sessions: [...(doc.sessions ?? []).filter((one) => one.id !== id), { ...old, id, at, ...change }].slice(-80) } : doc;
    });
    return first;
  };
  if (what === 'cerrar') {
    await note({ closed: at });
    return session;
  }
  const already = 'Ya le has contestado: sale en un minuto.';
  if (session.sent) throw new ToolError(already);
  if (what === 'mover') {
    if (turn !== turnOf(session)) throw new ToolError(LATE);
    if (!canMove(session, device.online)) throw new ToolError(`Está en marcha en ${device.name}: párala allí antes de seguir en otro sitio, o irían las dos a la vez.`);
    const { target, project, agent } = placeFor(devices, device, session, to);
    const goal = handover({ ...session, device: device.name }, text.trim());
    if (!(await note({ sent: at, closed: at }))) throw new ToolError(already);
    try {
      await ctx.pc.enqueue({ kind: 'queue', agent, goal, project, runAt: at }, { device: target.id, tell: true });
    } catch (error) {
      await note({ sent: undefined, closed: undefined });
      throw error;
    }
    await intervened(ctx, { device: target.name, agent, project, session: id, do: what, text: goal });
    return { ...session, agent, sent: at };
  }
  if (session.why === 'disconnected') throw new ToolError(`${device.name} está desconectado: no sé cómo está esa conversación y no lo adivino. Cuando vuelva el ordenador, lo miro otra vez.`);
  if (session.why === 'unclear') throw new ToolError('No está claro cómo está esa conversación, así que no adivino un permiso ni una respuesta. Mírala en el ordenador o ciérrala aquí.');
  if (turn !== turnOf(session)) throw new ToolError(LATE);
  let job: NewPcJob;
  if (what === 'permitir' || what === 'denegar') {
    if (!session.permission) throw new ToolError(`Ese permiso solo se puede dar en ${device.name}.`);
    if (!device.online) throw new ToolError(`${device.name} no contesta ahora mismo.`);
    job = { kind: 'permission', request: session.permission, allow: what === 'permitir' };
  } else {
    if (session.agent === 'antigravity') throw new ToolError('Con Antigravity no se puede seguir desde aquí: solo en el ordenador.');
    if (session.state === 'working') throw new ToolError('Está trabajando: espera a que termine.');
    if (session.why === 'permission') throw new ToolError(`Está esperando un permiso${session.permission ? ': dáselo o dile que no' : ` en ${device.name}`}.`);
    if (what === 'contestar' && !text.trim()) throw new ToolError('Falta qué le digo.');
    const goal = what === 'seguir' ? GO_ON : session.ask && session.why === 'question' ? `A «${session.ask}» contesto: ${text.trim()}` : `Contesto: ${text.trim()}`;
    job = { kind: 'queue', agent: session.agent, goal: goal.slice(0, 1990), project: session.project, runAt: session.why === 'quota' ? 'quota' : at, resume: session.id };
  }
  // From the phone and from the computer at the same time, only one of them goes out.
  if (!(await note({ sent: at }))) throw new ToolError(already);
  try {
    await ctx.pc.enqueue(job, { device: device.id, ...(job.kind === 'permission' ? { tell: true } : {}) });
  } catch (error) {
    await note({ sent: undefined });
    throw error;
  }
  await intervened(ctx, { device: device.name, agent: session.agent, project: session.project, session: id, do: what, ...(job.kind === 'queue' ? { text: job.goal } : {}) });
  return { ...session, sent: at };
}

// ---------------------------------------------------------------- when he hears about it

/** At the computer he sees it himself: only when it goes on waiting is it for the phone. */
const WAIT: Partial<Record<SessionWhy, number>> = { permission: MINUTE, question: 2 * MINUTE, half: 3 * MINUTE, quota: 0, failed: MINUTE, done: 0, disconnected: 5 * MINUTE, unclear: 5 * MINUTE };
/** What ended long ago is not news, for instance the first time a computer connects. */
const OLD = 45 * MINUTE;
/** He was not going to wait looking at it. */
const LONG = 5 * MINUTE;

const idOf = ({ id, why, updatedAt }: AgentSession): string => `session-${id}-${why}-${updatedAt}`;

interface News {
  device: PcState;
  session: AgentSession;
  /** When it is told. */
  at: number;
}
function news(ctx: Context): News[] {
  const { tell = 'todo' } = ctx.docs.read('settings', FACTORY).policy;
  if (tell === 'nada') return [];
  const { sessions: notes = [] } = ctx.docs.read('pc', NO_PC);
  const { told } = ctx.docs.read('nudges', NO_NUDGES);
  return ctx.pc.state().flatMap((device) =>
    device.sessions.flatMap((session): News[] => {
      const { why, sent, updatedAt } = session;
      const wait = why && WAIT[why];
      if (wait === undefined || sent || told[idOf(session)]) return [];
      if (tell === 'preguntas' && why !== 'permission' && why !== 'question') return [];
      const ended = Date.parse(updatedAt);
      if (why === 'done') {
        const since = notes.find(({ id }) => id === session.id)?.since;
        if (!since || ended - Date.parse(since) < LONG || device.tasks.some((task) => ofTask(session, task))) return [];
      }
      return ctx.now.getTime() - ended > OLD ? [] : [{ device, session, at: ended + wait }];
    }),
  );
}

/** When the next one has to be told, to be there on time. */
export function nextSession(ctx: Context): number | null {
  const all = news(ctx).map(({ at }) => at);
  return all.length ? Math.min(...all) : null;
}

function notice(ctx: Context, { device, session }: News): Notice {
  const { id, agent, why, project, goal, ask, last, resetsAt } = session;
  const name = AGENTS[agent];
  const where = `${project || device.name}: `;
  const text =
    why === 'permission' ? ask
    : why === 'question' ? ask
    : why === 'done' ? `${goal}\n${last}`
    : why === 'quota' ? `${goal}${resetsAt ? `\nVuelve ${sayWhen(resetsAt, false, ctx.now, ctx.timeZone)}.` : ''}`
    : why === 'failed' ? `${goal}\n${ask ?? ''}`
    : `${goal}\n${progress(session)}`;
  return {
    id: idOf(session),
    title: `${name} ${WHY[why!]}`,
    text: `${where}${text}`.trim().slice(0, 900),
    buttons: [
      ...moves(session).filter((move) => why !== 'done' || move.do !== 'cerrar').slice(0, 5).map(({ do: what, label, text }) => ({ label, act: { action: 'session' as const, id, do: what, turn: turnOf(session), ...(text ? { text } : {}) } })),
      ...(env.address ? [{ label: 'Verlo', url: `${env.address}/control#ia` }] : []),
    ],
    sensitive: true,
  };
}

/** The computer sends it a couple of minutes after the quota is back. If it does not get in, once more; and then it is told. */
const TRIES = 2;
/** He has said once that the ones without quota go on by themselves. */
async function goOn(ctx: Context): Promise<void> {
  if (ctx.docs.read('settings', FACTORY).policy.quota !== 'sola') return;
  const { sessions: notes = [] } = ctx.docs.read('pc', NO_PC);
  for (const { online, sessions } of ctx.pc.state())
    for (const session of sessions) {
      const { id, agent, project, why, sent, updatedAt, resetsAt } = session;
      const tried = (notes.find((one) => one.id === id)?.tried ?? []).filter((at) => ctx.now.getTime() - Date.parse(at) < 12 * HOUR);
      if (why !== 'quota' || sent || !online || agent === 'antigravity' || tried.length >= TRIES || ctx.now.getTime() - Date.parse(updatedAt) > DAY) continue;
      try {
        await answerSession({ ...ctx, behalf: 'Helen, por tu ajuste' }, id, 'seguir', '', turnOf(session));
      } catch {
        // He has answered it meanwhile, or its computer has gone.
        continue;
      }
      const at = ctx.now.toISOString();
      await ctx.docs.update('pc', NO_PC, (doc) => ({ ...doc, sessions: doc.sessions?.map((one) => (one.id === id ? { ...one, tried: [...tried, at] } : one)) }), true);
      await ctx.notify({ id: `${idOf(session)}-sigue`, title: `${AGENTS[agent]} seguirá sola`, text: `${project ? `${project}: s` : 'S'}e ha quedado sin cupo${resetsAt ? ` y vuelve ${sayWhen(resetsAt, false, ctx.now, ctx.timeZone)}` : ''}. ${tried.length ? 'Es el segundo intento: si no entra, te lo digo.' : 'Le digo que siga en cuanto vuelva.'}`, sensitive: true });
    }
}

/** Part of the heartbeat. `notify` remembers what has been told. */
export async function tickSessions(ctx: Context): Promise<void> {
  await goOn(ctx);
  for (const one of news(ctx)) if (one.at <= ctx.now.getTime()) await ctx.notify(notice(ctx, one));
}
