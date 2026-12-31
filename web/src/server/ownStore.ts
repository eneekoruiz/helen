/**
 * Helen's own database (Turso/libSQL over HTTP, no new dependency): her hidden
 * documents and journal live here, Recordatorios stays an integration for his
 * tasks. Without HELEN_DB_URL/HELEN_DB_TOKEN nothing changes: RemoteStore alone.
 * With them, SplitStore puts both together and a Recordatorios outage degrades to
 * "no tasks right now" instead of closing Helen's door (keys, switches and
 * «parar todo» are hidden documents, so they must not depend on Neon).
 */
import { contents, kept, KEYS } from './cipher.ts';
import { env, redact } from './env.ts';
import { ApiError } from './http.ts';
import { HIDDEN } from './lists.ts';
import { emptySnapshot, inTurn, listeningTo, type AppNotice, type AppTool, type Change, type Journal, type JournalEntry, type Raw, type RemoteStore, type Snapshot, type Store } from './recordatorios.ts';
import { changed, mark, rest, type Heard } from './calm.ts';
import type { DocName } from './tool.ts';

type Value = string | number | null;
export interface SqlClient {
  execute(sql: string, args?: Value[]): Promise<Array<Record<string, Value>>>;
}

/** Turso HTTP pipeline API. `libsql://x.turso.io` and `https://x.turso.io` both work. */
export function tursoClient(url: string, token: string, fetchFn: typeof fetch = fetch): SqlClient {
  const base = url.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  return {
    async execute(sql, args = []) {
      const response = await fetchFn(`${base}/v2/pipeline`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          requests: [
            { type: 'execute', stmt: { sql, args: args.map((v) => (v === null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(Math.trunc(v)) } : { type: 'text', value: v })) } },
            { type: 'close' },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error(`Base de datos de Helen: HTTP ${response.status}`);
      const body: any = await response.json();
      const result = body?.results?.[0];
      if (result?.type === 'error') throw new Error(`Base de datos de Helen: ${result.error?.message ?? 'error'}`);
      const rows = result?.response?.result?.rows ?? [];
      const cols: string[] = (result?.response?.result?.cols ?? []).map((c: any) => c.name);
      return rows.map((row: any[]) => Object.fromEntries(cols.map((name, i) => [name, row[i]?.value ?? null])));
    },
  };
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS helen_docs (account_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, body TEXT NOT NULL, PRIMARY KEY (account_id, id))',
  'CREATE TABLE IF NOT EXISTS helen_journal (account_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, text TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, id))',
  'CREATE INDEX IF NOT EXISTS helen_journal_at ON helen_journal (account_id, at)',
];

export const isHidden = (id: string): boolean => id.startsWith(`${HIDDEN}helen_`);

const version = (doc?: Raw): number => Number(doc?.version) || 0;
/** Up to which version of the one in Recordatorios this one already has. The rows copied before this was written down carry `isShared`, that only Recordatorios puts. */
const had = (doc?: Raw): number => (doc ? Number(doc.had ?? ('isShared' in doc ? doc.version : -1)) : -1);

/** Her hidden documents + journal in her own database. Tasks never come here. */
export class OwnDb {
  private ready: Promise<void> | null = null;
  private readonly sql: SqlClient;
  private readonly accountId: string;
  constructor(sql: SqlClient, accountId: string) { this.sql = sql; this.accountId = accountId; }
  private init(): Promise<void> {
    this.ready ??= (async () => { for (const stmt of SCHEMA) await this.sql.execute(stmt); })();
    return this.ready;
  }
  async docs(): Promise<Raw[]> {
    await this.init();
    const rows = await this.sql.execute('SELECT id, version, updated_at, deleted_at, body FROM helen_docs WHERE account_id = ?', [this.accountId]);
    return rows.map((r) => ({ ...JSON.parse(String(r.body)), id: String(r.id), version: Number(r.version), updated_at: String(r.updated_at), deleted_at: r.deleted_at ? String(r.deleted_at) : null }));
  }
  /**
   * Highest version wins, same rule as Recordatorios: a late write never undoes a newer one. Answers what is there instead of the ones that came late.
   * `expected`: the version each document had when the caller read it. With it,
   * a document changed since (a Philips connection saved meanwhile) is not
   * overwritten by a join built from the stale copy, however high the joined
   * version counts: it comes back as a winner and the next load joins afresh.
   */
  async putDocs(items: Raw[], expected?: ReadonlyMap<string, number>): Promise<Raw[]> {
    await this.init();
    let late = 0;
    const taken = new Set<string>();
    for (const item of items) {
      const cas = expected?.has(item.id);
      const [kept] = await this.sql.execute(
        `INSERT INTO helen_docs (account_id, id, version, updated_at, deleted_at, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, id) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, body = excluded.body WHERE excluded.version > helen_docs.version${cas ? ' AND helen_docs.version = ?' : ''} RETURNING id`,
        [this.accountId, item.id, Number(item.version ?? 1), item.updated_at ?? new Date().toISOString(), item.deleted_at ?? null, JSON.stringify(item), ...(cas ? [expected!.get(item.id)!] : [])],
      );
      if (kept) taken.add(item.id);
      else late += 1;
    }
    return late ? (await this.docs()).filter(({ id }) => !taken.has(id) && items.some((item) => item.id === id)) : [];
  }
  readonly journal: Journal = {
    note: async (entries) => {
      await this.init();
      let saved = 0;
      for (const e of entries) {
        await this.sql.execute(
          'INSERT INTO helen_journal (account_id, id, kind, at, text, data, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, id) DO UPDATE SET kind = excluded.kind, at = excluded.at, text = excluded.text, data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted WHERE excluded.updated_at > helen_journal.updated_at',
          [this.accountId, e.id, e.kind, e.at, e.text, JSON.stringify(e.data ?? {}), e.updatedAt, e.deleted ? 1 : 0],
        );
        saved += 1;
      }
      return saved;
    },
    search: async ({ kind, q = '', from, to, limit = 100 }) => {
      await this.init();
      const rows = await this.sql.execute('SELECT * FROM helen_journal WHERE account_id = ? AND deleted = 0 ORDER BY at DESC LIMIT ?', [this.accountId, Math.min(limit * 4, 2000)]);
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      return rows
        .map((r): JournalEntry => ({ id: String(r.id), kind: String(r.kind), at: String(r.at), text: String(r.text), data: JSON.parse(String(r.data)), updatedAt: String(r.updated_at) }))
        .filter((e) => (!kind || kind.split(',').includes(e.kind)) && (!from || new Date(e.at) >= from) && (!to || new Date(e.at) < to) && words.every((w) => e.text.toLowerCase().includes(w)))
        .slice(0, limit);
    },
  };
}

/**
 * Who answers for the one asking, and so what a failure of Recordatorios means.
 * - `helen`: she knows by herself who it is (one of her keys, her own session, the account of the server).
 * - `cookie`: he came in with his Recordatorios account. It may be down; when it says that session is over, it is over.
 * - `nadie`: a Recordatorios session shown from outside. Anybody can write one, so without its yes there is nothing.
 */
export type Vouch = 'helen' | 'cookie' | 'nadie';

/**
 * Third Store implementation: Recordatorios for his tasks/lists, her own
 * database for hidden documents and journal. If Recordatorios is down, load
 * still succeeds with her documents (door, keys, switches) and no tasks;
 * `degraded` says so instead of pretending the tasks are empty for real.
 */
export class SplitStore implements Store {
  readonly demo = false;
  degraded = false;
  /** Recordatorios answers, but does not take the session it was given. */
  refused = false;
  heard: Record<string, Heard> = {};
  mark: string | null = null;
  private merged: Snapshot | null = null;
  /** Recordatorios is only an integration for his tasks now: it may be absent. */
  private readonly remote: RemoteStore | null;
  private readonly own: OwnDb;
  private readonly vouch: Vouch;
  constructor(remote: RemoteStore | null, own: OwnDb, vouch: Vouch = 'nadie') { this.remote = remote; this.own = own; this.vouch = vouch; }
  get accountId(): string { return env.ownerId; }
  /** The session of his tasks, for what has to carry it: his computers and the keys of other agents. */
  get token(): string { return this.remote?.token ?? ''; }
  private get email(): string { return this.remote?.email ?? env.email ?? env.ownerEmail ?? ''; }
  get data(): Snapshot {
    if (!this.merged) throw new Error('load() has to come first');
    return this.merged;
  }
  async load(maxAge = 0): Promise<Snapshot> {
    // Before reading: what another channel writes meanwhile must show.
    this.mark = await mark(this.email);
    const [ownDocs, remote] = await Promise.all([this.own.docs(), this.tasks(maxAge)]);
    this.degraded = remote.down;
    const hers = new Map(ownDocs.map((doc) => [doc.id, doc]));
    if (!remote.down) await this.adopt(hers, remote.data);
    // Her database wins for hidden documents; what Recordatorios has of them is already in it.
    const data: Snapshot = { ...remote.data, lists: new Map([...remote.data.lists, ...hers]) };
    this.merged = data;
    this.heard = await listeningTo(this, this.email);
    return data;
  }
  /**
   * Her documents that Recordatorios has and she has not read yet. The ones she does not have are copied as they are, so a
   * fresh own database never means «key unknown» at the door. The ones she has too were born here while Recordatorios
   * could not be read: both are put together, whichever has the higher version, because each one knows things that the
   * other does not. Once for each version of it, and nothing is deleted there.
   */
  private async adopt(hers: Map<string, Raw>, remote: Snapshot): Promise<void> {
    const late = [...remote.lists.values()].filter((item) => isHidden(item.id) && version(item) > had(hers.get(item.id)));
    if (!late.length) return;
    const { joinDocs } = await import('./join.ts');
    const mine = { lists: new Map(hers) };
    // Theirs opens with the key it has there or, once he has written his code here, with the same one as it is kept here.
    const theirs = (id: string): Record<string, any> => {
      try {
        return contents(remote, id)!;
      } catch {
        return contents({ lists: new Map(remote.lists).set(KEYS, mine.lists.get(KEYS)!) }, id)!;
      }
    };
    const alive = (doc?: Raw): boolean => Boolean(doc && !doc.deleted_at);
    // What locks the others goes first: with it they are locked again.
    late.sort((a, b) => Number(b.id === KEYS) - Number(a.id === KEYS));
    const sameLock = !alive(hers.get(KEYS)) || hers.get(KEYS)!.helen?.server === remote.lists.get(KEYS)?.helen?.server;
    const updated_at = new Date().toISOString();
    const out: Raw[] = [];
    for (const item of late) {
      const own = hers.get(item.id);
      const next = { ...item, ...own, user_id: this.accountId, updated_at, version: Math.max(version(item), version(own)) + 1, had: version(item) };
      let doc: Raw;
      if (item.id === KEYS) doc = alive(own) ? next : { ...next, deleted_at: item.deleted_at ?? null, helen: item.helen };
      else if (!alive(item) || typeof item.helen !== 'object' || !item.helen) doc = own ? next : { ...item, had: version(item) };
      else if (!own && sameLock) doc = { ...item, had: version(item) };
      else {
        try {
          const was = theirs(item.id);
          const now = contents({ lists: hers }, item.id);
          doc = { ...next, deleted_at: null, helen: kept(mine, item.id, now ? joinDocs(item.id.slice(`${HIDDEN}helen_`.length) as DocName, was, now) : was) };
        } catch (error) {
          // Locked with a key that this server does not have: it waits until he writes his code.
          console.error('[helen] documento sin juntar:', item.id, redact(error instanceof Error ? error.message : 'unknown'));
          continue;
        }
      }
      mine.lists.set(doc.id, doc);
      out.push(doc);
    }
    // Another server may have done it at the same moment: then what it left is what there is.
    // And one that saved something new meanwhile (connecting Philips) is not
    // overwritten by this join, built from before: it joins again next load.
    const expected = new Map(out.map((doc) => [doc.id, version(hers.get(doc.id))]));
    const winners = await this.own.putDocs(out, expected).catch((error: unknown) => {
      console.error('[helen] base propia:', redact(error instanceof Error ? error.message : 'unknown'));
      return [];
    });
    for (const doc of [...out, ...winners]) hers.set(doc.id, doc);
  }
  /** Another channel has to look again. If two have written at once, so does this one. */
  private async written(): Promise<void> {
    if (!this.remote || this.degraded) return void (this.mark = await changed(this.email, this.mark));
    if (this.remote.mark !== this.mark) this.remote.mark = null;
    await this.remote.written();
    this.mark = this.remote.mark;
  }
  private async tasks(maxAge: number): Promise<{ data: Snapshot; down: boolean }> {
    this.refused = false;
    if (!this.remote) return { data: emptySnapshot(), down: true };
    try {
      return { data: await this.remote.load(maxAge), down: false };
    } catch (error) {
      this.refused = error instanceof ApiError && error.code === 'signed_out';
      // Nothing of his is given to somebody only Recordatorios can recognise while it has not done it.
      if (this.vouch === 'nadie' || (this.vouch === 'cookie' && this.refused)) throw error;
      if (!(error instanceof ApiError)) console.error('[helen] Recordatorios:', redact(error instanceof Error ? error.message : 'unknown'));
      return { data: emptySnapshot(), down: true };
    }
  }
  async write(build: Parameters<Store['write']>[0]): Promise<void> {
    const his = ({ tasks = [], lists = [] }: Change): Required<Change> => ({ tasks, lists: lists.filter((item) => !isHidden(item.id)) });
    const { tasks, lists } = await inTurn(`hers ${this.accountId}`, async () => {
      const first = build(this.data, new Set());
      let change = first;
      // Another server may have written the same document meanwhile: it is done again over what it left, never on top of it.
      let lost: ReadonlySet<string> | null = null;
      for (let attempt = 0; ; attempt += 1) {
        const updated_at = new Date().toISOString();
        const hers = (change.lists ?? [])
          .filter((item) => isHidden(item.id) && (!lost || lost.has(item.id)))
          .map((item) => ({ ...item, user_id: this.accountId, updated_at, version: (Number(this.data.lists.get(item.id)?.version) || 0) + 1 }));
        if (!hers.length) return his(first);
        const winners = await this.own.putDocs(hers);
        await this.written();
        for (const item of [...hers, ...winners]) this.data.lists.set(item.id, item);
        if (!winners.length) return his(first);
        if (attempt === 3) throw new ApiError(409, 'internal', 'Otro dispositivo estaba cambiando lo mismo. Prueba otra vez.', { retry: true });
        lost = new Set(winners.map(({ id }) => id));
        change = build(this.data, lost);
      }
    });
    if (!tasks.length && !lists.length) return;
    if (this.degraded) throw new ApiError(503, 'recordatorios', 'Recordatorios no responde: las tareas quedan en espera, lo de Helen sí se guardó.');
    // Built again there, on what Recordatorios has now and on what it says that came first.
    const alone = this.remote!.mark === this.mark;
    await this.remote!.write((data, late) => his(build(this.over(data), late)));
    this.mark = alone ? this.remote!.mark : null;
    this.merged = this.over(this.remote!.data);
  }
  /** What Recordatorios has, with her own documents instead of the ones from before. */
  private over(data: Snapshot): Snapshot {
    return { ...data, lists: new Map([...data.lists, ...[...this.data.lists].filter(([id]) => isHidden(id))]) };
  }
  async batch(job: () => Promise<void>): Promise<void> {
    // Writes route one by one; batching across two databases cannot be atomic, so it is not faked.
    await job();
  }
  mcp(name: AppTool, args: Record<string, unknown>): Promise<any> {
    if (!this.remote) return Promise.reject(new Error('Recordatorios no está conectado: esa herramienta es de su app.'));
    return this.remote.mcp(name, args);
  }
  push(notice: AppNotice): Promise<boolean> { return this.remote ? this.remote.push(notice).catch(() => false) : Promise.resolve(false); }
  get journal(): Journal { return this.own.journal; }
  rest(until: number): Promise<void> { return rest(this.email, this.mark, until); }
}

/** Her own database is configured: identity, keys and hidden documents live there. */
export const hasOwnDb = (): boolean => Boolean(env.ownDb.url && env.ownDb.token);

/**
 * Wrap when her database is configured; otherwise today's behaviour, untouched.
 * Her documents are keyed by her own owner id, never by the Recordatorios
 * account id: that account is an integration, not her identity.
 */
export function withOwnDb(remote: RemoteStore | null, vouch: Vouch = 'nadie'): Store {
  const { url, token } = env.ownDb;
  if (url && token) return new SplitStore(remote, new OwnDb(tursoClient(url, token), env.ownerId), vouch);
  if (!remote) throw new Error('Falta la base propia de Helen (TURSO_DATABASE_URL/TURSO_AUTH_TOKEN).');
  return remote;
}

/** Helen alone, no Recordatorios at all: door, identity, keys and her documents. */
export const ownStore = (): Store => withOwnDb(null, 'helen');

/**
 * One-off migration, run by hand with his session: copy hidden documents and
 * journal from Recordatorios into her database. Idempotent (version/updatedAt
 * wins), deletes nothing at the source, safe to re-run and to roll back by
 * simply unsetting HELEN_DB_URL.
 */
export async function migrateHiddenDocs(remote: RemoteStore, own: OwnDb): Promise<{ docs: number; journal: number }> {
  const data = await remote.load();
  const docs = [...data.lists.values()].filter((item) => isHidden(item.id));
  await own.putDocs(docs);
  const entries = await remote.journal.search({ limit: 2000 }).catch(() => [] as JournalEntry[]);
  const journal = entries.length ? await own.journal.note(entries) : 0;
  return { docs: docs.length, journal };
}
