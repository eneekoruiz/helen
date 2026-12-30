/**
 * Helen's own database (Turso/libSQL over HTTP, no new dependency): her hidden
 * documents and journal live here, Recordatorios stays an integration for his
 * tasks. Without HELEN_DB_URL/HELEN_DB_TOKEN nothing changes: RemoteStore alone.
 * With them, SplitStore puts both together and a Recordatorios outage degrades to
 * "no tasks right now" instead of closing Helen's door (keys, switches and
 * «parar todo» are hidden documents, so they must not depend on Neon).
 */
import { contents, kept, KEYS } from './cipher.ts';
import { seal, unseal } from './crypto.ts';
import { env, redact } from './env.ts';
import { ApiError } from './http.ts';
import { HIDDEN } from './lists.ts';
import { deliver, over, pack, pending, printOf, unpack, wait, type MeantimeDoc } from './meantime.ts';
import { claims, emptySnapshot, inTurn, issuedAt, lastSession, listeningTo, RemoteStore, shelves, silence, type AppNotice, type AppTool, type Change, type Journal, type JournalEntry, type Raw, type Snapshot, type Store } from './recordatorios.ts';
import { changed, mark, rest, type Heard } from './calm.ts';
import { HOUR, MINUTE } from './time.ts';
import type { DocName } from './tool.ts';
import { fold } from './when.ts';

type Value = string | number | null;
type Row = Record<string, Value>;
type Statement = [sql: string, args?: Value[]];
export interface SqlClient {
  /** In one trip, and when they write, all of them or none. The rows of each. */
  run(statements: Statement[]): Promise<Row[][]>;
}

const typed = (value: Value) => (value === null ? { type: 'null' } : typeof value === 'number' ? { type: 'integer', value: String(Math.trunc(value)) } : { type: 'text', value });
const ok = (step: number) => ({ type: 'ok', step });

