/** Telling him something when he is not looking: once, through the phone, and not while he sleeps. */
import type { ActionRequest } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { env, redact } from './env.ts';
import { lifeMode } from './equipo.ts';
import { silenced } from './iniciativa.ts';
import { readQuiet } from './settings.ts';
import { isOff } from './switches.ts';
import { telegram, webhookSecret } from './telegramApi.ts';
import { DAY, dayOf, MINUTE, wall } from './time.ts';
import type { Docs, Notice } from './tool.ts';

/** What a button under a Telegram message does. The message only carries its key. */
export interface Tap {
  label: string;
  say?: string;
  act?: ActionRequest;
  confirm?: { id: string; ok: boolean };
  at: string;
}

export interface NudgesDoc {
  /** Every notice already given, and when. */
  told: Record<string, string>;
  /** What waits: quiet hours, a meeting, or the day's maximum of notices already reached. */
  held: Notice[];
  /** Notices that are not loud and have gone out today, against his daily maximum. */
  sent?: { day: string; n: number };
  taps: Record<string, Tap>;
  /** Address Telegram sends his messages to. */
  webhook?: string;
}
export const NO_NUDGES: NudgesDoc = { told: {}, held: [], taps: {} };

const NIGHT = 23;
export const MORNING = 8;
const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** In his quiet hours. Without his documents to read them from, the factory ones: 23:00 to 08:00. */
export const asleep = (ctx: Pick<Context, 'now' | 'timeZone'> & { docs?: Docs }): boolean => {
  const { from, to } = ctx.docs ? readQuiet(ctx.docs) : { from: `${NIGHT}:00`, to: `0${MORNING}:00` };
  const { hh, mm } = wall(ctx.now, ctx.timeZone);
  const now = hh * 60 + mm;
  const [start, end] = [minutes(from), minutes(to)];
  if (start === end) return false;
  return start < end ? now >= start && now < end : now >= start || now < end;
};

/** How many notices that are not loud have gone out today. */
export function quietSent(ctx: Pick<Context, 'now' | 'timeZone' | 'docs'>): number {
  const sent = ctx.docs.read('nudges', NO_NUDGES).sent;
  return sent?.day === dayOf(ctx.now, ctx.timeZone) ? sent.n : 0;
}

/** In a meeting right now: an appointment with a clock time that has begun and not ended. A whole day, and studying alone, do not count: the break notice has to reach him then. */
async function inMeeting(ctx: Context): Promise<boolean> {
  try {
    const events = await ctx.calendar.between(ctx.now, new Date(ctx.now.getTime() + MINUTE));
    return events.some((event) => !event.allDay && event.id !== 'google:error' && !/estudi|repaso/i.test(event.title) && Date.parse(event.start) <= ctx.now.getTime() && Date.parse(event.end) > ctx.now.getTime());
  } catch {
    // Not knowing his calendar is no reason to swallow a notice.
    return false;
  }
}

const recent = <T>(items: Record<string, T>, at: (item: T) => string, now: Date, days: number, max: number): Record<string, T> =>
  // The database gives the keys back in its own order.
  Object.fromEntries(Object.entries(items).filter(([, item]) => now.getTime() - Date.parse(at(item)) < days * DAY).sort(([, a], [, b]) => at(a).localeCompare(at(b))).slice(-max));

/** Keeps what the buttons do and answers how Telegram has to draw them. */
export function keyboard(doc: NudgesDoc, buttons: NonNullable<Notice['buttons']>, now: Date): { doc: NudgesDoc; rows: object[][] } {
  const taps = recent(doc.taps, ({ at }) => at, now, 7, 150);
  const rows = buttons.map(({ label, url, say, act, confirm }) => {
    if (url) return [{ text: label, url }];
    const key = newId();
    taps[key] = { label, ...(say ? { say } : {}), ...(act ? { act } : {}), ...(confirm ? { confirm } : {}), at: now.toISOString() };
    return [{ text: label, callback_data: `k:${key}` }];
  });
  // Two short ones fit side by side.
  return { doc: { ...doc, taps }, rows: rows.length === 2 && buttons.every(({ label }) => label.length <= 18) ? [rows.flat()] : rows };
}

/**
 * False when it had been told already, when notices are turned off, or when there is nowhere to tell it.
 * Unless it is `loud` (a timer, something with an hour), it waits through his quiet hours, a meeting and
 * past his daily maximum; what waits goes out together in `wakeUp`.
 */
