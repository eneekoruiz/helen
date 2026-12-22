/** What the two Google addresses share: they are opened by the browser, so errors are a page and not JSON. */
import { ApiError, toApiError } from '../http.ts';
import { open } from '../session.ts';

export async function signedIn(req: Request) {
  const access = await open(req);
  if (access.store.demo) throw new ApiError(401, 'signed_out', 'Entra con tu cuenta para conectar Google.', { retry: false });
  return access;
}

const safe = (text: string) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

export function page(error: unknown, headers: Record<string, string> = {}): Response {
  const { status, message } = toApiError(error);
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Conectar Google</title><body style="font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem;color-scheme:light dark"><h1>No se ha conectado</h1><p>${safe(message)}</p><p><a href="/settings">Volver a Ajustes</a></p></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}
