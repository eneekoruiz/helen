/** What is going on right now, for the line under her face and for what there is behind it. Only what she knows for sure. */
import type { AgentSession, AgentTask, Approval, Errand, HelenState, Matter } from './contract.ts';
import { clock } from './dates.ts';
import { pressing } from './matters.ts';
import { AGENTS, turnOf, WHY, yours } from './sessions.ts';

export interface Doing {
  id: string;
  what: string;
  detail?: string;
}

export const toApprove = (state: Pick<HelenState, 'approvals'>, now: Date): Approval[] => (state.approvals ?? []).filter(({ status, until }) => status === 'pending' && Date.parse(until) > now.getTime());

/** One of the things that wait for a decision of his, wherever it comes from. Its id changes when it asks for something new. */
export type Wait = { id: string } & ({ approval: Approval } | { matter: Matter } | { errand: Errand } | { session: AgentSession } | { task: AgentTask });
/** All of them, what expires first. `later`: the ones he has left for another time, which are not in the other list. */
export function waits(state: HelenState, now: Date): { now: Wait[]; later: Wait[] } {
  const all: Wait[] = [
    ...toApprove(state, now).map((approval) => ({ id: approval.id, approval })),
    ...(state.inbox?.matters ?? []).filter((matter) => pressing(matter, now)).map((matter) => ({ id: `${matter.id} ${matter.at}`, matter })),
    ...state.errands.filter(({ status }) => status === 'needs_you').map((errand) => ({ id: `${errand.id} ${errand.updatedAt}`, errand })),
    ...state.devices.flatMap(({ sessions, tasks }) => [...sessions.filter(yours).map((session) => ({ id: `${session.id} ${turnOf(session)}`, session })), ...tasks.filter(({ status }) => status === 'blocked').map((task) => ({ id: task.id, task }))]),
  ];
  const put = ({ id }: Wait) => Date.parse(state.later?.[id] ?? '') > now.getTime();
  return { now: all.filter((one) => !put(one)), later: all.filter(put) };
}

/** The next eight in the morning that is not already here: when he gets back what he leaves for later. */
export function nextMorning(now: Date): Date {
  const at = new Date(now);
  at.setHours(8, 0, 0, 0);
  if (at.getTime() - now.getTime() < 4 * 3_600_000) at.setDate(at.getDate() + 1);
  return at;
}

/** What is moving now: his AIs, his mail being cleaned, the washing machine and the timers. */
export function doing(state: HelenState, now: Date): Doing[] {
  const { laundry } = state.reglas ?? {};
  return [
    ...state.devices.flatMap(({ name, tasks }) => tasks.filter(({ status }) => status === 'running').map(({ id, agent, goal, project }) => ({ id, what: `${AGENTS[agent]} trabaja en ${project || name}`, detail: goal }))),
    ...state.devices.flatMap(({ name, online, sessions }) => (online ? sessions.filter((one) => one.state === 'working').map(({ id, agent, goal, project }) => ({ id, what: `${AGENTS[agent]} trabaja en ${project || name}`, detail: goal })) : [])),
    ...(state.cleanup?.lots ?? []).filter((lot) => lot.state === 'doing').map(({ id, done, total }) => ({ id, what: 'Limpio tu correo', detail: `${done.toLocaleString('es-ES')} de ${total.toLocaleString('es-ES')}` })),
    ...(state.signups?.sweeping ? [{ id: 'signups', what: 'Repaso tu correo', detail: 'Busco dónde tienes cuenta' }] : []),
    ...(laundry?.state === 'lavando' ? [{ id: laundry.id, what: 'La lavadora', detail: `Acaba a las ${clock(laundry.endsAt)}` }] : []),
    ...state.timers.filter(({ endsAt }) => Date.parse(endsAt) > now.getTime()).map(({ id, label, endsAt }) => ({ id, what: label || 'Temporizador', detail: `Suena a las ${clock(endsAt)}` })),
  ];
}

export interface Line {
  text: string;
  /** hers: she is on it. his: it waits for him. calm: nothing in a hurry. */
  tone: 'hers' | 'his' | 'calm';
}
/** One line, the one that matters most. */
export function lineOf(state: HelenState | null, now: Date, { live, listening, open }: { live?: { status: string; text: string } | null; listening?: boolean; open?: boolean } = {}): Line {
  if (listening && !open) return { text: 'Te escucho', tone: 'hers' };
  if (live) return { text: live.text ? 'Te contesto' : live.status || 'Pensando', tone: 'hers' };
  if (open) return { text: 'Hablando contigo', tone: 'hers' };
  if (!state) return { text: '', tone: 'calm' };
  const waits_ = waits(state, now).now;
  const waiting = waits_.filter((one) => 'approval' in one).length;
  if (waiting) return { text: waiting === 1 ? 'Una cosa espera tu sí' : `${waiting} cosas esperan tu sí`, tone: 'his' };
  const asks = waits_.flatMap((one) => ('session' in one ? [one.session] : []));
  if (asks.length) return { text: asks.length === 1 ? `${AGENTS[asks[0]!.agent]} ${asks[0]!.why ? WHY[asks[0]!.why] : 'te espera'}` : `${asks.length} conversaciones te esperan`, tone: 'his' };
  if (state.reglas?.laundry?.state === 'por_tender') return { text: 'La lavadora está sin tender', tone: 'his' };
  const now_ = doing(state, now);
  if (now_.length) return { text: now_.length === 1 ? now_[0]!.what : `${now_.length} cosas en marcha`, tone: 'hers' };
  const left = state.overdue.length + state.today.length;
  return { text: left ? `${left === 1 ? 'Una cosa' : `${left} cosas`} para hoy` : 'Todo al día', tone: 'calm' };
}