/** Turso HTTP pipeline API. `libsql://x.turso.io` and `https://x.turso.io` both work. A batch: https://github.com/tursodatabase/libsql/blob/main/docs/HRANA_3_SPEC.md */
export function tursoClient(url: string, token: string, fetchFn: typeof fetch = fetch): SqlClient {
  const base = url.replace(/^(?:libsql|wss):\/\//, 'https://').replace(/\/+$/, '');
  return {
    async run(statements) {
      // His whole life goes with the key: never in the clear, except to this very computer.
      if (!/^(?:https:\/\/|http:\/\/(?:localhost|127\.0\.0\.1)(?:[:/]|$))/.test(base)) throw new Error('TURSO_DATABASE_URL has to begin with libsql:// or https://');
      const stmts = statements.map(([sql, args = []]) => ({ sql, args: args.map(typed) }));
      const writes = statements.some(([sql]) => !sql.startsWith('SELECT'));
      const steps = writes
        ? [
            { stmt: { sql: 'BEGIN IMMEDIATE' } },
            ...stmts.map((stmt, i) => ({ condition: ok(i), stmt })),
            { condition: ok(stmts.length), stmt: { sql: 'COMMIT' } },
            { condition: { type: 'not', cond: ok(stmts.length + 1) }, stmt: { sql: 'ROLLBACK' } },
          ]
        : stmts.map((stmt) => ({ stmt }));
      const response = await fetchFn(`${base}/v2/pipeline`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ requests: [{ type: 'batch', batch: { steps } }, { type: 'close' }] }),
        signal: AbortSignal.timeout(12_000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const answer: any = (await response.json())?.results?.[0];
      const { step_results: results = [], step_errors: errors = [] } = answer?.response?.result ?? {};
      const failed = answer?.type === 'error' ? answer.error : errors.find(Boolean);
      if (failed || results.length !== steps.length) throw new Error(failed?.message ?? 'no answer');
      return results.slice(Number(writes), Number(writes) + stmts.length).map(({ cols, rows }: any): Row[] => rows.map((row: any[]) => Object.fromEntries(cols.map(({ name }: any, i: number) => [name, row[i]?.value ?? null]))));
    },
  };
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS helen_docs (account_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, body TEXT NOT NULL, PRIMARY KEY (account_id, id))',
  'CREATE TABLE IF NOT EXISTS helen_journal (account_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, text TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, id))',
  'CREATE INDEX IF NOT EXISTS helen_journal_at ON helen_journal (account_id, at)',
  // What Recordatorios has of the journal: which change of each entry and, without a name, up to when it has been read.
  'CREATE TABLE IF NOT EXISTS helen_journal_shared (account_id TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (account_id, id))',
].map((sql): Statement => [sql]);

/** The latest change of an entry stays. Between two of the same instant, the one that has just been written here. */
const noteSql = (wins: '>' | '>=') =>
  `INSERT INTO helen_journal (account_id, id, kind, at, text, data, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, id) DO UPDATE SET kind = excluded.kind, at = excluded.at, text = excluded.text, data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted WHERE excluded.updated_at ${wins} helen_journal.updated_at RETURNING id`;
const SHARED = 'INSERT INTO helen_journal_shared (account_id, id, updated_at) VALUES (?, ?, ?) ON CONFLICT (account_id, id) DO UPDATE SET updated_at = excluded.updated_at WHERE excluded.updated_at > helen_journal_shared.updated_at';
/** What his app shows. The conversation is only hers. */
const SHOWN = "('body', 'mood')";
/** What Recordatorios takes at once. */
const MAX_SHARED = 200;
/** How many are read at a time when there are words to look for. */
const PAGE = 500;
/** Without anybody looking for something, his app is read again after this. */
const SHARE = 6 * HOUR;
/** The copy of his tasks is not made again before this. */
const FRESH = 15 * MINUTE;

const iso = (at: string): string => new Date(at).toISOString();
const entryOf = (row: Row): JournalEntry => ({
  id: String(row.id), kind: String(row.kind), at: String(row.at), text: String(row.text), data: JSON.parse(String(row.data)), updatedAt: String(row.updated_at), ...(Number(row.deleted) ? { deleted: true } : {}),
});

export const isHidden = (id: string): boolean => id.startsWith(`${HIDDEN}helen_`);

const version = (doc?: Raw): number => Number(doc?.version) || 0;
/** Up to which version of the one in Recordatorios this one already has. The rows copied before this was written down carry `isShared`, that only Recordatorios puts. */
const had = (doc?: Raw): number => (doc ? Number(doc.had ?? ('isShared' in doc ? doc.version : -1)) : -1);

/** Her hidden documents + journal in her own database. Tasks never come here. */
export class OwnDb {
  private readonly sql: SqlClient;
  private readonly accountId: string;
  constructor(sql: SqlClient, accountId: string) { this.sql = sql; this.accountId = accountId; }
  /** Another shelf of the same database: what is in it does not come with her documents. */
  apart(name: string): OwnDb {
    return new OwnDb(this.sql, `${this.accountId} ${name}`);
  }
  private async run(...statements: Statement[]): Promise<Row[][]> {
    if (!statements.length) return [];
    try {
      return await this.sql.run(statements).catch(async (error: unknown) => {
        // A database that has just been made, or one from before this version.
        if (!(error instanceof Error && /no such table/i.test(error.message))) throw error;
        return (await this.sql.run([...SCHEMA, ...statements])).slice(SCHEMA.length);
      });
    } catch (error) {
      console.error('[helen] base propia:', redact(error instanceof Error ? error.message : 'unknown'));
      throw new ApiError(503, 'internal', 'La base de datos de Helen no contesta ahora mismo. Prueba en un momento.');
    }
  }
  /** Every row is looked at each time, but only what this server does not have yet comes whole. */
  async docs(): Promise<Raw[]> {
    const before = shelves.get(this.accountId);
    const have = [...(before?.values() ?? [])].map(({ id, version, updated_at }) => ` ${id}=${version}@${updated_at} `).join('');
    const [rows] = await this.run([
      "SELECT id, version, updated_at, deleted_at, CASE WHEN instr(?, ' ' || id || '=' || version || '@' || updated_at || ' ') THEN NULL ELSE body END AS body FROM helen_docs WHERE account_id = ?",
      [have, this.accountId],
    ]);
    const now = rows!.map((r): Raw =>
      r.body === null ? before!.get(String(r.id))! : { ...JSON.parse(String(r.body)), id: String(r.id), version: Number(r.version), updated_at: String(r.updated_at), deleted_at: r.deleted_at ? String(r.deleted_at) : null },
    );
    shelves.set(this.accountId, new Map(now.map((row) => [row.id, row])));
    return now;
  }
  /** Highest version wins, same rule as Recordatorios: a late write never undoes a newer one. Answers what is there instead of the ones that came late. */
  async putDocs(items: Raw[]): Promise<Raw[]> {
    const taken = await this.run(
      ...items.map((item): Statement => [
        'INSERT INTO helen_docs (account_id, id, version, updated_at, deleted_at, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, id) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, body = excluded.body WHERE excluded.version > helen_docs.version RETURNING id',
        [this.accountId, item.id, Number(item.version ?? 1), item.updated_at ?? new Date().toISOString(), item.deleted_at ?? null, JSON.stringify(item)],
      ]),
    );
    const late = new Set(items.filter((_, i) => !taken[i]!.length).map(({ id }) => id));
    if (late.size) return (await this.docs()).filter(({ id }) => late.has(id));
    const shelf = shelves.get(this.accountId);
    if (shelf) shelves.set(this.accountId, new Map([...shelf, ...items.map((item) => [item.id, item] as const)]));
    return [];
  }

  private noted(wins: '>' | '>=', { id, kind, at, text, data, updatedAt, deleted }: JournalEntry): Statement {
    return [noteSql(wins), [this.accountId, id, kind, iso(at), text, JSON.stringify(data ?? {}), iso(updatedAt), deleted ? 1 : 0]];
  }
  readonly journal: Journal = {
    note: async (entries) => (await this.run(...entries.map((entry) => this.noted('>=', entry)))).filter((rows) => rows.length).length,
    search: async ({ kind, q = '', from, to, limit = 100 }) => {
      const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const wanted: Statement[] = [
        ['account_id = ? AND deleted = 0', [this.accountId]],
        ...(kind ? [[`kind IN (${kind.split(',').map(() => '?').join(', ')})`, kind.split(',')] as Statement] : []),
        ...(from ? [['at >= ?', [from.toISOString()]] as Statement] : []),
        ...(to ? [['at < ?', [to.toISOString()]] as Statement] : []),
        // Any of these may be written with an accent: the database leaves room for it, and here it is looked at well.
        ...words.map((word): Statement => ['text LIKE ?', [`%${word.replace(/[aceinosuyz]/g, '_')}%`]]),
      ];
      const page = words.length ? PAGE : limit;
      const found: JournalEntry[] = [];
      for (let offset = 0; ; offset += page) {
        const [rows] = await this.run([`SELECT * FROM helen_journal WHERE ${wanted.map(([sql]) => sql).join(' AND ')} ORDER BY at DESC LIMIT ${page} OFFSET ${offset}`, wanted.flatMap(([, args = []]) => args)]);
        found.push(...rows!.map(entryOf).filter(({ text }) => words.every((word) => fold(text).includes(word))));
        if (rows!.length < page || found.length >= limit) return found.slice(0, limit);
      }
    },
  };

  /** What Recordatorios has not seen of what his app shows, also what is no longer there. */
  async waiting(): Promise<JournalEntry[]> {
    const [rows] = await this.run([
      `SELECT j.* FROM helen_journal j LEFT JOIN helen_journal_shared s ON s.account_id = j.account_id AND s.id = j.id WHERE j.account_id = ? AND j.kind IN ${SHOWN} AND (s.id IS NULL OR s.updated_at < j.updated_at) ORDER BY j.updated_at LIMIT ${MAX_SHARED}`,
      [this.accountId],
    ]);
    return rows!.map(entryOf);
  }
  async shared(entries: JournalEntry[]): Promise<void> {
    await this.run(...entries.map(({ id, updatedAt }): Statement => [SHARED, [this.accountId, id, iso(updatedAt)]]));
  }
  /** Up to when his journal there has been read. */
  async readUpTo(): Promise<number> {
    const [rows] = await this.run(["SELECT updated_at FROM helen_journal_shared WHERE account_id = ? AND id = ''", [this.accountId]]);
    return Date.parse(String(rows![0]?.updated_at ?? '')) || 0;
  }
  /** What has come from there, up to then. True when something of it was new here. */
  async learn(entries: JournalEntry[], upTo: number): Promise<boolean> {
    const rows = await this.run(...entries.map((entry) => this.noted('>', entry)), ...[...entries, { id: '', updatedAt: new Date(upTo).toISOString() }].map(({ id, updatedAt }): Statement => [SHARED, [this.accountId, id, iso(updatedAt)]]));
    return rows.slice(0, entries.length).some((row) => row.length);
  }
}

/**
 * Who answers for the one asking, and so what a failure of Recordatorios means.
 * - `helen`: she knows by herself who it is (one of her keys, her own session, the account of the server).
 * - `cookie`: he came in with his Recordatorios account. It may be down; when it says that session is over, it is over.
 * - `nadie`: a Recordatorios session shown from outside. Anybody can write one, so without its yes there is nothing.
 */
export type Vouch = 'helen' | 'cookie' | 'nadie';

const [IDENTITY, MEANTIME, COPY] = ['identity', 'meantime', 'tasks'].map((name) => `${HIDDEN}helen_${name}`) as [string, string, string];
/** A document of hers, or nothing when it cannot be opened: what depends on these goes on without them. */
function peek<T extends object>(lists: Map<string, Raw>, id: string): Partial<T> {
  try {
    return (contents({ lists }, id) as Partial<T> | undefined) ?? {};
  } catch {
    return {};
  }
}
/** The session of his tasks that she keeps. */
const sessionIn = (lists: Map<string, Raw>): string | null => unseal<string>('his-tasks', peek<{ session: string }>(lists, IDENTITY).session);
/** What has not been brought: it looks empty, and whoever looks at it is noticed. */
const unbrought = (rows: Map<string, Raw>, noticed: () => void): Map<string, Raw> =>
  new Proxy(rows, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return noticed(), value;
      return (...args: unknown[]) => {
        if (typeof args[0] !== 'string' || !isHidden(args[0])) noticed();
        return value.apply(target, args);
      };
    },
  });
