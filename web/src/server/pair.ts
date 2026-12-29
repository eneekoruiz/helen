/** A computer joins without his password: the web gives a code, he writes it there, and that computer gets his session. */
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { leave, take } from './calm.ts';
import type { Context } from './context.ts';
import { NO_PC } from './docs.ts';
import { ApiError, clientIp, json, limit, readJson, route } from './http.ts';
import { env } from './env.ts';
import { ownerToken } from './identity.ts';
import { hasOwnDb } from './ownStore.ts';
import { RemoteStore } from './recordatorios.ts';
import { MINUTE } from './time.ts';
import { ToolError } from './tool.ts';

/** Without the ones that are mistaken for others when they are copied by hand. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LIFE = 10 * MINUTE;

export async function pairCode({ store, docs }: Context): Promise<string> {
  const legacy = store instanceof RemoteStore ? store.token : null;
  if (!legacy && !hasOwnDb()) throw new ToolError('En el modo de prueba no se conectan ordenadores.');
  const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  // One with an older program does not say that it is back: asking for a code is wanting them all in.
  await docs.update('pc', NO_PC, ({ left: _, ...doc }) => doc);
  // Helen's own session for the computer; Recordatorios only when there is
  // no own database yet. Identity is Helen's, tasks are the integration.
  const token = hasOwnDb() ? ownerToken(env.ownerEmail ?? (store instanceof RemoteStore ? store.email : '')) : legacy!;
  await leave(`pair ${code}`, { token, until: Date.now() + LIFE });
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** POST /api/pc/pair. It has no session: the code is what proves that it is his. It works once. */
export const pairRoute = route(async (req) => {
  limit(`pair ${clientIp(req)}`, 10, 600);
  const { code } = await readJson(req, z.object({ code: z.string().max(20) }), 1000);
  const found = await take<{ token: string; until: number }>(`pair ${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
  if (!found || found.until < Date.now()) throw new ApiError(404, 'signed_out', 'Ese código no vale o ha caducado. Pide otro en Control, en Ordenadores.', { retry: false });
  return json({ ok: true, token: found.token });
});
