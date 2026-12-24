/** A message he sees, retouches and sends with one tap. Sent exactly as shown, and never twice. */
import type { Draft } from '../../lib/contract.ts';
import { own, type Context } from '../context.ts';
import { newId, same, sign } from '../crypto.ts';
import { NO_CHAT } from '../docs.ts';
import { ToolError, type ToolContext } from '../tool.ts';
import { wrote } from '../whatsapp.ts';
import { accounts, as, ownerOf } from './accounts.ts';
import { GoogleError, NO_GOOGLE } from './auth.ts';
import { isAddress, mime, sendRaw, thread } from './gmail.ts';

const DAYS_30 = 30 * 86_400_000;
/** As far as a link with everything written still works. */
export const MAX_BODY = 3000;

export const isPhone = (text: string): boolean => /^\+[1-9]\d{7,14}$/.test(text);
/** "600 11 22 33" is a Spanish number; anything else needs its prefix. */
export const phoneOf = (text: string): string => text.replace(/[\s().-]/g, '').replace(/^00/, '+').replace(/^(?=[6789]\d{8}$)/, '+34');

type Signed = Pick<Draft, 'via' | 'to' | 'from' | 'thread'>;
/** Ties a draft to his account, who it goes to, who from and its thread: none of those can be swapped on the way back. */
const seal = (account: string, nonce: string, until: string, { via, to, from, thread: id }: Signed) => sign('draft', JSON.stringify([account, nonce, until, via, to, id ?? '', ...(from ? [from] : [])]));

const pcWithWhatsApp = (ctx: Context) => ctx.pc.state().find((device) => device.online && device.tools.includes('whatsapp'));

export function linkFor({ via, to, subject, body }: Pick<Draft, 'via' | 'to' | 'subject' | 'body'>): string {
  const text = encodeURIComponent(body);
  if (via === 'whatsapp') return `https://wa.me/${to.replace(/\D/g, '')}?text=${text}`;
  return `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject ?? '')}&body=${text}`;
}

export function makeDraft(ctx: Context, given: Pick<Draft, 'via' | 'to' | 'toName' | 'options' | 'from' | 'subject' | 'body' | 'thread'>): Draft {
  const from = given.via === 'gmail' ? (given.from ?? accounts(ctx.docs)[0]?.email) : undefined;
  const { options: _, from: __, ...rest } = given;
  const fields = { ...rest, ...(from ? { from } : {}), ...(given.options?.length && !given.to ? { options: given.options } : {}) };
  const nonce = newId();
  const until = (ctx.now.getTime() + DAYS_30).toString(36);
  const direct = !ctx.demo && fields.to !== '' && (fields.via === 'gmail' ? ctx.google === 'connected' : Boolean(pcWithWhatsApp(ctx)));
  return { ...fields, id: `${nonce}.${until}.${seal(ctx.store.accountId, nonce, until, fields)}`, direct, link: linkFor(fields), status: 'draft' };
}

/** It is the draft she showed him, as she wrote it. */
function check(ctx: Context, draft: Draft): string {
  const [nonce = '', until = '', signature] = draft.id.split('.');
  if (!same(signature, seal(ctx.store.accountId, nonce, until, draft)) || parseInt(until, 36) < ctx.now.getTime()) throw new ToolError('Ese borrador ya no vale. Pídemelo otra vez.');
  return nonce;
}

/** He has chosen on the card who it goes to, or which of his accounts it goes out from. */
export async function readdress(ctx: Context, draft: Draft, { to, name, from }: { to?: string; name?: string; from?: string }): Promise<Draft> {
  check(ctx, draft);
  const mail = draft.via === 'gmail';
  const said = to?.trim();
  const address = said === undefined ? draft.to : mail ? said.toLowerCase() : phoneOf(said);
  if (said !== undefined && !(mail ? isAddress(address) : isPhone(address))) throw new ToolError(mail ? 'Eso no es una dirección de correo completa.' : 'Eso no es un teléfono completo.');
  if (from && !ownerOf(ctx.docs, from)) throw new ToolError('Esa cuenta no está conectada.');
  const { id, status: _, direct: __, link: ___, options: ____, ...rest } = draft;
  const made = makeDraft(ctx, { ...rest, to: address, toName: said === undefined ? draft.toName : name || draft.toName, ...(from ? { from } : {}), ...(from && from !== draft.from ? { thread: undefined } : {}) });
  await onCard(ctx, id, { options: undefined, ...made });
  return made;
}

/** What the button does. The tap is his permission; what is checked here is that it is the draft she showed him. */
export async function sendDraft(draft: Draft, context: ToolContext): Promise<void> {
  const ctx = own(context);
  if (ctx.demo) throw new ToolError('En la demo no se envía nada.');
  const nonce = check(ctx, draft);
  const body = draft.body.trim();
  const subject = draft.subject?.trim() ?? '';
  const mail = draft.via === 'gmail';
  if (!body) throw new ToolError('El mensaje está vacío.');
  if (mail ? !isAddress(draft.to) : !isPhone(draft.to)) throw new ToolError(mail ? 'Esa dirección de correo no es válida.' : 'Ese número no es válido.');
  if (/[\r\n\0]/.test(subject)) throw new ToolError('El asunto no puede tener saltos de línea.');
  if (mail && ctx.google !== 'connected') throw new ToolError('Google no está conectado. Ábrelo en tu correo, que va escrito.');
  const owner = draft.from ? ownerOf(ctx.docs, draft.from) : undefined;
  if (mail && draft.from && !owner) throw new ToolError('La cuenta desde la que iba a salir ya no está conectada. Elige otra.');
  if (!mail && !pcWithWhatsApp(ctx)) throw new ToolError('No hay ningún ordenador encendido con WhatsApp. Ábrelo en WhatsApp, que va escrito.');

  // Claimed before it goes out: a second tap, or another tab, finds it taken.
  let taken = false;
  await ctx.docs.update('google', NO_GOOGLE, (doc) => {
    taken = Boolean(doc.sent?.includes(nonce));
    return taken ? doc : { ...doc, sent: [...(doc.sent ?? []), nonce].slice(-200) };
  });
  if (taken) throw new ToolError('Ese mensaje ya lo he enviado.');

  try {
    if (!mail) await wrote(ctx, { phone: draft.to, name: draft.toName, text: body, job: await ctx.pc.enqueue({ kind: 'whatsapp', to: draft.to, text: body, errand: draft.id }, { tell: true }) });
    else {
      const its = as(ctx.docs, owner?.email);
      const last = draft.thread ? (await thread(its, draft.thread, false)).messages.at(-1) : undefined;
      // Its own address goes by itself; another way of signing has to be said.
      await sendRaw(its, mime(draft.to, subject, body, last, draft.from === owner?.email ? undefined : draft.from), draft.thread);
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
