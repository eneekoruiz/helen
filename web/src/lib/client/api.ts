import type { ChatEvent, ChatRequest, LockedWhy } from '../contract';
import { noticed } from './version';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** With a 423: what keeps her closed. */
    readonly why?: LockedWhy,
  ) {
    super(message);
  }
}

const OFFLINE = 'No hay conexión. Comprueba el wifi o los datos y vuelve a probar.';

/** With one bar of signal a request may hang for minutes: after this long it counts as no connection. Uploads get what a slow network needs. */
const patience = ({ body }: RequestInit): number => (typeof body === 'string' ? 45_000 + body.length / 40 : 15_000);

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  const control = new AbortController();
  const leave = () => control.abort();
  init.signal?.addEventListener('abort', leave);
  const tired = setTimeout(leave, patience(init));
  try {
    response = await fetch(path, { ...init, signal: control.signal, headers: { 'content-type': 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, OFFLINE);
  } finally {
    clearTimeout(tired);
  }
  noticed(response.headers.get('x-helen-version'));
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { message?: string; why?: LockedWhy } | null;
  throw new ApiError(response.status, body?.message ?? 'Algo ha fallado en el servidor. Vuelve a probar en un momento.', body?.why);
}

export async function api<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const response = await request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await response.json()) as T;
}

/** Splits an event stream into its JSON payloads. Chunks can cut a line anywhere, even inside a character. */
export async function* events<T>(stream: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.startsWith('data:') && line.length > 6) yield JSON.parse(line.slice(5)) as T;
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function* chat(body: ChatRequest, signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const response = await request('/api/chat', { method: 'POST', body: JSON.stringify(body), signal });
  if (!response.body) throw new ApiError(0, OFFLINE);
  try {
    yield* events<ChatEvent>(response.body);
  } catch (error) {
    // Cut in the middle: he is told the same as if it had not left, because it can be sent again.
    throw signal.aborted ? error : new ApiError(0, OFFLINE);
  }
}
