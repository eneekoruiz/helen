/**
 * Búnker de emergencia y modo silencioso nocturno.
 *
 * Eneko lleva conversaciones entre ordenadores («puzles») y quiere poder seguir una
 * conversación crítica aunque un ordenador se apague. El búnker es un checkpoint
 * pequeño y frecuente —últimos mensajes, sesiones de agentes en curso y qué queda
 * por hacer— guardado en la nube cifrado (documento oculto `bunker`, cifrado como
 * el resto de documentos), restaurable desde cualquier dispositivo. No sustituye
 * a la copia diaria ni a la exportación: es para retomar, no para archivar.
 */

export interface BunkerLine {
  who: 'eneko' | 'helen' | 'agente';
  text: string;
  at: string;
}

export interface BunkerSession {
  agent: string;
  project: string;
  goal: string;
  state: 'working' | 'waiting' | 'stopped';
  device: string;
}

export interface BunkerCheckpoint {
  id: string;
  at: string;
  device: string;
  lines: BunkerLine[];
  sessions: BunkerSession[];
  /** Qué queda por hacer, en una frase por cosa. */
  left: string[];
}

export interface BunkerDoc {
  checkpoints: BunkerCheckpoint[];
  clips?: ClipItem[];
}

export const NO_BUNKER: BunkerDoc = { checkpoints: [] };

/** Cuántos checkpoints se conservan: el búnker es para retomar lo último, no un historial. */
export const BUNKER_KEEP = 5;
export const BUNKER_LINES = 40;

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Checkpoint saneado y acotado: nunca secretos, nunca el historial entero. */
export function makeCheckpoint(input: BunkerCheckpoint): BunkerCheckpoint {
  return {
    id: input.id,
    at: input.at,
    device: clip(input.device, 80),
    lines: input.lines.slice(-BUNKER_LINES).map((line) => ({ who: line.who, text: clip(line.text, 2000), at: line.at })),
    sessions: input.sessions.slice(0, 20).map((s) => ({ ...s, goal: clip(s.goal, 500) })),
    left: input.left.slice(0, 20).map((item) => clip(item, 300)),
  };
}

export function addCheckpoint(doc: BunkerDoc, checkpoint: BunkerCheckpoint): BunkerDoc {
  const rest = doc.checkpoints.filter((one) => one.id !== checkpoint.id);
  return { checkpoints: [...rest, makeCheckpoint(checkpoint)].sort((a, b) => a.at.localeCompare(b.at)).slice(-BUNKER_KEEP) };
}

export const latestCheckpoint = (doc: BunkerDoc): BunkerCheckpoint | null =>
  [...doc.checkpoints].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;

/** Texto de relevo para seguir la conversación en otro dispositivo sin fingir que no pasó nada. */
export function restoreBrief(checkpoint: BunkerCheckpoint): string {
  const sessions = checkpoint.sessions.map((s) => `- ${s.agent} en ${s.project} (${s.device}, ${s.state}): ${s.goal}`).join('\n');
  const left = checkpoint.left.map((item) => `- ${item}`).join('\n');
  const lines = checkpoint.lines.map((line) => `${line.who}: ${line.text}`).join('\n');
  return [
    `Búnker del ${checkpoint.at} guardado desde ${checkpoint.device}. Sigue desde aquí; si algo cambió desde entonces, dilo.`,
    sessions && `Sesiones en curso:\n${sessions}`,
    left && `Quedaba por hacer:\n${left}`,
    lines && `Últimos mensajes:\n${lines}`,
  ].filter(Boolean).join('\n\n');
}

// ------------------------------------------------------------- heartbeat

export type Heartbeat = 'online' | 'stale' | 'offline';

/** Frescura del último informe de un PC: el agente informa cada minuto aprox. */
export function heartbeat(at: string | null, now: Date): Heartbeat {
  if (!at) return 'offline';
  const age = now.getTime() - new Date(at).getTime();
  if (Number.isNaN(age) || age > 15 * 60_000) return 'offline';
  return age <= 3 * 60_000 ? 'online' : 'stale';
}

// ------------------------------------------------------- modo silencioso

export interface QuietNight {
  /** "23:00" */
  from: string;
  /** "08:00" */
  to: string;
  /** Tope de CPU en % para trabajo en segundo plano de noche: que el ventilador no ruja. */
  cpuCap: number;
}

