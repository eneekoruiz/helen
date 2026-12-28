/** Headlines on a subject, each with who tells it and when. Bing News as a feed: free, without a key, and any other RSS too. */
import { dayOf } from '../time.ts';
import { htmlText, readPage } from './page.ts';

export interface Headline {
  title: string;
  summary: string;
  source: string;
  url?: string;
  day: string;
}

/** Feeds carry their HTML escaped, so it is undone twice: the entities first and the tags they hide after. */
const tag = (xml: string, name: string): string => {
  const raw = new RegExp(`<${name}\\b[^<>]*>([\\s\\S]*?)</${name}\\s*>`, 'i').exec(xml)?.[1] ?? '';
  return htmlText(htmlText(raw.replace(/<!\[CDATA\[|\]\]>/g, ''))).replace(/\s+/g, ' ').trim();
};

/** Bing sends its links through a counter that carries the real one inside. */
const direct = (link: string): string | undefined => {
  const url = URL.canParse(link) ? new URL(link) : undefined;
  const real = url?.searchParams.get('url') ?? url?.href;
  return real?.startsWith('https://') ? real : undefined;
};

/** The pieces of an RSS feed that say when they were published. `name` is who tells them when the feed does not say. */
export async function readFeed(address: string, timeZone: string, name = ''): Promise<Headline[]> {
  const { html, url } = await readPage(address);
  return [...html.matchAll(/<item\b[\s\S]*?<\/item\s*>/gi)].slice(0, 30).flatMap(([item]) => {
    const at = new Date(tag(item, 'pubDate') || tag(item, 'dc:date'));
    const title = tag(item, 'title').slice(0, 200);
    const link = direct(tag(item, 'link'));
    if (!title || Number.isNaN(at.getTime())) return [];
    const source = tag(item, 'News:Source') || tag(item, 'source') || name || new URL(url).hostname;
    return [{ title, summary: tag(item, 'description').slice(0, 500), source: source.slice(0, 80), ...(link ? { url: link } : {}), day: dayOf(at, timeZone) }];
  });
}

export const headlines = (topic: string, timeZone: string): Promise<Headline[]> =>
  readFeed(`https://www.bing.com/news/search?q=${encodeURIComponent(topic.slice(0, 120))}&format=rss&setlang=es&cc=es`, timeZone);
