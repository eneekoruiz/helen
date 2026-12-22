/** Telling him something when he is not looking: once, through the phone, and not while he sleeps. */
import type { ActionRequest } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { env, redact } from './env.ts';
import { telegram, webhookSecret } from './telegramApi.ts';
import { DAY, wall } from './time.ts';
import type { Notice } from './tool.ts';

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
  /** What came at night and waits for the morning. */
  held: Notice[];
  taps: Record<string, Tap>;
  /** Address Telegram sends his messages to. */
  webhook?: string;
}
export const NO_NUDGES: NudgesDoc = { told: {}, held: [], taps: {} };

const [NIGHT, MORNING] = [23, 8];
export const asleep = ({ now, timeZone }: Pick<Context, 'now' | 'timeZone'>): boolean => {
  const { hh } = wall(now, timeZone);
  return hh >= NIGHT || hh < MORNING;
};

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

/** False when it had been told already or there is nowhere to tell it. At night it waits, unless it is `loud`. */
export async function notify(ctx: Context, notice: Notice): Promise<boolean> {
  if (ctx.demo) return false;
  let mine = false;
  const wait = !notice.loud && asleep(ctx);
  await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
    mine = !doc.told[notice.id];
    if (!mine) return doc;
    const told = { ...recent(doc.told, (at) => at, ctx.now, 40, 400), [notice.id]: ctx.now.toISOString() };
    return { ...doc, told, held: wait ? [...doc.held, notice].slice(-20) : doc.held };
  });
  return mine && (wait || deliver(ctx, notice));
}

/** What waited for him to wake up, in one message. */
export async function wakeUp(ctx: Context): Promise<void> {
  if (asleep(ctx) || !ctx.docs.read('nudges', NO_NUDGES).held.length) return;
  let held: Notice[] = [];
  await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
    held = doc.held;
    return { ...doc, held: [] };
  });
  if (held.length === 1) await deliver(ctx, held[0]!);
  else if (held.length)
    await deliver(ctx, {
      id: 'held',
      title: 'Mientras dormías',
      text: held.map(({ title, text }) => `${title}: ${text}`).join('\n\n'),
      buttons: held.flatMap(({ buttons = [] }) => buttons).slice(0, 6),
      sensitive: held.some(({ sensitive }) => sensitive),
    });
}

/** Points the bot here the first time there is a token and a public address. Only production: a preview would steal his messages. */
export async function ensureWebhook(ctx: Context): Promise<void> {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!env.production || !host || !env.telegramToken || !env.telegramOwner || !env.channels) return;
  // The mark changes with the token, so a new bot is registered too.
  const mark = `https://${host}/api/telegram ${webhookSecret().slice(0, 8)}`;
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
