/**
 * The record of her own mistakes: what gets written down, what is taken out before, and how it is read. Nothing here
 * asks the model; what does is in `verify.ts`. See docs/FALLOS.md.
 */
import { createHash } from 'node:crypto';
import type { AgentName } from '../lib/contract.ts';
import { code, report, type Failure, type FailureKind, type FailureStatus, type Step } from '../lib/failures.ts';
import { newId } from './crypto.ts';
import { NO_CHAT, NO_PC, type Trace } from './docs.ts';
import { redact } from './env.ts';
import { GoogleError } from './google/auth.ts';
import { ApiError } from './http.ts';
import { secretInside } from './secrets.ts';
import { likeness } from './tasks.ts';
import { nameOf, ownerOf } from './team.ts';
import { addDays, DAY, dayOf, wall } from './time.ts';
import { ToolError, type Docs, type NewPcJob, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

export interface FailuresDoc {
  list: Failure[];
  /** The number of the next one. */
  next: number;
  /** Where on his computer Claude mends them. */
  project?: string;
  /** The version last seen, and whether its sentences are still to be tried. */
  version?: string;
  pending?: true;
  night?: string;
  /** The last day she looked for what breaks without anyone noticing, and whether Google was connected then. */
  review?: string;
  /** The last day the night shift prepared diagnoses, and whether he lets it hand one to his AIs. */
  nightShift?: string;
  nights?: true;
  google?: true;
  /** Reasons asked of the model today. */
  ai?: { day: string; n: number };
}
export const NO_FAILURES: FailuresDoc = { list: [], next: 1 };

const MOST = 100;
const OLD = 60 * DAY;
/** Milliseconds after which an answer counts as a mistake. Tests make it shorter. */
export const patience = { slow: 30_000 };

// ---------------------------------------------------------------- what is never written

const SECRET = /contrasen|password|passwd|\bpin\b|\bclaves?\b/;
/** Cards and bank accounts. */
const NUMBER = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){3,7}\b|\b(?:\d[ -]?){13,19}\b/g;

/** No secret of the server, no password of his and no card number. */
export function clean(text: string, max = 400): string {
  if (SECRET.test(fold(text)) || secretInside(text)) return '(quitado: hablaba de una contraseña)';
  return redact(text).replace(NUMBER, '[número]').slice(0, max);
}
const leaves = (value: unknown): string[] => (value && typeof value === 'object' ? Object.values(value).flatMap(leaves) : value === undefined || value === null || value === '' ? [] : [String(value)]);

export function stepOf(tool: string, args: unknown, result?: unknown): Step {
  const { hacer, ...rest } = (args ?? {}) as Record<string, unknown>;
  const error = result && typeof result === 'object' && 'error' in result ? clean(String(result.error), 200) : undefined;
  const values = tool === 'contrasena' ? '' : clean(leaves(rest).join(' · '), 160);
  return { tool, ...(hacer ? { hacer: String(hacer) } : {}), args: values, ok: !error, ...(error ? { error } : {}) };
}

// ---------------------------------------------------------------- writing one down

export interface Seen {
  kind: FailureKind;
  what: string;
  /** What makes it the same as another: numbers and case do not count. */
  key: string;
  tool?: string;
  said?: string;
  did?: Step[];
  wanted?: string;
  error?: { message: string; where?: string };
  why?: string;
  model?: string;
  ms?: number;
  channel?: string;
  device?: string;
  test?: Failure['test'];
  awaits?: true;
  /** When it is about an answer that is not the last one. */
  convo?: Failure['convo'];
}

type Around = Pick<ToolContext, 'docs' | 'now' | 'timeZone'> & Partial<Pick<ToolContext, 'channel' | 'said' | 'notify'>>;

export const readFailures = (docs: Docs): FailuresDoc => docs.read('failures', NO_FAILURES);

/** The last six messages, with the one of this turn if it is not kept yet. */
export function convoOf({ docs, said }: Pick<Around, 'docs' | 'said'>): Failure['convo'] {
  const turns = docs.read('chat', NO_CHAT).turns.slice(-6).map(({ role, text }) => ({ role, text }));
  if (said && turns.at(-1)?.text !== said && turns.at(-2)?.text !== said) turns.push({ role: 'user', text: said });
  return turns.slice(-6).filter(({ text }) => text).map(({ role, text }) => ({ role, text: clean(text) }));
}

/** Room for one more: the long closed ones go, then the oldest mended ones, then the oldest. */
function prune(list: Failure[], now: Date): Failure[] {
  const kept = list.filter(({ status, since }) => status !== 'arreglado' || now.getTime() - Date.parse(since) < OLD);
  while (kept.length > MOST) {
    const i = kept.findIndex(({ status }) => status === 'arreglado');
    kept.splice(Math.max(i, 0), 1);
  }
  return kept;
}

