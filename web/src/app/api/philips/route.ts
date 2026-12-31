import { z } from 'zod';
import { createContext } from '../../../server/context.ts';
import { ApiError, json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { connectPhilips, disconnectPhilips, philipsAccountState, requestPhilipsOtp } from '../../../server/philips.ts';
import { open } from '../../../server/session.ts';

export const runtime = 'nodejs';

/** Signed in only: connecting Philips is his, from his own session. The demo connects nothing. */
async function mine(req: Request) {
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para conectar Philips Air+.', { retry: false });
  return { ctx: createContext(store), headers };
}

/** How the connection is. Never a token, never the code. */
export const GET = route(async (req) => {
  const { ctx, headers } = await mine(req);
  return json(philipsAccountState(ctx.docs), { headers });
});

/**
 * «Conectar Philips Air+»: first Philips mails him a code (`otp`), then he
 * writes that code here (`connect`) and Helen exchanges it once for tokens
 * she keeps sealed. No password is ever asked and nothing is asked of Vercel.
 */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const body = await readJson(
    req,
    z.object({
      action: z.enum(['otp', 'connect']),
      email: z.string().trim().min(3).max(200),
      code: z.string().trim().max(12).optional(),
    }),
    4096,
  );
  const { ctx, headers } = await mine(req);
  if (body.action === 'otp') return json(await requestPhilipsOtp(ctx.docs, body.email), { headers });
  if (!body.code) throw new ApiError(400, 'internal', 'Escribe el código que Philips te ha mandado al correo.');
  return json(await connectPhilips(ctx.docs, body.email, body.code), { headers });
});

/** Forgets his Philips account. */
export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { ctx, headers } = await mine(req);
  await disconnectPhilips(ctx.docs);
  return json({ ok: true }, { headers });
});
