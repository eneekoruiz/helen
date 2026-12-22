import { createContext } from '../../../server/context.ts';
import { same } from '../../../server/crypto.ts';
import { env } from '../../../server/env.ts';
import { ApiError, json, route } from '../../../server/http.ts';
import { serviceStore } from '../../../server/recordatorios.ts';
import { tick } from '../../../server/tick.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** What the scheduled workflow calls, so that things also happen with every computer off. Its log is public: it says nothing of his. */
export const GET = route(async (req) => {
  if (!env.cronSecret || !same(req.headers.get('authorization'), `Bearer ${env.cronSecret}`)) throw new ApiError(401, 'signed_out', 'Falta la clave de los avisos.', { retry: false });
  await tick(createContext(await serviceStore(), { channel: 'cron' }));
  return json({ ok: true });
});
