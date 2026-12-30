import { z } from 'zod';
import { clientIp, json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { enter, leave, sessionStatus, signIn } from '../../../server/session.ts';

export const runtime = 'nodejs';

const credentials = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(500),
  code: z.string().transform((text) => text.replace(/\s/g, '')).optional(),
});

export const GET = route(async (req) => {
  const { info, headers } = await sessionStatus(req);
  return json(info, { headers });
});

export const POST = route(async (req) => {
  requireSameOrigin(req);
  limit(`login ${clientIp(req)}`, 10, 600);
  const { email, password, code } = await readJson(req, credentials, 4096);
  const token = await signIn(email, password, code);
  if (!token) return json({ needsCode: true });
  const { info, headers } = await enter(req, token);
  return json(info, { headers });
});

export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { info, headers } = await leave(req);
  return json(info, { headers });
});
