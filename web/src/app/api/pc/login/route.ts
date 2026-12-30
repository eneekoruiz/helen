import { z } from 'zod';
import { ApiError, clientIp, json, limit, readJson, route } from '../../../../server/http.ts';
import { ownerToken } from '../../../../server/identity.ts';
import { hasOwnDb } from '../../../../server/ownStore.ts';
import { signIn } from '../../../../server/session.ts';

export const runtime = 'nodejs';

/**
 * POST /api/pc/login: `helen conectar` signs the computer in through the same
 * door as the web, so nobody but him, and gets a session of Helen's own to
 * keep privately: it goes on working while Recordatorios does not answer.
 */
export const POST = route(async (req) => {
  limit(`pc-login ${clientIp(req)}`, 10, 600);
  const { email, password, code } = await readJson(
    req,
    z.object({ email: z.string().trim().min(3).max(254), password: z.string().min(1).max(500), code: z.string().max(20).transform((text) => text.replace(/\s/g, '')).optional() }),
    4096,
  );
  const token = await signIn(email, password, code);
  if (!token) throw new ApiError(401, 'signed_out', 'Tu cuenta pide un código de dos pasos.', { retry: false, extra: { needsCode: true } });
  return json({ ok: true, token: hasOwnDb() ? ownerToken(email) : token });
});
