/** Ending an errand well, or handing the decision back to him. */
import type { Turn } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { newId } from '../crypto.ts';
import { clock, dayOf, longDay, MINUTE } from '../time.ts';
import type { Ask, Notice, ToolContext } from '../tool.ts';
import { changeErrand, type Gestion } from './store.ts';

/** "el jueves 24 de diciembre a las 17:00". */
export const sayDate = (at: Date, ctx: ToolContext): string =>
  `el ${longDay(dayOf(at, ctx.timeZone), dayOf(ctx.now, ctx.timeZone))} a las ${clock(at, ctx.timeZone)}`;

export const tell = (ctx: ToolContext, errand: Gestion, title: string, text: string, buttons?: Notice['buttons']): Promise<boolean> =>
  ctx.notify({ id: `errand-${errand.id}-${errand.status}-${errand.sent}-${errand.received}-${errand.calls?.length ?? 0}`, title, text, ...(buttons ? { buttons } : {}), sensitive: true });

/** The appointment is agreed: it goes to his calendar, he is told and the errand is over. */
export async function settle(ctx: ToolContext, id: string, at: Date): Promise<Gestion | null> {
  const when = sayDate(at, ctx);
  const done = await changeErrand(ctx.docs, id, ctx.now, () => ({ status: 'done', at: at.toISOString(), detail: `Cerrada para ${when}.` }));
  if (!done) return null;
  const who = done.contact?.name;
  let saved = 'Te la he apuntado.';
  try {
    await ctx.calendar.add({
      title: who ? `Cita con ${who}: ${done.reason}` : done.title,
      start: at.toISOString(),
      end: new Date(at.getTime() + done.duration * MINUTE).toISOString(),
    });
  } catch (error) {
    console.error('[helen] appointment not saved:', error instanceof Error ? error.message : 'unknown');
    saved = 'No he podido apuntarla: apúntala tú.';
  }
  await tell(ctx, done, 'Cita cerrada', `${who ?? done.title}: ${when}. ${saved}`);
  return done;
}

/**
 * Something only he can decide, asked outside a conversation: it goes to the chat as a signed proposal and to his phone.
 * The words kept in the chat are hers, never the other side's.
 */
export async function askHim(ctx: ToolContext, errand: Gestion, ask: Ask): Promise<void> {
  // Imported when needed: the chat imports the tools, and the tools import this.
  const { propose, remember } = await import('../chat.ts');
  const context = own(ctx);
  const turn: Turn = { id: newId(), at: ctx.now.toISOString(), channel: 'cron', role: 'helen', text: ask.question };
  const user: Turn = { ...turn, id: newId(), role: 'user', text: '' };
  const pending = propose({ minutes: 24 * 60, ...ask }, turn.id, context);
  await remember(context, { user, turn, pending: [pending], tokens: 0 });
  await tell(ctx, errand, ask.question, ask.detail ?? errand.detail, [
    { label: ask.confirm, confirm: { id: pending.id, ok: true } },
    { label: ask.cancel, confirm: { id: pending.id, ok: false } },
  ]);
}

/** Leaves it on his side with a plain sentence of why. */
export async function handBack(ctx: ToolContext, id: string, detail: string, extra: Partial<Gestion> = {}): Promise<Gestion | null> {
  const errand = await changeErrand(ctx.docs, id, ctx.now, () => ({ ...extra, status: 'needs_you', detail }));
  if (errand) await tell(ctx, errand, errand.title, detail);
  return errand;
}
