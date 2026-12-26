/** GET /api/export: everything of his in one file, apart from the route file so that it can be tested without Next. */
import { exportAll } from './backup.ts';
import { createContext } from './context.ts';
import { requireSameOrigin, route } from './http.ts';
import { open } from './session.ts';
import { dayOf } from './time.ts';

export const exportRoute = route(async (req) => {
  requireSameOrigin(req);
  const { store, headers } = await open(req);
  const ctx = createContext(store);
  const file = await exportAll(ctx);
  const out = new Headers(headers);
  out.set('content-type', 'application/json; charset=utf-8');
  out.set('content-disposition', `attachment; filename="ellen-export-${dayOf(ctx.now, ctx.timeZone)}.json"`);
  out.set('cache-control', 'no-store');
  return new Response(JSON.stringify(file, null, 2), { headers: out });
});
