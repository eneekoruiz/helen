/** The Bot API over plain HTTP. The token goes in the address, so no error may carry it. */
import { sign } from './crypto.ts';
import { env } from './env.ts';

/** What Telegram has to send back with every message, to know that it is Telegram. */
export const webhookSecret = (): string => sign('telegram', env.telegramToken ?? '');

export async function telegram<T = unknown>(method: string, body: object, timeout = 10_000): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${env.telegramToken}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  }).catch(() => null);
  const answer: any = await response?.json().catch(() => null);
  if (!answer?.ok) throw new Error(`${method}: ${response?.status ?? 'no answer'} ${String(answer?.description ?? '').slice(0, 200)}`);
  return answer.result as T;
}

/** A file he sent, or null when it is bigger than what fits in a question. */
export async function telegramFile(id: string, maxBytes: number): Promise<Buffer | null> {
  const { file_path, file_size = 0 } = await telegram<{ file_path?: string; file_size?: number }>('getFile', { file_id: id });
  if (!file_path || file_size > maxBytes) return null;
  const response = await fetch(`https://api.telegram.org/file/bot${env.telegramToken}/${file_path}`, { signal: AbortSignal.timeout(20_000), redirect: 'error' }).catch(() => null);
  if (!response?.ok) throw new Error(`file: ${response?.status ?? 'no answer'}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.byteLength > maxBytes ? null : bytes;
}
