/**
 * Helen's own database (Turso/libSQL over HTTP, no new dependency): her hidden
 * documents and journal live here, Recordatorios stays an integration for his
 * tasks. Without HELEN_DB_URL/HELEN_DB_TOKEN nothing changes: RemoteStore alone.
 * With them, SplitStore merges both and a Recordatorios outage degrades to
 * "no tasks right now" instead of closing Helen's door (keys, switches and
 * «parar todo» are hidden documents, so they must not depend on Neon).
 */
import { env } from './env.ts';
import { HIDDEN } from './lists.ts';
import { emptySnapshot, type AppNotice, type AppTool, type Journal, type JournalEntry, type Raw, type RemoteStore, type Snapshot, type Store } from './recordatorios.ts';
import type { Heard } from './calm.ts';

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
  /** Highest version wins, same rule as Recordatorios: a late write never undoes a newer one. */
  async putDocs(items: Raw[]): Promise<void> {
    await this.init();
    for (const item of items)
      await this.sql.execute(
        'INSERT INTO helen_docs (account_id, id, version, updated_at, deleted_at, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, id) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, body = excluded.body WHERE excluded.version > helen_docs.version',
        [this.accountId, item.id, Number(item.version ?? 1), item.updated_at ?? new Date().toISOString(), item.deleted_at ?? null, JSON.stringify(item)],
      );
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
 * Third Store implementation: Recordatorios for his tasks/lists, her own
 * database for hidden documents and journal. If Recordatorios is down, load
 * still succeeds with her documents (door, keys, switches) and no tasks;
 * `degraded` says so instead of pretending the tasks are empty for real.
 */
export class SplitStore implements Store {
  readonly demo = false;
  degraded = false;
  private merged: Snapshot | null = null;
  /** Recordatorios is only an integration for his tasks now: it may be absent. */
  private readonly remote: RemoteStore | null;
  private readonly own: OwnDb;
  constructor(remote: RemoteStore | null, own: OwnDb) { this.remote = remote; this.own = own; }
  get accountId(): string { return env.ownerId; }
  get heard(): Record<string, Heard> { return this.remote?.heard ?? {}; }
  get data(): Snapshot {
    if (!this.merged) throw new Error('load() has to come first');
    return this.merged;
  }
  async load(maxAge = 0): Promise<Snapshot> {
    const [ownDocs, remote] = await Promise.all([
      this.own.docs(),
      this.remote
        ? this.remote.load(maxAge).then((data) => ({ data, down: false })).catch(() => ({ data: emptySnapshot(), down: true }))
        : Promise.resolve({ data: emptySnapshot(), down: true }),
    ]);
    this.degraded = remote.down;
    // First load with Recordatorios alive migrates her hidden documents by
    // itself (version wins, nothing deleted at the source): a fresh own
    // database must never mean «key unknown» at the door. Later loads only
    // copy what is missing or newer, so this is not a write every time.
    if (!remote.down) {
      const ownVersion = new Map(ownDocs.map((doc) => [doc.id, Number(doc.version) || 0]));
      const pending = [...remote.data.lists.values()].filter(
        (item) => isHidden(item.id) && (Number(item.version) || 0) > (ownVersion.get(item.id) ?? -1),
      );
      if (pending.length) {
        await this.own.putDocs(pending).catch(() => undefined);
        for (const doc of pending) if ((Number(doc.version) || 0) > (ownVersion.get(doc.id) ?? -1)) ownDocs.push(doc);
      }
    }
    const data: Snapshot = { ...remote.data, lists: new Map(remote.data.lists) };
    // Her database wins for hidden documents; Recordatorios copies are the pre-migration past.
    for (const doc of ownDocs) data.lists.set(doc.id, doc);
    this.merged = data;
    return data;
  }
  async write(build: Parameters<Store['write']>[0]): Promise<void> {
    const change = build(this.data, new Set());
    const hidden = (change.lists ?? []).filter((item) => isHidden(item.id));
    const rest = { tasks: change.tasks ?? [], lists: (change.lists ?? []).filter((item) => !isHidden(item.id)) };
    if (hidden.length) {
      const stamped = hidden.map((item) => ({ ...item, user_id: this.accountId, updated_at: new Date().toISOString(), version: (Number(this.data.lists.get(item.id)?.version) || 0) + 1 }));
      await this.own.putDocs(stamped);
      for (const item of stamped) this.data.lists.set(item.id, item);
    }
    if (rest.tasks.length || rest.lists.length) {
      if (this.degraded) throw new Error('Recordatorios no responde: las tareas quedan en espera, lo de Helen sí se guardó.');
      await this.remote!.write(() => rest);
      this.merged = { ...this.remote!.data, lists: new Map([...this.remote!.data.lists, ...[...this.data.lists].filter(([id]) => isHidden(id))]) };
    }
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
  rest(until: number): Promise<void> { return this.remote ? this.remote.rest(until) : Promise.resolve(); }
}

/** Her own database is configured: identity, keys and hidden documents live there. */
export const hasOwnDb = (): boolean => Boolean(env.ownDb.url && env.ownDb.token);

/**
 * Wrap when her database is configured; otherwise today's behaviour, untouched.
 * Her documents are keyed by her own owner id, never by the Recordatorios
 * account id: that account is an integration, not her identity.
 */
export function withOwnDb(remote: RemoteStore | null): Store {
  const { url, token } = env.ownDb;
  if (url && token) return new SplitStore(remote, new OwnDb(tursoClient(url, token), env.ownerId));
  if (!remote) throw new Error('Falta la base propia de Helen (TURSO_DATABASE_URL/TURSO_AUTH_TOKEN).');
  return remote;
}

/** Helen alone, no Recordatorios at all: door, identity, keys and her documents. */
export const ownStore = (): Store => withOwnDb(null);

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
