import { act, actionSchema } from '../../../server/actions.ts';
import { createContext } from '../../../server/context.ts';
import { DemoStore } from '../../../server/demo.ts';
import { json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { open } from '../../../server/session.ts';
import { z } from 'zod';

export const runtime = 'nodejs';
export const maxDuration = 30;

const body = actionSchema.and(z.object({ demo: z.unknown().optional() }));

/** What the buttons do. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { demo, ...request } = await readJson(req, body, 2_000_000);
  const { store, headers } = await open(req, demo);
  const items = await act(request, createContext(store));
  return json({ ok: true, ...(items ? { items } : {}), ...(store instanceof DemoStore ? { demo: store.seal() } : {}) }, { headers });
});
