/** What is going on right now, for the line under her face and for what there is behind it. Only what she knows for sure. */
import type { Approval, HelenState } from './contract.ts';
import { clock } from './dates.ts';
import { AGENTS, WHY, yours } from './sessions.ts';

export interface Doing {
  id: string;
  what: string;
  detail?: string;
}

export const toApprove = (state: Pick<HelenState, 'approvals'>, now: Date): Approval[] => (state.approvals ?? []).filter(({ status, until }) => status === 'pending' && Date.parse(until) > now.getTime());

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
  const waiting = toApprove(state, now).length;
  if (waiting) return { text: waiting === 1 ? 'Una cosa espera tu sí' : `${waiting} cosas esperan tu sí`, tone: 'his' };
  const asks = state.devices.flatMap(({ sessions }) => sessions.filter(yours));
  if (asks.length) return { text: asks.length === 1 ? `${AGENTS[asks[0]!.agent]} ${asks[0]!.why ? WHY[asks[0]!.why] : 'te espera'}` : `${asks.length} conversaciones te esperan`, tone: 'his' };
  if (state.reglas?.laundry?.state === 'por_tender') return { text: 'La lavadora está sin tender', tone: 'his' };
  const now_ = doing(state, now);
  if (now_.length) return { text: now_.length === 1 ? now_[0]!.what : `${now_.length} cosas en marcha`, tone: 'hers' };
  const left = state.overdue.length + state.today.length;
  return { text: left ? `${left === 1 ? 'Una cosa' : `${left} cosas`} para hoy` : 'Todo al día', tone: 'calm' };
}
