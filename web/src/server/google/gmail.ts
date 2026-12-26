/** Reading, sorting and sending his mail. Everything that comes out of a message was written by someone else: data. */
import { fold } from '../when.ts';
import type { Docs } from '../tool.ts';
import { GMAIL, google, NO_GOOGLE, type GoogleDoc } from './auth.ts';

export interface Message {
  from: string;
  replyTo?: string;
  to: string;
  subject: string;
  date: string;
  text: string;
  /** He wrote it. */
  mine: boolean;
  labels: string[];
  /** Mailing lists say how to leave them. */
  list: boolean;
  messageId?: string;
  references?: string;
  /** Where its buttons go. Only when the whole of it has been read. */
  links?: Array<{ href: string; label: string }>;
}
export interface Thread {
  id: string;
  messages: Message[];
}

const header = (part: any, name: string): string | undefined => part?.headers?.find((h: any) => String(h.name).toLowerCase() === name)?.value;
const decoded = (data: string) => Buffer.from(data, 'base64url').toString('utf8');
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
const unescape = (text: string) => text.replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, name: string) => ENTITIES[name]!);

function find(part: any, mime: string): string {
  if (part?.mimeType === mime && part.body?.data && !part.filename) return decoded(part.body.data);
  for (const child of part?.parts ?? []) {
    const found = find(child, mime);
    if (found) return found;
  }
  return '';
}

/** What this message says, without what it quotes from the earlier ones. */
export function bodyOf(payload: any): string {
  const plain =
    find(payload, 'text/plain') ||
    unescape(find(payload, 'text/html').replace(/<(style|script|blockquote)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' '));
  const lines = plain.replace(/\r/g, '').split('\n');
  const quote = lines.findIndex((line) => /^(El .{5,200}escribi[oó]:|On .{5,200}wrote:|-{2,} ?(Mensaje original|Original Message|Forwarded message))/i.test(line.trim()));
  return (quote >= 0 ? lines.slice(0, quote) : lines)
    .filter((line) => !line.startsWith('>'))
    .join('\n')
    .replace(/[ \t\u00a0\u200b-\u200f]+/g, ' ')
    .replace(/ ?\n(?: ?\n)+ ?/g, '\n\n')
    .trim();
}