export const DEFAULT_QUIET_NIGHT: QuietNight = { from: '23:00', to: '08:00', cpuCap: 25 };

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function inQuietNight(now: Date, config: QuietNight = DEFAULT_QUIET_NIGHT, timeZone = 'Europe/Madrid'): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const at = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) * 60 + Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const from = minutes(config.from);
  const to = minutes(config.to);
  return from <= to ? at >= from && at < to : at >= from || at < to;
}

export interface NightRules {
  quiet: boolean;
  /** Sin pantalla ni notificaciones sonoras de noche; solo lo urgente con hora suena. */
  sound: boolean;
  screen: boolean;
  cpuCap: number;
  /** Trabajo pesado en segundo plano: de noche solo si cabe bajo el tope. */
  heavyJobs: boolean;
}

export function nightRules(now: Date, config: QuietNight = DEFAULT_QUIET_NIGHT, timeZone?: string): NightRules {
  const quiet = inQuietNight(now, config, timeZone);
  return quiet
    ? { quiet, sound: false, screen: false, cpuCap: config.cpuCap, heavyJobs: false }
    : { quiet, sound: true, screen: true, cpuCap: 100, heavyJobs: true };
}

// ------------------------------------------- rendimiento según presencia

export type Presence = 'casa' | 'fuera' | 'desconocida';
export type PerfMode = 'pleno' | 'equilibrado' | 'silencioso';
/** Interruptor manual: manda sobre la geolocalización. `auto` = decide la presencia. */
export type PerfSwitch = 'auto' | PerfMode;

export interface PerfRules extends NightRules { mode: PerfMode; why: string }

/**
 * Fuera de casa puede rugir: potencia plena. En casa de día, equilibrado que no
 * se note sin perder tanto rendimiento. En casa de noche, el más silencioso.
 * Sin geolocalización fiable se asume en casa: mejor no despertar a nadie.
 */
export function perfRules(now: Date, presence: Presence, manual: PerfSwitch = 'auto', config: QuietNight = DEFAULT_QUIET_NIGHT, timeZone?: string): PerfRules {
  const night = inQuietNight(now, config, timeZone);
  const mode: PerfMode = manual !== 'auto' ? manual
    : presence === 'fuera' ? 'pleno'
    : night ? 'silencioso' : 'equilibrado';
  const why = manual !== 'auto' ? 'lo has puesto tú a mano'
    : presence === 'fuera' ? 'no estás en casa'
    : presence === 'desconocida' ? 'sin ubicación fiable, asumo que estás en casa'
    : night ? 'estás en casa y es de noche' : 'estás en casa';
  if (mode === 'pleno') return { mode, why, quiet: false, sound: true, screen: true, cpuCap: 100, heavyJobs: true };
  if (mode === 'equilibrado') return { mode, why, quiet: false, sound: true, screen: true, cpuCap: 70, heavyJobs: true };
  return { mode, why, quiet: true, sound: false, screen: false, cpuCap: config.cpuCap, heavyJobs: false };
}

// ------------------------------------------------- portapapeles compartido

export interface ClipItem {
  id: string;
  text: string;
  from: string;
  at: string;
  /** Caducidad: el portapapeles compartido no es un almacén. */
  until: string;
}

export const CLIP_TTL_MINUTES = 30;
export const CLIP_MAX = 10;

/** Patrones que nunca viajan por el portapapeles: contraseñas, tokens, claves. */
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

// -------------------------------------- relevo de conversación sin pérdida

export interface HandoffLine extends BunkerLine { id: string }

/**
 * Fusiona los mensajes de dos dispositivos sin perder ninguno: unión por id,
 * orden por fecha. Es la pieza que fallaba en el relevo: cambiar de aparato a
 * mitad de conversación no puede comerse mensajes escritos en el otro.
 */
export function mergeConversation(a: HandoffLine[], b: HandoffLine[]): HandoffLine[] {
  const byId = new Map<string, HandoffLine>();
  for (const line of [...a, ...b]) if (!byId.has(line.id)) byId.set(line.id, line);
  return [...byId.values()].sort((x, y) => x.at.localeCompare(y.at) || x.id.localeCompare(y.id));
}
