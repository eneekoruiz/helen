import { z } from 'zod';
import { ApiError, clientIp, json, limit, readJson, route } from '../../../../server/http.ts';
import { ownLogin, seedIdentity } from '../../../../server/identity.ts';
import { hasOwnDb, ownStore } from '../../../../server/ownStore.ts';
import { login } from '../../../../server/recordatorios.ts';

export const runtime = 'nodejs';

/**
 * POST /api/pc/login: `helen conectar` signs the computer in with Helen's own
 * identity and gets her session token to keep privately. Recordatorios is
 * only the migration path: a password proved there seeds Helen's identity,
 * and from then on the computer never needs Recordatorios to identify itself.
 */
export const POST = route(async (req) => {
  limit(`pc-login ${clientIp(req)}`, 10, 600);
  const { email, password } = await readJson(
    req,
    z.object({ email: z.string().trim().min(3).max(254), password: z.string().min(1).max(500) }),
    4096,
  );
  const own = await ownLogin(email, password).catch(() => null);
  if (own) return json({ ok: true, token: own });
  let token: string;
  try {
    token = await login(email, password);
  } catch {
    throw new ApiError(401, 'signed_out', 'No he podido entrar. Revisa el correo y la contraseña de Helen.', { retry: false });
  }
  if (hasOwnDb()) {
    const store = ownStore();
    await store.load().then(() => seedIdentity(store, email, password, 'recordatorios')).catch(() => undefined);
    const { ownerToken } = await import('../../../../server/identity.ts');
    return json({ ok: true, token: ownerToken(email) });
  }
  return json({ ok: true, token });
});
