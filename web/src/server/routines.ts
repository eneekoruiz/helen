/** What Helen does by herself at an hour: the good morning, the end of the day, insisting with the cleaning and his own orders. */
import type { Automation, Card, Channel, Specialist, TaskItem, Turn } from '../lib/contract.ts';
import { balance } from './balance.ts';
import { remember, talk } from './chat.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { emergencyPlan } from './emergency.ts';
import { pausing } from './equipo.ts';
import { runMeeting, sayMeeting } from './reunion.ts';
import { env, redact } from './env.ts';
import { failuresMorning } from './failures.ts';
import { morningExtras } from './extras/index.ts';
import { bagLine, coatLine, leaveLine } from './extras/out.ts';
import { ApiError } from './http.ts';
import { readReglas } from './reglas.ts';
import { mailMorning } from './inbox.ts';
import { quizMorning } from './quiz.ts';
import { threadsLine } from './threads.ts';
import { learntTonight } from './lessons.ts';
import { away, fell } from './team.ts';
import { addDays, DAY, dayOf, HOUR, startOfDay } from './time.ts';
import type { Notice } from './tool.ts';
import { logsMorning } from './tools/cuadernos.ts';
import { dietMorning, dietNight } from './tools/dieta.ts';
import { moneyMorning } from './tools/finanzas.ts';
import { awayLine, blind } from './meantime.ts';
import { inline, join, nameEvent, nameTask, some } from './words.ts';

export interface Said {
  text: string;
  cards?: Card[];
  buttons?: Notice['buttons'];
}

function toDo(ctx: Context): TaskItem[] {
  return ctx.tasks
    .all()
    .filter((task) => !task.done && task.due && ['plain', 'expiry'].includes(ctx.tasks.kind(task.listId)))
    .sort((a, b) => a.due!.localeCompare(b.due!));
}

/** What each of her specialists adds. The one that is not there or breaks adds nothing, and the rest is told the same. */
async function theirs(ctx: Context, parts: Array<[Specialist, (ctx: Context) => string | Promise<string>]>): Promise<string[]> {
  const lines: string[] = [];
  for (const [who, tell] of parts)
    try {
      if (!away(ctx, who)) lines.push(await tell(ctx));
    } catch (error) {
      console.error(`[helen] ${who}:`, redact(error instanceof Error ? error.message : 'unknown'));
      await fell(ctx, who, error);
    }
  return lines;
}

async function morning(ctx: Context, up: boolean): Promise<Said> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const from = startOfDay(today, ctx.timeZone);
  const to = startOfDay(addDays(today, 1), ctx.timeZone);
  const open = toDo(ctx);
  const mine = open.filter((task) => new Date(task.due!) >= from && new Date(task.due!) < to);
  const late = open.filter((task) => new Date(task.due!) < from);
  const events = await ctx.calendar.between(from, to);
  const lines = [up ? `Hola, ${env.name}. Ya te has despertado.` : 'Buenos días.'];
  if (events.length) lines.push(`Hoy tienes ${join(events.slice(0, 4).map((event) => nameEvent(event, ctx)))}.`);
  if (mine.length) lines.push(`${events.length ? 'Y para hoy' : 'Para hoy'}: ${some(mine.map((task) => nameTask(task, ctx)))}.`);
  const out = awayLine(ctx);
  // What she cannot see is not nothing.
  if (!events.length && !mine.length && !blind(ctx)) lines.push('Hoy no tienes nada apuntado.');
  if (late.length) lines.push(late.length === 1 ? `Se te ha pasado ${inline(late[0]!.title)}.` : `Se te han pasado ${late.length}; lo más antiguo, ${inline(late[0]!.title)}.`);
  lines.push(out ?? '', await morningExtras(ctx), ...(await theirs(ctx, [['calle', leaveLine], ['cuerpo', dietMorning], ['dinero', moneyMorning], ['estudio', logsMorning], ['estudio', quizMorning], ['correo', mailMorning], ['correo', threadsLine]])));
  lines.push(failuresMorning(ctx));
  const learnt = learntTonight(ctx);
  const [last] = learnt.slice(-1);
  if (last) lines.push(`Esta noche he aprendido ${learnt.length === 1 ? 'una cosa' : `${learnt.length} cosas, como esta`}: ${inline(last.text)}.`);
  const items = [...late, ...mine].slice(0, 12);
  return { text: lines.filter(Boolean).join(' '), ...(items.length ? { cards: [{ kind: 'tasks', title: 'Hoy', action: 'found', items }] } : {}), buttons: [...(late.length ? [{ label: 'Ayúdame con lo atrasado', say: 'Ayúdame con lo atrasado' }] : []), ...(last ? [{ label: 'Olvídala', act: { action: 'forgetLesson' as const, id: last.id } }] : [])] };
}

