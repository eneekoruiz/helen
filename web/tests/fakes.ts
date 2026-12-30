/** A Recordatorios, a Gemini and a Turso that live in memory, so the tests go through the same code as in production. */
import { DatabaseSync } from 'node:sqlite';
import { logWorkout, newer, searchEntries } from '../src/server/demo.ts';
import { resetLimits } from '../src/server/http.ts';
import { wakeModels, type Part } from '../src/server/gemini.ts';
import { resetCopies, resetService, type JournalEntry, type Raw } from '../src/server/recordatorios.ts';

export const NOW = new Date('2026-12-22T13:20:00Z'); // Tuesday, 14:20 in Madrid

/** The clock of the tests starts there too, whatever the calendar says: the routes look at it by themselves. */
const Real = Date;
const SHIFT = NOW.getTime() - Real.now();
globalThis.Date = class extends Real {
  constructor(...args: [] | ConstructorParameters<typeof Date>) {
    super(...((args.length ? args : [Real.now() + SHIFT]) as ConstructorParameters<typeof Date>));
  }
  static override now(): number {
    return Real.now() + SHIFT;
  }
} as DateConstructor;
/** For the tests with certificates: openssl makes them with today's date. */
export const realClock = (): void => void (globalThis.Date = Real);
export const EMAIL = 'eneko@example.com';
export const PASSWORD = 'una-clave-de-prueba';
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
export const token = (email = EMAIL, id = 'cuenta-1') => `${encode({ alg: 'HS256' })}.${encode({ id, email })}.firma`;

/** Postgres gives JSON back with its keys in its own order. */
const jsonb = (value: any): any =>
  Array.isArray(value)
    ? value.map(jsonb)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, v]) => [k, jsonb(v)]))
      : value;

export type Reply = Part[] | { status: number; message?: string; details?: object[] } | { parts: Part[]; finish?: string; usage?: object };

export class World {
  tasks = new Map<string, Raw>();
  lists = new Map<string, Raw>();
  sections = new Map<string, Raw>();
  preferences: Record<string, any> = {};
  /** What the model will answer, in order. */
  replies: Reply[] = [];
  /** What the model was asked. */
  asked: Array<{ model: string; body: any }> = [];
  /** Milliseconds the model takes, all of them or by their name. */
  thinks: number | Record<string, number> = 0;
  calls: string[] = [];
  down = false;
  /** What has reached his phone: through the app and through Telegram. */
  pushed: any[] = [];
  telegram: Array<{ method: string; body: any }> = [];
  /** Any other page of the network, by its address. */
  pages: Record<string, string | Uint8Array> = {};
  /** Runs before each push, to be someone else writing at the same time. */
  meanwhile?: () => void;
  needsCode = false;
  /** The password of his account there. */
  password = PASSWORD;
  /** How many times more it does not take a session that was good. */
  refuse = 0;
  /** What it answers to who wants to open it already signed in; without it, it is a version that does not know how. */
  pass: string | null = 'pase.de.un-minuto';
  /** Without it, the version from before it had one. */
  journal: JournalEntry[] | null = [];
  /** When each entry was saved there. */
  private readonly saved = new Map<JournalEntry, number>();
  /** Her own database, with the same SQL as the real one. Null until `ownDb`. */
  turso: DatabaseSync | null = null;
  /** The version of his app that says by itself whether anything has changed, and then sends only that. */
  marks = false;
  private tick = 0;
  private readonly prints = new Map<string, [string, number]>();
  /** What has changed since then. */
  private since(rows: Map<string, Raw>, then: number): Raw[] {
    return [...rows.values()].filter((row) => {
      const print = JSON.stringify(row);
      if (this.prints.get(row.id)?.[0] !== print) this.prints.set(row.id, [print, (this.tick += 1)]);
      return this.prints.get(row.id)![1] > then;
    });
  }

