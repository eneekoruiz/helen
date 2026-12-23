import { z } from 'zod';
import type { AppAddress } from '../../../lib/contract.ts';
import { env } from '../../../server/env.ts';
import { json, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { account, renewal } from '../../../server/session.ts';

export const runtime = 'nodejs';

/** Where in his app. With anything else it opens as always. */
const PLACE = /^(?:hoy|calendario|gimnasio|peso|animo|habitos|(?:lista|tarea):[\w.:-]+)$/;

/**
 * The address that opens his app over Helen, already signed in: it carries a pass that lasts a minute, never his
 * session. `inside` is false when that Recordatorios does not give passes yet: then it goes in a tab of its own.
 */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { ir = '' } = await readJson(req, z.object({ ir: z.string().max(250).optional() }), 4096);
  const store = account(req);
  const pass = await store.pass();
  const url = pass ? `${env.recordatoriosUrl}/?en=helen#pase=${encodeURIComponent(pass)}${PLACE.test(ir) ? `&ir=${ir}` : ''}` : env.recordatoriosUrl;
  return json({ url, inside: pass !== null } satisfies AppAddress, { headers: renewal(req, store) });
});
