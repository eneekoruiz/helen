/**
 * What it takes to go on somewhere else: how each of his AI conversations was the last time a computer spoke, the
 * shared clipboard, and how hard each computer may work. It lives sealed in the cloud (document `bunker`), so it is
 * still there when that computer is off or broken. Not a backup: only for picking things up again.
 */
import type { AgentName, AgentSession } from './contract.ts';
import { AGENTS, how, progress } from './sessions.ts';

/** One of his conversations, with what somebody who has not read it needs. */
export type BunkerSession = Pick<AgentSession, 'id' | 'agent' | 'project' | 'goal' | 'last' | 'state' | 'why' | 'ask' | 'left' | 'updatedAt'> & { device: string };

/** How they all were. One an hour: it is for going on from the last one, not a history. */
export interface BunkerCheckpoint {
  id: string;
  at: string;
  sessions: BunkerSession[];
}

export interface BunkerDoc {
  checkpoints: BunkerCheckpoint[];
  clips?: ClipItem[];
}

export const NO_BUNKER: BunkerDoc = { checkpoints: [] };
export const BUNKER_KEEP = 5;

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

export function addCheckpoint(doc: BunkerDoc, checkpoint: BunkerCheckpoint): BunkerDoc {
  const rest = doc.checkpoints.filter(({ id }) => id !== checkpoint.id);
  return { ...doc, checkpoints: [...rest, { ...checkpoint, sessions: checkpoint.sessions.slice(0, 20) }].sort((a, b) => a.at.localeCompare(b.at)).slice(-BUNKER_KEEP) };
}

export const latestCheckpoint = (doc: BunkerDoc): BunkerCheckpoint | null => doc.checkpoints.at(-1) ?? null;

type Told = Pick<BunkerSession, 'agent' | 'project' | 'goal' | 'last' | 'ask' | 'left' | 'device'>;
/** What the one that goes on with it is told. It has not read the conversation, and the files may not have got there. */
export function handover({ agent, project, goal, last, ask, left, device }: Told, said = ''): string {
  return clip(
    [
      `Sigue un trabajo que empezó ${AGENTS[agent as AgentName]} en ${device}${project ? `, en ${project}` : ''}. No has visto esa conversación: esto es lo que se sabe.`,
      `Lo que se pidió: «${clip(goal, 400)}».`,
      last && `Lo último que dijo: «${clip(last, 600)}».`,
      ask && last !== ask && `Preguntaba: «${clip(ask, 400)}».`,
      progress({ left } as AgentSession),
      said && `La respuesta es: «${clip(said, 700)}».`,
      'Antes de tocar nada, trae lo último del repositorio y busca la rama de ese trabajo. Si no está subido, dilo y para: no lo rehagas.',
    ]
      .filter(Boolean)
      .join(' '),
    1990,
  );
}

/** All of them, to paste wherever he wants to go on. */
export const restoreBrief = ({ at, sessions }: BunkerCheckpoint): string =>
  [`Así estaban mis conversaciones con las IA el ${at}. Puede haber cambiado algo desde entonces.`, ...sessions.map((one) => `${AGENTS[one.agent]}, ${one.device}${one.project ? `, ${one.project}` : ''}: ${how(one as AgentSession)}.\n${handover(one)}`)].join('\n\n');

// ------------------------------------------------------------- heartbeat

export type Heartbeat = 'online' | 'stale' | 'offline';

/** How fresh the last report of a computer is: they speak about once a minute. */
export function heartbeat(at: string | null, now: Date): Heartbeat {
  if (!at) return 'offline';
  const age = now.getTime() - new Date(at).getTime();
  if (Number.isNaN(age) || age > 15 * 60_000) return 'offline';
  return age <= 3 * 60_000 ? 'online' : 'stale';
}

// ------------------------------------------- how hard each computer works

export type Presence = 'casa' | 'fuera' | 'desconocida';
export type PerfMode = 'pleno' | 'equilibrado' | 'silencioso';
/** `auto`: where he is and the hour decide. What he sets by hand rules. */
export type PerfSwitch = 'auto' | PerfMode;

/** Away, let it roar. At home, without being noticed, and as quiet as it can while he sleeps. Not knowing where he is counts as home. */
export function perfRules(presence: Presence, asleep: boolean, manual: PerfSwitch = 'auto'): { mode: PerfMode; why: string } {
  if (manual !== 'auto') return { mode: manual, why: 'lo has puesto tú' };
  if (presence === 'fuera') return { mode: 'pleno', why: 'no estás en casa' };
  const here = presence === 'casa' ? 'estás en casa' : 'no sé dónde estás y hago como si estuvieras en casa';
  return asleep ? { mode: 'silencioso', why: `${here} y son tus horas tranquilas` } : { mode: 'equilibrado', why: here };
}

// ------------------------------------------------- shared clipboard

export interface ClipItem {
  id: string;
  text: string;
  from: string;
  at: string;
  /** It is not a place to keep things. */
  until: string;
}

export const CLIP_TTL_MINUTES = 30;
export const CLIP_MAX = 10;

/** What never travels by it. */
const SECRET_LIKE = [
  /\b(?:contraseña|password|passwd|pwd|clave|token|api[_-]?key|secret)\b\s*[:=]\s*\S+/i,
  /\b(?:sk|ghp|gho|xox[baprs]|AKIA)[-_A-Za-z0-9]{16,}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bhln_[A-Za-z0-9_-]{10,}\b/,
];

export const clipHasSecret = (text: string): boolean => SECRET_LIKE.some((pattern) => pattern.test(text));

export function addClip(items: ClipItem[], item: Omit<ClipItem, 'until'>, ttlMinutes = CLIP_TTL_MINUTES): ClipItem[] {
  if (clipHasSecret(item.text)) throw new Error('Eso parece una contraseña o un token: no viaja por el portapapeles compartido.');
  const until = new Date(new Date(item.at).getTime() + ttlMinutes * 60_000).toISOString();
  return [...items.filter((one) => one.until > item.at && one.id !== item.id), { ...item, text: clip(item.text, 20_000), until }].slice(-CLIP_MAX);
}

export const liveClips = (items: ClipItem[], now: Date): ClipItem[] =>
  items.filter((one) => new Date(one.until) > now);
