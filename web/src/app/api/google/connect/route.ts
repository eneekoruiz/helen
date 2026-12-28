import { BACK } from '../../../../lib/conexiones.ts';
import { createContext } from '../../../../server/context.ts';
import { route } from '../../../../server/http.ts';
import { startConnect } from '../../../../server/google/auth.ts';
import { page, signedIn } from '../../../../server/google/page.ts';

export const runtime = 'nodejs';

/** Where the button goes: on to Google, to ask him for permission. `vuelta`: the page he taps it in, to bring him back to it. */
export const GET = route(async (req) => {
  try {
    const { store } = await signedIn(req);
    const { url, cookie } = startConnect(req, store.accountId, createContext(store).docs, BACK.find((path) => path === new URL(req.url).searchParams.get('vuelta')));
    return new Response(null, { status: 303, headers: { location: url, 'set-cookie': cookie, 'cache-control': 'no-store' } });
  } catch (error) {
    return page(error);
  }
});
