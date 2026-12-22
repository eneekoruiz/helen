import { z } from 'zod';
import { ApiError, clientIp, json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { login } from '../../../server/recordatorios.ts';
import { requireOwner, sessionCookie, sessionInfo, sessionStatus } from '../../../server/session.ts';

export const runtime = 'nodejs';

const credentials = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(500),
  code: z.string().transform((text) => text.replace(/\s/g, '')).optional(),
});

export const GET = route(async (req) => json(await sessionStatus(req)));

/** Signs in with his Recordatorios account. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  limit(`login ${clientIp(req)}`, 10, 600);
  const { email, password, code } = await readJson(req, credentials, 4096);
  let token: string;
  try {
    token = await login(email, password, code);
  } catch (error) {
    if (error instanceof ApiError && error.extra.twoFactorRequired && !code) return json({ needsCode: true });
    throw error;
  }
  requireOwner(token);
  return json(sessionInfo(req, token), { headers: { 'set-cookie': sessionCookie(req, token) } });
});

export const DELETE = route((req) => {
  requireSameOrigin(req);
  return json(sessionInfo(req, null), { headers: { 'set-cookie': sessionCookie(req, null) } });
});
