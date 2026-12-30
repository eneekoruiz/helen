/**
 * His account in the Recordatorios app: the shared database of every channel.
 * The highest `version` wins there, so a write that arrives late comes back in `stale` and is built again.
 */
import { requireOpen } from './access.ts';
import { changed, heard, mark, rest, type Heard } from './calm.ts';
import { contents, readable } from './cipher.ts';
import { env, redact } from './env.ts';
import { ApiError } from './http.ts';
import { HIDDEN } from './lists.ts';
import { ToolError } from './tool.ts';

/** A task, list or section exactly as the app stores it. Fields we do not know are kept when writing. */
export interface Raw {
  id: string;
  version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  [field: string]: any;
}

export interface Snapshot {
  tasks: Map<string, Raw>;
  lists: Map<string, Raw>;
  sections: Map<string, Raw>;
  cycles: Map<string, Raw>;
  preferences: Record<string, any>;
  serverTime: number;
}

export interface Change {
  tasks?: Raw[];
  lists?: Raw[];
}
const KINDS = ['tasks', 'lists'] as const;
type Rows = Record<(typeof KINDS)[number], Raw[]>;
/** Runs again on fresh data for what someone else wrote first. */
type Build = (data: Snapshot, lost: ReadonlySet<string>) => Change;

export interface AppNotice {
  id: string;
  title: string;
  text: string;
  sensitive: boolean;
  kind: 'reminder' | 'briefing';
}

/** Something of his that has a date and is not a task: what was said, how much he weighs, how he was. */
export interface JournalEntry {
  /** Another one with the same id takes its place. */
  id: string;
  /** "talk", "body" or "mood". */
  kind: string;
  at: string;
  text: string;
  data: Record<string, any>;
  /** The latest wins, whoever writes it: Helen or the app. */
  updatedAt: string;
  deleted?: boolean;
}

/** Now, and always after what it takes the place of: with two clocks that do not agree, the last change still wins. */
export const after = (was?: string): string => new Date(Math.max(Date.now(), (Date.parse(was ?? '') || 0) + 1)).toISOString();

export interface Journal {
  /** How many it has kept: none when his Recordatorios has nowhere to keep them yet, or when what it has is newer. */
  note(entries: JournalEntry[]): Promise<number>;
  /** The latest first. Every word of `q` has to be in it, and `to` is not included. */
  search(query: { kind?: string; q?: string; from?: Date; to?: Date; limit?: number }): Promise<JournalEntry[]>;
}

/** Where his data lives. The demo has its own. */
export interface Store {
  readonly accountId: string;
  /** His address in Recordatorios, by which what is written of his is followed. */
  readonly email: string;
  readonly demo: boolean;
  /** The copy taken by `load`, with our own writes in it. */
  readonly data: Snapshot;
  /**
   * `maxAge`: milliseconds the last copy is still good for, to answer without waiting for the database. `hers`: it has
   * nothing to do with his tasks, so nobody waits for Recordatorios nor wakes its database up.
   */
  load(maxAge?: number, only?: { hers?: boolean }): Promise<Snapshot>;
  /** His tasks too, when only hers had been loaded. */
  whole?(): Promise<void>;
  /** Something has looked at his tasks while only hers were here: what it has said has to be asked again. */
  missed?: boolean;
  /** Whole items with what changed. Version and date are set here. `build` runs again on fresh data for what it lost. */
  write(build: Build): Promise<void>;
  /** The writes inside `job` go out together when it ends: each trip to the database is time he waits. All of them or none. */
  batch?(job: () => Promise<void>): Promise<void>;
  /** Tools the app already offers through its MCP server. */
  mcp(name: AppTool, args: Record<string, unknown>): Promise<any>;
  push(notice: AppNotice): Promise<boolean>;
  readonly journal: Journal;
  /** What each computer said last, often newer than its row. */
  heard?: Record<string, Heard>;
  /** Which state of his data this copy is. Null when another channel has written since. */
  readonly mark?: string | null;
  /** His tasks cannot be seen right now. There being none here does not mean that he has none: nothing is undone or taken away because of it. */
  readonly degraded?: boolean;
  /** While they cannot: of when are the ones that are seen, if she had a copy, and how many changes of his wait to go there. */
  readonly away?: { seen?: string; waiting: number } | null;
  /** What goes from one database to the other when nobody is waiting for it. */
  settle?(): Promise<void>;
  /** Nothing of his needs a look before `until`. */
  rest?(until: number): Promise<void>;
}

/** Closed list: `run_system_maintenance`, for one, runs commands on the server and stays out. */
export type AppTool = 'log_workout' | 'manage_app_mode' | 'manage_routine_status' | 'get_stats';

