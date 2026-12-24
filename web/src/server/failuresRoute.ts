/** POST /api/fallo: what breaks on the screen or in the live voice, which the server would never see. */
import { z } from 'zod';
import { placeName } from './access.ts';
import { createContext } from './context.ts';
import { note } from './failures.ts';
import { clientIp, json, limit, readJson, requireSameOrigin, route } from './http.ts';
import { open } from './session.ts';

const body = z.object({ kind: z.enum(['pantalla', 'voz']), message: z.string().trim().min(1).max(300), where: z.string().max(200), stack: z.string().max(1500).optional(), demo: z.unknown().optional() });

export const failuresRoute = route(async (req) => {
  requireSameOrigin(req);
  const { kind, message, where, stack, demo } = await readJson(req, body, 16 * 1024);
  const { store, headers } = await open(req, demo);
  limit(`screen ${store.demo ? clientIp(req) : store.accountId}`, 10, 600);
  // The demo has nobody to mend it for.
  if (!store.demo) {
    // Only the path: a query may carry his words.
    const path = where.split(/[?#]/)[0]!;
    await note(createContext(store), {
      kind,
      what: kind === 'voz' ? 'Falló la conversación en directo.' : `Falló la pantalla ${path}.`,
      key: `${path} ${message}`,
      tool: kind === 'voz' ? 'voz' : path,
      error: { message: stack ? `${message}\n${stack}` : message, where: path },
      why: kind === 'voz' ? 'Se cortó o no arrancó la voz.' : 'Un error de la propia página.',
      device: placeName(req.headers.get('user-agent')),
      channel: 'web',
    });
  }
  return json({ ok: true }, { headers });
});
