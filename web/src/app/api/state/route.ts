import { z } from 'zod';
import { createContext } from '../../../server/context.ts';
import { json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { open } from '../../../server/session.ts';
import { buildState } from '../../../server/state.ts';

export const runtime = 'nodejs';
export const maxDuration = 30;

async function answer(req: Request, demo?: unknown): Promise<Response> {
  const { store, headers } = await open(req, demo);
  return json(await buildState(createContext(store)), { headers });
}

export const GET = route((req) => answer(req));

/** The same for the state of the demo, which comes from the browser. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { demo } = await readJson(req, z.object({ demo: z.unknown().optional() }), 2_000_000);
  return answer(req, demo);
});
