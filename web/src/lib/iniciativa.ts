/**
 * Phase 6 (initiative) and point 102 (recurring tasks for another AI): the pure sums.
 * Everything here is deterministic and spends no model: hashes, diffs, staleness, the
 * «don't ask me again» match, the one-pattern-a-day gate and the quota spread.
 * Code written for Helen; no AGPL/GPL code copied (ideas only, redone from scratch).
 */
import type { AgentName, Fact } from './contract.ts';

// ---------------------------------------------------------------- generic watches (13)

export type SourceKind = 'pagina' | 'texto' | 'json' | 'rss';

/** A configurable source watched for changes beyond public pages: any https text/JSON/RSS/page. */
export interface SourceWatch {
  id: string;
  name: string;
  kind: SourceKind;
  url: string;
  /** pagina/texto: only lines containing this. json: a path like `datos.precio`. rss: titles containing this. */
  selector?: string;
  everyHours: number;
  on: boolean;
  hash?: string;
  excerpt?: string;
  checkedAt?: string;
  changedAt?: string;
  fails?: number;
  last?: string;
}

export const normalizeText = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Stable short hash of the part that matters; a change of hash is the only reason to look closer. */
export function hashText(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ (text.charCodeAt(i) + i), 0x85ebca6b) >>> 0;
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** The part of a source that matters, as plain lines. The source is data, never instructions. */
export function extractSource(kind: SourceKind, raw: string, selector?: string): string {
  const wanted = selector ? normalizeText(selector) : '';
  if (kind === 'json') {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return linesOf(raw).slice(0, 40).join('\n').slice(0, 4000);
    }
    if (selector) {
      for (const step of selector.split('.')) {
        if (value === null || typeof value !== 'object') return '';
        value = (value as Record<string, unknown>)[step];
      }
    }
    return (typeof value === 'string' ? value : JSON.stringify(value, null, 1) ?? '').slice(0, 4000);
  }
  if (kind === 'rss') {
    const titles = [...raw.matchAll(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/gi)]
      .map((match) => match[1]!.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean)
      .slice(1, 41); // the first title is the channel's own
    return titles.filter((title) => !wanted || normalizeText(title).includes(wanted)).join('\n').slice(0, 4000);
  }
  const lines = linesOf(raw);
  const kept = wanted ? lines.filter((line) => normalizeText(line).includes(wanted)) : lines;
  return kept.join('\n').slice(0, 6000);
}

/** What appeared and what went, line by line, capped so a notice stays readable. */
export function diffLines(before: string, after: string, cap = 6): { added: string[]; removed: string[] } {
  const oldLines = new Set(linesOf(before));
  const newLines = new Set(linesOf(after));
  return {
    added: [...newLines].filter((line) => !oldLines.has(line)).slice(0, cap).map((line) => line.slice(0, 160)),
    removed: [...oldLines].filter((line) => !newLines.has(line)).slice(0, cap).map((line) => line.slice(0, 160)),
  };
}

// ---------------------------------------------------------------- «esto no me lo preguntes más» (52)

/** A generic, revocable rule: this question (or topic) is not asked again; `answer` is what to assume. */
export interface NeverAsk {
  id: string;
  topic: string;
  answer?: string;
  createdAt: string;
  revokedAt?: string;
}

const STOP = new Set('de la el los las un una unos unas que si te me se lo le es en a y o por para con sin del al tu su mi ya no mas esto eso cuando quieres quiero'.split(' '));
/** Without the plural: «bombilla» and «bombillas» are the same topic. */
export const topicWords = (text: string): string[] => [...new Set(normalizeText(text).split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !STOP.has(word)).map((word) => word.replace(/(?<=\w{3}[aeiou])s$|(?<=\w{3}[^aeiou])es$/, '')))];

/** The live rule that covers a question, if any: every topic word of the rule appears in the question. */
export function neverAskFor(rules: NeverAsk[], question: string): NeverAsk | undefined {
  const said = new Set(topicWords(question));
  return rules.find((rule) => !rule.revokedAt && topicWords(rule.topic).length > 0 && topicWords(rule.topic).every((word) => said.has(word)));
}

// ---------------------------------------------------------------- forgetting what no longer serves (34)

export interface FactProposal {
  id: string;
  factId: string;
  text: string;
  reason: string;
  /** Health, family, identity…: proposed with extra care, never silently dropped. */
  important: boolean;
  at: string;
  status: 'pendiente' | 'aceptada' | 'descartada' | 'sigue';
}

