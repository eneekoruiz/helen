/** His messages one by one, with as much of Gmail's search as the cleaning uses. It goes on top of `Google`. */
export interface Fake {
  id: string;
  from: string;
  subject: string;
  /** How long ago it came. */
  days: number;
  labels: string[];
  to?: string;
  headers?: Record<string, string>;
  snippet?: string;
}

/** "a -b {c d} (e f) subject:{"g h" i}" -> what a message has to pass. */
function parse(q: string, leaky: boolean): (mail: Fake) => boolean {
  const tokens = q.match(/-?(?:[\w]+:)?(?:"[^"]*"|[{(]|[^\s{}()"]+)|[})]/g) ?? [];
  let at = 0;
  const term = (field: string, value: string) => (mail: Fake): boolean => {
    const word = value.replace(/"/g, '').toLowerCase();
    const has = (label: string) => mail.labels.includes(label);
    if (field === 'is') return word === 'read' ? !has('UNREAD') : has(word.toUpperCase());
    if (field === 'in') return has(word.toUpperCase());
    if (field === 'category') return has(`CATEGORY_${word.toUpperCase()}`);
    if (field === 'older_than') return mail.days > Number.parseInt(word, 10);
    if (field === 'after') return Date.now() - mail.days * 86_400_000 > Number(word) * 1000;
    if (field === 'newer_than') return mail.days < Number.parseInt(word, 10);
    if (field === 'label') return has(`Label_${word}`);
    if (field === 'filename') return false;
    if (field === 'from' && word === 'me') return has('SENT');
    if (field === 'to') return (mail.to ?? '').includes(word);
    return (field === 'from' ? mail.from : field === 'subject' ? mail.subject : `${mail.from} ${mail.subject}`).toLowerCase().includes(word);
  };
  const one = (inherited: string): ((mail: Fake) => boolean) => {
    let token = tokens[at++]!;
    const not = token.startsWith('-');
    if (not) token = token.slice(1);
    const [, field = inherited, rest = token] = /^(\w+):(.*)$/s.exec(token) ?? [];
    let test: (mail: Fake) => boolean;
    if (rest === '{' || rest === '(') {
      const inside: Array<(mail: Fake) => boolean> = [];
      while (tokens[at] !== '}' && tokens[at] !== ')') inside.push(one(field));
      at += 1;
      test = rest === '{' ? (mail) => inside.some((check) => check(mail)) : (mail) => inside.every((check) => check(mail));
    } else test = term(field, rest);
    // `leaky`: a Gmail that does not mind what has to be left out.
    return not ? (mail) => leaky || !test(mail) : test;
  };
  const all: Array<(mail: Fake) => boolean> = [];
  while (at < tokens.length) all.push(one(''));
  return (mail) => all.every((check) => check(mail));
}

export class Mailbox {
  mails: Fake[];
  labels: Array<{ id: string; name: string; type: string; hidden?: boolean }> = [{ id: 'Label_uni', name: 'uni', type: 'user' }];
  private made = 0;
  calls: string[] = [];
  leaky = false;
  /** How many changes it still refuses for going too fast, and how many it has made. */
  quota = 0;
  changes = 0;

  constructor(mails: Fake[]) {
    this.mails = mails;
    const rest = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const path = /^\/gmail\/v1\/users\/me\/(messages(?:\/(?!send)\w+)?|labels(?:\/\w+)?)$/.exec(url.pathname)?.[1];
      if (url.hostname !== 'gmail.googleapis.com' || !path) return rest(input, init);
      this.calls.push(`${init.method ?? 'GET'} ${path}`);
      if (init.method === 'DELETE') {
        const gone = path.split('/')[1]!;
        this.labels = this.labels.filter(({ id }) => id !== gone);
        for (const mail of this.mails) mail.labels = mail.labels.filter((label) => label !== gone);
        return new Response(null, { status: 204 });
      }
      return this.answer(path, url.searchParams, init.body ? JSON.parse(String(init.body)) : undefined);
    }) as typeof fetch;
  }

  by(subject: string): Fake {
    return this.mails.find((mail) => mail.subject === subject)!;
  }
  /** Which labels each one has, without the ones she adds. */
  snapshot(): string {
    return JSON.stringify(this.mails.map((mail) => [mail.id, mail.labels.filter((label) => !label.startsWith('Label_new')).sort()]));
  }

  private answer(path: string, query: URLSearchParams, body: any): Response {
    if (path === 'labels') {
      if (!body) return Response.json({ labels: this.labels });
      const made = { id: `Label_new${(this.made += 1)}`, name: String(body.name), type: 'user', ...(body.labelListVisibility ? { hidden: true } : {}) };
      this.labels.push(made);
      return Response.json(made);
    }
    if (path === 'messages/batchModify') {
      if (this.quota) {
        this.quota -= 1;
        return Response.json({ error: { message: 'rateLimitExceeded' } }, { status: 429 });
      }
      assertSize(body.ids);
      this.changes += 1;
      for (const mail of this.mails) if (body.ids.includes(mail.id)) mail.labels = [...new Set([...mail.labels.filter((label) => !body.removeLabelIds.includes(label)), ...body.addLabelIds])];
      return new Response(null, { status: 204 });
    }
    if (path === 'messages') {
      const q = query.get('q') ?? '';
      const label = query.get('labelIds');
      const matches = parse(q, this.leaky);
      const hidden = ({ labels }: Fake) => !label && ((labels.includes('TRASH') && !/in:trash/.test(q)) || (labels.includes('SPAM') && !/in:spam/.test(q)));
      const found = this.mails.filter((mail) => !hidden(mail) && (!label || mail.labels.includes(label)) && matches(mail));
      const from = Number(query.get('pageToken') ?? 0);
      const to = from + Number(query.get('maxResults'));
      return Response.json({ messages: found.slice(from, to).map(({ id }) => ({ id })), ...(to < found.length ? { nextPageToken: String(to) } : {}) });
    }
    const mail = this.mails.find(({ id }) => id === path.split('/')[1])!;
    const headers = { From: mail.from, Subject: mail.subject, To: mail.to ?? 'yo@gmail.com', ...mail.headers };
    return Response.json({ id: mail.id, labelIds: mail.labels, snippet: mail.snippet ?? '', internalDate: String(Date.now() - mail.days * 86_400_000), payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) } });
  }
}

function assertSize(ids: string[]): void {
  if (!ids.length || ids.length > 1000) throw new Error(`batchModify with ${ids.length}`);
}
