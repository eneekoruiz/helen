/** What she says about money and people without being asked: short, at its moment, once, and each kind can be turned off. */
import type { Life, Money, Movement } from '../lib/contract.ts';
import { balanceOf, euros } from '../lib/money.ts';
import { allowance, NUDGES, type Nudge } from '../lib/nudges.ts';
import type { Context } from './context.ts';
import { NO_CONTACTS } from './docs.ts';
import { nextBirthday } from './extras/birthdays.ts';
import { about, isPrivate, NO_LIVES, readLives } from './extras/lives.ts';
import { NO_STUDY } from './extras/study.ts';
import { readMoney } from './money.ts';
import { claimTodayPattern } from './iniciativa.ts';
import { FACTORY } from './settings.ts';
import { addDays, DAY, dayOf, daysBetween, MINUTE, sayDay, wall } from './time.ts';
import type { Notice, ToolContext } from './tool.ts';
import { fold } from './when.ts';

export interface NudgePrefs {
  off: Nudge[];
  /** Charges he has said are normal. */
  normal: string[];
}
export const NO_PREFS: NudgePrefs = { off: [], normal: [] };
const prefs = (ctx: Pick<ToolContext, 'docs'>): NudgePrefs => ({ ...NO_PREFS, ...ctx.docs.read('nudgeprefs', NO_PREFS) });
export const nudgesOff = (ctx: Pick<ToolContext, 'docs'>): Nudge[] => prefs(ctx).off;

export async function setNudge(ctx: Pick<ToolContext, 'docs'>, id: Nudge, on: boolean): Promise<void> {
  if (!(id in NUDGES)) return;
  await ctx.docs.update('nudgeprefs', NO_PREFS, (doc) => ({ ...doc, off: [...doc.off.filter((other) => other !== id), ...(on ? [] : [id])] }));
}
export const sayNormal = async (ctx: Pick<ToolContext, 'docs'>, key: string): Promise<void> =>
  void (await ctx.docs.update('nudgeprefs', NO_PREFS, (doc) => ({ ...doc, normal: [...doc.normal.filter((other) => other !== key), key].slice(-200) })));

// ---------------------------------------------------------------- money

/** Lines of his own, not the ones she writes by herself for what repeats. */
const byHim = (money: Money) => (m: Movement) => !money.fixed.some(({ id }) => m.id.startsWith(`${id}-`));

/** The same amount at the same place twice within two days, the second one recent. */
export function doubled(money: Money, now: Date, normal: string[]): Array<{ key: string; what: string; total: number; id: string }> {
  const lines = money.movements
    .filter((m) => m.kind === 'gasto' && m.what && m.total >= 300 && now.getTime() - Date.parse(m.at) < 4 * DAY)
    .filter(byHim(money))
    .sort((a, b) => a.at.localeCompare(b.at));
  return lines.flatMap((m, i) => {
    const key = `${fold(m.what!)}|${m.total}`;
    const twice = lines.slice(0, i).some((other) => `${fold(other.what!)}|${other.total}` === key && Date.parse(m.at) - Date.parse(other.at) <= 2 * DAY);
    return twice && !normal.includes(key) && now.getTime() - Date.parse(m.at) <= 2 * DAY ? [{ key, what: m.what!, total: m.total, id: m.id }] : [];
  });
}

/** A fixed expense whose last charge, in the last three days, is not what the one before was. */
export function priceChanges({ fixed, movements }: Money, now: Date): Array<{ id: string; what: string; before: number; after: number }> {
  return fixed.flatMap(({ kind, what }) => {
    if (kind !== 'gasto' || !what) return [];
    const [last, before] = movements.filter((m) => m.kind === 'gasto' && fold(m.what ?? '') === fold(what)).sort((a, b) => b.at.localeCompare(a.at));
    const fresh = last && before && now.getTime() - Date.parse(last.at) <= 3 * DAY;
    return fresh && last.total !== before.total ? [{ id: last.id, what, before: before.total, after: last.total }] : [];
  });
}

/** Health is nobody's business on a notice, and "otros" says nothing. */
const IN: Record<string, string> = { comida: 'comer fuera', compra: 'la compra', transporte: 'transporte', ocio: 'ocio', casa: 'casa', estudios: 'estudios' };
const MATTERS = 2000;