const IMPORTANT = /alerg|medic|enferm|salud|diabet|asma|madre|padre|herman|familia|nacimiento|cumple|dni|direccion|vive en|telefono|correo/;
const TEMPORAL = /\b(hasta|durante|este curso|este ano|esta semana|este mes|ahora mismo|de momento|temporal|provisional|en practicas|de vacaciones|examen|entrega|plazo)\b/;
const PAST = /\b(antes|ya no|el ano pasado|el curso pasado|solia|era|estaba|vivia|trabajaba)\b/;

/**
 * Facts that may have gone stale, with why. This only ever *proposes*: nothing is deleted here,
 * and what matters (health, family, identity) is flagged so it is never dropped quietly.
 */
export function staleFacts(facts: Fact[], now: Date): Array<{ fact: Fact; reason: string; important: boolean }> {
  const day = 86_400_000;
  return facts.flatMap((fact) => {
    const age = now.getTime() - Date.parse(fact.at);
    const text = normalizeText(fact.text);
    const important = IMPORTANT.test(text);
    const reasons: string[] = [];
    if (TEMPORAL.test(text) && age > 90 * day) reasons.push('sonaba a algo temporal y ya han pasado más de tres meses');
    if (PAST.test(text) && age > 180 * day) reasons.push('habla en pasado y tiene más de medio año');
    if (age > 365 * day && !important) reasons.push('tiene más de un año sin confirmarse');
    if (fact.history?.length && age > 180 * day) reasons.push('ya cambió una vez y lleva medio año sin revisarse');
    return reasons.length ? [{ fact, reason: reasons[0]!, important }] : [];
  });
}

// ---------------------------------------------------------------- patterns, at most one a day (54)

/** The single global ledger: whichever detector fires first that day is the day's one pattern. */
export interface PatternLedger {
  day: string;
  key?: string;
}

export function claimPattern(ledger: PatternLedger | undefined, day: string, key: string): { allowed: boolean; ledger: PatternLedger } {
  if (ledger?.day === day && ledger.key) return { allowed: ledger.key === key, ledger };
  return { allowed: true, ledger: { day, key } };
}

