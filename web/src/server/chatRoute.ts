/** POST /api/chat, apart from the route file so that it can be tested without Next. */
import { z } from 'zod';
import type { ChatEvent } from '../lib/contract.ts';
import { syncBooks } from './books.ts';
import { talk, type Talk } from './chat.ts';
import { createContext } from './context.ts';
import { DemoStore } from './demo.ts';
import { clientIp, eventStream, limit, readJson, requireSameOrigin, route, toApiError } from './http.ts';
import { open, RECENT } from './session.ts';
import { DAY } from './time.ts';

const base64 = z.string().max(4_300_000).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const body = z.object({
  id: z.string().regex(/^[\w-]{8,64}$/).optional(),
  at: z.iso.datetime().optional(),
  text: z.string().max(8000).optional(),
  audio: z.object({ data: base64, mime: z.string().regex(/^audio\/[\w.+-]+/) }).optional(),
  files: z.array(z.object({ name: z.string().max(300), mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']), data: base64 })).max(4).optional(),
  confirm: z.object({ id: z.string().max(100), ok: z.boolean() }).optional(),
  timeZone: z.string().max(60).optional(),
  demo: z.unknown().optional(),
});

/** Older than a week it no longer says what he meant, and ahead of time it is a clock that is wrong. */
function when(at: string | undefined): Date | undefined {
  const ago = Date.now() - Date.parse(at ?? '');
  return ago >= 0 && ago < 7 * DAY ? new Date(at!) : undefined;
}

/** One turn of the conversation, as an event stream of `ChatEvent`. `later` runs a job once the answer has been sent. */
export const chatRoute = (later: Talk['later']) =>
  route(async (req) => {
    requireSameOrigin(req);
    // Vercel takes 4.5 MB at most.
    const { demo, timeZone, at, ...request } = await readJson(req, body, 4_500_000);
    const { store, headers } = await open(req, demo, timeZone, RECENT);
    limit(`chat ${store.demo ? clientIp(req) : store.accountId}`, 20, 60);
    if (store.demo) limit(`demo chat ${clientIp(req)}`, 60, 3600);
    const gone = new AbortController();
    const events = talk({ request, store, channel: 'web', timeZone, saidAt: when(at), signal: gone.signal, later });
    // What he has just told her reaches his spreadsheets once he has his answer.
    if (createContext(store).google === 'connected') later?.(() => syncBooks(createContext(store)));
    return eventStream(store instanceof DemoStore ? withState(events, store) : events, { headers, gone: () => gone.abort() });
  });

/** In the demo what has changed goes back to the browser, also when something fails half way. */
async function* withState(events: AsyncIterable<ChatEvent>, store: DemoStore): AsyncGenerator<ChatEvent> {
  try {
    yield* events;
  } catch (error) {
    const { code, message, retry } = toApiError(error);
    yield { type: 'error', code, message, retry };
  }
  yield { type: 'demo', state: store.seal() };
}
