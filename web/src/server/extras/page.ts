/**
 * Reads a public web page for him. Only https to public addresses (checked on the address the socket really connects
 * to, and again after every redirect), 1 MB and 10 seconds at most, and what comes out is plain text.
 */
import { lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { ToolError } from '../tool.ts';

export const MAX_BYTES = 1024 * 1024;
const TIMEOUT = 10_000;
const MAX_REDIRECTS = 4;

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const)
  blocked.addSubnet(net, bits, 'ipv4');
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
// Teredo, documentation and 6to4 can all carry a private IPv4 inside.
for (const [net, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) blocked.addSubnet(net, bits, 'ipv6');

export function publicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, 'ipv4');
  return family === 6 && global6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
}

export function checkUrl(text: string): URL {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new ToolError(`«${text}» no es una dirección web. Pídele el enlace completo.`);
  }
  if (url.protocol !== 'https:') throw new ToolError('Solo puedo mirar páginas https.');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const local = isIP(host) ? !publicAddress(host) : !host.includes('.') || /\.(?:local|localhost|internal|lan|home|arpa|test|onion)$/i.test(host);
  if (local || url.username || url.password || url.port) throw new ToolError('Esa dirección no es una página pública.');
  url.hash = '';
  return url;
}

/** Resolves the name and refuses it if any of its addresses is private, so it cannot change between check and use. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    if (!addresses.length || !addresses.every(({ address }) => publicAddress(address))) return callback(new Error('private address'), '', 4);
    if (options.all) return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export interface Response {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function get(url: URL, signal: AbortSignal, most = MAX_BYTES): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers = { 'user-agent': 'Helen/1.0 (personal page watcher)', accept: 'text/html,text/plain;q=0.9,*/*;q=0.5', 'accept-encoding': 'identity' };
    const req = request(url, { headers, lookup: publicLookup, signal, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).subarray(0, most) });
      res.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.length;
        // Enough: what comes after the first megabyte is left out.
        if (size >= most) {
          done();
          req.destroy();
        }
      });
      res.on('end', done);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

/** For leaving a mailing list: the answer is only its status, and nothing is followed. */
function post(url: URL, body: string, signal: AbortSignal): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const headers = { 'user-agent': 'Helen/1.0', 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(body)) };
    const req = request(url, { method: 'POST', headers, lookup: publicLookup, signal, agent: false }, (res) => {
      resolve({ status: res.statusCode ?? 0 });
      req.destroy();
    });
    req.on('error', reject);
    req.end(body);
  });
}

/** Replaced by the tests. */
export const transport = { get, post };

export class NeedsLogin extends ToolError {
  constructor() {
    super('Esa página pide iniciar sesión, así que no la puedo ver desde aquí. Las webs con su usuario las mira Muse.');
  }
}

export interface Page {
  url: string;
  html: string;
  text: string;
}

function decode({ headers, body }: Response): string {
  const encoding = String(headers['content-encoding'] ?? '');
  const options = { maxOutputLength: 4 * MAX_BYTES };
  const raw = encoding === 'gzip' ? gunzipSync(body, options) : encoding === 'br' ? brotliDecompressSync(body, options) : encoding === 'deflate' ? inflateSync(body, options) : body;
  const charset = /charset=["']?([\w-]+)/i.exec(String(headers['content-type'] ?? ''))?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(raw.toString('latin1', 0, 2000))?.[1];
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(raw);
  } catch {
    return raw.toString('utf8');
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ' };

export function htmlText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template|svg|iframe)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
    .replace(/<\/?(?:p|div|li|ul|ol|tr|table|h[1-6]|br|section|article|header|footer|option)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
      if (!name.startsWith('#')) return ENTITIES[name.toLowerCase()] ?? all;
      const code = Number(name[1]?.toLowerCase() === 'x' ? `0${name.slice(1)}` : name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const meta = (html: string, name: string): string => {
  const tag = new RegExp(`<meta[^<>]+(?:property|name)=["']${name}["'][^<>]*>`, 'i').exec(html)?.[0] ?? '';
  return htmlText(/content="([^"]*)"|content='([^']*)'/i.exec(tag)?.slice(1).find(Boolean) ?? '').replace(/\n/g, ' ');
};

/** What a page is about, without its menus: the article if it says which one it is. */
export function gist({ html, text }: Page): { title: string; about: string; body: string } {
  const main = htmlText(/<(article|main)\b[^<>]*>[\s\S]*<\/\1\s*>/i.exec(html)?.[0] ?? '');
  return {
    title: meta(html, 'og:title') || htmlText(/<title[^<>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\n/g, ' '),
    about: meta(html, 'og:description') || meta(html, 'description'),
    body: main.length > 400 ? main : text,
  };
}

/** Follows it wherever it leads, always to public addresses, and gives what there is at the end. */
async function open(address: string, most?: number): Promise<{ url: URL; response: Response }> {
  let url = checkUrl(address);
  const signal = AbortSignal.timeout(TIMEOUT);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response;
    try {
      response = await transport.get(url, signal, most);
    } catch {
      throw new ToolError(signal.aborted ? 'La página ha tardado demasiado en contestar.' : 'No he podido abrir la página.');
    }
    const { status, headers } = response;
    if (status >= 300 && status < 400 && headers.location) {
      const next = String(headers.location);
      url = checkUrl(URL.canParse(next, url) ? new URL(next, url).href : next);
      if (/\/(?:log[-_]?in|sign[-_]?in|sso|cas|auth|acceso)\b/i.test(url.pathname)) throw new NeedsLogin();
      continue;
    }
    if (status === 401 || status === 403) throw new NeedsLogin();
    if (status !== 200) throw new ToolError(`La página contesta con un error (${status}).`);
    return { url, response };
  }
  throw new ToolError('La página redirige demasiadas veces.');
}

export async function readPage(address: string): Promise<Page> {
  const { url, response } = await open(address);
  let html: string;
  try {
    html = decode(response);
  } catch {
    throw new ToolError('No he podido leer lo que manda la página.');
  }
  const text = htmlText(html);
  if (/<input[^<>]+type=["']?password/i.test(html) && text.length < 1500) throw new NeedsLogin();
  return { url: url.href, html, text };
}

/** A calendar for the whole year may weigh a few megabytes. */
const MAX_PDF = 6 * MAX_BYTES;
export async function readPdf(address: string): Promise<{ url: string; data: Buffer }> {
  const { url, response } = await open(address, MAX_PDF);
  if (response.body.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ToolError('Eso no es un PDF.');
  if (response.body.length >= MAX_PDF) throw new ToolError('Ese PDF pesa demasiado.');
  return { url: url.href, data: response.body };
}