/** A repeated thing worth pointing out once: same words, at least `times`, inside `withinDays`. */
export function repeatedPattern(items: Array<{ text: string; at: string }>, now: Date, times = 3, withinDays = 14): { key: string; text: string; count: number } | null {
  const since = now.getTime() - withinDays * 86_400_000;
  const groups = new Map<string, { text: string; count: number }>();
  for (const item of items) {
    if (Date.parse(item.at) < since) continue;
    const key = topicWords(item.text).slice(0, 3).join(' ');
    if (!key) continue;
    const group = groups.get(key) ?? { text: item.text, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  const [best] = [...groups.entries()].filter(([, group]) => group.count >= times).sort((a, b) => b[1].count - a[1].count);
  return best ? { key: `patron-${hashText(best[0])}`, text: best[1].text, count: best[1].count } : null;
}

// ---------------------------------------------------------------- recurring tasks for another AI (102)

export type RecurringAgent = AgentName | 'helen';

/** Permissions fixed when the task is created: a run never widens them, and never asks mid-flight. */
export interface RunPermissions {
  /** May read his files/repos on that computer. */
  leer: boolean;
  /** May write in the project (its own branch). Never merges or publishes. */
  escribir: boolean;
  /** May use the network. */
  red: boolean;
  /** May spend money, publish or call: never without a fresh confirmation, whatever this says. */
  gastarPublicarLlamar: false;
}

export const DEFAULT_PERMISSIONS: RunPermissions = { leer: true, escribir: false, red: false, gastarPublicarLlamar: false };

export const permissionsWords = (p: RunPermissions): string =>
  [p.leer && 'leer', p.escribir && 'escribir en su rama', p.red && 'usar la red', 'nunca gastar, publicar ni llamar sin tu sí de ese momento'].filter(Boolean).join(', ');

/** The object of point 102: what, when, which computer, which agent, with what permissions. */
export interface RecurringTask {
  id: string;
  name: string;
  what: string;
  agent: RecurringAgent;
  /** Fixed computer; empty: whichever is on and can. For Helen, none. */
  deviceId?: string;
  deviceName?: string;
  project?: string;
  /** Local time "HH:MM". */
  at: string;
  /** 1 Monday … 7 Sunday. Empty: every day. */
  days: number[];
  monthDay?: number;
  permissions: RunPermissions;
  /** Quota budget per run, in % of the agent's window. A run that would pass it waits. */
  quotaPerRun: number;
  /** Weekly ceiling across runs, in %; the spread across days. */
  quotaPerWeek: number;
  on: boolean;
  createdAt: string;
  lastSlot?: string;
  last?: string;
}

export type RunStatus = 'esperando_ordenador' | 'esperando_cuota' | 'en_cola' | 'en_marcha' | 'para_helen' | 'hecha' | 'fallo' | 'pregunta' | 'cancelada';

export interface RecurringRun {
  id: string;
  taskId: string;
  /** The scheduled slot (ISO). One run per slot: it neither gets lost nor repeats. */
  slot: string;
  status: RunStatus;
  at: string;
  updatedAt: string;
  jobId?: string;
  result?: string;
  question?: string;
  quotaUsed?: number;
}

/** What Helen (the external orchestrator) picks up from the queue: Drive/Gmail per the agreed design. */
export interface HelenQueueItem {
  id: string;
  taskId?: string;
  runId?: string;
  what: string;
  permissions: RunPermissions;
  at: string;
  status: 'pendiente' | 'hecha' | 'pregunta';
  result?: string;
  question?: string;
}

/** A voice call to Eneko himself (14): confirmed first, blocked plainly when number/provider are missing. */
export interface OwnerCall {
  id: string;
  reason: string;
  at: string;
  status: 'bloqueada' | 'confirmada' | 'hecha' | 'cancelada';
  blocked?: string;
}

const OPEN_RUN: RunStatus[] = ['esperando_ordenador', 'esperando_cuota', 'en_cola', 'en_marcha', 'para_helen'];
export const runOpen = (run: RecurringRun): boolean => OPEN_RUN.includes(run.status);

/** Quota already spent by this task in the week of `day` (Monday-based, local days as strings). */
export function quotaUsedInWeek(runs: RecurringRun[], taskId: string, monday: string, sunday: string): number {
  return runs
    .filter((run) => run.taskId === taskId && run.slot.slice(0, 10) >= monday && run.slot.slice(0, 10) <= sunday && run.status !== 'cancelada')
    .reduce((sum, run) => sum + (run.quotaUsed ?? 0), 0);
}

/** Whether one more run fits the per-run and weekly budgets; the reason when it must wait. */
export function quotaFits(task: RecurringTask, usedThisWeek: number, freePercent: number | null): { fits: boolean; why?: string } {
  if (usedThisWeek + task.quotaPerRun > task.quotaPerWeek)
    return { fits: false, why: `esta semana ya lleva un ${usedThisWeek} % de su presupuesto (tope ${task.quotaPerWeek} %): espera a la semana que viene` };
  if (freePercent !== null && freePercent < task.quotaPerRun)
    return { fits: false, why: `solo queda un ${freePercent} % de cuota y esta tarea tiene presupuestado un ${task.quotaPerRun} % por vez: espera a que vuelva` };
  return { fits: true };
}

// ---------------------------------------------------------------- activity panel (12)

export interface ActivityItem {
  id: string;
  kind: 'ia' | 'gestion' | 'vigilancia' | 'periodica' | 'helen' | 'rutina';
  title: string;
  detail: string;
  status: string;
  /** What stopping it does, in his words; absent when it cannot be stopped from here. */
  stop?: string;
}

export interface IniciativaView {
  activity: ActivityItem[];
  watches: SourceWatch[];
  neverAsk: NeverAsk[];
  proposals: FactProposal[];
  recurring: RecurringTask[];
  runs: RecurringRun[];
  helenQueue: HelenQueueItem[];
  calls: OwnerCall[];
  /** Whether a call to Eneko could go out at all, and what is missing when not. */
  callReady: { ready: boolean; missing?: string };
  patternToday?: string;
  /** Motor proactivo: tareas en curso, auditoría en una línea y herramientas reutilizables. */
  proactivas?: import('./proactivo.ts').ProactiveTask[];
  auditoria?: import('./proactivo.ts').ProactiveAudit[];
  herramientas?: import('./proactivo.ts').ReusableTool[];
}
