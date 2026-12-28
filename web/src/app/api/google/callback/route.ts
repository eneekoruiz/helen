import { createContext } from '../../../../server/context.ts';
import { endFlow, finishConnect } from '../../../../server/google/auth.ts';
import { page, signedIn } from '../../../../server/google/page.ts';
import { route } from '../../../../server/http.ts';

export const runtime = 'nodejs';

/** The way back from Google. */
export const GET = route(async (req) => {
  try {
    const { store, headers } = await signedIn(req);
    const location = await finishConnect(req, store.accountId, createContext(store).docs);
    const out = new Headers({ location, 'cache-control': 'no-store' });
    out.append('set-cookie', endFlow(req));
    for (const cookie of headers.getSetCookie()) out.append('set-cookie', cookie);
    return new Response(null, { status: 303, headers: out });
  } catch (error) {
    return page(error, { 'set-cookie': endFlow(req) });
  }
});