/** Its links with what they say, from the page or, if there is none, from the bare text. */
function linksOf(payload: any): Message['links'] {
  const html = find(payload, 'text/html');
  const buttons = [...html.matchAll(/<a\b[^<>]{0,2000}?href=["']?(https:\/\/[^"'\s<>]{4,2000})["']?[^<>]*>([\s\S]{0,600}?)<\/a>/gi)].map(([, href, label]) => ({ href: unescape(href!), label: unescape(label!.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() }));
  const bare = (find(payload, 'text/plain').match(/https:\/\/[^\s<>"')\]]{4,1000}/g) ?? []).map((href) => ({ href: href.replace(/[.,;:]+$/, ''), label: '' }));
  return [...buttons, ...bare].slice(0, 80);
}

function message(raw: any): Message {
  const { payload, labelIds = [], snippet = '' } = raw;
  const links = payload?.body || payload?.parts ? linksOf(payload) : [];
  return {
    from: header(payload, 'from') ?? '',
    replyTo: header(payload, 'reply-to'),
    to: header(payload, 'to') ?? '',
    subject: header(payload, 'subject') ?? '',
    date: new Date(Number(raw.internalDate ?? 0)).toISOString(),
    text: bodyOf(payload) || unescape(snippet),
    mine: labelIds.includes('SENT'),
    labels: labelIds,
    list: header(payload, 'list-unsubscribe') !== undefined,
    messageId: header(payload, 'message-id'),
    references: header(payload, 'references'),
    ...(links?.length ? { links } : {}),
  };
}

const HEADERS = ['From', 'Reply-To', 'To', 'Subject', 'List-Unsubscribe', 'Message-ID', 'References'];

/** `full` brings the whole texts; otherwise headers and the first line of each, which is enough to sort them. */
export async function thread(docs: Docs, id: string, full = true): Promise<Thread> {
  const query = new URLSearchParams({ format: full ? 'full' : 'metadata' });
  if (!full) for (const name of HEADERS) query.append('metadataHeaders', name);
  const found = await google(docs, `${GMAIL}/threads/${encodeURIComponent(id)}?${query}`);
  return { id, messages: (found.messages ?? []).filter((m: any) => !m.labelIds?.includes('DRAFT')).map(message) };
}

export async function search(docs: Docs, q: string, max: number): Promise<Thread[]> {
  const list = await google(docs, `${GMAIL}/threads?${new URLSearchParams({ q, maxResults: String(max) })}`);
  const ids: string[] = (list.threads ?? []).map((t: any) => String(t.id));
  const out: Thread[] = [];
  // A few at a time: Gmail limits how much can be asked at once.
  for (let i = 0; i < ids.length; i += 8) out.push(...(await Promise.all(ids.slice(i, i + 8).map((id) => thread(docs, id, false)))));
  return out.filter((t) => t.messages.length > 0);
}

/** Takes a conversation out of his inbox, or puts it back. It needs a permission that he may not have given. */
export const archive = (docs: Docs, id: string, away: boolean) =>
  docs.read('google', NO_GOOGLE).tidies ? google(docs, `${GMAIL}/threads/${encodeURIComponent(id)}/modify`, away ? { removeLabelIds: ['INBOX'] } : { addLabelIds: ['INBOX'] }) : Promise.resolve();

// ---------------------------------------------------------------- sorting

export const KINDS = ['urge', 'contestar', 'hacer', 'esperando', 'referencia', 'ruido'] as const;
export type Kind = (typeof KINDS)[number];

const URGENT = /\b(urgente|hoy|manana|plazo|fecha limite|ultimo dia|vence|caduca|antes del?|cuanto antes|ultimo aviso|deadline|today|tomorrow)\b/;
const ASKS = /\?|\b(puedes|podrias|confirma(me|nos)?|me dices|dime|contesta|responde|quedamos|te (viene|va) bien|rsvp|let me know)\b/;
const TODO = /\b(adjunta|envia(nos|me)?|paga|pago pendiente|factura|firma|entrega|rellena|inscri\w+|matricula|renueva|reserva|pendiente de|tienes que|debes|completa)\b/;
const ROBOT = /no-?reply|noreply|newsletter|marketing|notificac|notification|mailer|boletin|promo/;

/** One category per thread, from who wrote last and a few words. The model can think again with the text. */
export function sort({ messages }: Thread): Kind {
  const last = messages.at(-1)!;
  const words = fold(`${last.subject} ${last.text}`.slice(0, 1500));
  if (last.labels.some((label) => label === 'CATEGORY_PROMOTIONS' || label === 'CATEGORY_SOCIAL' || label === 'CATEGORY_FORUMS' || label === 'SPAM')) return 'ruido';
  if (last.mine) return ASKS.test(words) ? 'esperando' : 'referencia';
  const robot = last.list || ROBOT.test(fold(last.from));
  if (URGENT.test(words) && (!robot || TODO.test(words))) return 'urge';
  if (!robot && ASKS.test(words)) return 'contestar';
  if (TODO.test(words)) return 'hacer';
  return robot ? 'ruido' : 'referencia';
}

// ---------------------------------------------------------------- how he writes

const HELLO = /^(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|querid[oa]|estimad[oa]|hey|ey)(?![\p{L}])/iu;
const BYE = /^(un saludo|saludos|un abrazo|abrazos|un fuerte abrazo|gracias|muchas gracias|atentamente|cordialmente|hablamos|nos vemos|besos|un beso)[\s\S]{0,40}$/i;

const mostSaid = (items: string[]): string | undefined => {
  const count = new Map<string, number>();
  for (const item of items) count.set(item, (count.get(item) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** Greeting, goodbye, length and tú or usted, counted over his own messages. Undefined with nothing to learn from. */
export function styleOf(texts: string[], at: Date): GoogleDoc['style'] {
  const mails = texts.map((text) => text.split(/\n-- ?\n/)[0]!.split('\n').map((line) => line.trim()).filter(Boolean)).filter((lines) => lines.length > 0);
  if (!mails.length) return undefined;
  const hellos: string[] = [];
  const byes: string[] = [];
  for (const lines of mails) {
    const hello = lines.length > 1 ? HELLO.exec(lines[0]!)?.[1] : undefined;
    if (hello) hellos.push(hello[0]!.toUpperCase() + hello.slice(1).toLowerCase());
    const from = lines.findIndex((line, i) => i > 0 && i >= lines.length - 3 && BYE.test(line));
    if (from > 0) byes.push(lines.slice(from).join('\n'));
  }
  const lengths = mails.map((lines) => lines.join(' ').split(/\s+/).length).sort((a, b) => a - b);
  const all = fold(mails.flat().join(' '));
  const count = (pattern: RegExp) => all.match(pattern)?.length ?? 0;
  // A habit has to show up in a good part of them.
  const habit = (found: string[]) => (found.length * 3 >= mails.length ? mostSaid(found) : undefined);
  return {
    at: at.toISOString(),
    hello: habit(hellos),
    bye: habit(byes),
    words: lengths[Math.floor(lengths.length / 2)]!,
    usted: count(/\b(usted|estimad[oa]|atentamente|le escribo)\b/g) > count(/\b(tu|te|ti|puedes|tienes|quieres)\b/g),
  };
}

const MONTH = 30 * 86_400_000;

/** His style, learnt again once a month from the last things he sent. */
export async function learnStyle(docs: Docs, now: Date): Promise<GoogleDoc['style']> {
  const known = docs.read('google', NO_GOOGLE).style;
  if (known && now.getTime() - Date.parse(known.at) < MONTH) return known;
  const list = await google(docs, `${GMAIL}/messages?${new URLSearchParams({ q: 'in:sent -subject:fwd', maxResults: '15' })}`);
  const sent = await Promise.all(((list.messages ?? []) as any[]).map(({ id }) => google(docs, `${GMAIL}/messages/${id}?format=full`)));
  const style = styleOf(sent.map((raw) => bodyOf(raw.payload)).filter((text) => text.length < 3000), now);
  if (style) await docs.update('google', NO_GOOGLE, (doc) => ({ ...doc, style }));
  return style;
}

export function describeStyle(style: GoogleDoc['style']): string {
  if (!style) return 'Sin muestra suya: natural y corto.';
  return [
    style.usted ? 'Trata de usted' : 'Trata de tú',
    style.hello ? `saluda con «${style.hello}»` : 'casi nunca saluda',
    style.bye ? `se despide con «${style.bye.replace(/\n/g, ' ')}»` : 'no suele despedirse',
    `sus correos tienen unas ${style.words} palabras`,
  ].join('; ');
}

/** His greeting and goodbye around what has to be said, unless it already brings its own. */
export function inHisStyle(body: string, style: GoogleDoc['style'], name?: string): string {
  let text = body.trim();
  if (style?.hello && !HELLO.test(text)) text = `${style.hello}${name ? ` ${name.split(/\s+/)[0]}` : ''},\n\n${text}`;
  const tail = text.split('\n').slice(-3).map((line) => line.trim());
  if (style?.bye && !tail.some((line) => BYE.test(line))) text = `${text}\n\n${style.bye}`;
  return text;
}

// ---------------------------------------------------------------- writing

/** One address and nothing else: no names, lists, spaces or line breaks that could add headers. */
export const isAddress = (text: string): boolean => text.length <= 254 && /^[\w.!#$%&'*+/=?^`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(text);

/** RFC 2047: a header with accents goes as base64 words of at most 75 characters that never split a letter. */
export function encodeHeader(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text) && !text.includes('=?')) return text;
  const words: string[] = [];
  let chunk = '';
  for (const char of text) {
    if (Buffer.byteLength(chunk + char) > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString('base64')}?=`).join('\r\n ');
}

/** The message as Gmail takes it. `answering` is the Message-ID and References of what it replies to. */
export function mime(to: string, subject: string, body: string, answering?: { messageId?: string; references?: string }, from?: string): string {
  if (!isAddress(to) || (from && !isAddress(from)) || /[\r\n\0]/.test(subject)) throw new Error('Unsafe header');
  const ids = (text?: string) => text?.match(/<[^<>\s]{1,200}>/g) ?? [];
  const reply = ids(answering?.messageId)[0];
  const chain = [...ids(answering?.references).slice(-10), ...(reply ? [reply] : [])];
  const headers = [
    ...(from ? [`From: ${from}`] : []),
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    ...(reply ? [`In-Reply-To: ${reply}`, `References: ${chain.join('\r\n ')}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  const encoded = Buffer.from(body.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{76}/g, '$&\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${encoded}`;
}

export const sendRaw = (docs: Docs, raw: string, threadId?: string) =>
  google(docs, `${GMAIL}/messages/send`, { raw: Buffer.from(raw).toString('base64url'), ...(threadId ? { threadId } : {}) });

/**
 * A real draft in his Gmail (28), left there for him to retouch and send.
 * Creating drafts needs gmail.compose or gmail.modify: with only gmail.send
 * Google refuses, so she checks the tidy permission he granted and says so
 * plainly instead of pretending. Nothing is sent here, ever.
 */
export async function createDraft(docs: Docs, raw: string, threadId?: string): Promise<{ id: string }> {
  if (!docs.read('google', NO_GOOGLE).tidies)
    throw new Error('sin_permiso_borrador');
  return google(docs, `${GMAIL}/drafts`, { message: { raw: Buffer.from(raw).toString('base64url'), ...(threadId ? { threadId } : {}) } });
}
