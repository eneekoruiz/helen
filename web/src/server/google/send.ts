/** A message he sees, retouches and sends with one tap. Sent exactly as shown, and never twice. */
import type { Draft } from '../../lib/contract.ts';
import { own, type Context } from '../context.ts';
import { newId, same, sign } from '../crypto.ts';
import { NO_CHAT } from '../docs.ts';
import { ToolError, type ToolContext } from '../tool.ts';
import { GoogleError, NO_GOOGLE } from './auth.ts';
import { isAddress, mime, sendRaw, thread } from './gmail.ts';

const DAYS_30 = 30 * 86_400_000;
/** As far as a link with everything written still works. */
export const MAX_BODY = 3000;

export const isPhone = (text: string): boolean => /^\+[1-9]\d{7,14}$/.test(text);
/** "600 11 22 33" is a Spanish number; anything else needs its prefix. */
export const phoneOf = (text: string): string => text.replace(/[\s().-]/g, '').replace(/^00/, '+').replace(/^(?=[6789]\d{8}$)/, '+34');

type Signed = Pick<Draft, 'via' | 'to' | 'thread'>;
/** Ties a draft to his account, its recipient and its thread: none of those can be swapped on the way back. */
const seal = (account: string, nonce: string, until: string, { via, to, thread: id }: Signed) => sign('draft', JSON.stringify([account, nonce, until, via, to, id ?? '']));

const pcWithWhatsApp = (ctx: Context) => ctx.pc.state().find((device) => device.online && device.tools.includes('whatsapp'));

export function linkFor({ via, to, subject, body }: Pick<Draft, 'via' | 'to' | 'subject' | 'body'>): string {
  const text = encodeURIComponent(body);
  if (via === 'whatsapp') return `https://wa.me/${to.replace(/\D/g, '')}?text=${text}`;
  return `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject ?? '')}&body=${text}`;
}

export function makeDraft(ctx: Context, fields: Pick<Draft, 'via' | 'to' | 'toName' | 'subject' | 'body' | 'thread'>): Draft {
  const nonce = newId();
  const until = (ctx.now.getTime() + DAYS_30).toString(36);
  const direct = !ctx.demo && fields.to !== '' && (fields.via === 'gmail' ? ctx.google === 'connected' : Boolean(pcWithWhatsApp(ctx)));
  return { ...fields, id: `${nonce}.${until}.${seal(ctx.store.accountId, nonce, until, fields)}`, direct, link: linkFor(fields), status: 'draft' };
}

/** What the button does. The tap is his permission; what is checked here is that it is the draft she showed him. */
export async function sendDraft(draft: Draft, context: ToolContext): Promise<void> {
  const ctx = own(context);
  if (ctx.demo) throw new ToolError('En la demo no se envía nada.');
  const [nonce = '', until = '', signature] = draft.id.split('.');
  if (!same(signature, seal(ctx.store.accountId, nonce, until, draft)) || parseInt(until, 36) < ctx.now.getTime())
    throw new ToolError('Ese borrador ya no vale. Pídemelo otra vez.');
  const body = draft.body.trim();
  const subject = draft.subject?.trim() ?? '';
  const mail = draft.via === 'gmail';
  if (!body) throw new ToolError('El mensaje está vacío.');
  if (mail ? !isAddress(draft.to) : !isPhone(draft.to)) throw new ToolError(mail ? 'Esa dirección de correo no es válida.' : 'Ese número no es válido.');
  if (/[\r\n\0]/.test(subject)) throw new ToolError('El asunto no puede tener saltos de línea.');
  if (mail && ctx.google !== 'connected') throw new ToolError('Google no está conectado. Ábrelo en tu correo, que va escrito.');
  if (!mail && !pcWithWhatsApp(ctx)) throw new ToolError('No hay ningún ordenador encendido con WhatsApp. Ábrelo en WhatsApp, que va escrito.');

  // Claimed before it goes out: a second tap, or another tab, finds it taken.
  let taken = false;
  await ctx.docs.update('google', NO_GOOGLE, (doc) => {
    taken = Boolean(doc.sent?.includes(nonce));
    return taken ? doc : { ...doc, sent: [...(doc.sent ?? []), nonce].slice(-200) };
  });
  if (taken) throw new ToolError('Ese mensaje ya lo he enviado.');

  try {
    if (!mail) await ctx.pc.enqueue({ kind: 'whatsapp', to: draft.to, text: body, errand: draft.id }, { tell: true });
    else {
      const last = draft.thread ? (await thread(ctx.docs, draft.thread, false)).messages.at(-1) : undefined;
      await sendRaw(ctx.docs, mime(draft.to, subject, body, last), draft.thread);
    }
  } catch (error) {
    // Google said no, so nothing left: he can try again. With no answer it may have left, and it is not repeated.
    const status = error instanceof GoogleError ? error.google : -1;
    if (status === 0 || status >= 500) throw new ToolError('No sé si ha salido. Míralo en Enviados antes de pedirme otro.');
    await ctx.docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, sent: doc.sent?.filter((id) => id !== nonce) }));
    throw error;
  }

  // So the card stays "sent" when he comes back to the conversation.
  await onCard(ctx, draft.id, { ...draft, status: 'sent' });
}

const onCard = (ctx: Context, id: string, change: Partial<Draft>) =>
  ctx.docs.update('chat', NO_CHAT, (doc) => ({
    ...doc,
    turns: doc.turns.map((turn) =>
      turn.cards?.some((card) => card.kind === 'draft' && card.draft.id === id)
        ? { ...turn, cards: turn.cards.map((card) => (card.kind === 'draft' && card.draft.id === id ? { kind: 'draft' as const, draft: { ...card.draft, ...change } } : card)) }
        : turn,
    ),
  }));

/** The computer that had to send it says it did not: it is a draft again, to try once more. */
export async function unsent(ctx: Context, id: string): Promise<void> {
  await ctx.docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, sent: doc.sent?.filter((nonce) => nonce !== id.split('.')[0]) }));
  await onCard(ctx, id, { status: 'draft' });
}
