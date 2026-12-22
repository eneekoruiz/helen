/** /api/state, apart from the route file so that it can be tested without Next. With POST the data of the demo comes from the browser. */
import { z } from 'zod';
import { createContext } from './context.ts';
import { json, readJson, requireSameOrigin, route } from './http.ts';
import { open } from './session.ts';
import { buildState } from './state.ts';
import { tick } from './tick.ts';

/** Looking also winds the clock, once he has his answer. */
export const stateRoute = (later: (job: () => Promise<void>) => void) =>
  route(async (req) => {
    let demo: unknown;
    if (req.method === 'POST') {
      requireSameOrigin(req);
      ({ demo } = await readJson(req, z.object({ demo: z.unknown().optional() }), 2_000_000));
    }
    const { store, headers } = await open(req, demo);
    const ctx = createContext(store);
    const state = await buildState(ctx);
    if (!ctx.demo) later(() => tick(ctx));
    return json(state, { headers });
  });
