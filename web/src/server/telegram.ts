/** Helen in Telegram: only his chat, the same conversation as everywhere. */
import { z } from 'zod';
import type { Card } from '../lib/contract.ts';
import { act } from './actions.ts';
import { hear, type Heard } from './askRoute.ts';
import type { Talk } from './chat.ts';
import { createContext, type Context } from './context.ts';
import { same } from './crypto.ts';
import { env, redact } from './env.ts';
import { json, readJson, toApiError } from './http.ts';
import { keyboard, NO_NUDGES } from './notices.ts';
import { serviceStore } from './recordatorios.ts';
import { telegram, telegramFile, webhookSecret } from './telegramApi.ts';
import { plain } from './think.ts';
import type { Notice } from './tool.ts';

/** What fits in one question to the model. */
const MAX_FILE = 3_000_000;
const media = z.object({ file_id: z.string(), mime_type: z.string().optional(), file_name: z.string().optional() });
const person = z.object({ id: z.number() });
const updateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({ chat: person, from: person.optional(), text: z.string().optional(), caption: z.string().optional(), voice: media.optional(), audio: media.optional(), photo: z.array(media).optional(), document: media.optional() })
    .optional(),
  callback_query: z.object({ id: z.string(), from: person, data: z.string().optional(), message: z.object({ message_id: z.number(), chat: person, text: z.string().optional() }).optional() }).optional(),
});
type Update = z.infer<typeof updateSchema>;

const handled = new Set<number>();

/** Answers at once and works afterwards: Telegram repeats whatever takes long. */
export const telegramRoute = (later: (job: () => Promise<void>) => void) => async (req: Request): Promise<Response> => {
  if (!env.telegramToken || !env.telegramOwner || !same(req.headers.get('x-telegram-bot-api-secret-token'), webhookSecret())) return json({ ok: false }, { status: 401 });
  const update = await readJson(req, updateSchema, 1_000_000).catch(() => null);
  const chat = update?.message?.chat.id ?? update?.callback_query?.message?.chat.id;
  const from = update?.message ? update.message.from?.id : update?.callback_query?.from.id;
  // Anybody can write to a bot: only his own chat with it is heard.
  if (update && String(chat) === env.telegramOwner && String(from) === env.telegramOwner && !handled.has(update.update_id)) {
    if (handled.size > 500) handled.clear();
    handled.add(update.update_id);
    later(() => answer(update, later));
  }
  return json({ ok: true });
};

const send = (text: string, rows: object[][] = []) =>
  telegram('sendMessage', { chat_id: env.telegramOwner, text: text.slice(0, 4000) || 'Hecho.', link_preview_options: { is_disabled: true }, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });

export async function answer(update: Update, later: Talk['later']): Promise<void> {
  try {
    await (update.callback_query ? tapped(update.callback_query, later) : wrote(update.message!, later));
  } catch (error) {
    const { message } = toApiError(error);
    await send(message).catch((lost) => console.error('[helen] telegram:', redact(lost instanceof Error ? lost.message : 'unknown')));
  }
}

async function wrote(message: NonNullable<Update['message']>, later: Talk['later']): Promise<void> {
  void telegram('sendChatAction', { chat_id: env.telegramOwner, action: 'typing' }).catch(() => undefined);
  const text = (message.text ?? message.caption ?? '').replace(/^\/start\b.*/, 'Hola').trim();
  const recording = message.voice ?? message.audio;
  const file = message.photo?.at(-1) ?? message.document;
  const request: Talk['request'] = { text };
  if (recording) {
    const bytes = await telegramFile(recording.file_id, MAX_FILE);
    if (!bytes) return void (await send('Ese audio es demasiado largo. Mándame uno de menos de diez minutos.'));
    request.audio = { data: bytes.toString('base64'), mime: recording.mime_type ?? 'audio/ogg' };
  } else if (file) {
    const mime = message.photo ? 'image/jpeg' : (file.mime_type ?? '');
    if (!/^(?:image\/(?:jpeg|png|webp)|application\/pdf)$/.test(mime)) return void (await send('De archivos solo entiendo fotos y PDF.'));
    const bytes = await telegramFile(file.file_id, MAX_FILE);
    if (!bytes) return void (await send('Ese archivo pesa demasiado: hasta 3 MB.'));
    request.files = [{ name: file.file_name ?? 'foto.jpg', mime, data: bytes.toString('base64') }];
  } else if (!text) return void (await send('Eso no lo entiendo. Escríbeme, mándame un audio, una foto o un PDF.'));
  await say(request, later);
}

