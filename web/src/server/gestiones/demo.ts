/** In the demo nothing leaves: the other side "answers" after his next message. */
import { MINUTE } from '../time.ts';
import type { ToolContext } from '../tool.ts';
import { resolve } from './appointments.ts';
import { handBack } from './close.ts';
import { busyTimes, clashes } from './slots.ts';
import { changeErrand, readErrands, type Gestion } from './store.ts';

export async function advanceDemo(ctx: ToolContext): Promise<void> {
  if (!ctx.demo) return;
  for (const errand of readErrands(ctx.docs)) {
    if (errand.status !== 'waiting' && !(errand.status === 'active' && errand.via === 'navegador')) continue;
    if (errand.createdAt >= ctx.now.toISOString()) continue;
    const at = errand.kind === 'cita' ? await firstFree(ctx, errand) : null;
    if (at) {
      await resolve(ctx, errand, [at], 'Sí, a esa hora te apunto (respuesta inventada de la demo)');
    } else if (errand.kind === 'compra') {
      const added = (errand.items ?? []).map((name) => ({ name, product: `${name} Hacendado`, price: 1.8 }));
      await handBack(ctx, errand.id, `Demo: carro lleno con ${added.length} productos inventados. Aquí pagarías tú.`, {
        basket: { added, missing: [], total: Math.round(added.length * 180) / 100 },
      });
    } else await changeErrand(ctx.docs, errand.id, ctx.now, () => ({ status: 'done', detail: 'Demo: hecho de mentira, no se ha abierto ninguna web.' }));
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
