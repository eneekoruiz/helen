/**
 * The rest of phase 1 on the server: permission levels per function (15),
 * what she did today and what it cost with his monthly cap (53), the gentle
 * stop everything and resume (71), what is pending of her failures and his
 * ideas (2), a generated test for every mended failure (26) and the Coach
 * inventory (100). One hidden document `permisos`.
 */
import { code as failureCode } from '../lib/failures.ts';
import {
  COACH_NOTE,
  decide,
  failureTest,
  FUNCTIONS,
  levelOf,
  PAUSES,
  spendView,
  type DaySpend,
  type Level,
  type Levels,
  type Pause,
  type PendingItem,
  type PermisosView,
} from '../lib/permisos.ts';
import { code as suggestionCode } from '../lib/suggestions.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { NO_CHAT } from './docs.ts';
import { openOnes, readFailures } from './failures.ts';
import { readHistory } from './history.ts';
import type { LiveDoc } from './live.ts';
import { readSuggestions } from './suggestions.ts';
import { dayOf } from './time.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';

export interface PermisosDoc {
  levels?: Levels;
  /** Monthly cap in tokens; 0 or missing is no cap. */
  capTokens?: number;
  /** His price per million tokens, only if he set one: euros are never invented. */
  eurosPerMillion?: number;
  days?: DaySpend[];
  paused?: Pause | null;
  capTold?: string;
}
export const NO_PERMISOS: PermisosDoc = {};
export const readPermisos = (docs: Docs): PermisosDoc => docs.read('permisos', NO_PERMISOS);
const edit = (ctx: Pick<ToolContext, 'docs'>, change: (doc: PermisosDoc) => PermisosDoc) => ctx.docs.update('permisos', NO_PERMISOS, change);

// ---------------------------------------------------------------- 15: levels

export async function setLevel(ctx: ToolContext, id: string, level: Level): Promise<Level> {
  if (!FUNCTIONS.some((one) => one.id === id)) throw new ToolError(`Esa función no existe. Hay: ${FUNCTIONS.map(({ name }) => name).join(', ')}.`);
  await edit(ctx, (doc) => ({ ...doc, levels: { ...doc.levels, [id]: level } }));
  return level;
}

/** Which permission function a tool belongs to, for the supervisor too. */
export const TOOL_FUNCTION: Record<string, string> = {
  compra: 'compra',
  especialista_compra: 'compra',
  contacto_voz: 'llamadas',
  casa_conectada: 'casa',
  altavoz: 'musica',
  rutinas: 'rutinas',
  encargar_ia: 'repos',
  tarea_periodica: 'repos',
  memoria: 'memoria',
  bandeja: 'correo',
  gmail: 'correo',
  redactar_correo: 'correo',
  equipo: 'equipo',
  suscripciones: 'compra',
  triaje_dia: 'correo',
  comparador: 'compra',
  vigilancia_precios: 'compra',
  importar_memoria: 'memoria',
  ahorro: 'compra',
  factura_internet: 'compra',
  seguro_coche: 'compra',
  clonar_web: 'repos',
  pasar_a_muse: 'helen',
  habitacion_3d: 'casa',
  podcast_tema: 'musica',
  novedades_locales: 'avisos',
};

/**
 * The gate his levels put on a tool he configured himself. Defaults keep
 * today's behaviour; an explicit «nunca» blocks, an explicit «consultando»
 * asks first, and spending, paying, booking and calling ask at any level
 * through their own confirmations. Safety tools are in no function.
 */
export function levelGate(ctx: ToolContext, tool: string, approved: boolean): { block: string } | { ask: string } | null {
  const id = TOOL_FUNCTION[tool];
  if (!id || approved) return null;
  const doc = readPermisos(ctx.docs);
  const explicit = doc.levels?.[id];
  if (!explicit && !doc.paused) return null;
  const decision = decide(doc.levels ?? {}, id, { paused: Boolean(doc.paused) });
  const rule = FUNCTIONS.find((one) => one.id === id)!;
  if (decision === 'nunca') return { block: `${rule.name} está en «nunca» en tus permisos. Puedes cambiarlo en Control, en Altavoz y permisos, o decirme «pon ${rule.name.toLowerCase()} consultando».` };
  if (decision === 'preguntar' && (explicit === 'consultando' || doc.paused))
    return { ask: doc.paused && explicit !== 'consultando' ? `Estoy en pausa amable (parar todo). ¿Hago esto de ${rule.name.toLowerCase()} aun así?` : `${rule.name} está en «consultando»: te pregunto antes de hacerlo.` };
  return null;
}