/** Writes it down, or counts it again. It never gets in the way of what she was doing. */
export async function note(ctx: Around, seen: Seen): Promise<Failure | undefined> {
  const at = ctx.now.toISOString();
  // Hashed: what makes two the same may be his words.
  const key = `${seen.kind}:${createHash('sha256').update(fold(seen.key).replace(/\d+/g, '#').slice(0, 160)).digest('hex').slice(0, 16)}`;
  const secret = [seen.said, seen.test?.said].some((text) => text && clean(text) !== redact(text).slice(0, 400));
  let found: Failure | undefined;
  let back = false;
  try {
    const convo = seen.convo ?? convoOf(ctx);
    await ctx.docs.update('failures', NO_FAILURES, (doc) => {
      // The same conversation told three ways — corrected, said outright, or the discreet
      // manual entry in Control — is one mistake, not three.
      const conversational = new Set(['dicho', 'corregido', 'deshecho']);
      const hash = key.split(':')[1];
      const old = doc.list.find(
        (one) => one.key === key || (conversational.has(seen.kind) && conversational.has(one.kind) && one.key.split(':')[1] === hash),
      );
      back = old?.status === 'arreglado';
      const { test, awaits, said, did = [], wanted, error, convo: _, ...rest } = seen;
      const fresh: Partial<Failure> = {
        ...rest,
        key,
        convo,
        did,
        ...(said ? { said: clean(said, 300) } : {}),
        ...(wanted ? { wanted: clean(wanted, 300) } : {}),
        ...(error ? { error: { message: clean(error.message, 500), ...(error.where ? { where: clean(error.where, 300) } : {}) } } : {}),
        ...(test && !secret ? { test } : {}),
        ...(awaits && !secret ? { awaits } : {}),
        ...(ctx.channel ? { channel: seen.channel ?? ctx.channel } : {}),
        ...(process.env.NEXT_PUBLIC_VERSION ? { version: process.env.NEXT_PUBLIC_VERSION } : {}),
      };
      if (old) {
        const status: FailureStatus = back ? 'vuelto' : old.status === 'por_comprobar' ? 'abierto' : old.status;
        const { used: _, ...was } = old;
        found = { ...was, ...fresh, key: old.key, kind: old.kind, what: old.what, last: at, count: old.count + 1, status, since: status === old.status ? old.since : at };
        return { ...doc, list: doc.list.map((one) => (one === old ? found! : one)) };
      }
      found = { ...(fresh as Failure), id: newId(), n: doc.next, at, last: at, count: 1, status: 'abierto', since: at };
      return { ...doc, next: doc.next + 1, list: prune([...doc.list, found], ctx.now) };
    });
    if (back && found) await cameBack(ctx, found);
  } catch (error) {
    console.error('[helen] failures:', redact(error instanceof Error ? error.message : 'unknown'));
  }
  return found;
}

export const cameBack = async (ctx: Around, failure: Failure): Promise<void> =>
  void (await ctx.notify?.({ id: `fallo-vuelto-${failure.id}-${failure.since}`, title: `Ha vuelto un fallo (${code(failure)})`, text: `${failure.what} Lo daba por arreglado y ha vuelto a pasar.` }));

/** When the cause is known there is no need to ask anybody. */
export function knownCause(error: unknown, message = error instanceof Error ? error.message : String(error)): string | undefined {
  if (error instanceof ApiError && error.code === 'quota') return 'Se me ha acabado la cuota del modelo.';
  if (error instanceof ApiError && error.code === 'no_model') return 'La clave del modelo falta o no vale.';
  if (error instanceof ApiError && error.code === 'busy') return 'El modelo no contestaba.';
  if (error instanceof GoogleError || /Google/.test(message)) return /401|permiso|caducado|conectad/i.test(`${error instanceof GoogleError ? error.google : ''} ${message}`) ? 'Google no me ha dado permiso: hay que volver a conectarlo.' : 'Google no contestaba.';
  if (/No existe la herramienta/.test(message)) return 'He pedido una herramienta que no existe o que no tocaba.';
  if (/fetch failed|ENOTFOUND|ECONN|timeout|timed out|aborted|Tarda demasiado|network/i.test(message)) return 'No había conexión o tardaba demasiado.';
}

const toolName = (tool: string): string => (ownerOf(tool) ? nameOf(ownerOf(tool)!) : tool.replace(/_/g, ' '));

