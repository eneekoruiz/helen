/**
 * The rest of phase 1, the rules: permission levels per function (15), what
 * she did today and what it cost with a monthly cap (53), the gentle stop
 * everything (71), the conversation manager states «desconectado» and «no
 * claro» without guessing (95), applying what is pending with Helen (2) and a
 * test for every mended failure (26). Pure: no network, no clock of its own.
 */

// ---------------------------------------------------------------- 15: levels per function

export type Level = 'sola' | 'consultando' | 'nunca';

export interface FunctionRule {
  id: string;
  name: string;
  does: string;
  /** The level she starts with, before he changes it. */
  starts: Level;
  /** Spending, paying, booking and calling always ask, whatever the level says. */
  alwaysAsks?: true;
}

/**
 * What he can set per function: she does it alone, she asks first, or never.
 * Safety is in no function (closing everything, passwords, undo), so it can
 * never be set to «nunca». Money and calls ask even at «sola».
 */
export const FUNCTIONS: FunctionRule[] = [
  { id: 'correo', name: 'Correo', does: 'Clasificar, preparar borradores y limpiar la bandeja', starts: 'consultando' },
  { id: 'compra', name: 'Compra', does: 'La lista y llenar el carro; pagar, nunca sola', starts: 'consultando', alwaysAsks: true },
  { id: 'reservas', name: 'Reservas', does: 'Preparar reservas y compras; confirmar y pagar es tuyo', starts: 'consultando', alwaysAsks: true },
  { id: 'llamadas', name: 'Llamadas y mensajes a contactos', does: 'Llamar o escribir a alguien por ti', starts: 'consultando', alwaysAsks: true },
  { id: 'casa', name: 'Casa conectada', does: 'Luces y aparatos de tu Home Assistant', starts: 'consultando' },
  { id: 'musica', name: 'Música y altavoz', does: 'Poner, pausar y pasar música entre habitaciones', starts: 'sola' },
  { id: 'avisos', name: 'Avisos por iniciativa propia', does: 'Escribirte cuando toca sin que lo pidas', starts: 'sola' },
  { id: 'rutinas', name: 'Rutinas', does: 'Lo que hace sola a su hora o con tu frase', starts: 'sola' },
  { id: 'repos', name: 'Repositorios e IA', does: 'Encargar trabajo a Claude, Codex o Antigravity', starts: 'consultando' },
  { id: 'memoria', name: 'Memoria', does: 'Guardar y olvidar datos sobre ti', starts: 'sola' },
  { id: 'equipo', name: 'Equipo de especialistas', does: 'Propuestas de la nutricionista, el coach y la profesora', starts: 'sola' },
  { id: 'helen', name: 'Delegar en Helen', does: 'Dejar encargos en la cola de Helen, tu jefa', starts: 'consultando' },
];

export type Levels = Partial<Record<string, Level>>;

export const levelOf = (levels: Levels, id: string): Level =>
  levels[id] ?? FUNCTIONS.find((one) => one.id === id)?.starts ?? 'consultando';

/**
 * What happens with a function right now: `hacer` alone, `preguntar` first or
 * `nunca`. Spending, paying, booking and calling ask even at «sola», and a
 * gentle stop (71) pauses everything that is not safety.
 */
export function decide(levels: Levels, id: string, options: { spends?: boolean; paused?: boolean } = {}): 'hacer' | 'preguntar' | 'nunca' {
  const rule = FUNCTIONS.find((one) => one.id === id);
  const level = levelOf(levels, id);
  if (level === 'nunca') return 'nunca';
  if (options.paused) return 'preguntar';
  if (options.spends || rule?.alwaysAsks) return 'preguntar';
  return level === 'sola' ? 'hacer' : 'preguntar';
}

// ---------------------------------------------------------------- 53: today, cost and monthly cap

export interface DaySpend {
  day: string;
  tokens: number;
}

