/** POST /api/ask: the same Helen for the terminal and Siri. The other end is `askHelen` in src/assistant/cloudLink.ts. */
import { z } from 'zod';
import type { Card, ChatRequest, Proposal } from '../lib/contract.ts';
import { requireOpen } from './access.ts';
import { talk, type Talk } from './chat.ts';
import { StoreDocs } from './docs.ts';
import { ApiError, errorResponse, json, limit, readBytes, readJson, toApiError } from './http.ts';
import { listKeys, readKey } from './keys.ts';
import { ownerClaims, renewedOwner } from './identity.ts';
import { ownStore, withOwnDb } from './ownStore.ts';
import { RemoteStore, serviceStore, type Store } from './recordatorios.ts';
import { requireOwner } from './session.ts';

const MAX_FORM = 4_400_000;
const FILES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

const body = z.object({
  text: z.string().max(4000).default(''),
  channel: z.enum(['cli', 'siri']).default('siri'),
  confirm: z.object({ id: z.string().max(200), ok: z.boolean() }).optional(),
  timeZone: z.string().max(60).optional(),
});

/** What a shortcut of the iPhone sends when he shares something: `text`, `link` and one or several `file`, as a form. */
async function shared(req: Request): Promise<Pick<ChatRequest, 'text' | 'files'>> {
  const bytes = await readBytes(req, MAX_FORM);
  const form = await new Response(bytes as BodyInit, { headers: { 'content-type': req.headers.get('content-type')! } }).formData().catch(() => null);
  if (!form) throw new ApiError(400, 'internal', 'No me ha llegado bien lo que has compartido.', { retry: false });
  const [text, link] = ['text', 'link'].map((name) => String(form.get(name) ?? '').trim()) as [string, string];
  // The shortcut has one input for everything: a photo also comes as a link that is not one, and a link as a file that is not one.
  const words = [text, /^https?:\/\//.test(link) && link].filter(Boolean).join('\n').slice(0, 4000);
  const all = form.getAll('file').filter((file): file is File => file instanceof File && file.size > 0);
  const files = all.filter(({ type }) => FILES.includes(type)).slice(0, 4);
  if (all.length && !files.length && !words) throw new ApiError(415, 'internal', 'Solo entiendo fotos, PDF, enlaces y texto.', { retry: false });
  return {
    text: words,
    ...(files.length ? { files: await Promise.all(files.map(async (file) => ({ name: file.name.slice(0, 300), mime: file.type, data: Buffer.from(await file.arrayBuffer()).toString('base64') }))) } : {}),
  };
}

const tokenOf = (req: Request): string | undefined => /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];

/** His data, for a request without a browser: a session of his, Helen's or of Recordatorios, or a key made in Settings. */
export async function bearer(req: Request): Promise<Store> {
  const token = tokenOf(req);
  if (!token) throw new ApiError(401, 'signed_out', 'Falta la clave de este dispositivo.', { retry: false });
  if (token.startsWith('hln_')) {
    const id = readKey(token);
    const store = id ? await serviceStore() : null;
    if (!store || !listKeys(new StoreDocs(store)).some((key) => key.id === id)) throw new ApiError(401, 'signed_out', 'Esa clave ya no vale. Crea otra en los ajustes de Helen.', { retry: false });
    return store;
  }
  const own = ownerClaims(token);
  if (!own) requireOwner(token);
  const store = own ? ownStore() : withOwnDb(new RemoteStore(token));
  await store.load();
  requireOpen(store);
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
      const form = /^multipart\/form-data/i.test(req.headers.get('content-type') ?? '');
      const { channel, timeZone, ...request } = form ? { channel: 'siri' as const, timeZone: undefined } : await readJson(req, body, 32_000);
      const store = await bearer(req);
      limit(`ask ${store.accountId}`, 30, 60);
      // Read only once it is known who sends it: nobody else gets to upload anything.
      const heard = await hear({ request: form ? await shared(req) : request, store, channel, timeZone, signal: req.signal, later });
      const fresh = renewedOwner(tokenOf(req)!);
      return json(heard, fresh ? { headers: { 'x-refreshed-token': fresh } } : {});
    } catch (error) {
      // Siri reads whatever comes: an error has to be a sentence too.
      const { message } = toApiError(error);
      const answer = errorResponse(error);
      return json({ ...((await answer.json()) as object), text: message, speech: message }, { status: answer.status });
    }
  };
