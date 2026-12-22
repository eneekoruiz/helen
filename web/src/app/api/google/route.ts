import { createContext } from '../../../server/context.ts';
import { disconnect } from '../../../server/google/auth.ts';
import { signedIn } from '../../../server/google/page.ts';
import { json, requireSameOrigin, route } from '../../../server/http.ts';

export const runtime = 'nodejs';

/** Disconnects: Google forgets the permission and so does Helen. */
export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { store, headers } = await signedIn(req);
  await disconnect(createContext(store).docs);
  return json({ ok: true }, { headers });
});