/** A tool or a heartbeat that blows up. A `ToolError` is an answer, not a mistake; without a session there is nothing to write on. */
export async function crashed(ctx: Around, what: { tool: string; args?: unknown; beat?: true }, error: unknown): Promise<void> {
  if (error instanceof ToolError || (error instanceof ApiError && ['signed_out', 'locked'].includes(error.code))) return;
  const message = error instanceof Error ? error.message : String(error);
  const why = knownCause(error, message);
  await note(ctx, {
    kind: what.beat ? 'latido' : 'herramienta',
    what: what.beat ? `Ha fallado algo que hago sola (${what.tool}).` : `Ha fallado al usar ${toolName(what.tool)}.`,
    key: `${what.tool} ${why ?? message}`,
    tool: what.tool,
    said: ctx.said || undefined,
    did: what.beat ? [] : [stepOf(what.tool, what.args, { error: message })],
    error: { message, where: what.beat ? `latido ${what.tool}` : `herramienta ${what.tool}` },
    why,
  });
}

/** The piece that failed has worked again: that is half of knowing it is mended. */
export async function worked(ctx: Pick<ToolContext, 'docs' | 'now'>, tool: string): Promise<void> {
  const waits = (one: Failure) => one.tool === tool && one.status === 'por_comprobar' && !one.used;
  try {
    if (!readFailures(ctx.docs).list.some(waits)) return;
    await ctx.docs.update('failures', NO_FAILURES, (doc) => ({ ...doc, list: doc.list.map((one) => (waits(one) ? { ...one, used: ctx.now.toISOString() } : one)) }));
  } catch (error) {
    console.error('[helen] failures:', redact(error instanceof Error ? error.message : 'unknown'));
  }
}

// ---------------------------------------------------------------- what she understood

const MEANT: Record<string, string> = {
  apuntar: 'apuntar algo', ver_tareas: 'saber qué tienes', cambiar_tareas: 'cambiar algo apuntado', completar_tareas: 'tachar algo', borrar_tareas: 'borrar algo', crear_evento: 'crear una cita', compra: 'tocar la lista de la compra',
  temporizador: 'poner un temporizador', deshacer: 'deshacer algo', finanzas: 'mirar o apuntar dinero', 'finanzas apuntar': 'apuntar dinero', 'finanzas ver': 'saber de tu dinero', dieta: 'algo de la dieta', comidas: 'apuntar lo que has comido',
  buscar_correo: 'buscar en tu correo', leer_correo: 'leer un correo', redactar_correo: 'escribir un correo', redactar_whatsapp: 'preparar un WhatsApp', whatsapps: 'encargar tu WhatsApp a Helen de Muse', el_tiempo: 'saber el tiempo', memoria: 'que recuerde algo',
};

/** About the last thing he asked that was not this question. Without the model. */
export function understood(docs: Docs, turn?: string): string {
  const trace = docs.read('chat', NO_CHAT).trace ?? [];
  const last = turn ? trace.find((one) => one.turn === turn) : trace.findLast(({ steps }) => !steps.length || steps.some(({ tool }) => tool !== 'fallo'));
  if (!last) return 'Todavía no tengo nada reciente que explicarte.';
  const steps = last.steps.filter(({ tool }) => tool !== 'fallo');
  if (!steps.length) return `Con «${clean(last.said, 120)}» no he usado nada: solo te he contestado.`;
  const meant = [...new Set(steps.map(({ tool, hacer }) => MEANT[`${tool} ${hacer}`] ?? MEANT[tool] ?? `usar ${toolName(tool)}`))];
  const used = steps.map(({ tool, args, ok, error }) => `${toolName(tool)}${args ? `: ${args}` : ''}${ok ? '' : `, y no salió (${error})`}`);
  return `He entendido que querías ${meant.join(' y ')}. He usado ${used.join('. Y ')}.`;
}

// ---------------------------------------------------------------- he says so