export interface SpendView {
  todayTokens: number;
  monthTokens: number;
  /** His cap for the month in tokens; 0 is no cap. */
  capTokens: number;
  /** Euros, only when he set a price per million tokens; otherwise null, never invented. */
  todayEuros: number | null;
  monthEuros: number | null;
  overCap: boolean;
  nearCap: boolean;
}

export function spendView(days: DaySpend[], today: string, capTokens: number, eurosPerMillion?: number): SpendView {
  const month = today.slice(0, 7);
  const todayTokens = days.filter(({ day }) => day === today).reduce((sum, one) => sum + one.tokens, 0);
  const monthTokens = days.filter(({ day }) => day.startsWith(month)).reduce((sum, one) => sum + one.tokens, 0);
  const euros = (tokens: number): number | null =>
    eurosPerMillion && eurosPerMillion > 0 ? Math.round((tokens / 1_000_000) * eurosPerMillion * 100) / 100 : null;
  return {
    todayTokens,
    monthTokens,
    capTokens: Math.max(0, Math.floor(capTokens) || 0),
    todayEuros: euros(todayTokens),
    monthEuros: euros(monthTokens),
    overCap: capTokens > 0 && monthTokens >= capTokens,
    nearCap: capTokens > 0 && monthTokens >= capTokens * 0.8 && monthTokens < capTokens,
  };
}

// ---------------------------------------------------------------- 71: gentle stop

export interface Pause {
  at: string;
  why?: string;
  /** What was paused, so resuming says what comes back. */
  paused: string[];
}

/** What the gentle stop pauses: initiative, routines and notices. Safety and timers keep working. */
export const PAUSES = ['avisos por iniciativa propia', 'rutinas', 'encargos en segundo plano', 'música y altavoz'];

// ---------------------------------------------------------------- 95: conversation states, never guessing

export type SessionState = 'working' | 'waiting' | 'stopped';
export type SessionWhy =
  | 'permission'
  | 'question'
  | 'done'
  | 'half'
  | 'quota'
  | 'failed'
  | 'stopped'
  | 'disconnected'
  | 'unclear';

export interface SessionSignals {
  /** The computer has not reported for a while. */
  deviceOnline: boolean;
  /** Milliseconds since the conversation last changed. */
  silentMs: number;
  working?: boolean;
  permission?: boolean;
  question?: boolean;
  done?: boolean;
  quota?: boolean;
  failed?: boolean;
  stoppedByHim?: boolean;
  half?: boolean;
}

const STALE = 10 * 60_000;

/**
 * How a conversation is, from explicit signals only. Two signals that cannot
 * both be true, or none at all while it is not working, is «no claro»: she
 * says so and asks, she never guesses a permission or a question. A computer
 * that stopped reporting mid-work is «desconectado», not «a medias».
 */
export function classifySession(signals: SessionSignals): { state: SessionState; why?: SessionWhy } {
  const claims: SessionWhy[] = [
    ...(signals.permission ? (['permission'] as const) : []),
    ...(signals.question ? (['question'] as const) : []),
    ...(signals.done ? (['done'] as const) : []),
    ...(signals.quota ? (['quota'] as const) : []),
    ...(signals.failed ? (['failed'] as const) : []),
    ...(signals.stoppedByHim ? (['stopped'] as const) : []),
    ...(signals.half ? (['half'] as const) : []),
  ];
  if (!signals.deviceOnline && signals.silentMs > STALE && !signals.done && !signals.stoppedByHim)
    return { state: 'stopped', why: 'disconnected' };
  if (claims.length > 1) return { state: 'waiting', why: 'unclear' };
  if (signals.working && claims.length) return { state: 'waiting', why: 'unclear' };
  if (signals.working) return { state: 'working' };
  const [why] = claims;
  // No claim at all is an older program that does not say why: «te toca a ti», as before. Unclear is for claims that fight.
  if (!why) return { state: 'waiting' };
  return { state: why === 'half' || why === 'failed' || why === 'stopped' ? 'stopped' : 'waiting', why };
}