export const levelWords = (ctx: ToolContext, id: string): Level => levelOf(readPermisos(ctx.docs).levels ?? {}, id);

// ---------------------------------------------------------------- 53: spend and cap

/** What she spends out of the conversation, which keeps its own count: calls, watches, files, debates, the supervisor. */
export async function recordSpend(ctx: Pick<ToolContext, 'docs' | 'now' | 'timeZone'>, tokens: number): Promise<void> {
  if (!tokens || tokens <= 0) return;
  const day = dayOf(ctx.now, ctx.timeZone);
  try {
    await ctx.docs.update(
      'permisos',
      NO_PERMISOS,
      (doc) => {
        const before = (doc.days ?? []).find((one) => one.day === day)?.tokens ?? 0;
        return { ...doc, days: [...(doc.days ?? []).filter((one) => one.day !== day && one.day >= `${day.slice(0, 8)}01`), { day, tokens: before + tokens }] };
      },
      true,
    );
  } catch {
    // The ledger never breaks a turn.
  }
}

export async function setCap(ctx: ToolContext, capTokens: number, eurosPerMillion?: number): Promise<void> {
  if (!Number.isFinite(capTokens) || capTokens < 0) throw new ToolError('El tope mensual es un número de tokens, o 0 para sin tope.');
  await edit(ctx, (doc) => ({
    ...doc,
    capTokens: Math.floor(capTokens),
    ...(eurosPerMillion === undefined ? {} : { eurosPerMillion: eurosPerMillion > 0 ? eurosPerMillion : undefined }),
    capTold: undefined,
  }));
}

export function spendOf(ctx: ToolContext) {
  const doc = readPermisos(ctx.docs);
  const today = dayOf(ctx.now, ctx.timeZone);
  const chat = ctx.docs.read('chat', NO_CHAT).usage;
  // Today's figure of the conversation is newer than the one in its history.
  const talked = [...(chat.history ?? []).filter(({ day }) => day !== chat.day), { day: chat.day, tokens: chat.tokens }];
  return spendView([...talked, ...(doc.days ?? [])], today, doc.capTokens ?? 0, doc.eurosPerMillion);
}

/** Over his monthly cap she drops to the cheap model and says so once. */
export const overMonthlyCap = (ctx: ToolContext): boolean => spendOf(ctx).overCap;

export async function tickCap(ctx: Context): Promise<void> {
  const spend = spendOf(ctx);
  if (!spend.overCap && !spend.nearCap) return;
  const month = dayOf(ctx.now, ctx.timeZone).slice(0, 7);
  const mark = `${month}-${spend.overCap ? 'tope' : 'cerca'}`;
  if (readPermisos(ctx.docs).capTold === mark) return;
  await edit(ctx, (doc) => ({ ...doc, capTold: mark }));
  await ctx.notify({
    id: `tope-mensual-${mark}`,
    title: spend.overCap ? 'Tope mensual alcanzado' : 'Cerca del tope mensual',
    text: spend.overCap
      ? `Este mes llevo ${spend.monthTokens.toLocaleString('es-ES')} tokens, tu tope. Paso al modelo barato hasta el mes que viene; puedes subir el tope en Control, en Altavoz y permisos.`
      : `Este mes llevo ${spend.monthTokens.toLocaleString('es-ES')} de ${spend.capTokens.toLocaleString('es-ES')} tokens de tu tope.`,
  });
}

