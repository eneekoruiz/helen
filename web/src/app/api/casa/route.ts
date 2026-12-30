import type { House } from '../../../lib/casa.ts';
import type { Context } from '../../../server/context.ts';
import { homeDone, homeOrder, listHome, runHome, waitingToGoOff } from '../../../server/homeDevices.ts';
import { json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { mine } from '../../../server/session.ts';
import { isOff } from '../../../server/switches.ts';
import { ToolError } from '../../../server/tool.ts';

export const runtime = 'nodejs';
export const maxDuration = 30;

async function house(req: Request): Promise<{ ctx: Context; headers: Headers }> {
  const his = await mine(req);
  if (isOff(his.ctx, 'casa_conectada')) throw new ToolError('La casa conectada está apagada. Se enciende en Control, en Funciones.');
  return his;
}
const offAt = (ctx: Context, entityId: string): string | undefined => waitingToGoOff(ctx.docs).find((timer) => timer.entityId === entityId)?.offAt;

/** What there is at home and how each thing is at this moment. */
export const GET = route(async (req) => {
  const { ctx, headers } = await house(req);
  const { devices, failures } = await listHome(ctx, { live: true });
  return json({ devices: devices.map((device) => ({ ...device, offAt: offAt(ctx, device.entityId) })), failures } satisfies House, { headers });
});

/** His own tap is his yes. The limits of what heats and the switch-off by itself are the same as when he says it. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const order = await readJson(req, homeOrder.strict(), 2048);
  const { ctx, headers } = await house(req);
  limit(`casa ${ctx.store.accountId}`, 60, 60);
  const done = await runHome(ctx, 'eneko', order);
  return json({ device: { ...done.device, offAt: done.timer?.offAt }, said: homeDone(done, order, ctx.timeZone) }, { headers });
});