const AGENT = 'Helen-Web/1.0';
const signedOut = () => new ApiError(401, 'signed_out', 'Tu sesión ha caducado. Vuelve a entrar.', { retry: false });
const down = () => new ApiError(503, 'recordatorios', 'Recordatorios no responde ahora mismo. Prueba en un momento.');
/** An older Recordatorios, or one that has not made the table yet. */
const NO_JOURNAL = new Set([404, 503]);
/** The most that it gives at once. */
const DIARY_PAGE = 500;

async function call(path: string, options: { token?: string; body?: unknown; onToken?: (token: string) => void } = {}) {
  let response: Response;
  try {
    response = await fetch(env.recordatoriosUrl + path, {
      method: options.body === undefined ? 'GET' : 'POST',
      headers: {
        'user-agent': AGENT,
        accept: 'application/json',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(12_000),
      redirect: 'error',
    });
  } catch {
    throw down();
  }
  const renewed = response.headers.get('x-refreshed-token');
  if (renewed) options.onToken?.(renewed);
  const body: any = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, body };
}

export interface Claims {
  id: string;
  email: string;
}

/** Who a session token says it is for. Recordatorios checks the signature; nothing is shown until it accepts it. */
export function claims(token: string): Claims | null {
  try {
    const { id, email } = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return typeof id === 'string' && id && typeof email === 'string' ? { id, email: email.toLowerCase() } : null;
  } catch {
    return null;
  }
}

/** When a session was given. The app gives another one as it is used. */
export function issuedAt(token: string): number {
  try {
    return Number(JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')).iat) || 0;
  } catch {
    return 0;
  }
}

export async function login(email: string, password: string, code?: string): Promise<string> {
  const { status, ok, body } = await call('/api/auth/login', { body: { email, password, ...(code ? { code } : {}) } });
  if (ok && typeof body?.token === 'string') return body.token;
  if (status === 401)
    throw new ApiError(401, 'signed_out', body?.error ?? 'Correo o contraseña incorrectos.', {
      retry: false,
      extra: body?.twoFactorRequired ? { twoFactorRequired: true } : {},
    });
  if (status === 400) throw new ApiError(400, 'signed_out', body?.error ?? 'Revisa el correo y la contraseña.', { retry: false });
  if (status === 429) throw new ApiError(429, 'busy', body?.error ?? 'Demasiados intentos. Espera unos minutos.');
  throw down();
}

/** Row of the computers, as `docId` names it. */
const PC = `${HIDDEN}helen_pc`;

/** Of an account in this server instance, so that later requests only ask for what has changed since. */
interface Copy {
  data: Snapshot;
  at: number;
  /** Session that Recordatorios accepted for it. */
  token: string;
  mark: string | null;
  /** What Recordatorios calls this state of his data: brought back, it says at once whether there is anything new. */
  theirs?: string;
}
const copies = new Map<string, Copy>();
const queues = new Map<string, Promise<unknown>>();

/** Recordatorios has just failed to answer: until when this server does not ask it again. */
export const silence = { until: 0 };
/** Her own rows as this server has them: what has not changed since does not travel again, nor is unlocked again. */
export const shelves = new Map<string, ReadonlyMap<string, Raw>>();
/** The session that has just opened his tasks. With it they are asked for at the same time as her documents. */
export const lastSession = { token: '' };

/** Forgets every copy. Only for tests. */
export const resetCopies = (): void => {
  copies.clear();
  shelves.clear();
  silence.until = 0;
  lastSession.token = '';
};

/** One write at a time per account in this instance. */
export function inTurn<T>(id: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(id) ?? Promise.resolve()).then(job, job);
  queues.set(id, next.catch(() => undefined));
  return next;
}

export const emptySnapshot = (): Snapshot => ({ tasks: new Map(), lists: new Map(), sections: new Map(), cycles: new Map(), preferences: {}, serverTime: 0 });

/** What each of his computers said last. */
export const listeningTo = async (store: Pick<Store, 'data'>, email: string): Promise<Record<string, Heard>> => (readable(store) ? heard(email, Object.keys(contents(store.data, PC)?.devices ?? {})) : {});

export class RemoteStore implements Store {
  readonly demo = false;
  readonly accountId: string;
  readonly email: string;
  heard: Record<string, Heard> = {};
  /** Which state of his data this copy is. Null when another channel has written since. */
  mark: string | null = null;
  token: string;
  /** The app renewed the session: the new token has to reach the cookie. */
  renewed = false;
  private loaded: Snapshot | null = null;
  private loadedAt = 0;
  /** What a `batch` has changed here and has not gone out yet. */
  private held: { builds: Build[]; rows: Map<string, Raw>[] } | null = null;