/** Categories where this month goes well over what the three before had spent by this day. */
export function overUsual({ movements }: Pick<Money, 'movements'>, today: string, dayOfAt: (at: string) => string): Array<{ category: string; more: number }> {
  const spent = movements.filter((m) => m.kind === 'gasto').map((m) => ({ ...m, day: dayOfAt(m.at) }));
  const months = [0, 1, 2, 3].map((back) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, 1)).toISOString().slice(0, 7));
  // Without three months noted there is no "usual".
  if (!months.slice(1).every((month) => spent.some(({ day }) => day.startsWith(month)))) return [];
  const last = new Date(Date.parse(`${today}T12:00:00Z`) + DAY).getUTCDate() === 1;
  const upTo = last ? '31' : today.slice(8);
  return Object.keys(IN).flatMap((category) => {
    const [now, ...before] = months.map((month) => spent.reduce((sum, m) => (m.category === category && m.day.startsWith(month) && m.day.slice(8) <= upTo ? sum + m.total : sum), 0));
    const usual = before.reduce((sum, cents) => sum + cents, 0) / 3;
    const more = Math.round(now! - usual);
    return more >= MATTERS && more >= usual * 0.25 ? [{ category, more }] : [];
  });
}

/** Sent only in the daytime, and only the kinds he has not turned off. */
function teller(ctx: Context): ((kind: Nudge, notice: Notice) => Promise<boolean>) | null {
  const { hh } = wall(ctx.now, ctx.timeZone);
  if (hh < 10 || hh >= 22) return null;
  const { off } = prefs(ctx);
  return async (kind, notice) => !off.includes(kind) && (await ctx.notify({ sensitive: true, ...notice }), true);
}

export async function tickMoney(ctx: Context): Promise<false | void> {
  const base = teller(ctx);
  if (!base) return false;
  // Point 54: one pattern a day across every detector, money included. The rest wait for tomorrow.
  const tell: typeof base = async (kind, notice) => (await claimTodayPattern(ctx, notice.id)) && base(kind, notice);
  const money = readMoney(ctx);
  if (!money.movements.length) return false;
  const today = dayOf(ctx.now, ctx.timeZone);
  for (const { key, what, total, id } of doubled(money, ctx.now, prefs(ctx).normal))
    await tell('repetido', {
      id: `dos-${id}`,
      title: `¿Te han cobrado dos veces en ${what}?`,
      text: `Hay dos cargos de ${euros(total)} en menos de dos días.`,
      buttons: [
        { label: 'Es normal', act: { action: 'normal', key } },
        { label: 'Lo miro', act: { action: 'saveTask', task: { title: `Mirar el cobro repetido de ${what} (${euros(total)})`, due: null } } },
      ],
    });
  for (const { id, what, before, after } of priceChanges(money, ctx.now))
    await tell('sube', { id: `precio-${id}`, title: `${what} ha ${after > before ? 'subido' : 'bajado'}`, text: `Antes ${euros(before)}, ahora ${euros(after)}.` });
  for (const { category, more } of overUsual(money, today, (at) => dayOf(at, ctx.timeZone))) {
    const left = allowance(money, today, (at) => dayOf(at, ctx.timeZone));
    await tell('categoria', {
      id: `gasto-${category}-${today.slice(0, 7)}`,
      title: `Llevas ${euros(Math.round(more / 100) * 100)} más de lo normal en ${IN[category]}`,
      text: left && left.free > 0 ? `Te quedan ${euros(left.free)} hasta fin de mes.` : 'Comparado con los tres meses anteriores a estas alturas.',
    });
  }
}

// ---------------------------------------------------------------- people

const first = (name: string) => name.split(' ')[0]!;
const write = (who: string, why: string) => ({ label: 'Escribirle', say: `Prepara un WhatsApp para ${who} ${why}` });

/** Marked before telling, so it is said once however long it stays open. */
async function mark(ctx: Context, id: string): Promise<void> {
  await ctx.docs.update('lives', NO_LIVES, ({ items }) => ({ items: items.map((item) => (item.id === id ? { ...item, told: true as const } : item)) }));
}

/** What is pending with somebody, in one sentence; '' with nothing. */
export function pending(ctx: Pick<ToolContext, 'docs' | 'now' | 'timeZone'>, name: string, items: Life[], cents: number): string {
  const mine = about(items, name).filter(({ text }) => !isPrivate(text));
  const last = (kind: Life['kind']) => mine.filter((item) => item.kind === kind).sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.text;
  const parts = [
    last('promesa') && `le prometiste ${last('promesa')}`,
    cents > 0 ? `te debe ${euros(cents)}` : cents < 0 ? `le debes ${euros(-cents)}` : '',
    last('regalo') && `idea de regalo: ${last('regalo')}`,
    last('suyo') && `lo último que contaste: ${last('suyo')}`,
  ].filter(Boolean);
  const said = parts.join('; ');
  return said && `${said[0]!.toUpperCase()}${said.slice(1)}.`;
}

