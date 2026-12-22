/**
 * Errands: appointments, messages, groceries and websites Helen sorts out with someone else.
 * `handleErrandReply`, `handleErrandResult` and `watchedNumbers` are the hooks of `/api/pc`; `tickErrands` of the
 * heartbeat; `advanceDemo` of a demo turn; `offerFor` of the reminders; `callsEnabled` of `features.calls`;
 * `cancelErrand` of the cancel button.
 */
import type { HelenTool, ToolContext } from '../tool.ts';
import { appointmentTools } from './appointments.ts';
import { tell } from './close.ts';
import { contactTool } from './contacts.ts';
import { slotsTool } from './slots.ts';
import { expired, expireErrands, isOpen, readErrands } from './store.ts';
import { webTools } from './web.ts';

export { handleErrandReply } from './appointments.ts';
export { callsEnabled } from './calls.ts';
export { offerFor, type Offer } from './cycles.ts';
export { cancelErrand } from './store.ts';
export { advanceDemo } from './demo.ts';
export { handleErrandResult } from './web.ts';

export const gestionesTools: HelenTool[] = [contactTool, slotsTool, ...appointmentTools, ...webTools];

/** Numbers (E.164) with an errand open, so the PC reports what they answer. */
export function watchedNumbers(ctx: ToolContext): string[] {
  const open = readErrands(ctx.docs).filter((e) => e.via === 'whatsapp' && isOpen(e) && !expired(e, ctx.now) && e.sent > 0);
  return [...new Set(open.flatMap((e) => (e.contact?.phone ? [e.contact.phone] : [])))];
}

/** Drops what has been open for five days and says so. Safe to call as often as wanted. */
export async function tickErrands(ctx: ToolContext): Promise<void> {
  for (const errand of await expireErrands(ctx.docs, ctx.now)) await tell(ctx, errand, errand.title, errand.detail);
}
