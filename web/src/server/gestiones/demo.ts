/** In the demo nothing leaves: the other side "answers" after his next message. */
import { MINUTE } from '../time.ts';
import type { ToolContext } from '../tool.ts';
import { settle } from './close.ts';
import { busyTimes, clashes } from './slots.ts';
import { readErrands, type Gestion } from './store.ts';

export async function advanceDemo(ctx: ToolContext): Promise<void> {
  if (!ctx.demo) return;
  for (const errand of readErrands(ctx.docs)) {
    // One by WhatsApp sits at needs_you (written, unsent): in the demo the other side answers anyway.
    if (errand.kind !== 'cita' || (errand.status !== 'waiting' && !(errand.status === 'needs_you' && errand.via === 'whatsapp'))) continue;
    if (errand.createdAt >= ctx.now.toISOString()) continue;
    const at = await firstFree(ctx, errand);
    // The other side "accepts" in the demo: the appointment is booked, nothing was sent anywhere.
    if (at) await settle(ctx, errand.id, at);
  }
}

/** The first half hour inside what was offered that is still free. */
async function firstFree(ctx: ToolContext, errand: Gestion): Promise<Date | null> {
  const half = 30 * MINUTE;
  for (const slot of errand.slots ?? []) {
    const busy = await busyTimes(ctx, new Date(slot.start), new Date(slot.end));
    for (let at = Math.ceil(Math.max(Date.parse(slot.start), ctx.now.getTime()) / half) * half; at + errand.duration * MINUTE <= Date.parse(slot.end); at += half)
      if (!clashes(busy, new Date(at), errand.duration)) return new Date(at);
  }
  return null;
}