/** «Qué has hecho hoy y cuánto ha costado» (53), from the history and the ledger. */
export function todayReport(ctx: ToolContext): { done: string[]; spend: ReturnType<typeof spendOf>; text: string } {
  const today = dayOf(ctx.now, ctx.timeZone);
  const done = readHistory(ctx)
    .filter(({ at }) => dayOf(at, ctx.timeZone) === today)
    .map(({ what, by, undone }) => `${what}${by === 'sola' ? ' (sola)' : ''}${undone ? ' (deshecho)' : ''}`);
  const spend = spendOf(ctx);
  const cost = spend.todayEuros !== null ? `, unos ${String(spend.todayEuros).replace('.', ',')} € según tu precio` : ' (sin precio puesto no invento los euros)';
  const { live } = ctx.docs.read<LiveDoc>('chat', NO_CHAT);
  const minutes = live?.day === today ? Math.round((live.seconds ?? 0) / 60) : 0;
  const voice = minutes ? `, y ${minutes} min de voz en directo, que van aparte` : '';
  const cap = spend.capTokens ? ` Del mes: ${spend.monthTokens.toLocaleString('es-ES')} de ${spend.capTokens.toLocaleString('es-ES')} tokens de tu tope${spend.overCap ? ', alcanzado: voy con el modelo barato' : ''}.` : ` Del mes: ${spend.monthTokens.toLocaleString('es-ES')} tokens, sin tope puesto.`;
  const text = `${done.length ? `Hoy he hecho: ${done.slice(0, 8).join('; ')}.` : 'Hoy todavía no he cambiado nada tuyo.'} Me ha costado ${spend.todayTokens.toLocaleString('es-ES')} tokens${cost}${voice}.${cap}`;
  return { done, spend, text };
}

// ---------------------------------------------------------------- 71: gentle stop

export const isPaused = (ctx: Pick<ToolContext, 'docs'>): Pause | null => readPermisos(ctx.docs).paused ?? null;

/** «Parar todo»: a kind, reversible pause. Not the security close: no password to come back. */
export async function pauseAll(ctx: ToolContext, why?: string): Promise<Pause> {
  const pause: Pause = { at: ctx.now.toISOString(), ...(why ? { why: why.slice(0, 160) } : {}), paused: PAUSES };
  await edit(ctx, (doc) => ({ ...doc, paused: pause }));
  return pause;
}

export async function resumeAll(ctx: ToolContext): Promise<boolean> {
  const was = isPaused(ctx);
  if (was) await edit(ctx, (doc) => ({ ...doc, paused: null }));
  return Boolean(was);
}

// ---------------------------------------------------------------- 2: what is pending

export function pendingItems(ctx: ToolContext): PendingItem[] {
  const failures = openOnes(readFailures(ctx.docs).list).map((one) => ({
    id: one.id,
    kind: 'fallo' as const,
    code: failureCode(one),
    text: one.what,
    status: one.status,
    at: one.last,
  }));
  const suggestions = readSuggestions(ctx.docs)
    .list.filter(({ status }) => status === 'pendiente')
    .map((one) => ({ id: one.id, kind: 'sugerencia' as const, code: suggestionCode(one), text: one.text, status: one.status, at: one.last }));
  return [...failures, ...suggestions].sort((a, b) => b.at.localeCompare(a.at));
}

// ---------------------------------------------------------------- 26: generated test

/** The test for one failure, ready to review; she never writes it into the repo herself. */
export function testForFailure(ctx: ToolContext, codeOrId: string): { code: string; test: string } {
  const failure = readFailures(ctx.docs).list.find((one) => one.id === codeOrId || failureCode(one) === codeOrId.toUpperCase());
  if (!failure) throw new ToolError(`No encuentro el fallo «${codeOrId}». Están en Control, en Fallos.`);
  return { code: failureCode(failure), test: failureTest(failure) };
}

// ---------------------------------------------------------------- the view

export function permisosView(ctx: ToolContext): PermisosView {
  const doc = readPermisos(ctx.docs);
  const report = todayReport(ctx);
  return {
    functions: FUNCTIONS.map((one) => ({ ...one, level: levelOf(doc.levels ?? {}, one.id) })),
    spend: report.spend,
    today: report.done,
    paused: doc.paused ?? null,
    pending: pendingItems(ctx),
    coach: { repo: 'eneekoruiz/coach', archived: true, note: COACH_NOTE },
  };
}