// ---------------------------------------------------------------- 2: pending, applied with Helen

export interface PendingItem {
  id: string;
  kind: 'fallo' | 'sugerencia';
  code: string;
  text: string;
  status: string;
  at: string;
}

export interface HelenHandoff {
  id: string;
  items: string[];
  /** The order for Helen, with the rules inside: branch, tests, no merge, no push without Eneko. */
  order: string;
  status: 'pendiente' | 'en_marcha' | 'hecho' | 'pregunta';
  result?: string;
  question?: string;
  at: string;
}

/** The handoff order: she prepares, Eneko approves; nothing is applied by herself. */
export function handoffOrder(items: PendingItem[]): string {
  const lines = items.map((item) => `- ${item.code} (${item.kind}): ${item.text.slice(0, 240)}`);
  return [
    'Aplica estos pendientes de Helen, uno a uno:',
    ...lines,
    'Reglas: rama apilada, una prueba automática por fallo corregido (punto 26), suite web/ en verde, sin fusionar y sin subir nada sin el sí de Eneko. Lo que necesite su decisión queda como pregunta, no se adivina. Nada de código AGPL/GPL copiado.',
  ].join('\n');
}

// ---------------------------------------------------------------- 26: a test for every mended failure

export interface FailureLike {
  n: number;
  what: string;
  said?: string;
  wanted?: string;
  tool?: string;
  test?: { said: string; want: Array<{ tool: string; hacer?: string; main: string[] }> };
}

const quoted = (text: string): string => JSON.stringify(text.replace(/\s+/g, ' ').trim().slice(0, 200));

/**
 * The regression test for a mended failure, ready for `web/tests/`: the model has to have the tool at hand with that
 * sentence. The repository is public, so his words never go in it: `said` is an invented sentence that means the same,
 * and until somebody writes one the test does not pass.
 */
export function failureTest(failure: FailureLike, said = ''): string {
  const code = `F-${failure.n}`;
  const want = failure.test?.want ?? (failure.tool ? [{ tool: failure.tool, main: [] }] : []);
  return [
    `// Regresión de ${code}. Con una frase y datos inventados: el repositorio es público.`,
    `import assert from 'node:assert/strict';`,
    `import { test } from 'node:test';`,
    `import { createContext } from '../src/server/context.ts';`,
    `import { RemoteStore } from '../src/server/recordatorios.ts';`,
    `import { toolDeclarations } from '../src/server/tools/index.ts';`,
    `import { NOW, token, World } from './fakes.ts';`,
    ``,
    `test('${code} no vuelve', async () => {`,
    `  new World();`,
    `  const said = ${quoted(said)};`,
    `  assert.ok(said, 'escribe una frase inventada que signifique lo mismo');`,
    `  const store = new RemoteStore(token());`,
    `  await store.load();`,
    `  const tools = toolDeclarations(createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said })).map(({ name }) => name);`,
    ...(want.length ? [...new Set(want.map(({ tool }) => tool))].map((tool) => `  assert.ok(tools.includes(${quoted(tool)}), ${quoted(`con esa frase tiene que tener a mano ${tool}`)});`) : [`  assert.ok(tools.length > 0);`]),
    `});`,
    ``,
  ].join('\n');
}

// ---------------------------------------------------------------- the view

export interface PermisosView {
  functions: Array<FunctionRule & { level: Level }>;
  spend: SpendView;
  today: string[];
  paused: Pause | null;
  pending: PendingItem[];
  handoffs: HelenHandoff[];
  coach: { repo: string; archived: boolean; note: string };
}

export const COACH_NOTE =
  'eneekoruiz/coach existe, está archivado y su último cambio lo transformó en el panel de Helen purgando lo legado de Coach y Supabase: lo útil ya vive en Helen (dieta, comidas, entreno, hábitos). No se borra nada; si queda algo que rescatar, lo decides tú.';
