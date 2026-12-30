import { z } from 'zod';
import { createContext } from '../../../server/context.ts';
import { env } from '../../../server/env.ts';
import { ApiError, json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { AGENT_SCOPES, createAgentKey, createKey, keyEnds, listKeys, removeKey } from '../../../server/keys.ts';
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
  return json({ devices: listKeys(ctx.docs).map((key) => ({ ...key, expiresAt: keyEnds(key) })) }, { headers });
});

/** Makes a key, which is only seen this once. With `agent`, a scoped key for an outside agent instead of a device. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { name, agent } = await readJson(
    req,
    z.object({
      name: z.string().trim().min(1).max(60),
      agent: z
        .object({
          scopes: z.array(z.enum(AGENT_SCOPES)).min(1).max(AGENT_SCOPES.length),
          expiresDays: z.number().int().min(1).max(365).optional(),
          dailyBudget: z.number().int().min(1).max(1000).optional(),
          person: z.string().trim().min(1).max(60).optional(),
        })
        .optional(),
    }),
    4096,
  );
  const { ctx, headers } = await mine(req);
  // An agent key is his to make from his own session: it does not wait for the channel account in Vercel.
  if (!agent && !env.unattended) throw new ApiError(503, 'recordatorios', 'Para esto hacen falta RECORDATORIOS_EMAIL y RECORDATORIOS_PASSWORD en Vercel.', { retry: false });
  return json({ token: agent ? await createAgentKey(ctx, name, agent) : await createKey(ctx, name) }, { headers });
});

export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { id } = await readJson(req, z.object({ id: z.string().min(1).max(40) }), 4096);
  const { ctx, headers } = await mine(req);
  await removeKey(ctx.docs, id);
  return json({ ok: true }, { headers });
});