async function say(request: Talk['request'], later: Talk['later']): Promise<void> {
  const store = await serviceStore();
  await show(await hear({ request, store, channel: 'telegram', later }), createContext(store, { channel: 'telegram' }));
}

/** Her words, with buttons for what needs his answer and for what a card would let him do. */
async function show({ text, ask, cards = [] }: Heard, ctx: Context): Promise<void> {
  const drafts = cards.flatMap((card) => (card.kind === 'draft' ? [card.draft] : []));
  const buttons: NonNullable<Notice['buttons']> = [
    ...(ask ? [{ label: ask.confirm, confirm: { id: ask.id, ok: true } }, { label: ask.cancel, confirm: { id: ask.id, ok: false } }] : []),
    ...cards.flatMap(link),
  ];
  await sendWith(ctx, [text, ask?.detail && !text.includes(ask.detail) ? ask.detail : ''].filter(Boolean).join('\n'), buttons);
  for (const draft of drafts)
    await sendWith(ctx, `Para ${draft.toName ?? draft.to}${draft.subject ? `\nAsunto: ${draft.subject}` : ''}\n\n${draft.body}`, draft.direct ? [{ label: 'Enviar', act: { action: 'send', draft } }, { label: 'Cancelar' }] : /^https?:/.test(draft.link) ? [{ label: draft.via === 'whatsapp' ? 'Abrir en WhatsApp' : 'Abrir y enviar', url: draft.link }] : []);
}

const link = (card: Card): NonNullable<Notice['buttons']> => {
  if (card.kind === 'link' && /^https?:/.test(card.href)) return [{ label: card.label.slice(0, 60), url: card.href }];
  if (card.kind === 'files') return card.items.slice(0, 5).map(({ name, url }) => ({ label: name.slice(0, 60), url }));
  if (card.kind === 'errand' && card.errand.link && /^https?:/.test(card.errand.link)) return [{ label: card.errand.kind === 'compra' ? 'Revisar y pagar' : 'Abrir', url: card.errand.link }];
  return [];
};

async function sendWith(ctx: Context, text: string, buttons: NonNullable<Notice['buttons']>): Promise<void> {
  let rows: object[][] = [];
  if (buttons.length)
    await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
      const made = keyboard(doc, buttons, ctx.now);
      rows = made.rows;
      return made.doc;
    });
  await send(text, rows);
}

async function tapped({ id, data = '', message }: NonNullable<Update['callback_query']>, later: Talk['later']): Promise<void> {
  const store = await serviceStore();
  const ctx = createContext(store, { channel: 'telegram' });
  const key = data.replace(/^k:/, '');
  const tap = ctx.docs.read('nudges', NO_NUDGES).taps[key];
  await telegram('answerCallbackQuery', { callback_query_id: id, ...(tap ? {} : { text: 'Ese botón ya no vale.' }) }).catch(() => undefined);
  if (message) void telegram('editMessageReplyMarkup', { chat_id: env.telegramOwner, message_id: message.message_id }).catch(() => undefined);
  if (!tap) return;
  // The other buttons of that message are about the same thing: once one is used, none of them is worth anything.
  let mine = false;
  await ctx.docs.update('nudges', NO_NUDGES, (doc) => {
    mine = Boolean(doc.taps[key]);
    const { [key]: _, ...taps } = doc.taps;
    return { ...doc, taps };
  });
  if (!mine) return;
  if (tap.act) {
    const { items = [], queued } = (await act(tap.act, ctx)) ?? {};
    const did = tap.act.action === 'complete' ? 'completed' : 'updated';
    const sent = queued ? 'Se lo he pasado al ordenador, que lo manda ahora.' : 'Enviado.';
    await send(tap.act.action === 'send' ? sent : items.length ? plain([{ kind: 'tasks', title: '', action: did, items }], ctx) : 'Hecho.');
  } else if (tap.confirm || tap.say) await say({ text: tap.say ?? tap.label, confirm: tap.confirm }, later);
  else await send('Vale, lo dejo.');
}
