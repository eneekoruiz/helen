import { z } from 'zod';
import { createContext } from '../../../server/context.ts';
import { env } from '../../../server/env.ts';
import { ApiError, json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { createKey, listKeys, removeKey } from '../../../server/keys.ts';
import { open } from '../../../server/session.ts';

export const runtime = 'nodejs';

/** Signed in: the demo has no keys. */
async function mine(req: Request) {
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para seguir.', { retry: false });
  return { ctx: createContext(store), headers };
}

export const GET = route(async (req) => {
  const { ctx, headers } = await mine(req);
  return json({ devices: listKeys(ctx.docs) }, { headers });
});

/** Makes a key, which is only seen this once. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { name } = await readJson(req, z.object({ name: z.string().trim().min(1).max(60) }), 4096);
  const { ctx, headers } = await mine(req);
  if (!env.channels) throw new ApiError(503, 'recordatorios', 'Para esto hacen falta RECORDATORIOS_EMAIL y RECORDATORIOS_PASSWORD en Vercel.', { retry: false });
  return json({ token: await createKey(ctx, name) }, { headers });
});

export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { id } = await readJson(req, z.object({ id: z.string().min(1).max(40) }), 4096);
  const { ctx, headers } = await mine(req);
  await removeKey(ctx.docs, id);
  return json({ ok: true }, { headers });
});
