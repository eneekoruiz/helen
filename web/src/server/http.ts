import type { z } from 'zod';
import type { ChatEvent } from '../lib/contract.ts';
import { redact } from './env.ts';
import { ToolError } from './tool.ts';

export type ErrorCode = Extract<ChatEvent, { type: 'error' }>['code'];

/** An error whose message is written for Eneko. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly retry: boolean;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: ErrorCode, message: string, options: { retry?: boolean; extra?: Record<string, unknown> } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.retry = options.retry ?? (status === 429 || status >= 500);
    this.extra = options.extra ?? {};
  }
}

export function json(body: unknown, init: { status?: number; headers?: HeadersInit } = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('cache-control', 'no-store');
  // An open page finds out like this that there is a newer one.
  if (process.env.NEXT_PUBLIC_VERSION) headers.set('x-helen-version', process.env.NEXT_PUBLIC_VERSION);
  return Response.json(body, { status: init.status ?? 200, headers });
}

/** What to tell him about any error. Unexpected ones are logged without secrets and stay vague outside. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof ToolError) return new ApiError(409, 'internal', error.message, { retry: false });
  const { name, message } = error instanceof Error ? error : { name: 'Error', message: 'unknown' };
  console.error('[helen]', name, redact(message));
  return new ApiError(500, 'internal', 'Algo ha fallado en el servidor. Prueba otra vez.');
}

export function errorResponse(error: unknown): Response {
  const e = toApiError(error);
  return json({ ok: false, code: e.code, message: e.message, retry: e.retry, ...e.extra }, { status: e.status });
}

/** Sends what a conversation gives as it comes. When he leaves, `gone` runs and the rest is still finished, unheard. */
export function eventStream(events: AsyncIterable<ChatEvent>, options: { headers?: HeadersInit; gone?: () => void } = {}): Response {
  const encoder = new TextEncoder();
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatEvent) => open && controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      try {
        for await (const event of events) send(event);
      } catch (error) {
        const { code, message, retry } = toApiError(error);
        send({ type: 'error', code, message, retry });
      }
      if (open) controller.close();
    },
    cancel() {
      open = false;
      options.gone?.();
    },
  });
  const headers = new Headers(options.headers);
  headers.set('content-type', 'text/event-stream; charset=utf-8');
  headers.set('cache-control', 'no-store, no-transform');
  headers.set('x-accel-buffering', 'no');
  return new Response(body, { headers });
}

type Handler<C> = (req: Request, context: C) => Promise<Response> | Response;

/** Turns whatever a handler throws into an answer. */
export const route =
  <C = unknown>(handler: Handler<C>): Handler<C> =>
  async (req, context) => {
    try {
      return await handler(req, context);
    } catch (error) {
      return errorResponse(error);
    }
  };

/** Where this server is seen from outside. */
export function origin(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.host;
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0] ?? url.protocol.replace(':', '');
  return `${proto}://${host}`;
}

/**
 * Stops other websites from using his session. The cookie is SameSite=Lax, so it does not travel in their POSTs; this
 * also refuses anything a browser says comes from elsewhere.
 */
export function requireSameOrigin(req: Request): void {
  const from = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  const foreign = from ? from !== origin(req) : site !== null && site !== 'same-origin' && site !== 'none';
  if (foreign) throw new ApiError(403, 'internal', 'Esta petición no viene de Helen.', { retry: false });
}

/** Reads and checks a JSON body, giving up as soon as it is too big. */
export async function readJson<T>(req: Request, schema: z.ZodType<T>, maxBytes = 64 * 1024): Promise<T> {
  const text = new TextDecoder().decode(await readBytes(req, maxBytes));
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, 'internal', 'No se ha entendido la petición.', { retry: false });
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(400, 'internal', `Falta algo en la petición o no es válido: ${issue?.path.join('.') || 'cuerpo'}.`, { retry: false });
  }
  return parsed.data;
}

export async function readBytes(req: Request, maxBytes: number): Promise<Uint8Array> {
  const tooBig = () => new ApiError(413, 'internal', 'Eso es demasiado grande.', { retry: false });
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) throw tooBig();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (req.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export const clientIp = (req: Request): string =>
  req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';

const windows = new Map<string, { count: number; until: number }>();

/**
 * At most `max` requests per window. Counted in the memory of each instance: it stops loops and abuse; the money is
 * looked after by the daily token budget, which is stored with his data.
 */
export function limit(key: string, max: number, seconds: number): void {
  const now = Date.now();
  if (windows.size > 5000) for (const [k, w] of windows) if (w.until < now) windows.delete(k);
  const current = windows.get(key);
  if (!current || current.until < now) {
    windows.set(key, { count: 1, until: now + seconds * 1000 });
    return;
  }
  current.count += 1;
  if (current.count > max) throw new ApiError(429, 'busy', 'Demasiadas peticiones seguidas. Espera un momento.');
}

/** Forgets the counters. Only for tests. */
export const resetLimits = (): void => windows.clear();
