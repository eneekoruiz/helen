/** POST /api/ask: the same Helen for the terminal, WhatsApp on the computer and Siri. The other end is `askHelen` in src/assistant/cloudLink.ts. */
import { z } from 'zod';
import type { Card, Proposal } from '../lib/contract.ts';
import { talk, type Talk } from './chat.ts';
import { StoreDocs } from './docs.ts';
import { ApiError, errorResponse, json, limit, readJson, toApiError } from './http.ts';
import { listKeys, readKey } from './keys.ts';
import { RemoteStore, serviceStore } from './recordatorios.ts';
import { requireOwner } from './session.ts';

const body = z.object({
  text: z.string().max(4000).default(''),
  channel: z.enum(['cli', 'whatsapp', 'siri']).default('siri'),
  confirm: z.object({ id: z.string().max(200), ok: z.boolean() }).optional(),
  timeZone: z.string().max(60).optional(),
});

/** His data, for a request without a browser: his own session token, or a key made in Settings. */
export async function bearer(req: Request): Promise<RemoteStore> {
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new ApiError(401, 'signed_out', 'Falta la clave de este dispositivo.', { retry: false });
  if (token.startsWith('hln_')) {
    const id = readKey(token);
    const store = id ? await serviceStore() : null;
    if (!store || !listKeys(new StoreDocs(store)).some((key) => key.id === id)) throw new ApiError(401, 'signed_out', 'Esa clave ya no vale. Crea otra en los ajustes de Helen.', { retry: false });
    return store;
  }
  requireOwner(token);
  const store = new RemoteStore(token);
  await store.load();
  return store;
}

/** Without links, lists or signs: only what sounds well. */
export const speakable = (text: string): string =>
  text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/([^.!?…:;,])\s*\n+\s*/g, '$1. ')
    .replace(/\s+/g, ' ')
    .trim();

export interface Heard {
  text: string;
  speech: string;
  cards?: Card[];
  ask?: Proposal;
}

/** A whole turn at once. */
export async function hear(turn: Talk): Promise<Heard> {
  const heard: Heard = { text: '', speech: '' };
  const cards: Card[] = [];
  for await (const event of talk(turn)) {
    if (event.type === 'text') heard.text += event.delta;
    else if (event.type === 'card') cards.push(event.card);
    else if (event.type === 'ask') heard.ask = event.ask;
  }
  return { ...heard, speech: speakable(heard.text), ...(cards.length ? { cards } : {}) };
}

export const askRoute =
  (later: Talk['later']) =>
  async (req: Request): Promise<Response> => {
    try {
      const { channel, timeZone, ...request } = await readJson(req, body, 32_000);
      const store = await bearer(req);
      limit(`ask ${store.accountId}`, 30, 60);
      return json(await hear({ request, store, channel, timeZone, signal: req.signal, later }));
    } catch (error) {
      // Siri reads whatever comes: an error has to be a sentence too.
      const { message } = toApiError(error);
      const answer = errorResponse(error);
      return json({ ...((await answer.json()) as object), text: message, speech: message }, { status: answer.status });
    }
  };