  constructor() {
    resetCopies();
    resetService();
    resetLimits();
    wakeModels();
    for (const name of Object.keys(process.env)) if (/^(HELEN_|GEMINI_|GOOGLE_|RECORDATORIOS_|TELEGRAM_|TURSO_|VERCEL|ALEXA_)/.test(name)) delete process.env[name];
    process.env.GEMINI_API_KEY = 'clave-de-prueba';
    process.env.HELEN_SECRET = 'secreto-de-prueba';
    globalThis.fetch = this.fetch as typeof fetch;
  }

  /** From here on she has a database of her own, and the server says whose it is. */
  ownDb(): void {
    this.turso = new DatabaseSync(':memory:');
    Object.assign(process.env, { TURSO_DATABASE_URL: 'libsql://helen-prueba.turso.io', TURSO_AUTH_TOKEN: 'token-de-turso', HELEN_OWNER_EMAIL: EMAIL });
  }
  /** What a document says in her own database. */
  own(name: string): any {
    if (!this.turso!.prepare("SELECT 1 FROM sqlite_master WHERE name = 'helen_docs'").get()) return undefined;
    const row = this.turso!.prepare('SELECT body FROM helen_docs WHERE id = ?').get(`user_preferences_helen_${name}`) as { body: string } | undefined;
    return row && JSON.parse(row.body).helen;
  }

  add(title: string, extra: Partial<Raw> = {}): string {
    const id = `t${this.tasks.size + 1}`;
    this.tasks.set(id, { id, type: 'task', title, status: 'pending', categoryId: 'inbox', version: 1, ...extra });
    return id;
  }
  list(id: string, name: string, extra: Partial<Raw> = {}): void {
    this.lists.set(id, { id, name, version: 1, ...extra });
  }
  doc(name: string): any {
    return this.lists.get(`user_preferences_helen_${name}`)?.helen;
  }
  /** The messages she sent him by Telegram, with their buttons. */
  get messages(): Array<{ text: string; buttons: any[] }> {
    return this.telegram.filter(({ method }) => method === 'sendMessage').map(({ body }) => ({ text: body.text, buttons: body.reply_markup?.inline_keyboard.flat() ?? [] }));
  }
  titled(title: string): Raw | undefined {
    return [...this.tasks.values()].find((task) => task.title === title);
  }

