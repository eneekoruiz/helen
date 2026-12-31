import { z } from 'zod';
import { json, limit, readJson, requireSameOrigin, route } from '../../../../server/http.ts';
import { keepOwnPassword, ownPasswordState } from '../../../../server/session.ts';

export const runtime = 'nodejs';

/** Signed in only: whether her own door is seeded. Never a hash, never a password. */
export const GET = route(async (req) => {
  const { seeded, fromServer, headers } = await ownPasswordState(req);
  return json({ seeded, fromServer }, { headers });
});

/**
 * «Guardar mi contraseña de Helen», from a session that is already his:
 * seeds her own door without Recordatorios, and changes it afterwards.
 * Only the hash is kept, in her own database.
 */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  limit('own-password', 10, 600);
  const { password } = await readJson(req, z.object({ password: z.string().min(8, 'La contraseña de Helen necesita al menos 8 caracteres.').max(200) }), 4096);
  const { seeded, headers } = await keepOwnPassword(req, password);
  return json({ seeded }, { headers });
});
