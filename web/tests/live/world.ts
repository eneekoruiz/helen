/** The fake Recordatorios and Gemini of the other tests, plus what the live voice asks Google for. */
import { forgetModels, liveTicket, liveTool, liveTurns } from '../../src/server/live.ts';
import { sessionCookie } from '../../src/server/session.ts';
import { token, World } from '../fakes.ts';

export function liveWorld(options: { missing?: string[]; refuse?: number } = {}) {
  const world = new World();
  forgetModels();
  const tokens: any[] = [];
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input?.url ?? input));
    if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.startsWith('/v1beta/models/') && !init.method)
      return new Response('{}', { status: options.missing?.includes(url.pathname.split('/').pop()!) ? 404 : 200 });
    if (url.pathname === '/v1beta/auth_tokens') {
      if (options.refuse) return new Response('no', { status: options.refuse });
      tokens.push({ body: JSON.parse(init.body), key: new Headers(init.headers).get('x-goog-api-key') });
      return Response.json({ name: `auth_tokens/t${tokens.length}` });
    }
    return inner(input, init);
  }) as typeof fetch;

  const cookie = sessionCookie(new Request('https://helen.test/'), { token: token() }).split(';')[0]!;
  const handlers: Record<string, (req: Request, context: unknown) => Promise<Response> | Response> = {
    '/api/live': liveTicket,
    '/api/live/tool': liveTool(undefined),
    '/api/live/turns': liveTurns(undefined),
  };
  /** What the browser does, straight into the handlers. */
  const request = async (path: string, body: object, headers: Record<string, string> = {}) => {
    const response = await handlers[path]!(
      new Request(`https://helen.test${path}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }),
      undefined,
    );
    return { status: response.status, body: (await response.json()) as any };
  };
  const browser = (async (path: any, init: any) => {
    const { status, body } = await request(String(path), JSON.parse(init.body));
    return Response.json(body, { status });
  }) as typeof fetch;
  return { world, tokens, request, browser };
}
