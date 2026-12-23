/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import { NetworkOnly, Serwist, type PrecacheEntry, type SerwistGlobalConfig } from 'serwist';

import { alone, drop, keep, kept, type Shared } from '../lib/client/shelf';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** The pages as they were published, without anything of his, to open her with no connection. */
const PAGES = 'helen-pages';
const PATHS = ['/', '/finanzas', '/recipes', '/control', '/settings'];
/** With one bar of signal, the page he already has is better than a blank one. */
const PATIENCE = 3000;

self.addEventListener('install', (event) => {
  // One page that fails must not leave him with the old version of all the rest.
  event.waitUntil(caches.open(PAGES).then((cache) => Promise.allSettled(PATHS.map((path) => cache.add(new Request(path, { cache: 'reload' }))))));
});

async function page(url: URL, network: Promise<Response>): Promise<Response> {
  const [here, home] = await Promise.all([url.pathname, '/'].map((path) => caches.match(path, { cacheName: PAGES, ignoreVary: true })));
  if (!here) return network.catch(() => (home ? Response.redirect('/', 302) : Response.error()));
  return Promise.race([network.catch(() => here), new Promise<Response>((resolve) => setTimeout(resolve, PATIENCE, here))]);
}

/** Something shared from another app: it waits in the phone until the page picks it up. */
async function receive(request: Request): Promise<Response> {
  const form = await request.formData();
  const text = (name: string) => String(form.get(name) ?? '').trim();
  const [title, body, link] = [text('title'), text('text'), text('url')];
  // Many apps put the link inside the text, and the title twice.
  const words = [body.includes(title) ? '' : title, body, body.includes(link) ? '' : link].filter(Boolean).join('\n');
  const item: Shared = { id: crypto.randomUUID(), text: words, files: form.getAll('files').filter((file): file is File => file instanceof File && file.size > 0) };
  await keep('shared', item);
  return Response.redirect('/?compartido=1', 303);
}

/** The phone has connection again and the page is closed: what he said offline leaves from here. The same id never counts twice. */
async function deliver(): Promise<void> {
  if ((await self.clients.matchAll({ type: 'window' })).some(({ visibilityState }) => visibilityState === 'visible')) return;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  for (const { id, at, say, act } of (await kept('outbox')).sort((a, b) => a.at.localeCompare(b.at))) {
    const response = await fetch(act ? '/api/actions' : '/api/chat', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(act ? { ...act, at } : { ...say, id, at, timeZone }) });
    const answer = await response.text();
    // Without its ending it is not known whether it was done: it stays, and the page will ask again.
    if (!response.ok || (say && !answer.includes('"type":"done"'))) throw new Error('not delivered');
    await drop('outbox', id);
  }
}
self.addEventListener('sync' as keyof ServiceWorkerGlobalScopeEventMap, (event) => (event as ExtendableEvent).waitUntil(alone(deliver)));

new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    { matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname === '/compartir', method: 'POST', handler: ({ request }) => receive(request) },
    // His data is never kept by the browser cache: the app keeps the last state itself and clears it when he signs out.
    { matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'), handler: new NetworkOnly() },
    {
      matcher: ({ request, sameOrigin }) => sameOrigin && request.mode === 'navigate',
      handler: ({ event, request, url }) => page(url, Promise.resolve((event as FetchEvent).preloadResponse).then((early: Response | undefined) => early ?? fetch(request))),
    },
    ...defaultCache,
  ],
}).addEventListeners();
