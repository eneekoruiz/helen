/** How his conversations with the AIs are, said the same on the screen, in the notices and by voice. */
import type { AgentName, AgentSession, PcState, SessionDo, SessionWhy } from './contract.ts';
import { hashText } from './iniciativa.ts';

export const AGENTS: Record<AgentName, string> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };

export const WHY: Record<SessionWhy, string> = {
  permission: 'te pide permiso',
  question: 'te pregunta',
  done: 'ha terminado',
  half: 'se quedó a medias',
  quota: 'se quedó sin cupo',
  failed: 'ha fallado',
  stopped: 'la paraste tú',
  disconnected: 'el ordenador se ha desconectado',
  unclear: 'no está claro cómo está',
};
const STATE: Record<AgentSession['state'], string> = { working: 'está trabajando', waiting: 'te toca a ti', stopped: 'se quedó a medias' };

export const how = ({ sent, why, state }: AgentSession): string => (sent ? 'sale en un minuto con lo que le has dicho' : why ? WHY[why] : STATE[state]);

/** It cannot go on without him. */
export const yours = ({ sent, why, state }: AgentSession): boolean => !sent && state === 'waiting' && why !== 'done' && why !== 'unclear' && why !== 'disconnected';

const RANK: Array<(session: AgentSession) => boolean> = [yours, ({ state }) => state === 'working', ({ why, state }) => state === 'stopped' && why !== 'stopped'];
/** The ones that wait for him first, then the ones that work, the ones cut half way and the rest. */
export const inTurn = (sessions: AgentSession[]): AgentSession[] => {
  const rank = (session: AgentSession) => { const at = RANK.findIndex((is) => is(session)); return at < 0 ? RANK.length : at; };
  return [...sessions].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
};

/** "Lleva 3 de 8. Sigue: probarlo". */
export const progress = ({ left }: AgentSession): string => (left?.total ? `Lleva ${left.done} de ${left.total}.${left.next ? ` Sigue: ${left.next}` : ''}` : '');

/** What he is looking at when he answers: this permission, or these words. A minute later it may be asking for something else. */
export const turnOf = ({ permission, why, goal, ask, last }: AgentSession): string => permission ?? hashText([why, goal, ask, last].join('\n'));

/** What he can do with it from here, in order. Answering with his own words goes apart. */
export function moves(session: AgentSession): Array<{ do: SessionDo; label: string; text?: string }> {
  const { why, state, agent, options = [], permission, sent } = session;
  if (sent || state === 'working') return [];
  const close = { do: 'cerrar' as const, label: 'Cerrar' };
  if (why === 'permission') return permission ? [{ do: 'permitir', label: 'Permitir' }, { do: 'denegar', label: 'No' }] : [close];
  // Nobody can go on with a conversation of Antigravity from outside.
  if (agent === 'antigravity') return [close];
  if (why === 'question') return [...options.map((option) => ({ do: 'contestar' as const, label: option, text: option })), close];
  if (why === 'done') return [close];
  // Unclear or disconnected: never guess a permission, a question or a resume.
  if (why === 'unclear' || why === 'disconnected') return [close];
  return [{ do: 'seguir', label: why === 'quota' ? 'Que siga cuando vuelva' : why === 'failed' ? 'Que lo intente otra vez' : 'Que siga' }, close];
}
export const canAnswer = ({ agent, state, why, sent }: AgentSession): boolean =>
  !sent && agent !== 'antigravity' && state !== 'working' && why !== 'permission' && why !== 'unclear' && why !== 'disconnected';

/** Another computer or another of his AIs can take it from here: it is not being worked on, and it does not wait for a permission there. */
export const canMove = (session: AgentSession, online: boolean): boolean => !session.sent && !(online && (session.state === 'working' || session.why === 'permission'));

/** Where else it can go on: another computer with that project, or another of his AIs. */
export function placesFor(devices: PcState[], session: AgentSession): Array<{ device: string; agent: AgentName; label: string }> {
  const from = devices.find(({ sessions }) => sessions.some(({ id }) => id === session.id));
  if (!from || !session.project || !canMove(session, from.online)) return [];
  return devices
    .filter(({ projects }) => projects.some((name) => name.toLowerCase() === session.project.toLowerCase()))
    .flatMap(({ id, name, online }) => (['claude', 'codex'] as const).filter((agent) => id !== from.id || agent !== session.agent).map((agent) => ({ device: id, agent, label: `${AGENTS[agent]} en ${name}${online ? '' : ', cuando se encienda'}` })));
}