export async function notify(ctx: Context, notice: Notice): Promise<boolean> {
  if (ctx.demo) return false;
  // Turned off, or a question he has said not to ask him any more.
  const off = !notice.loud && (isOff(ctx, 'avisos') || (/¿/.test(`${notice.title}${notice.text}`) && Boolean(silenced(ctx, `${notice.title} ${notice.text}`))));
  const meeting = !notice.loud && !off && !asleep(ctx) && (await inMeeting(ctx));
  const { max } = readQuiet(ctx.docs);
  const today = dayOf(ctx.now, ctx.timeZone);
  let mine = false;
  let wait = false;
  await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
    mine = !doc.told[notice.id];
    if (!mine) return doc;
    const told = { ...recent(doc.told, (at) => at, ctx.now, 40, 400), [notice.id]: ctx.now.toISOString() };
    // Turned off: dropped, but marked told so it is not tried again when he turns them back on.
    if (off) return { ...doc, told };
    const sent = doc.sent?.day === today ? doc.sent : { day: today, n: 0 };
    const slow = ['dia_malo', 'enfermo'].includes(lifeMode(ctx)?.kind ?? '');
    wait = !notice.loud && (asleep(ctx) || meeting || slow || Boolean(max && sent.n >= max));
    return {
      ...doc,
      told,
      held: wait && !notice.fleeting ? [...doc.held, notice].slice(-20) : doc.held,
      sent: !notice.loud && !wait ? { day: today, n: sent.n + 1 } : sent,
    };
  });
  return mine && !off && (wait ? !notice.fleeting : deliver(ctx, notice));
}

/** What waited, in one message, once he is up, out of his meeting and under his daily maximum. It counts as one. */
export async function wakeUp(ctx: Context): Promise<void> {
  if (['dia_malo', 'enfermo'].includes(lifeMode(ctx)?.kind ?? '')) return;
  if (asleep(ctx) || !ctx.docs.read('nudges', NO_NUDGES).held.length) return;
  if (isOff(ctx, 'avisos')) {
    // He turned them off while they waited: they go, like the ones that come with them off.
    await ctx.docs.update('nudges', NO_NUDGES, (doc) => ({ ...doc, held: [] }));
    return;
  }
  const { max } = readQuiet(ctx.docs);
  if (max && quietSent(ctx) >= max) return;
  if (await inMeeting(ctx)) return;
  const today = dayOf(ctx.now, ctx.timeZone);
  let held: Notice[] = [];
  await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
    held = doc.held;
    const sent = doc.sent?.day === today ? doc.sent : { day: today, n: 0 };
    return { ...doc, held: [], sent: held.length ? { day: today, n: sent.n + 1 } : sent };
  });
  if (held.length === 1) await deliver(ctx, held[0]!);
  else if (held.length)
    await deliver(ctx, {
      id: 'held',
      title: wall(ctx.now, ctx.timeZone).hh < 12 ? 'Mientras dormías' : 'Mientras tanto',
      text: held.map(({ title, text }) => `${title}: ${text}`).join('\n\n'),
      buttons: held.flatMap(({ buttons = [] }) => buttons).slice(0, 6),
      sensitive: held.some(({ sensitive }) => sensitive),
    });
}

/** Points the bot here the first time there is a token and a public address. Only production: a preview would steal his messages. */
export async function ensureWebhook(ctx: Context): Promise<void> {
  const { address } = env;
  if (!env.production || !address || !env.telegramToken || !env.telegramOwner || !env.unattended) return;
  // The mark changes with the token, so a new bot is registered too.
  const mark = `${address}/api/telegram ${webhookSecret().slice(0, 8)}`;
  if (ctx.docs.read('nudges', NO_NUDGES).webhook === mark) return;
  await telegram('setWebhook', { url: mark.split(' ')[0], secret_token: webhookSecret(), allowed_updates: ['message', 'callback_query'] });
  await ctx.docs.update('nudges', NO_NUDGES, (doc) => ({ ...doc, webhook: mark }));
}

async function deliver(ctx: Context, { id, title, text, buttons = [], sensitive = false, app = true }: Notice): Promise<boolean> {
  if (env.telegramToken && env.telegramOwner) {
    let rows: object[][] = [];
    if (buttons.length)
      await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
        const made = keyboard(doc, buttons, ctx.now);
        rows = made.rows;
        return made.doc;
      });
    try {
      await telegram('sendMessage', { chat_id: env.telegramOwner, text: `${title}\n${text}`.slice(0, 4000), ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });
      return true;
    } catch (error) {
      console.error('[helen] telegram:', redact(error instanceof Error ? error.message : 'unknown'));
    }
  }
  return app && ctx.store.push({ id, title, text, sensitive, kind: 'reminder' }).catch(() => false);
}