  constructor(token: string) {
    const who = claims(token);
    if (!who) throw signedOut();
    this.token = token;
    this.accountId = who.id;
    this.email = who.email;
  }

  get data(): Snapshot {
    if (!this.loaded) throw new Error('load() has to come first');
    return this.loaded;
  }

  private async call(path: string, body?: unknown) {
    const answer = await call(path, {
      token: this.token,
      body,
      onToken: (token) => {
        this.token = token;
        this.renewed = true;
      },
    });
    if (answer.status === 401) throw signedOut();
    if (answer.status === 429) throw new ApiError(429, 'busy', 'Recordatorios pide que esperemos un momento.');
    return answer;
  }

  async load(maxAge = 0): Promise<Snapshot> {
    const last = copies.get(this.accountId);
    // Before reading: what another channel writes meanwhile must show.
    this.mark = await mark(this.email);
    // Nobody else in this server has seen a change since, and Recordatorios has already accepted this very session.
    if (last && this.mark && last.mark === this.mark && last.token === this.token && Date.now() - last.at < maxAge) {
      this.loadedAt = last.at;
      this.loaded = last.data;
      await this.hear();
      return last.data;
    }
    const copy = last?.data;
    const { ok, body } = await this.call(`/api/sync/pull?${new URLSearchParams({ lastToken: String(copy?.serverTime ?? 0), ...(last?.theirs ? { mark: last.theirs } : {}) })}`);
    const same = Boolean(copy && ok && body?.unchanged);
    if (!same && (!ok || !Array.isArray(body?.tasks) || !Array.isArray(body?.lists))) throw down();
    const data = copy ?? emptySnapshot();
    if (!same) this.take(data, body);
    if (copies.size > 8) copies.clear();
    this.loadedAt = Date.now();
    copies.set(this.accountId, { data, at: this.loadedAt, token: this.token, mark: this.mark, ...(typeof body.mark === 'string' ? { theirs: body.mark } : {}) });
    this.loaded = data;
    await this.hear();
    return data;
  }

  /** What Recordatorios has just said, over what was here. */
  private take(data: Snapshot, body: any): void {
    for (const [kind, active, into] of [
      ['tasks', 'activeTaskIds', data.tasks],
      ['lists', 'activeListIds', data.lists],
      ['listSections', 'activeSectionIds', data.sections],
      ['cycles', '', data.cycles],
    ] as const) {
      // An answer that left before one of our own writes must not undo it here.
      for (const item of (body[kind] ?? []) as Raw[]) if (Number(item.version ?? 0) >= Number(into.get(item.id)?.version ?? 0)) into.set(item.id, item);
      // Rows erased for good do not come back among the changes: they just stop being active.
      if (Array.isArray(body[active])) {
        const alive = new Set<string>(body[active]);
        for (const [id, item] of into) if (!item.deleted_at && !alive.has(id)) into.delete(id);
      }
    }
    data.preferences = body.preferences && typeof body.preferences === 'object' ? body.preferences : {};
    data.serverTime = Number(body.serverTime) || 0;
  }

  private async hear(): Promise<void> {
    this.heard = await listeningTo(this, this.email);
  }

  /** Another channel has to look again: what this copy has is what is there. */
  async written(): Promise<void> {
    this.mark = await changed(this.email, this.mark);
    const copy = copies.get(this.accountId);
    if (copy?.data === this.data) copy.mark = this.mark;
  }

  async write(build: Build): Promise<void> {
    if (this.held) {
      const rows = this.rows(build, null);
      this.held.builds.push(build);
      for (const [i, kind] of KINDS.entries())
        for (const item of rows[kind]) {
          this.data[kind].set(item.id, item);
          this.held.rows[i]!.set(item.id, item);
        }
      return;
    }
    await inTurn(this.accountId, async () => {
      // What another channel has written meanwhile comes back in `stale`; asking first is only worth it after a good while.
      if (Date.now() - this.loadedAt > 60_000) await this.load();
      await this.deliver(this.rows(build, null), (lost) => this.rows(build, lost));
    });
  }