  private fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (url.hostname === 'generativelanguage.googleapis.com') {
      const wait = typeof this.thinks === 'number' ? this.thinks : (Object.entries(this.thinks).find(([model]) => url.pathname.includes(model))?.[1] ?? 0);
      if (wait)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, wait);
          init.signal?.addEventListener('abort', () => (clearTimeout(timer), reject(init.signal!.reason)), { once: true });
        });
      return this.gemini(url, body, init.signal ?? undefined);
    }
    if (url.hostname.endsWith('.turso.io')) {
      this.calls.push('TURSO');
      return this.sql(new Headers(init.headers).get('authorization'), body);
    }
    if (url.hostname === 'api.telegram.org') {
      const method = url.pathname.split('/').at(-1)!;
      if (url.pathname.startsWith('/file/')) return new Response(this.pages[method] as string);
      this.telegram.push({ method, body });
      const file = method === 'getFile' && this.pages[body.file_id];
      return Response.json({ ok: true, result: file ? { file_path: body.file_id, file_size: file.length } : {} });
    }
    if (url.href in this.pages) return new Response(this.pages[url.href] as string);
    this.calls.push(`${init.method ?? 'GET'} ${url.pathname}`);
    if (this.down) throw new TypeError('fetch failed');
    if (url.pathname === '/api/auth/login') {
      if (body.email !== EMAIL || body.password !== this.password) return Response.json({ error: 'Email o contraseña incorrectos.' }, { status: 401 });
      if (this.needsCode && !body.code) return Response.json({ error: 'Introduce el código de verificación de tu app.', twoFactorRequired: true }, { status: 401 });
      if (this.needsCode && body.code !== '123456') return Response.json({ error: 'El código no es correcto o ha caducado.', twoFactorRequired: true }, { status: 401 });
      return Response.json({ token: token() });
    }
    const bearer = new Headers(init.headers).get('authorization')?.slice(7);
    if (bearer !== token() || (this.refuse && this.refuse--)) return Response.json({ error: 'No autorizado' }, { status: 401 });
    const active = (rows: Map<string, Raw>) => [...rows.values()].filter((row) => !row.deleted_at).map(({ id }) => id);
    if (url.pathname === '/api/sync/pull' && this.marks) {
      const then = Number(url.searchParams.get('lastToken'));
      const [tasks, lists, listSections] = [this.tasks, this.lists, this.sections].map((rows) => this.since(rows, then).map(jsonb));
      const mark = `marca-${this.tick}`;
      if (url.searchParams.get('mark') === mark) return Response.json({ unchanged: true, mark });
      const whole = then ? {} : { activeTaskIds: active(this.tasks), activeListIds: active(this.lists), activeSectionIds: active(this.sections) };
      return Response.json({ tasks, lists, listSections, cycles: [], ...whole, preferences: this.preferences, serverTime: this.tick, mark });
    }
    if (url.pathname === '/api/sync/pull')
      return Response.json({
        tasks: [...this.tasks.values()].map(jsonb), lists: [...this.lists.values()].map((row) => ({ ...jsonb(row), isShared: false })), listSections: [...this.sections.values()].map(jsonb), cycles: [],
        activeTaskIds: active(this.tasks), activeListIds: active(this.lists), activeSectionIds: active(this.sections), preferences: this.preferences, serverTime: Date.now() - 5000,
      });
    if (url.pathname === '/api/sync/push') {
      this.meanwhile?.();
      const stale: Record<string, Raw[]> = {};
      for (const kind of ['tasks', 'lists'] as const)
        for (const item of (body[kind] ?? []) as Raw[]) {
          const old = this[kind].get(item.id);
          if (old && Number(item.version) <= Number(old.version)) (stale[kind] ??= []).push(jsonb(old));
          else this[kind].set(item.id, jsonb(item));
        }
      return Response.json({ success: true, stale });
    }
    if (url.pathname === '/api/auth/handoff' && this.pass) return Response.json({ code: this.pass });
    if (url.pathname === '/api/journal' && this.journal) {
      const { from, to, limit, since, ...query } = Object.fromEntries(url.searchParams);
      if (since !== undefined) {
        for (const entry of this.journal) if (!this.saved.has(entry)) this.saved.set(entry, Math.max(Date.now(), ...[...this.saved.values()].slice(-1).map((last) => last + 1)));
        const at = (entry: JournalEntry) => this.saved.get(entry)!;
        const rows = this.journal.filter((entry) => at(entry) > Number(since)).sort((a, b) => at(a) - at(b)).slice(0, Number(limit));
        return Response.json({ entries: rows, serverTime: rows.length === Number(limit) ? at(rows.at(-1)!) - 1 : Date.now() - 5000 });
      }
      if (!body) return Response.json({ entries: searchEntries(this.journal, { ...query, limit: Number(limit), ...(from ? { from: new Date(from) } : {}), ...(to ? { to: new Date(Date.parse(to) + 1) } : {}) }), serverTime: 0 });
      if (body.entries.some(({ data }: JournalEntry) => JSON.stringify(data).length > 8192)) return Response.json({ error: 'Entradas del diario no válidas (entries).' }, { status: 400 });
      const fresh = newer(this.journal, body.entries);
      this.journal = [...this.journal.filter(({ id }) => !fresh.some((entry) => entry.id === id)), ...fresh.map(jsonb)];
      return Response.json({ saved: fresh.length, stale: [] });
    }
    if (url.pathname === '/api/push/helen') {
      this.pushed.push(body);
      return Response.json({ delivered: 1 });
    }
    if (url.pathname === '/api/mcp') {
      if (body.params.name === 'log_workout') return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify(logWorkout(this.tasks, jsonb(body.params.arguments))) }] } });
      const { mode, until } = body.params.arguments;
      this.preferences = { ...this.preferences, activeMode: { mode, until, updatedAt: new Date().toISOString() } };
      return Response.json({ result: { content: [{ type: 'text', text: '{"success":true}' }] } });
    }
    return Response.json({ error: 'no existe' }, { status: 404 });
  };

  /** The pipeline of Turso over a real SQLite, with its batches: https://github.com/tursodatabase/libsql/blob/main/docs/HRANA_3_SPEC.md */
  private sql(bearer: string | null, body: any): Response {
    if (!this.turso || bearer !== 'Bearer token-de-turso') return Response.json({ error: 'no autorizado' }, { status: 401 });
    const typed = (value: unknown) => (value === null ? { type: 'null' } : typeof value === 'number' ? { type: 'integer', value: String(value) } : { type: 'text', value: String(value) });
    return Response.json({
      baton: null,
      results: body.requests.map(({ type, batch }: any) => {
        if (type === 'close') return { type: 'ok', response: { type } };
        const [done, errors]: [any[], any[]] = [[], []];
        const holds = (when: any): boolean => !when || (when.type === 'not' ? !holds(when.cond) : Boolean(when.type === 'ok' ? done[when.step] : errors[when.step]));
        for (const { condition, stmt } of batch.steps) {
          let [result, failed]: [any, any] = [null, null];
          try {
            if (holds(condition)) {
              const query = this.turso!.prepare(stmt.sql);
              const args = (stmt.args ?? []).map((arg: any) => (arg.type === 'null' ? null : arg.type === 'integer' ? Number(arg.value) : arg.value));
              const cols = query.columns().map(({ name }) => ({ name }));
              const rows = cols.length ? (query.all(...args) as Array<Record<string, unknown>>) : [];
              const changes = cols.length ? 0 : Number(query.run(...args).changes);
              result = { cols, rows: rows.map((row) => cols.map(({ name }) => typed(row[name]))), affected_row_count: changes, last_insert_rowid: null };
            }
          } catch (error) {
            failed = { message: (error as Error).message, code: 'SQLITE_ERROR' };
          }
          done.push(result);
          errors.push(failed);
        }
        return { type: 'ok', response: { type, result: { step_results: done, step_errors: errors } } };
      }),
    });
  }

  private gemini(url: URL, body: any, signal?: AbortSignal): Response {
    const model = /models\/([^:]+):/.exec(url.pathname)![1]!;
    this.asked.push({ model, body });
    signal?.throwIfAborted();
    const reply = this.replies.shift();
    if (!reply) throw new Error(`The model was asked once more than expected: ${JSON.stringify(body.contents.at(-1)).slice(0, 300)}`);
    if ('status' in reply) return Response.json({ error: { code: reply.status, message: reply.message ?? 'no', details: reply.details } }, { status: reply.status });
    const { parts, finish = 'STOP', usage = { promptTokenCount: 1000, candidatesTokenCount: 20 } } = Array.isArray(reply) ? { parts: reply } : reply;
    const chunks = parts.map((part) => ({ candidates: [{ content: { role: 'model', parts: [part] } }] }));
    const text = [...chunks, { candidates: [{ finishReason: finish }], usageMetadata: usage }].map((chunk) => `data: ${JSON.stringify(chunk)}\r\n\r\n`).join('');
    // Cut anywhere, as the network does, even inside a character.
    const bytes = new TextEncoder().encode(text);
    return new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < bytes.length; i += 37) controller.enqueue(bytes.slice(i, i + 37));
          controller.close();
        },
      }),
    );
  }
}

export const say = (...pieces: string[]): Part[] => pieces.map((text) => ({ text }));
let calls = 0;
export const call = (name: string, args: Record<string, unknown> = {}): Part => ({ functionCall: { id: `llamada-${(calls += 1)}`, name, args }, thoughtSignature: `firma-${calls}` });

/** The text he sees, the cards and everything else of a turn. */
export function read<T extends { type: string }>(events: T[]) {
  const of = <K extends T['type']>(type: K) => events.filter((event): event is Extract<T, { type: K }> => event.type === type);
  return { of, text: (of('text' as T['type']) as any[]).map(({ delta }) => delta).join(''), types: events.map(({ type }) => type) };
}
export async function all<T>(events: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const event of events) out.push(event);
  return out;
}
