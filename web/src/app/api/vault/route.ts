import { z } from 'zod';
import { VAULT_APP } from '../../../lib/contract.ts';
import { createContext, type Context } from '../../../server/context.ts';
import { ApiError, clientIp, json, limit, readJson, requireSameOrigin, route } from '../../../server/http.ts';
import { serviceStore } from '../../../server/recordatorios.ts';
import { open } from '../../../server/session.ts';
import { settle, settleSaved } from '../../../server/signups.ts';
import { drop, isCode, know, leave, pair, unlink, waiting } from '../../../server/vault.ts';
import { isVerifiedCard, verifiedLeft } from '../../../server/verifiedAccounts.ts';

export const runtime = 'nodejs';

/** Of all the pages in the world, only his manager can read what this answers. */
function forManager(response: Response): Response {
  response.headers.set('access-control-allow-origin', VAULT_APP);
  response.headers.set('access-control-allow-methods', 'GET, PUT, PATCH, DELETE');
  response.headers.set('access-control-allow-headers', 'authorization, content-type');
  response.headers.set('access-control-max-age', '86400');
  return response;
}

const refuse = (req: Request, message = 'Helen no reconoce este código. Crea otro en sus ajustes.'): never => {
  limit(`vault wrong ${clientIp(req)}`, 10, 600);
  throw new ApiError(401, 'signed_out', message, { retry: false });
};

/** The manager has no session: the code is all it brings. */
const withCode = (handler: (ctx: Context, code: string, req: Request) => Promise<Response>) => {
  const run = route(async (req) => {
    limit(`vault ${clientIp(req)}`, 60, 60);
    const code = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? '';
    // A wrong one never gets as far as his data.
    if (!isCode(code)) refuse(req);
    return handler(createContext(await serviceStore()), code, req);
  });
  return async (req: Request) => forManager(await run(req, undefined));
};

/** Only the public half fits here: with one letter of the other it is refused. */
const publicKey = z.strictObject({ key: z.strictObject({ kty: z.literal('RSA'), n: z.string().regex(/^[\w-]{342,683}$/), e: z.literal('AQAB') }) });

export const OPTIONS = async (): Promise<Response> => forManager(new Response(null, { status: 204 }));

export const PUT = withCode(async (ctx, code, req) => {
  const { key } = await readJson(req, publicKey, 2048);
  const result = await pair(ctx, code, key);
  if (result === 'taken') throw new ApiError(409, 'internal', 'Ese código ya está conectado con otra bóveda. Desconéctala en los ajustes de Helen y crea otro.', { retry: false });
  return result === 'ok' ? json({ ok: true }) : refuse(req, 'Ese código ya no vale. Crea otro en los ajustes de Helen.');
});

export const GET = withCode(async ({ docs }, code, req) => json({ packets: waiting(docs, code) ?? refuse(req) }));

/** Prints of the names, never the names. */
const known = z.strictObject({ salt: z.string().regex(/^[\w-]{16,64}$/), known: z.array(z.string().regex(/^[0-9a-f]{16}$/)).max(2000) });

export const PATCH = withCode(async (ctx, code, req) => {
  const { salt, known: prints } = await readJson(req, known, 48_000);
  if (!(await know(ctx.docs, code, { salt, prints }))) refuse(req);
  await settleSaved(ctx);
  return json({ ok: true });
});

export const DELETE = withCode(async ({ docs }, code, req) => {
  const body = await readJson(req, z.union([z.strictObject({ id: z.string().min(1).max(40) }), z.strictObject({ unlink: z.literal(true) }), z.strictObject({ known: z.literal(true) })]), 1024);
  if (!waiting(docs, code)) refuse(req);
  await ('id' in body ? drop(docs, body.id) : 'known' in body ? know(docs, code, undefined) : unlink(docs));
  return json({ ok: true });
});

const base64 = (min: number, max: number) => z.string().min(min).max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const sealed = z.strictObject({ card: z.string().min(1).max(40), since: z.iso.datetime(), key: base64(344, 684), iv: base64(16, 16), data: base64(24, 12_000) });

/** From his own browser, already locked. */
export const POST = route(async (req) => {
  requireSameOrigin(req);
  const { card, since, ...packet } = await readJson(req, sealed, 16_000);
  const { store, headers } = await open(req);
  if (store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para seguir.', { retry: false });
  const ctx = createContext(store);
  await leave(ctx, card, since, packet);
  // The card of an account seen in his mail, or of one already tried: saving it closes it.
  if (card.startsWith('signup-')) await settle(ctx, [card.slice(7)], 'have');
  if (isVerifiedCard(card)) await verifiedLeft(ctx, card);
  return json({ ok: true }, { headers });
});
