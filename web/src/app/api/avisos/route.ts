import { nothingDue } from '../../../server/calm.ts';
import { createContext } from '../../../server/context.ts';
import { env } from '../../../server/env.ts';
import { ApiError, json, route } from '../../../server/http.ts';
import { hasOwnDb } from '../../../server/ownStore.ts';
import { serviceStore } from '../../../server/recordatorios.ts';
import { tick } from '../../../server/tick.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * The clock of Vercel (`vercel.json`), so that things also happen with every computer off. Nobody else can call it:
 * a function with that trigger has no address.
 */
export const POST = route(async () => {
  if (!(env.channels || hasOwnDb()) || (await nothingDue())) return json({ ok: true });
  try {
    await tick(createContext(await serviceStore(), { channel: 'cron' }));
  } catch (error) {
    // While he has everything closed there is nothing to do.
    if (!(error instanceof ApiError && error.code === 'locked')) throw error;
  }
  return json({ ok: true });
});