  async batch(job: () => Promise<void>): Promise<void> {
    if (Date.now() - this.loadedAt > 60_000) await this.load();
    const held = (this.held = { builds: [] as Build[], rows: [new Map<string, Raw>(), new Map<string, Raw>()] });
    try {
      await job();
    } finally {
      this.held = null;
    }
    if (!held.builds.length) return;
    /** Every change again, in order, only on what was lost. */
    const again = (lost: ReadonlySet<string>): Rows => {
      const out = { tasks: new Map<string, Raw>(), lists: new Map<string, Raw>() };
      for (const build of held.builds) {
        const rows = this.rows(build, lost);
        for (const kind of KINDS)
          for (const item of rows[kind]) {
            this.data[kind].set(item.id, item);
            out[kind].set(item.id, item);
          }
      }
      return { tasks: [...out.tasks.values()], lists: [...out.lists.values()] };
    };
    try {
      await inTurn(this.accountId, async () => {
        // Something newer may have come into this copy while the changes waited.
        const mine = (i: 0 | 1) => [...held.rows[i]!.values()].filter((item) => this.data[KINDS[i]].get(item.id) === item);
        const [tasks, lists] = [mine(0), mine(1)];
        const kept = new Set([...tasks, ...lists]);
        const lost = new Set(held.rows.flatMap((rows) => [...rows.values()]).filter((item) => !kept.has(item)).map(({ id }) => id));
        const late = lost.size ? again(lost) : { tasks: [], lists: [] };
        await this.deliver({ tasks: [...tasks, ...late.tasks], lists: [...lists, ...late.lists] }, again);
      });
    } catch (error) {
      // This copy says things that were never saved: the next one starts from the database.
      copies.delete(this.accountId);
      throw error;
    }
  }

  private rows(build: Build, lost: ReadonlySet<string> | null): Rows {
    const change = build(this.data, lost ?? new Set());
    return { tasks: this.stamp('tasks', change.tasks, lost), lists: this.stamp('lists', change.lists, lost) };
  }

  /** Sends the rows and builds again the ones that someone else wrote first. */
  private async deliver(sent: Rows, again: (lost: ReadonlySet<string>) => Rows): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (!sent.tasks.length && !sent.lists.length) return;
      const { ok, body } = await this.call('/api/sync/push', sent);
      if (!ok || !body?.success) throw down();
      await this.written();
      const lost = new Set<string>();
      for (const kind of KINDS) {
        for (const item of sent[kind]) this.data[kind].set(item.id, item);
        for (const winner of (body.stale?.[kind] ?? []) as Raw[]) {
          this.data[kind].set(winner.id, winner);
          lost.add(winner.id);
        }
      }
      if (lost.size === 0) return;
      sent = again(lost);
    }
    throw new ApiError(409, 'recordatorios', 'Otro dispositivo estaba cambiando lo mismo. Prueba otra vez.', { retry: true });
  }

  private stamp(kind: 'tasks' | 'lists', items: Raw[] = [], only: ReadonlySet<string> | null): Raw[] {
    const updated_at = new Date().toISOString();
    return items
      .filter((item) => !only || only.has(item.id))
      .map((item) => ({ ...item, user_id: this.accountId, updated_at, version: (Number(this.data[kind].get(item.id)?.version) || 0) + 1 }));
  }

  async mcp(name: AppTool, args: Record<string, unknown>): Promise<any> {
    const { ok, body } = await this.call('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    if (body?.error?.code === -32001) throw signedOut();
    if (body?.error?.message) throw new ToolError(String(body.error.message).slice(0, 300));
    const text = body?.result?.content?.[0]?.text;
    if (!ok || typeof text !== 'string') throw down();
    await changed(this.email, this.mark);
    await this.load();
    return JSON.parse(text);
  }

  async push(notice: AppNotice): Promise<boolean> {
    const { ok, body } = await this.call('/api/push/helen', {
      ...notice,
      id: notice.id.slice(0, 128),
      title: notice.title.slice(0, 100),
      text: notice.text.slice(0, 500),
    });
    return ok && Number(body?.delivered) > 0;
  }

  /** How many it has kept, or null when it has no journal yet. One that it does not take does not leave the others out. */
  async noted(entries: JournalEntry[]): Promise<number | null> {
    const { status, ok, body } = await this.call('/api/journal', { entries });
    if (NO_JOURNAL.has(status)) return null;
    if (status === 400) {
      const half = entries.length >> 1;
      if (half) return ((await this.noted(entries.slice(0, half))) ?? 0) + ((await this.noted(entries.slice(half))) ?? 0);
      console.error('[helen] diario: Recordatorios no admite', entries[0]?.id, redact(String(body?.error ?? '')));
      return 0;
    }
    if (!ok) throw status === 413 ? new ApiError(413, 'recordatorios', String(body?.error), { retry: false }) : down();
    return Number(body?.saved) || 0;
  }
  /** What has changed in his journal since then, also what is no longer there, and up to when that is. Null when it has none yet. */
  async diary(since: number): Promise<{ entries: JournalEntry[]; upTo: number; more: boolean } | null> {
    const { status, ok, body } = await this.call(`/api/journal?${new URLSearchParams({ since: String(since), limit: String(DIARY_PAGE) })}`);
    if (NO_JOURNAL.has(status) || (ok && body?.serverTime === 0)) return null;
    if (!ok || !Array.isArray(body?.entries)) throw down();
    return { entries: body.entries, upTo: Number(body.serverTime) || 0, more: body.entries.length >= DIARY_PAGE };
  }
  readonly journal: Journal = {
    note: async (entries) => (await this.noted(entries)) ?? 0,
    search: async ({ kind, q, from, to, limit = 100 }) => {
      const query = new URLSearchParams({ limit: String(limit), ...(kind ? { kind } : {}), ...(q ? { q } : {}), ...(from ? { from: from.toISOString() } : {}), ...(to ? { to: new Date(to.getTime() - 1).toISOString() } : {}) });
      const { status, ok, body } = await this.call(`/api/journal?${query}`);
      if (NO_JOURNAL.has(status)) return [];
      if (!ok || !Array.isArray(body?.entries)) throw down();
      return body.entries;
    },
  };

  /** What opens his app already signed in, for a minute. Null when that Recordatorios does not give it yet. */
  async pass(): Promise<string | null> {
    const { status, ok, body } = await this.call('/api/auth/handoff', {});
    if (status === 404) return null;
    if (!ok || typeof body?.code !== 'string') throw down();
    return body.code;
  }

  rest(until: number): Promise<void> {
    return rest(this.email, this.mark, until);
  }
}

