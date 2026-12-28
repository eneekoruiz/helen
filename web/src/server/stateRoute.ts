/** /api/state, apart from the route file so that it can be tested without Next. With POST the data of the demo comes from the browser. */
import { z } from 'zod';
import { createContext } from './context.ts';
import { json, readJson, requireSameOrigin, route } from './http.ts';
import { open } from './session.ts';
import { buildState } from './state.ts';
import { alive } from './reglas.ts';
import { heIsHere, tick } from './tick.ts';

const PATIENCE = 4000;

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
    // Opening her is a sign of life. The tablet on the wall is always open: it says nothing about him.
    const his = !/\/tablet\b/.test(req.headers.get('referer') ?? '');
    const hello = his ? heIsHere(ctx).catch(() => undefined) : undefined;
    // Worth a moment, not a blank page: if it takes longer, he finds it the next time he looks.
    if (hello) await Promise.race([hello, new Promise((resolve) => void setTimeout(resolve, PATIENCE).unref())]);
    const state = await buildState(ctx);
    if (!ctx.demo)
      later(async () => {
        await hello;
        if (his) await alive(ctx);
        await tick(ctx);
      });
    return json(state, { headers });
  });
