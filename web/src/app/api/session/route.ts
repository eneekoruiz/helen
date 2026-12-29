import { z } from 'zod';
import { ApiError, clientIp, json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { login } from '../../../server/recordatorios.ts';
import { ownLogin, seedIdentity } from '../../../server/identity.ts';
import { hasOwnDb, ownStore } from '../../../server/ownStore.ts';
import { enter, leave, sessionStatus } from '../../../server/session.ts';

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

/** Signs in with Helen's own identity; Recordatorios is only the migration path. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  limit(`login ${clientIp(req)}`, 10, 600);
  const { email, password, code } = await readJson(req, credentials, 4096);
  const own = await ownLogin(email, password).catch(() => null);
  if (own) {
    const { info, headers } = await enter(req, own);
    return json(info, { headers });
  }
  let token: string;
  try {
    token = await login(email, password, code);
    // He just proved this password: seed Helen's own identity with it, so
    // the next entry never needs Recordatorios (or Neon) again.
    if (hasOwnDb()) {
      const store = ownStore();
      await store.load().then(() => seedIdentity(store, email, password, 'recordatorios')).catch(() => undefined);
    }
  } catch (error) {
    if (error instanceof ApiError && error.extra.twoFactorRequired && !code) return json({ needsCode: true });
    throw error;
  }
  const { info, headers } = await enter(req, token);
  return json(info, { headers });
});

export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { info, headers } = await leave(req);
  return json(info, { headers });
});
