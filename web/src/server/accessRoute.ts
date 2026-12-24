/** /api/access: who can come in and how. Apart from the route file so that it can be tested without Next. */
import { z } from 'zod';
import type { AccessInfo, AccessRequest, FaceChallenge, LockedWhy } from '../lib/contract.ts';
import { AFTER, closed, closeOthers, closePlace, NO_ACCESS, placeName, readAccess, reopen, shut } from './access.ts';
import { changeCode, recover, sealAll, sealing, unsealAll } from './cipher.ts';
import { createContext } from './context.ts';
import { seal, unseal } from './crypto.ts';
import { env } from './env.ts';
import { added, newChallenge, proved } from './faces.ts';
import { ApiError, clientIp, json, limit, origin, readJson, requireSameOrigin, route } from './http.ts';
import { again, asked, askedCookie, forgotten, knock, seenCookie, type Visitor } from './session.ts';

const id = z.string().regex(/^[\w-]{4,1400}$/);
const raw = (max: number) => z.string().min(16).max(max).regex(/^[\w-]+$/);
export const accessSchema = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('reto'), para: z.enum(['poner', 'abrir']) }),
  z.strictObject({ do: z.literal('poner'), id, key: raw(1200), client: raw(4000), auth: raw(6000) }),
  z.strictObject({ do: z.literal('abrir'), id, client: raw(4000), auth: raw(6000), signature: raw(1200) }),
  z.strictObject({ do: z.literal('minutos'), after: z.int().min(1).max(24 * 60) }),
  z.strictObject({ do: z.enum(['quitar', 'cerrar']), id }),
  z.strictObject({ do: z.enum(['cerrar_las_demas', 'cerrar_todo', 'reabrir', 'cifrar', 'otro_codigo', 'descifrar']) }),
  z.strictObject({ do: z.literal('recuperar'), code: z.string().max(60) }),
]);
const _same: (request: AccessRequest) => z.input<typeof accessSchema> = (request) => request;
void _same;

/** What can be done from outside, by what keeps him there. */
const FROM_OUTSIDE: Record<LockedWhy, ReadonlyArray<AccessRequest['do']>> = { cara: ['reto', 'abrir', 'cerrar_todo'], todo: ['reabrir'], llave: ['recuperar'] };

function info({ store, session }: Visitor): AccessInfo {
  const { places, faces = [], after = AFTER } = readAccess(store);
  const locked = sealing(store);
  return {
    places: places.map((place) => ({ ...place, ...(place.id === session.id ? { here: true as const } : {}) })).sort((a, b) => Number(Boolean(b.here)) - Number(Boolean(a.here)) || b.seen.localeCompare(a.seen) || b.at.localeCompare(a.at)),
    faces: faces.map(({ id, name, at }) => ({ id, name, at })),
    after,
    ...(locked ? { sealed: locked.at } : {}),
  };
}

export const readAccessRoute = route(async (req) => {
  const visitor = await knock(req);
  if (visitor.why) throw closed(visitor.why);
  return json(info(visitor), { headers: visitor.headers });
});

export const accessRoute = route(async (req) => {
  requireSameOrigin(req);
  const request = await readJson(req, accessSchema, 24_000);
  const visitor = await knock(req);
  const { store, session, why, headers } = visitor;
  if (why && (!FROM_OUTSIDE[why].includes(request.do) || (request.do === 'reto' && request.para !== 'abrir'))) throw closed(why);
  limit(`access ${store.accountId}`, 60, 600);
  const ctx = createContext(store);
  const { docs, now } = ctx;
  const here = origin(req);
  const { faces = [], after = AFTER } = readAccess(store);
  const answer = (body: object = info(visitor)) => json({ ok: true, ...body }, { headers });
  /** What this browser was asked a moment ago, for that and nothing else. It is worth one answer. */
  const wanted = (para: 'poner' | 'abrir') => {
    const found = unseal<{ challenge: string; para: string }>('face', asked(req));
    headers.append('set-cookie', askedCookie(req, '', 0));
    if (found?.para !== para) throw new ApiError(400, 'internal', 'Ha pasado demasiado tiempo. Prueba otra vez.', { retry: false });
    return { challenge: found.challenge, origin: here };
  };
  if (!session.id) throw new ApiError(409, 'internal', 'Recarga la página y prueba otra vez.', { retry: false });

  switch (request.do) {
    case 'reto': {
      const challenge = newChallenge();
      headers.append('set-cookie', askedCookie(req, seal('face', { challenge, para: request.para }, 300), 300));
      return answer({ challenge, rp: new URL(here).hostname, user: { id: Buffer.from(store.accountId).toString('base64url'), name: env.name }, ids: faces.map((face) => face.id) } satisfies FaceChallenge);
    }
    case 'poner': {
      const face = added(request, wanted('poner'));
      await docs.update('access', NO_ACCESS, (doc) => ({ ...doc, faces: [...(doc.faces ?? []).filter((one) => one.id !== face.id), { ...face, name: placeName(req.headers.get('user-agent')), at: now.toISOString() }].slice(-10) }));
      headers.append('set-cookie', seenCookie(req, session.id, after));
      return answer();
    }
    case 'abrir': {
      limit(`face ${clientIp(req)}`, 20, 600);
      const face = faces.find((one) => one.id === request.id);
      if (!face) throw new ApiError(400, 'internal', 'Este dispositivo ya no puede abrirla. Entra con tu contraseña.', { retry: false });
      proved(face, request, wanted('abrir'));
      headers.append('set-cookie', seenCookie(req, session.id, after));
      return answer({});
    }
    case 'minutos':
      await docs.update('access', NO_ACCESS, (doc) => ({ ...doc, after: request.after }));
      headers.append('set-cookie', seenCookie(req, session.id, request.after));
      return answer();
    case 'quitar':
      await docs.update('access', NO_ACCESS, (doc) => ({ ...doc, faces: doc.faces?.filter((face) => face.id !== request.id) }));
      return answer();
    case 'cerrar':
      await closePlace(ctx, request.id);
      return request.id === session.id ? json({ ok: true, out: true }, { headers: forgotten(req) }) : answer();
    case 'cerrar_las_demas':
      await closeOthers(ctx, session.id);
      headers.append('set-cookie', again(req, session));
      return answer();
    case 'cerrar_todo':
      await shut(ctx);
      return json({ ok: true, out: true }, { headers: forgotten(req) });
    case 'reabrir':
      await reopen(ctx);
      return answer({});
    case 'cifrar':
      return answer({ code: await sealAll(store, now), ...info(visitor) });
    case 'otro_codigo':
      return answer({ code: await changeCode(store) });
    case 'descifrar':
      await unsealAll(store);
      return answer();
    case 'recuperar':
      limit(`recover ${store.accountId}`, 8, 600);
      if (!(await recover(store, request.code))) throw new ApiError(400, 'internal', 'Ese no es el código. Son seis grupos de cuatro letras y números.', { retry: false });
      return answer({});
  }
});
