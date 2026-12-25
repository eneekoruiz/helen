/** POST /api/actions, apart from the route file so that it can be tested without Next. */
import { z } from 'zod';
import type { ActionRequest } from '../lib/contract.ts';
import { act, actionSchema } from './actions.ts';
import { syncBooks } from './books.ts';
import { createContext } from './context.ts';
import { DemoStore } from './demo.ts';
import { record } from './history.ts';
import { clientIp, json, limit, readJson, requireSameOrigin, route } from './http.ts';
import { open } from './session.ts';
import { saidAt } from './time.ts';

/** `at`: when he ticked it, if it has waited for the connection. */
const body = actionSchema.and(z.object({ demo: z.unknown().optional(), at: z.iso.datetime().optional() }));

const OWN: ReadonlySet<ActionRequest['action']> = new Set<ActionRequest['action']>(['complete', 'reopen', 'restore', 'people', 'address', 'recap', 'facts', 'lookAtMail', 'pairDevice', 'talk', 'lookAtWhatsApp', 'failures', 'failure', 'cleanup', 'suggestions', 'suggestion', 'backup']);
/** What has gone out cannot be taken back, but it stays written. */
const sentTo = (request: ActionRequest): string | undefined => (request.action === 'send' ? `Enviado a ${request.draft.toName || request.draft.to}${request.draft.subject ? `: ${request.draft.subject}` : ''}.` : undefined);

export const actionsRoute = (later: (job: () => Promise<void>) => void) =>
  route(async (req) => {
    requireSameOrigin(req);
    const { demo, at, ...request } = await readJson(req, body, 2_000_000);
    const { store, headers } = await open(req, demo);
    const ctx = createContext(store, { saidAt: saidAt(at) });
    if (request.action === 'runAutomation') {
      limit(`run ${store.demo ? clientIp(req) : store.accountId}`, 10, 600);
      // It may take a minute, so the button does not wait. The demo has to: its data goes back in this answer.
      if (!store.demo) {
        later(async () => void (await act(request, ctx)));
        return json({ ok: true }, { headers });
      }
    }
    const done = await act(request, ctx);
    // Ticking something off and on has its own way back, and he does it all day long.
    const undo = OWN.has(request.action) ? null : await record(ctx, 'boton', { what: sentTo(request), head: request.action === 'undo' ? 'Deshecho' : undefined });
    if (ctx.google === 'connected') later(() => syncBooks(ctx));
    return json({ ok: true, ...done, ...(undo ? { undo } : {}), ...(store instanceof DemoStore ? { demo: store.seal() } : {}) }, { headers });
  });
