import { nothingDue } from '../../../server/calm.ts';
import { createContext } from '../../../server/context.ts';
import { env } from '../../../server/env.ts';
import { json, route } from '../../../server/http.ts';
import { serviceStore } from '../../../server/recordatorios.ts';
import { tick } from '../../../server/tick.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * The clock of Vercel (`vercel.json`), so that things also happen with every computer off. Nobody else can call it:
 * a function with that trigger has no address.
 */
export const POST = route(async () => {
  if (env.channels && !(await nothingDue())) await tick(createContext(await serviceStore(), { channel: 'cron' }));
  return json({ ok: true });
});