async function night(ctx: Context): Promise<Said> {
  const today = dayOf(ctx.now, ctx.timeZone);
  const from = startOfDay(today, ctx.timeZone);
  const [tomorrow, after] = [startOfDay(addDays(today, 1), ctx.timeZone), startOfDay(addDays(today, 2), ctx.timeZone)];
  const done = ctx.tasks.finished(from, tomorrow).filter((task) => ctx.tasks.kind(task.listId) !== 'gym').length;
  const open = toDo(ctx);
  const left = open.filter((task) => new Date(task.due!) >= from && new Date(task.due!) < tomorrow);
  const next = open.filter((task) => new Date(task.due!) >= tomorrow && new Date(task.due!) < after);
  const events = await ctx.calendar.between(tomorrow, after);
  const lines = [done ? `Hoy has quitado ${done === 1 ? 'una cosa' : `${done} cosas`} de en medio.` : 'Se acaba el día.'];
  if (left.length) lines.push(`${left.length === 1 ? 'Queda' : 'Quedan'} ${some(left.map((task) => nameTask(task, ctx)))}.`);
  lines.push(...(await theirs(ctx, [['cuerpo', dietNight], ['correo', threadsLine]])));
  const plans = [...events.slice(0, 3).map((event) => nameEvent(event, ctx)), ...next.slice(0, 3).map((task) => nameTask(task, ctx))];
  const out = awayLine(ctx);
  if (plans.length) lines.push(`Mañana: ${join(plans)}.`);
  else if (!blind(ctx)) lines.push('Mañana no tienes nada apuntado.');
  if (out) lines.push(out);
  lines.push(...(await theirs(ctx, [['calle', coatLine], ['calle', bagLine]])));
  return { text: lines.filter(Boolean).join(' '), ...(left.length ? { cards: [{ kind: 'tasks', title: 'Lo que queda', action: 'found', items: left.slice(0, 12) }], buttons: [{ label: 'Pásalo a mañana', say: 'Pasa a mañana lo que me ha quedado de hoy' }] } : {}) };
}

/** Null when there is nothing to insist on. */
function insist(ctx: Context, last: string | null): Said | null {
  if (pausing(ctx)) return null;
  const plan = emergencyPlan(ctx.store, ctx.tasks, ctx.now, ctx.timeZone);
  if (!plan || plan.stage === 0 || plan.stage === 5) return null;
  const left = plan.essentials.filter((task) => !task.done);
  const card: Card = { kind: 'emergency', plan };
  if (plan.stage === 4) return { text: `Del plan de emergencia te ${left.length === 1 ? 'queda' : 'quedan'} ${some(left.map((task) => nameTask(task, ctx)))}. Con una hoy ya avanzas.`, cards: [card] };
  // Early in the month once every three days is enough.
  if (plan.stage === 1 && last && ctx.now.getTime() - Date.parse(last) < 2.5 * DAY) return null;
  const since = plan.daysSinceLast === null ? '' : plan.daysSinceLast > 1 ? `Llevas ${plan.daysSinceLast} días sin limpiar. ` : '';
  const time = plan.daysLeft === 0 ? 'Hoy se acaba el mes' : plan.daysLeft === 1 ? 'Queda un día de mes' : `Quedan ${plan.daysLeft} días de mes`;
  const first = left[0] ? inline(left[0].title) : 'lo primero';
  const text =
    plan.stage === 1
      ? `${since}¿Empiezas hoy por una sola: ${first}?`
      : `${since}${time} y ${plan.pending === 1 ? 'falta una' : `faltan ${plan.pending}`}. Con ${left.length === 1 ? 'una' : `estas ${left.length}`} cumples: ${some(left.map((task) => nameTask(task, ctx)))}.`;
  return { text, cards: [card], buttons: [{ label: plan.stage === 1 ? 'Solo lo imprescindible' : 'Empezar el plan', act: { action: 'emergency', listId: plan.listId, active: true } }] };
}