export async function tickLives(ctx: Context): Promise<false | void> {
  const tell = teller(ctx);
  if (!tell) return false;
  const items = readLives(ctx);
  const today = dayOf(ctx.now, ctx.timeZone);
  for (const item of items.filter((one) => !one.done && !one.told)) {
    const { id, who, kind, text, date } = item;
    const hidden = isPrivate(text);
    if (kind === 'suyo' && date && date < today && daysBetween(date, today) <= 3) {
      const when = daysBetween(date, today) === 1 ? 'ayer' : sayDay(date, today);
      const sent = await tell('contar', {
        id: `contar-${id}`,
        title: `Pregúntale a ${first(who)} qué tal`,
        text: hidden ? `Me contaste algo suyo de ${when}.` : `Lo de ${when}: ${text}.`,
        buttons: [write(who, hidden ? 'preguntando qué tal' : `preguntándole qué tal con esto: ${text}`)],
      });
      if (sent) await mark(ctx, id);
    }
    // With a day, on it; without one, two days after.
    if (kind === 'promesa' && (date ? date <= today : ctx.now.getTime() - Date.parse(item.at) >= 2 * DAY)) {
      const sent = await tell('promesa', {
        id: `promesa-${id}`,
        title: `Le debes algo a ${first(who)}`,
        text: hidden ? 'Tienes una promesa pendiente. Está en su ficha.' : `Le prometiste: ${text}.`,
        buttons: [{ label: 'Hecho', act: { action: 'life', id, do: 'hecho' } }, write(who, 'sobre lo que le prometí')],
      });
      if (sent) await mark(ctx, id);
    }
  }

  const { contacts } = ctx.docs.read('contacts', NO_CONTACTS);
  for (const { id, name, birthday } of contacts) {
    if (!birthday) continue;
    const day = nextBirthday(birthday, today);
    const ideas = about(items, name).filter(({ kind, text }) => kind === 'regalo' && !isPrivate(text));
    if (ideas.length && day > today && daysBetween(today, day) <= 7)
      await tell('regalo', { id: `regalo-${id}-${day}`, title: `${sayDay(day, today).replace(/^./, (c) => c.toUpperCase())} es el cumple de ${name}`, text: `Ideas que apuntaste: ${ideas.slice(-3).map(({ text }) => text).join('; ')}.` });
  }

  // His calendar is only asked when there is somebody with something pending.
  const { movements } = readMoney(ctx);
  const names = new Map(contacts.map(({ name }) => [name, pending(ctx, name, items, balanceOf(name, movements))]).filter(([, said]) => said) as Array<[string, string]>);
  if (!names.size) return;
  const soon = await ctx.calendar.between(ctx.now, new Date(ctx.now.getTime() + 120 * MINUTE));
  for (const event of soon) {
    if (event.allDay || Date.parse(event.start) <= ctx.now.getTime()) continue;
    const words = ` ${fold(event.title).split(/[^a-z0-9]+/).join(' ')} `;
    for (const [name, said] of names)
      if (words.includes(` ${fold(first(name))} `)) await tell('antes', { id: `antes-${event.id}-${today}`, title: `Antes de ver a ${first(name)}`, text: said });
  }
}

// ---------------------------------------------------------------- studying

const STUDY = /estudi|repas|examen|parcial/;
/** A shorter gap than this is not a break. */
const GAP = 15 * MINUTE;

/** When the stretch of study he is in began, or null when he is not studying now. */
export function studyingSince(spans: Array<[number, number]>, now: number): number | null {
  let from = 0;
  let to = -Infinity;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (a > now) break;
    if (a - to > GAP) from = a;
    to = Math.max(to, b);
  }
  return to >= now ? from : null;
}

export async function tickRest(ctx: Context): Promise<false | void> {
  const tell = teller(ctx);
  if (!tell) return false;
  const now = ctx.now.getTime();
  const blocks = new Set(ctx.docs.read('study', NO_STUDY).tasks.map(({ id }) => id));
  const spans: Array<[number, number]> = ctx.tasks
    .all()
    .filter((task) => task.due && !task.allDay && blocks.has(task.id))
    .map((task) => [Date.parse(task.due!), Date.parse(task.due!) + 50 * MINUTE]);
  for (const { label, minutes, endsAt } of ctx.docs.read('settings', FACTORY).timers) if (STUDY.test(fold(label))) spans.push([Date.parse(endsAt) - minutes * MINUTE, Date.parse(endsAt)]);
  for (const event of await ctx.calendar.between(new Date(now - 6 * 60 * MINUTE), ctx.now)) if (!event.allDay && STUDY.test(fold(event.title))) spans.push([Date.parse(event.start), Date.parse(event.end)]);
  const since = studyingSince(spans, now);
  if (since === null || now - since < 90 * MINUTE) return;
  await tell('descanso', { id: `descanso-${since}`, title: 'Llevas hora y media estudiando', text: 'Cinco minutos de pie y agua te vienen bien.', sensitive: false, buttons: [{ label: 'Descanso de 5 minutos', act: { action: 'startTimer', minutes: 5, label: 'Descanso' } }] });
}
