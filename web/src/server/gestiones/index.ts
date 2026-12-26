/**
 * Errands: appointments, messages, groceries and websites Helen sorts out with someone else.
 * `handleErrandResult` is the hook of `/api/pc`; `tickErrands` of the
 * heartbeat; `advanceDemo` of a demo turn; `offerFor` of the reminders; `callsEnabled` of `features.calls`;
 * `cancelErrand` of the cancel button.
 */
import type { HelenTool, ToolContext } from '../tool.ts';
import { appointmentTools } from './appointments.ts';
import { tell } from './close.ts';
import { contactTool } from './contacts.ts';
import { slotsTool } from './slots.ts';
import { expireErrands } from './store.ts';
import { webTools } from './web.ts';

export { callsEnabled } from './calls.ts';
export { offerFor, type Offer } from './cycles.ts';
export { cancelErrand } from './store.ts';
export { advanceDemo } from './demo.ts';
export { handleErrandResult } from './web.ts';

export const gestionesTools: HelenTool[] = [contactTool, slotsTool, ...appointmentTools, ...webTools];

/** Drops what has been open for five days and says so. Safe to call as often as wanted. */
export async function tickErrands(ctx: ToolContext): Promise<void> {
  for (const errand of await expireErrands(ctx.docs, ctx.now)) await tell(ctx, errand, errand.title, errand.detail);
}
