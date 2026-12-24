/** A Google in memory on top of `World`: only what Helen calls. What is in his Drive lives in `FakeDrive`. */
import { resetGoogle } from '../../src/server/google/auth.ts';
import { World } from '../fakes.ts';
import { FakeDrive } from './fake-drive.ts';

export const SCOPES = ['calendar.events', 'gmail.readonly', 'gmail.send', 'drive'].map((s) => `https://www.googleapis.com/auth/${s}`).join(' ');
const b64 = (text: string) => Buffer.from(text).toString('base64url');

export function mail(from: string, subject: string, text: string, extra: { labels?: string[]; to?: string; headers?: Record<string, string> } = {}) {
  const headers = { From: from, To: extra.to ?? 'Eneko <yo@example.com>', Subject: subject, 'Message-ID': `<${b64(subject).slice(0, 12)}@mail>`, ...extra.headers };
  return {
    labelIds: extra.labels ?? ['INBOX'],
    internalDate: String(Date.parse('2026-12-22T09:00:00Z')),
    snippet: text.slice(0, 100),
    payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })), mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64(text) } }] },
  };
}

export class Google {
  world = new World();
  drive = new FakeDrive();
  threads: Record<string, ReturnType<typeof mail>[]> = {};
  /** Who signs in next, and the mail of the ones that are not the first. */
  account = 'yo@example.com';
  boxes: Record<string, Record<string, ReturnType<typeof mail>[]>> = {};
  /** Other ways of signing, and the people Google knows, by account. */
  aliases: Record<string, string[]> = {};
  people: Record<string, Array<[name: string, email: string]>> = {};
  sentMail: ReturnType<typeof mail>[] = [];
  events: any[] = [];
  /** Raw messages that went out. */
  out: Array<{ raw: string; threadId?: string; by?: string }> = [];
  calls: string[] = [];
  granted = SCOPES;
  calendarDown = false;
  revoked = false;
  /** Status to answer to the next send; 0 cuts the line. */
  failSend?: number;
  search: { status?: number; body?: any } = {};

  constructor() {
    resetGoogle();
    process.env.GOOGLE_CLIENT_ID = 'cliente';
    process.env.GOOGLE_CLIENT_SECRET = 'secreto-de-google';
    const rest = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.hostname === 'generativelanguage.googleapis.com' && url.pathname.endsWith(':generateContent')) {
        this.calls.push(url.pathname);
        return Response.json(this.search.body ?? { error: { message: 'no' } }, { status: this.search.status ?? 200 });
      }
      if (url.hostname === 'sheets.googleapis.com' || /^\/(upload\/)?drive\//.test(url.pathname)) return this.drive.answer(url, init);
      if (!/^(oauth2|gmail|www|people)\.googleapis\.com$/.test(url.hostname)) return rest(input, init);
      return this.answer(url, init);
    }) as typeof fetch;
  }

  private answer(url: URL, init: RequestInit): Response {
    const path = url.pathname;
    const by = /^Bearer ya29\.(.+)$/.exec(new Headers(init.headers).get('authorization') ?? '')?.[1] ?? '';
    const box = this.boxes[by] ?? this.threads;
    this.calls.push(`${init.method ?? 'GET'} ${path}`);
    if (path === '/revoke') return Response.json({});
    if (path === '/token') {
      const form = new URLSearchParams(String(init.body));
      if (form.get('client_secret') === 'otro-secreto') return Response.json({ error: 'invalid_client' }, { status: 401 });
      if (form.get('grant_type') === 'authorization_code') return Response.json({ access_token: `ya29.${this.account}`, refresh_token: `1//renovacion ${this.account}`, scope: this.granted, expires_in: 3600 });
      return this.revoked ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({ access_token: `ya29.${form.get('refresh_token')!.split(' ')[1]}`, expires_in: 3600 });
    }
    if (path.endsWith('/profile')) return Response.json({ emailAddress: by });
    if (path.endsWith('/sendAs')) return Response.json({ sendAs: [{ sendAsEmail: by, isPrimary: true }, ...(this.aliases[by] ?? []).map((sendAsEmail) => ({ sendAsEmail, verificationStatus: 'accepted' }))] });
    if (url.hostname === 'people.googleapis.com') {
      const known = this.people[by];
      if (!known) return Response.json({ error: { message: 'People API has not been used in project 1 before or it is disabled.' } }, { status: 403 });
      const found = known.filter(([name]) => name.toLowerCase().includes(url.searchParams.get('query')!.toLowerCase())).map(([displayName, value]) => ({ names: [{ displayName }], emailAddresses: [{ value }] }));
      return Response.json(path.endsWith(':searchDirectoryPeople') ? { people: found } : {});
    }
    if (path.endsWith('/events')) {
      if (this.calendarDown) return Response.json({}, { status: 500 });
      if (init.method === 'POST') {
        const made = { id: `e${this.events.length + 1}`, ...JSON.parse(String(init.body)) };
        this.events.push(made);
        return Response.json(made);
      }
      return Response.json({ items: this.events });
    }
    const event = /\/events\/([^/]+)$/.exec(path)?.[1];
    if (event) {
      const at = this.events.findIndex(({ id }) => id === decodeURIComponent(event));
      if (at < 0) return Response.json({}, { status: 404 });
      if (init.method === 'DELETE') {
        this.events.splice(at, 1);
        return new Response(null, { status: 204 });
      }
      Object.assign(this.events[at], JSON.parse(String(init.body)));
      return Response.json(this.events[at]);
    }
    if (path.endsWith('/messages/send')) {
      const failure = this.failSend;
      this.failSend = undefined;
      if (failure === 0) throw new TypeError('fetch failed');
      if (failure) return Response.json({ error: 'no' }, { status: failure });
      this.out.push({ ...JSON.parse(String(init.body)), by });
      return Response.json({ id: 'm' });
    }
    if (path.endsWith('/threads')) return Response.json({ threads: Object.keys(box).map((id) => ({ id })) });
    const one = /\/threads\/(\w+)$/.exec(path)?.[1];
    if (one) return box[one] ? Response.json({ id: one, messages: box[one] }) : Response.json({}, { status: 404 });
    if (path.endsWith('/messages')) return Response.json({ messages: this.sentMail.map((_, i) => ({ id: String(i) })) });
    const sent = /\/messages\/(\d+)$/.exec(path)?.[1];
    if (sent) return Response.json(this.sentMail[Number(sent)]);
    return Response.json({}, { status: 404 });
  }
}