/** About what she answered before this: the turn of the button, or the last one that was not about mistakes. */
export async function complain(ctx: Around, { turn, note: wanted }: { turn?: string; note?: string } = {}): Promise<Failure> {
  const { turns, trace = [] } = ctx.docs.read('chat', NO_CHAT);
  const last: Trace | undefined = turn ? trace.find((one) => one.turn === turn) : trace.findLast(({ steps }) => !steps.length || steps.some(({ tool }) => tool !== 'fallo'));
  const i = turns.findIndex((one) => one.id === (turn ?? last?.turn));
  const said = last?.said || (i > 0 ? turns[i - 1]!.text : undefined);
  const answered = i >= 0 ? turns[i]!.text : undefined;
  const about = said ?? answered ?? '';
  // She may already have deduced this same failure from his correction a minute ago:
  // «apúntalo» then counts that one again instead of opening a second record.
  const recent = turn
    ? undefined
    : readFailures(ctx.docs).list.findLast(
        (one) =>
          ['dicho', 'corregido', 'deshecho'].includes(one.kind) &&
          ctx.now.getTime() - Date.parse(one.last) < 10 * 60_000 &&
          (!last || Date.parse(one.last) >= Date.parse(last.at) - 5000),
      );
  const failure = await note(ctx, {
    kind: recent?.kind ?? 'dicho',
    what: about ? `Me has dicho que fallé con «${clean(about, 80)}».` : 'Me has dicho que he fallado.',
    key: recent?.said ?? about ?? (wanted ?? ctx.now.toISOString()),
    tool: last?.steps.at(-1)?.tool,
    // The conversation around that answer, and not the one of now.
    convo: i < 0 ? undefined : turns.slice(Math.max(0, i - 5), i + 1).filter(({ text }) => text).map(({ role, text }) => ({ role, text: clean(text) })),
    said,
    did: last?.steps,
    wanted,
    model: last?.model,
    ms: last?.ms,
    channel: last?.channel,
    awaits: true,
  });
  if (!failure) throw new ToolError('No he podido apuntarlo. Prueba otra vez.');
  return failure;
}

// ---------------------------------------------------------------- not doing it again

