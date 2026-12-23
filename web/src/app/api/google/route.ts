import { z } from 'zod';
import { createContext } from '../../../server/context.ts';
import { disconnect, keepClient } from '../../../server/google/auth.ts';
import { signedIn } from '../../../server/google/page.ts';
import { json, readJson, requireSameOrigin, route } from '../../../server/http.ts';

export const runtime = 'nodejs';

const body = z.object({ email: z.string().max(254).optional() });

const keys = z.object({ id: z.string().trim().max(200).endsWith('.apps.googleusercontent.com', 'El ID de cliente acaba en apps.googleusercontent.com.'), secret: z.string().trim().min(10, 'Falta el secreto del cliente.').max(200) });

/** The two keys of his Google project. They are sealed as they arrive and never go back to the browser. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const found = await readJson(req, keys);
  const { store, headers } = await signedIn(req);
  await keepClient(req, createContext(store).docs, found);
  return json({ ok: true }, { headers });
});

/** Disconnects one of his accounts: Google forgets the permission and so does Helen. */
export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { email } = await readJson(req, body);
  const { store, headers } = await signedIn(req);
  await disconnect(createContext(store).docs, email);
  return json({ ok: true }, { headers });
});
