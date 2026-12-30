import { z } from 'zod';
import { json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { connectMeross, disconnectMeross, merossAccountState } from '../../../server/meross.ts';
import { mine } from '../../../server/session.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** How the connection is. Never the password. */
export const GET = route(async (req) => {
  const { ctx, headers } = await mine(req);
  return json(merossAccountState(ctx.docs), { headers });
});

/**
 * «Conectar Meross»: his Meross email and password, over HTTPS to his own
 * Helen, who signs in once to check them and keeps them sealed. Nothing is
 * asked of Vercel and the password is never sent back. `needsCode`: his
 * account has a second step, and it is sent again with the code.
 */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { email, password, code } = await readJson(req, z.object({ email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200), code: z.string().trim().max(12).optional() }), 4096);
  const { ctx, headers } = await mine(req);
  // Meross blocks an account that knocks too often, and for hours.
  limit(`meross ${ctx.store.accountId}`, 8, 3600);
  return json(await connectMeross(ctx.docs, email, password, code), { headers });
});

/** Forgets his Meross account. */
export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { ctx, headers } = await mine(req);
  await disconnectMeross(ctx.docs);
  return json({ ok: true }, { headers });
});