/** Its next version, to be kept. */
const next = (lists: Map<string, Raw>, id: string, value: object): Raw => ({ ...lists.get(id), id, deleted_at: null, version: version(lists.get(id)) + 1, updated_at: new Date().toISOString(), helen: kept({ lists }, id, value) });

/**
 * Third Store implementation: Recordatorios for his tasks/lists, her own
 * database for hidden documents and journal. If Recordatorios is down, load
 * still succeeds with her documents (door, keys, switches) and the last tasks
 * she saw; what he changes meanwhile waits for it (`meantime.ts`). `degraded`
 * says so instead of pretending that they are the ones of now.
 */
export class SplitStore implements Store {
  readonly demo = false;
  degraded = false;
  /** Recordatorios answers, but does not take the session it was given. */
  refused = false;
  /** Only her documents have been loaded, and somebody has looked at his tasks. */
  missed = false;
  private short = false;
  private coming: Promise<void> | null = null;
  heard: Record<string, Heard> = {};
  mark: string | null = null;
  private merged: Snapshot | null = null;
  /** His journal there, looked at once in each request. */
  private read: Promise<boolean | undefined> | null = null;
  /** Recordatorios is only an integration for his tasks now: it may be absent. */
  private remote: RemoteStore | null;
  private readonly own: OwnDb;
  private readonly vouch: Vouch;
  constructor(remote: RemoteStore | null, own: OwnDb, vouch: Vouch = 'nadie') { this.remote = remote; this.own = own; this.vouch = vouch; }
  get accountId(): string { return env.ownerId; }
  /** The session of his tasks, for what has to carry it: his computers and the keys of other agents. */
  get token(): string { return this.remote?.token ?? ''; }
  get email(): string { return this.remote?.email ?? env.email ?? env.ownerEmail ?? ''; }
  get data(): Snapshot {
    if (!this.merged) throw new Error('load() has to come first');
    return this.merged;
  }
  async load(maxAge = 0, { hers: only = false } = {}): Promise<Snapshot> {
    // Before reading: what another channel writes meanwhile must show.
    this.mark = await mark(this.email);
    // Whoever only Recordatorios can recognise is not left alone with her documents.
    if (only && this.vouch === 'helen') return this.alone();
    // Nobody has brought a session: the last one that was good is tried while her documents, which say which one it is, come.
    const guess = this.remote || this.vouch !== 'helen' || !claims(lastSession.token) ? null : lastSession.token;
    if (guess) this.remote = new RemoteStore(guess);
    const [ownDocs, tried] = await Promise.all([this.own.docs(), this.tasks(maxAge)]);
    const hers = new Map(ownDocs.map((doc) => [doc.id, doc]));
    const wrong = guess !== null && sessionIn(hers) !== guess;
    if (wrong) this.remote = null;
    else if (guess && this.refused) await this.put(hers, IDENTITY, { ...peek(hers, IDENTITY), session: undefined });
    const first = wrong ? { data: emptySnapshot(), down: true } : tried;
    const remote = !this.remote || this.refused ? ((await this.again(hers, maxAge)) ?? first) : first;
    this.short = false;
    this.degraded = remote.down;
    if (!remote.down) {
      await this.adopt(hers, remote.data);
      await this.trust(hers);
      await this.deliver(hers);
      lastSession.token = sessionIn(hers) ?? '';
    }
    const his = remote.down ? await this.meanwhile(hers) : this.remote!.data;
    // Her database wins for hidden documents; what Recordatorios has of them is already in it.
    const data: Snapshot = { ...his, lists: new Map([...his.lists, ...hers]) };
    this.merged = data;
    this.heard = await listeningTo(this, this.email);
    return data;
  }
  /** Only hers. */
  private async alone(): Promise<Snapshot> {
    const hers = new Map((await this.own.docs()).map((doc) => [doc.id, doc]));
    const noticed = () => void (this.missed = true);
    const { timeZone } = peek<MeantimeDoc>(hers, MEANTIME).seen ?? {};
    const { tasks, sections, cycles, serverTime } = emptySnapshot();
    this.short = true;
    this.degraded = false;
    this.merged = {
      tasks: unbrought(tasks, noticed), lists: unbrought(hers, noticed), sections: unbrought(sections, noticed), cycles: unbrought(cycles, noticed), serverTime,
      preferences: new Proxy<Record<string, unknown>>(timeZone ? { timeZone } : {}, { get: (known, key) => (key === 'timeZone' ? known.timeZone : (noticed(), undefined)) }),
    };
    this.heard = await listeningTo(this, this.email);
    return this.merged;
  }
  whole(): Promise<void> {
    if (!this.short) return Promise.resolve();
    return (this.coming ??= this.load().then(() => undefined).finally(() => (this.coming = null)));
  }
  /** What a change says, going by his tasks if it has anything to do with them. */
  private async built(build: Parameters<Store['write']>[0]): Promise<Change> {
    const before = this.missed;
    this.missed = false;
    const change = build(this.data, new Set());
    const his = this.missed || Boolean(change.tasks?.length) || Boolean(change.lists?.some(({ id }) => !isHidden(id)));
    this.missed = before;
    if (!this.short || !his) return change;
    await this.whole();
    return build(this.data, new Set());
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
    const winners = await this.own.putDocs(out).catch((error: unknown) => {
      console.error('[helen] base propia:', redact(error instanceof Error ? error.message : 'unknown'));
      return [];
    });
    for (const doc of [...out, ...winners]) hers.set(doc.id, doc);
  }
  /** With no session of his app, or with one that is over: the last one he came in with. The one he has just been told is over is not looked for. */
  private async again(hers: Map<string, Raw>, maxAge: number): Promise<{ data: Snapshot; down: boolean } | null> {
    const token = sessionIn(hers);
    if (!token || token === this.remote?.token || !claims(token)) return null;
    this.remote = new RemoteStore(token);
    const answer = await this.tasks(maxAge);
    if (this.refused) await this.put(hers, IDENTITY, { ...peek(hers, IDENTITY), session: undefined });
    return answer;
  }
  /** The session he came in with is the one she looks at his tasks with when he is not there. */
  private async trust(hers: Map<string, Raw>): Promise<void> {
    const { token, email } = this.remote!;
    const owner = env.email ?? env.ownerEmail;
    const kept = sessionIn(hers);
    if (!owner || email !== owner || (kept && (kept === token || (issuedAt(kept) >= issuedAt(token) && claims(kept)?.id === this.remote!.accountId)))) return;
    await this.put(hers, IDENTITY, { ...peek(hers, IDENTITY), session: seal('his-tasks', token, 365 * 86_400) });
  }
  /** Of what she keeps for herself. Without it everything goes on, so it breaks nothing. False when another server has written it first: that one is what there is. */
  private async put(hers: Map<string, Raw>, id: string, value: object): Promise<boolean> {
    try {
      const doc = next(hers, id, value);
      const [winner] = await this.own.putDocs([doc]);
      hers.set(id, winner ?? doc);
      return !winner;
    } catch (error) {
      console.error('[helen] base propia:', id, redact(error instanceof Error ? error.message : 'unknown'));
      return true;
    }
  }
  /** What he changed while Recordatorios did not answer goes there. If it cannot be, it goes on waiting. */
  private async deliver(hers: Map<string, Raw>): Promise<void> {
    const { waiting = [] } = peek<MeantimeDoc>(hers, MEANTIME);
    if (!waiting.length) return;
    try {
      await this.remote!.write((data) => deliver(waiting, data));
    } catch (error) {
      return void console.error('[helen] tareas en espera:', redact(error instanceof Error ? error.message : 'unknown'));
    }
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const doc = peek<MeantimeDoc>(hers, MEANTIME);
      if (await this.put(hers, MEANTIME, { ...doc, waiting: pending(doc.waiting, waiting) })) return;
    }
  }
  /** The last tasks she saw, with what he has changed since. */
  private async meanwhile(hers: Map<string, Raw>): Promise<Snapshot> {
    const { seen, waiting } = peek<MeantimeDoc>(hers, MEANTIME);
    let data = emptySnapshot();
    if (seen)
      try {
        const lists = new Map([...hers, ...(await this.own.apart(COPY).docs()).map((doc) => [doc.id, doc] as const)]);
        data = unpack(contents({ lists }, COPY)!.text);
      } catch (error) {
        console.error('[helen] copia de sus tareas:', redact(error instanceof Error ? error.message : 'unknown'));
      }
    return over(data, waiting);
  }
  /** What he sees of his tasks is not of now: of when it is, if there is any, and how many changes of his are waiting. */
  get away(): { seen?: string; waiting: number } | null {
    if (!this.degraded) return null;
    const { seen, waiting = [] } = peek<MeantimeDoc>(this.data.lists, MEANTIME);
    return { ...(seen ? { seen: seen.at } : {}), waiting: waiting.length };
  }
  /** A copy of his tasks, for the day they cannot be seen. */
  private async remember(): Promise<void> {
    if (!this.remote || this.degraded || this.short) return;
    // Locked or open, and with which key, it has to be like the rest, and that does not wait.
    const lock = version(this.data.lists.get(KEYS));
    const print = printOf(this.data);
    const { seen } = peek<MeantimeDoc>(this.data.lists, MEANTIME);
    if (seen && seen.lock === lock && (seen.print === print || Date.now() - Date.parse(seen.at) < FRESH)) return;
    const at = new Date().toISOString();
    const { timeZone } = this.data.preferences;
    await this.own.apart(COPY).putDocs([{ id: COPY, version: Date.now(), updated_at: at, helen: kept(this.data, COPY, { text: pack(this.data) }) }]);
    await this.write((data) => ({ lists: [{ ...data.lists.get(MEANTIME), id: MEANTIME, deleted_at: null, helen: kept(data, MEANTIME, { ...peek<MeantimeDoc>(data.lists, MEANTIME), seen: { at, print, lock, ...(typeof timeZone === 'string' ? { timeZone } : {}) } }) }] }));
  }
  /** What goes from one place to the other when nobody is waiting for it. */
  async settle(): Promise<void> {
    await this.quietly(this.remember());
    await this.quietly(this.own.readUpTo().then((upTo) => (Date.now() - upTo > SHARE ? this.bring(upTo) : false)).then(() => this.send()));
  }
  /** Another channel has to look again. If two have written at once, so does this one. */
  private async written(): Promise<void> {
    if (!this.remote || this.degraded || this.short) return void (this.mark = await changed(this.email, this.mark));
    if (this.remote.mark !== this.mark) this.remote.mark = null;
    await this.remote.written();
    this.mark = this.remote.mark;
  }
  private async tasks(maxAge: number): Promise<{ data: Snapshot; down: boolean }> {
    this.refused = false;
    // It has just failed: he does not wait for it again to be told the same.
    if (!this.remote || (this.vouch !== 'nadie' && silence.until > Date.now())) return { data: emptySnapshot(), down: true };
    try {
      return { data: await this.remote.load(maxAge), down: false };
    } catch (error) {
      this.refused = error instanceof ApiError && error.code === 'signed_out';
      // Nothing of his is given to somebody only Recordatorios can recognise while it has not done it.
      if (this.vouch === 'nadie' || (this.vouch === 'cookie' && this.refused)) throw error;
      if (!(error instanceof ApiError)) console.error('[helen] Recordatorios:', redact(error instanceof Error ? error.message : 'unknown'));
      if (!this.refused) silence.until = Date.now() + MINUTE;
      return { data: emptySnapshot(), down: true };
    }
  }
  async write(build: Parameters<Store['write']>[0]): Promise<void> {
    const his = ({ tasks = [], lists = [] }: Change): Required<Change> => ({ tasks, lists: lists.filter((item) => !isHidden(item.id)) });
    const { tasks, lists } = await inTurn(`hers ${this.accountId}`, async () => {
      const first = await this.built(build);
      let change = first;
      // Another server may have written the same document meanwhile: it is done again over what it left, never on top of it.
      let lost: ReadonlySet<string> | null = null;
      for (let attempt = 0; ; attempt += 1) {
        const updated_at = new Date().toISOString();
        const stamp = (kind: 'tasks' | 'lists') => (item: Raw): Raw => ({ ...item, user_id: this.accountId, updated_at, version: version(this.data[kind].get(item.id)) + 1 });
        const hers = (change.lists ?? []).filter((item) => isHidden(item.id) && (!lost || lost.has(item.id))).map(stamp('lists'));
        // His app does not answer: what he changes in his tasks waits here for it, and he already sees it.
        const aside = this.degraded && (!lost || lost.has(MEANTIME)) ? his(change) : { tasks: [], lists: [] };
        if (aside.tasks.length || aside.lists.length) {
          const doc = peek<MeantimeDoc>(this.data.lists, MEANTIME);
          hers.push({ ...next(this.data.lists, MEANTIME, { ...doc, waiting: wait(doc.waiting, { tasks: aside.tasks.map(stamp('tasks')), lists: aside.lists.map(stamp('lists')) }, this.data) }), user_id: this.accountId });
        }
        if (!hers.length) return his(first);
        const winners = await this.own.putDocs(hers);
        await this.written();
        for (const item of [...hers, ...winners]) this.data.lists.set(item.id, item);
        if (this.degraded) this.merged = over(this.data, peek<MeantimeDoc>(this.data.lists, MEANTIME).waiting);
        if (!winners.length) return his(first);
        if (attempt === 3) throw new ApiError(409, 'internal', 'Otro dispositivo estaba cambiando lo mismo. Prueba otra vez.', { retry: true });
        lost = new Set(winners.map(({ id }) => id));
        change = build(this.data, lost);
      }
    });
    if (this.degraded || (!tasks.length && !lists.length)) return;
    // Built again there, on what Recordatorios has now and on what it says that came first.
    const alone = this.remote!.mark === this.mark;
    try {
      await this.remote!.write((data, late) => his(build(this.over(data), late)));
    } catch (error) {
      if (!this.gone(error)) throw error;
      return this.write((data, lost) => his(build(data, lost)));
    }
    this.mark = alone ? this.remote!.mark : null;
    this.merged = this.over(this.remote!.data);
  }
  /** It has stopped answering since she looked: from here on, what he changes waits like the rest. If it did get there, told again it changes nothing. */
  private gone(error: unknown): boolean {
    if (!(error instanceof ApiError && error.code === 'recordatorios' && error.status === 503)) return false;
    silence.until = Date.now() + MINUTE;
    this.degraded = true;
    return true;
  }
  /** What Recordatorios has, with her own documents instead of the ones from before. */
  private over(data: Snapshot): Snapshot {
    return { ...data, lists: new Map([...data.lists, ...[...this.data.lists].filter(([id]) => isHidden(id))]) };
  }
  async batch(job: () => Promise<void>): Promise<void> {
    // Writes route one by one; batching across two databases cannot be atomic, so it is not faked.
    await job();
  }
  async mcp(name: AppTool, args: Record<string, unknown>): Promise<any> {
    await this.whole();
    if (this.degraded && name === 'log_workout') {
      // What he does at the gym are changes in his tasks: they wait like the rest.
      const { logWorkout } = await import('./demo.ts');
      let done: unknown;
      await this.write((data) => {
        const tasks = new Map(data.tasks);
        done = logWorkout(tasks, args as Parameters<typeof logWorkout>[1]);
        return { tasks: [...tasks.values()].filter((row) => row !== data.tasks.get(row.id)) };
      });
      return done;
    }
    if (!this.remote || this.degraded) throw new ApiError(503, 'recordatorios', 'Recordatorios no responde ahora mismo, y eso solo lo puede hacer su app. Prueba más tarde.');
    let done: unknown;
    try {
      done = await this.remote.mcp(name, args);
    } catch (error) {
      if (!this.gone(error)) throw error;
      return this.mcp(name, args);
    }
    this.merged = this.over(this.remote.data);
    return done;
  }
  /** The one that opens his app already signed in. */
  pass(): Promise<string | null> {
    if (!this.remote || this.degraded) return Promise.reject(new ApiError(503, 'recordatorios', 'Ahora mismo no puedo entrar por ti en Recordatorios. Ábrelo aparte y entra con tu contraseña.', { retry: false }));
    return this.remote.pass();
  }
  async push(notice: AppNotice): Promise<boolean> {
    await this.whole();
    return this.remote ? this.remote.push(notice).catch(() => false) : false;
  }
  /** Hers, with what he writes in his app. It is all here, so it is the same with Recordatorios down. */
  readonly journal: Journal = {
    note: async (entries) => {
      const kept = await this.own.journal.note(entries);
      await this.quietly(this.send());
      return kept;
    },
    search: async (query) => {
      this.read ??= this.quietly(this.bring());
      const [found, news] = await Promise.all([this.own.journal.search(query), this.read]);
      return news ? this.own.journal.search(query) : found;
    },
  };
  /** His app is only another copy: when it fails, what is here is enough. */
  private quietly<T>(job: Promise<T>): Promise<T | undefined> {
    return job.catch((error: unknown) => void console.error('[helen] diario:', redact(error instanceof Error ? error.message : 'unknown')));
  }
  /** What he has written there since the last time comes here. Everything, the first one. True when there was something new. */
  private async bring(upTo?: number): Promise<boolean> {
    await this.whole();
    if (!this.remote || this.degraded) return false;
    let news = false;
    for (let since = upTo ?? (await this.own.readUpTo()); ; ) {
      const page = await this.remote.diary(since);
      if (!page) return news;
      since = Math.max(page.upTo, since + 1);
      news = (await this.own.learn(page.entries, since)) || news;
      if (!page.more) return news;
    }
  }
  /** What his app shows and does not have yet goes there. */
  private async send(): Promise<void> {
    await this.whole();
    while (this.remote && !this.degraded) {
      const waiting = await this.own.waiting();
      if (!waiting.length || (await this.remote.noted(waiting)) === null) return;
      await this.own.shared(waiting);
      if (waiting.length < MAX_SHARED) return;
    }
  }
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
