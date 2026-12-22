import { examine } from '../../../server/doctor.ts';
import { json, route } from '../../../server/http.ts';
import { open } from '../../../server/session.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Why is she slow today? `?di=` a sentence to see what each model would do with it, and `con=` which ones. */
export const GET = route(async (req) => {
  const { searchParams } = new URL(req.url);
  const from = Date.now();
  const { store, headers } = await open(req);
  const opened = Date.now() - from;
  return json({ opened, ...(await examine(store, (searchParams.get('di') ?? 'qué tengo hoy').slice(0, 1000), searchParams.get('con'))) }, { headers });
});