let service: { key: string; token: Promise<string> } | null = null;

/** His account for the channels that have no browser session: Telegram, the Echo, Siri and the scheduled notices. None of them gets it while everything is closed. */
export async function serviceStore(): Promise<Store> {
  const { email, password } = env;
  // Channels live on Helen's own database; Recordatorios is the tasks
  // integration. Without its pair (or with Neon down) they still open degraded.
  const { hasOwnDb, ownStore, SplitStore, withOwnDb } = await import('./ownStore.ts');
  /** Without his tasks, but what he has closed stays closed. */
  const alone = async (): Promise<Store> => {
    const store = ownStore();
    await store.load();
    requireOpen(store);
    return store;
  };
  if (!email || !password) {
    if (hasOwnDb()) return alone();
    throw new ApiError(503, 'recordatorios', 'Faltan RECORDATORIOS_EMAIL y RECORDATORIOS_PASSWORD en el servidor.', { retry: false });
  }
  const key = `${env.recordatoriosUrl} ${email} ${password}`;
  for (let attempt = 0; ; attempt += 1) {
    if (service?.key !== key) service = { key, token: login(email, password) };
    const mine = service;
    try {
      const remote = new RemoteStore(await mine.token);
      const store = withOwnDb(remote, 'helen');
      await store.load();
      requireOpen(store);
      // The session kept in memory may be old: once more, fresh from the password.
      if (store instanceof SplitStore && store.refused && attempt === 0) {
        if (service === mine) service = null;
        continue;
      }
      if (remote.renewed) mine.token = Promise.resolve(remote.token);
      return store;
    } catch (error) {
      if (service === mine) service = null;
      // Neon down must not close Helen: her own database opens degraded.
      if (hasOwnDb() && error instanceof ApiError && error.code !== 'locked') return alone();
      if (!(error instanceof ApiError) || error.code !== 'signed_out') throw error;
      if (error.extra.twoFactorRequired)
        throw new ApiError(503, 'recordatorios', 'La cuenta pide un código de dos pasos y los canales sin navegador no pueden darlo.', { retry: false });
      // The token kept in memory may be old: one more try, fresh from the password, gives the real answer.
      if (attempt > 0) throw error;
    }
  }
}

/** Only for tests. */
export const resetService = (): void => void (service = null);

/** His data for an agent key carrying its sealed service token: no password in Vercel, and when that session
 * dies the answer says so plainly instead of pretending: self-renewal needs a live session, so then it is a new key made in Ajustes. */
export async function agentStore(sessionToken: string): Promise<Store> {
  const { withOwnDb } = await import('./ownStore.ts');
  const store = withOwnDb(new RemoteStore(sessionToken), 'cookie');
  try {
    await store.load();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'signed_out')
      throw new ApiError(503, 'recordatorios', 'El token de servicio de esta clave de agente ha caducado o su sesión se cerró. Ya no se puede autorrenovar sin sesión viva: hace falta la sesión de Eneko una vez en los ajustes de Helen para crear una clave nueva y guardarla en el almacén seguro del otro agente.', { retry: false });
    throw error;
  }
  requireOpen(store);
  return store;
}