/** Those that look like what he has just said, so she does not fall into them. Never more than three, and never a permission. */
export function warnings({ docs, timeZone }: Pick<ToolContext, 'docs' | 'timeZone'>, said: string, tools: string[] = []): string[] {
  if (!said) return [];
  const near = readFailures(docs).list
    .filter(({ status, said: before, kind }) => status !== 'arreglado' && before && !['latido', 'pantalla', 'revision', 'voz', 'lento', 'modelo'].includes(kind))
    .map((one) => ({ one, score: Math.max(likeness(one.said!, said), likeness(said, one.said!)) + (one.tool && tools.includes(one.tool) ? 0.3 : 0) }))
    .filter(({ score }) => score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return near.map(({ one }) => {
    const { d, m } = wall(new Date(one.last), timeZone);
    const did = one.did.map(({ tool, hacer }) => [tool, hacer].filter(Boolean).join(' ')).join(' y ') || 'contestaste sin usar nada';
    const want = one.test?.want.map(({ tool, hacer }) => [tool, hacer].filter(Boolean).join(' ')).join(' y ') || (one.wanted ? `«${one.wanted}»` : '');
    return `Ojo: el ${d}/${m} con «${one.said!.slice(0, 120)}» ${did.startsWith('contestaste') ? did : `usaste ${did}`} y ${want ? `él quería ${want}` : 'estuvo mal'}. Si dudas, pregunta.`.replace(/[<>]/g, '');
  });
}

// ---------------------------------------------------------------- what he does with them

export const openOnes = (list: Failure[]): Failure[] => list.filter(({ status }) => status !== 'arreglado');

const change = (docs: Docs, list: (before: Failure[]) => Failure[]): Promise<FailuresDoc> => docs.update('failures', NO_FAILURES, (doc) => ({ ...doc, list: list(doc.list) }));

export async function setStatus(ctx: Pick<ToolContext, 'docs' | 'now'>, ids: string[], status: FailureStatus): Promise<void> {
  await change(ctx.docs, (list) => list.map((one) => (ids.includes(one.id) && one.status !== status ? { ...one, status, since: ctx.now.toISOString() } : one)));
}
export const forgetFailures = async (docs: Docs, id?: string): Promise<void> => void (await change(docs, (list) => (id ? list.filter((one) => one.id !== id) : [])));
/** He wants the conversation forgotten: his words go, and the mistakes stay. */
export const forgetTalk = async (docs: Docs): Promise<void> => void (await change(docs, (list) => list.map(({ said: _s, wanted: _w, test: _t, awaits: _a, ...one }) => ({ ...one, convo: [], did: one.did.map((step) => ({ ...step, args: '' })), what: one.what.replace(/«.*»/, '«…»') }))));
export const setNights = async (docs: Docs, on: boolean): Promise<void> => void (await docs.update('failures', NO_FAILURES, (doc) => ({ ...doc, nights: on || undefined })));
export const setProject = async (docs: Docs, project: string): Promise<void> => void (await docs.update('failures', NO_FAILURES, (doc) => ({ ...doc, project: project || undefined })));

/** What the computers take as a goal. */
const GOAL = 2000;
const ORDER =
  'Arregla estos fallos de Helen, mi asistente. Para cada uno: reprodúcelo con una prueba, arréglalo, abre una PR y no la fusiones; si ya hay una abierta para ese fallo, sigue en ella. El repositorio es público y abajo va mi conversación: nada de eso sale a GitHub ni a ningún otro sitio. La prueba usa datos inventados. Cómo leer un informe: docs/FALLOS.md.';

/** The full report as a job for one of his AIs on his computer: his tap, or the night shift if he lets it. */
export async function hand(ctx: Pick<ToolContext, 'docs' | 'now'> & { pc: { state(): unknown[]; enqueue(job: NewPcJob, options?: { tell?: boolean }): Promise<string> } }, id?: string, agent: AgentName = 'claude'): Promise<number> {
  const { list, project } = readFailures(ctx.docs);
  const mine = id ? list.filter((one) => one.id === id) : openOnes(list).filter(({ status }) => status !== 'en_ello').toReversed();
  if (!mine.length) throw new ToolError(id ? 'Ese fallo ya no está.' : 'No hay fallos abiertos que pasarle.');
  if (!project) throw new ToolError('Antes dime en qué proyecto los arregla: está en Ajustes, en «Fallos».');
  if (!ctx.pc.state().length && !Object.keys(ctx.docs.read('pc', NO_PC).devices).length) throw new ToolError('No hay ningún ordenador conectado. Copia el informe y pégalo donde quieras.');
  let goal = ORDER;
  const sent: string[] = [];
  for (const one of mine) {
    const next = `${goal}\n\n${report(one)}`;
    if (next.length > GOAL && sent.length) break;
    goal = next.slice(0, GOAL);
    sent.push(one.id);
  }
  await ctx.pc.enqueue({ kind: 'queue', agent, goal, project, runAt: ctx.now.toISOString() }, { tell: true });
  await setStatus(ctx, sent, 'en_ello');
  return sent.length;
}

/** For the good morning of Mondays. */
export function failuresMorning({ docs, now, timeZone }: Pick<ToolContext, 'docs' | 'now' | 'timeZone'>): string {
  const today = dayOf(now, timeZone);
  if (new Date(`${today}T12:00:00Z`).getUTCDay() !== 1) return '';
  const week = readFailures(docs).list.filter(({ last }) => dayOf(last, timeZone) >= addDays(today, -7) && dayOf(last, timeZone) < today);
  const done = week.filter(({ status }) => status === 'arreglado').length;
  if (!week.length) return '';
  return `La semana pasada fallé ${week.length === 1 ? 'una vez' : `${week.length} veces`}; ${done === week.length ? (done === 1 ? 'ya está arreglada' : 'ya están todas arregladas') : done ? `${done} ya ${done === 1 ? 'está arreglada' : 'están arregladas'}` : 'sigo con ello'}.`;
}

/** What she keeps of each turn of hers, to be able to explain it: it goes in the conversation document. */
export const traceOf = (turn: string, said: string, steps: Step[], more: Omit<Trace, 'turn' | 'said' | 'steps'>): Trace => ({ turn, said: clean(said, 300), steps: steps.slice(0, 8), ...more });


/** «¿Por qué me dices esto?» for one answer (point 66): what she understood, what she used and what she based it on. No model. */
export function whyAnswer(ctx: Pick<ToolContext, 'docs' | 'now' | 'timeZone'>, turn: string): string {
  const trace = ctx.docs.read('chat', NO_CHAT).trace ?? [];
  const mine = trace.find((one) => one.turn === turn);
  const base = understood(ctx.docs, turn);
  if (!mine) return base;
  const facts = ctx.docs.read('memory', { facts: [] as Array<{ text: string; at: string; by?: string }> }).facts;
  const words = new Set(fold(mine.said).split(/[^a-zñ0-9]+/).filter((word) => word.length >= 5));
  const based = facts.filter(({ text }) => fold(text).split(/[^a-zñ0-9]+/).some((word) => words.has(word))).slice(0, 3);
  const parts = [base];
  if (based.length) parts.push(`Me he basado en lo que sé de ti: ${based.map(({ text, by, at }) => `«${text}» (${at.slice(0, 10)}${by ? `, lo dijo ${by}` : ''})`).join('; ')}.`);
  if (mine.model) parts.push(`Contestó el modelo ${mine.model}${mine.ms ? ` en ${Math.round(mine.ms / 100) / 10} s` : ''}.`);
  parts.push('Si no te encaja, dímelo o dime «apúntalo» y lo apunto para arreglarlo, sin botones.');
  return parts.join(' ');
}
