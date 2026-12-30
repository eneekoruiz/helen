import { z } from 'zod';
import { connectHomeAssistant, disconnectHomeAssistant, homeAssistantIsHis, homeAssistantReady } from '../../../server/hogar.ts';
import { json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { mine } from '../../../server/session.ts';

export const runtime = 'nodejs';
export const maxDuration = 30;

/** How the connection is. Never the token. */
export const GET = route(async (req) => {
  const { ctx, headers } = await mine(req);
  const { ready, url } = homeAssistantReady(ctx);
  const connected = homeAssistantIsHis(ctx.docs);
  return json({ connected, ...(ready ? { url } : {}), fromServer: ready && !connected }, { headers });
});

/** «Conectar Home Assistant»: its address and a long-lived token. She tries them once and keeps them sealed. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { url, token } = await readJson(req, z.object({ url: z.string().trim().min(3).max(300), token: z.string().trim().min(10).max(1000) }), 4096);
  const { ctx, headers } = await mine(req);
  limit(`home assistant ${ctx.store.accountId}`, 20, 600);
  return json(await connectHomeAssistant(ctx, url, token), { headers });
});

/** Forgets its address and its token. */
export const DELETE = route(async (req) => {
  requireSameOrigin(req);
  const { ctx, headers } = await mine(req);
  await disconnectHomeAssistant(ctx);
  return json({ ok: true }, { headers });
});
