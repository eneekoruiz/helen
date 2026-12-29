import { z } from 'zod';
import { createContext } from '../../../server/context.ts';
import { ApiError, json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { connectMeross, disconnectMeross, merossAccountState } from '../../../server/meross.ts';
import { open } from '../../../server/session.ts';

export const runtime = 'nodejs';

/** Signed in only: connecting Meross is his, from his own session. The demo connects nothing. */
async function mine(req: Request) {
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para conectar Meross.', { retry: false });
  return { ctx: createContext(store), headers };
}

/** How the connection is. Never the password. */
export const GET = route(async (req) => {
  const { ctx, headers } = await mine(req);
  return json(merossAccountState(ctx.docs), { headers });
});

/**
 * «Conectar Meross»: his Meross email and password, over HTTPS to his own
 * Helen, who signs in once to check them and keeps them sealed. Nothing is
 * asked of Vercel and the password is never sent back.
 */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { email, password } = await readJson(req, z.object({ email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) }), 4096);
  const { ctx, headers } = await mine(req);
  return json(await connectMeross(ctx.docs, email, password), { headers });
});

/** Forgets his Meross account. */
export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { ctx, headers } = await mine(req);
  await disconnectMeross(ctx.docs);
  return json({ ok: true }, { headers });
});