/** Lets the whole conversation run and keeps what it says. `ask` comes back as two buttons. */
export async function converse(ctx: Context, request: Parameters<typeof talk>[0]['request'], channel: Channel, signal?: AbortSignal): Promise<Said & { turn?: Turn }> {
  const said: Said & { turn?: Turn } = { text: '', cards: [], buttons: [] };
  const jobs: Array<() => Promise<void>> = [];
  for await (const event of talk({ request, store: ctx.store, channel, timeZone: ctx.timeZone, now: ctx.now, signal, later: (job) => void jobs.push(job) })) {
    if (event.type === 'text') said.text += event.delta;
    else if (event.type === 'card') said.cards!.push(event.card);
    else if (event.type === 'done') said.turn = event.turn;
    else if (event.type === 'ask') {
      if (event.ask.detail && !said.text.includes(event.ask.detail)) said.text = `${said.text}\n${event.ask.detail}`.trim();
      said.buttons!.push({ label: event.ask.confirm, confirm: { id: event.ask.id, ok: true } }, { label: event.ask.cancel, confirm: { id: event.ask.id, ok: false } });
    }
  }
  await Promise.allSettled(jobs.map((job) => job()));
  return said;
}

const WHOSE: Partial<Record<Automation['kind'], Specialist>> = { insistir: 'casa', repos: 'ordenadores' };
const REPOS = 'Haz la ronda de mis repositorios: qué tiene la CI en rojo, qué PR están paradas y qué alertas hay. Si hay algo que arreglar, propónmelo.';

/** Does it now. Null when today there is nothing to say. What she says stays in the conversation, to be able to answer it. */
export async function runRoutine(ctx: Context, item: Pick<Automation, 'kind' | 'what' | 'lastAt' | 'wake'> & { id?: string }): Promise<Said | null> {
  if (away(ctx, WHOSE[item.kind])) return null;
  // The weekly review is the team meeting now: one summary, each persona's line underneath (point 16).
  if (item.id === 'semana') {
    const meeting = await runMeeting(ctx);
    const said: Said = { text: sayMeeting(meeting) };
    const at = ctx.now.toISOString();
    await remember(ctx, { user: { id: newId(), at, channel: 'cron', role: 'user', text: '' }, turn: { id: newId(), at, channel: 'cron', role: 'helen', text: said.text }, tokens: 0 });
    return said;
  }
  if (item.kind === 'orden' || item.kind === 'repos') return converse(ctx, { text: item.kind === 'repos' ? REPOS : item.what }, 'cron');
  // Launched by hand in the afternoon he has been up for hours.
  const { woke } = readReglas(ctx.docs);
  const up = item.wake !== false && Boolean(woke) && ctx.now.getTime() - Date.parse(woke!) < 3 * HOUR;
  const said = item.kind === 'manana' ? await morning(ctx, up) : item.kind === 'noche' ? await night(ctx) : item.kind === 'equilibrio' ? await balance(ctx) : insist(ctx, item.lastAt);
  if (!said) return null;
  const at = ctx.now.toISOString();
  const turn: Turn = { id: newId(), at, channel: 'cron', role: 'helen', text: said.text, ...(said.cards ? { cards: said.cards } : {}) };
  await remember(ctx, { user: { id: newId(), at, channel: 'cron', role: 'user', text: '' }, turn, tokens: 0 });
  return said;
}

/** Why a routine could not run, in one line. */
export const problem = (error: unknown): string => (error instanceof ApiError ? error.message : 'Ha fallado; lo intento la próxima vez.');
