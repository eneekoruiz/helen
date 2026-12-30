import { createContext } from '../../../../server/context.ts';
import { env } from '../../../../server/env.ts';
import { ApiError, json, limit, requireSameOrigin, route } from '../../../../server/http.ts';
import { open } from '../../../../server/session.ts';
import { offer, OFFER_MINUTES, unlink } from '../../../../server/vault.ts';

export const runtime = 'nodejs';

async function mine(req: Request) {
  requireSameOrigin(req);
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para seguir.', { retry: false });
  return { ctx: createContext(store), headers };
}

/** A code to connect his manager. It is only seen this once. */
export const POST = route(async (req) => {
  const { ctx, headers } = await mine(req);
  if (!env.unattended) throw new ApiError(503, 'recordatorios', 'Para esto hacen falta RECORDATORIOS_EMAIL y RECORDATORIOS_PASSWORD en Vercel.', { retry: false });
  limit(`vault offer ${ctx.store.accountId}`, 10, 600);
  return json({ code: await offer(ctx), minutes: OFFER_MINUTES }, { headers });
});

export const DELETE = route(async (req) => {
  const { ctx, headers } = await mine(req);
  await unlink(ctx.docs);
  return json({ ok: true }, { headers });
});
