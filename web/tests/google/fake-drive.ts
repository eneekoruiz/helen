/** His Drive in memory, as strict as the real one: it refuses what Google refuses and only gives the fields it is asked for. */
import { readTable } from '../../src/lib/client/ledger.ts';

export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  trashed?: boolean;
  modifiedTime: string;
  bytes?: Buffer;
  text?: string;
  rows?: string[][];
  size?: string;
}

const own = (kind: string) => `application/vnd.google-apps.${kind}`;
const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const no = (status: number, reason: string, message = reason) => Response.json({ error: { code: status, message, errors: [{ reason, message }] } }, { status });

export class FakeDrive {
  files = new Map<string, FakeFile>([['raiz', { id: 'raiz', name: 'My Drive', mimeType: own('folder'), modifiedTime: '2026-01-01T00:00:00.000Z' }]]);
  calls: string[] = [];
  shared: any[] = [];
  appended: Array<{ id: string; cell: string; how: string; values: any[][] }> = [];
  /** What it answers from now on, whatever it is asked. */
  broken?: Response;

  add(name: string, kind: string, extra: Partial<FakeFile> = {}): FakeFile {
    const file: FakeFile = { id: `f${this.files.size}`, name, mimeType: kind.includes('/') ? kind : own(kind), parents: ['raiz'], modifiedTime: '2026-12-20T10:00:00.000Z', ...extra };
    this.files.set(file.id, file);
    return file;
  }
  named(name: string): FakeFile[] {
    return [...this.files.values()].filter((file) => file.name === name);
  }
  /** "Helen/Dieta/x" */
  path(file: FakeFile): string {
    const parent = this.files.get(file.parents?.[0] ?? '');
    return parent && parent.id !== 'raiz' ? `${this.path(parent)}/${file.name}` : file.name;
  }
  writes(): string[] {
    return this.calls.filter((call) => !call.startsWith('GET'));
  }

  private binned(file: FakeFile | undefined): boolean {
    return Boolean(file && (file.trashed || this.binned(this.files.get(file.parents?.[0] ?? ''))));
  }

  private matches(query: string): (file: FakeFile) => boolean {
    const parts = query.match(/'(?:\\.|[^'\\])*'|[()]|!=|=|[\w]+/g) ?? [];
    if (parts.join('').length !== query.replace(/'(?:\\.|[^'\\])*'|\s/g, (part) => (part.trim() ? part : '')).length) throw new Error(`Invalid query: ${query}`);
    const text = (part = '') => {
      if (!/^'.*'$/.test(part)) throw new Error(`Expected a text: ${part} in ${query}`);
      return part.slice(1, -1).replace(/\\(.)/g, '$1');
    };
    const one = (): ((file: FakeFile) => boolean) => {
      const left = parts.shift();
      if (left === '(') {
        const inside = all();
        if (parts.shift() !== ')') throw new Error(`Unclosed: ${query}`);
        return inside;
      }
      const by = parts.shift();
      if (by === 'in') {
        if (parts.shift() !== 'parents') throw new Error(`Only parents: ${query}`);
        const id = text(left) === 'root' ? 'raiz' : text(left);
        return (file) => Boolean(file.parents?.includes(id));
      }
      if (left === 'trashed') return parts.shift() === 'false' ? (file) => !this.binned(file) : () => false;
      const value = text(parts.shift());
      if (left === 'name' && by === '=') return (file) => file.name.toLowerCase() === value.toLowerCase();
      if (left === 'name' && by === 'contains') return (file) => words(file.name).some((word) => word.startsWith(value.toLowerCase()));
      if (left === 'fullText' && by === 'contains') return (file) => words(value).every((word) => words(`${file.name} ${file.text ?? ''}`).includes(word));
      if (left === 'mimeType' && by === '=') return (file) => file.mimeType === value;
      if (left === 'mimeType' && by === '!=') return (file) => file.mimeType !== value;
      if (left === 'mimeType' && by === 'contains') return (file) => file.mimeType.startsWith(value);
      throw new Error(`Invalid query: ${query}`);
    };
    const all = (): ((file: FakeFile) => boolean) => {
      const tests = [one()];
      let joined = '';
      while (parts[0] === 'and' || parts[0] === 'or') {
        const by = parts.shift()!;
        if (joined && joined !== by) throw new Error(`"and" and "or" together need brackets: ${query}`);
        joined = by;
        tests.push(one());
      }
      return joined === 'or' ? (file) => tests.some((test) => test(file)) : (file) => tests.every((test) => test(file));
    };
    const test = all();
    if (parts.length) throw new Error(`Left over in ${query}: ${parts.join(' ')}`);
    return test;
  }

  private show(file: FakeFile, fields: string | null): object {
    const whole: Record<string, unknown> = { ...file, trashed: this.binned(file), webViewLink: `https://drive.example/${file.id}`, size: file.size ?? (file.bytes ? String(file.bytes.length) : undefined) };
    return Object.fromEntries((fields ?? 'id,name,mimeType').split(',').flatMap((field) => (whole[field] === undefined ? [] : [[field, whole[field]]])));
  }

  /** What Google makes of what goes up. */
  private async fill(file: FakeFile, bytes: Buffer, type: string): Promise<boolean> {
    if (file.mimeType === own('spreadsheet') && type.endsWith('spreadsheetml.sheet')) file.rows = (await readTable(new File([new Uint8Array(bytes)], 'x.xlsx'))).rows;
    else if (file.mimeType === own('document') && type === 'text/markdown') file.text = bytes.toString('utf8');
    else if (!file.mimeType.startsWith('application/vnd.google-apps')) file.bytes = bytes;
    else return false;
    return true;
  }

  async answer(url: URL, init: RequestInit): Promise<Response> {
    const method = init.method ?? 'GET';
    const path = decodeURIComponent(url.pathname);
    const query = url.searchParams;
    this.calls.push(`${method} ${path}`);
    if (this.broken) return this.broken.clone();
    if (!new Headers(init.headers).get('authorization')?.startsWith('Bearer ya29.')) return no(401, 'authError');
    if (url.hostname === 'sheets.googleapis.com') return this.sheet(method, path, query, init);

    const up = path.startsWith('/upload/');
    const [, id, action] = /^(?:\/upload)?\/drive\/v3\/files(?:\/([^/]+))?(?:\/(\w+))?$/.exec(path) ?? [];
    if (!id && method === 'GET') {
      const q = query.get('q')!;
      if (q.includes('fullText') && query.has('orderBy')) return no(403, 'badRequest', 'Sorting is not supported for queries with fullText terms.');
      const fields = /^files\((.*)\)$/.exec(query.get('fields') ?? '')?.[1] ?? null;
      const found = [...this.files.values()].filter(this.matches(q)).sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
      return Response.json({ files: found.slice(0, Number(query.get('pageSize') ?? 100)).map((file) => this.show(file, fields)) });
    }
    const known = id ? this.files.get(id === 'root' ? 'raiz' : id) : undefined;
    if (id && !known) return no(404, 'notFound', `File not found: ${id}.`);
    if (action === 'permissions' && method === 'POST') {
      this.shared.push({ id, notify: query.get('sendNotificationEmail'), ...JSON.parse(String(init.body)) });
      return Response.json({ id: 'p1' });
    }
    if (action === 'export' && method === 'GET') {
      const type = query.get('mimeType');
      const says = type === 'text/csv' ? known!.rows?.map((row) => row.join(',')).join('\r\n') : type === 'text/plain' ? known!.text : undefined;
      return says === undefined ? no(400, 'badRequest') : new Response(`\ufeff${says}`);
    }
    if (method === 'GET') {
      if (query.get('alt') !== 'media') return Response.json(this.show(known!, query.get('fields')));
      return known!.bytes ? new Response(new Uint8Array(known!.bytes)) : no(403, 'fileNotDownloadable');
    }

    let meta: any;
    let content: { bytes: Buffer; type: string } | undefined;
    if (up) {
      if (query.get('uploadType') !== 'multipart') return no(400, 'badRequest');
      const edge = /^multipart\/related; boundary=(.+)$/.exec(new Headers(init.headers).get('content-type') ?? '')![1]!;
      const [, first, second] = Buffer.from(init.body as Uint8Array).toString('latin1').split(`--${edge}`);
      const part = (text: string) => ({ type: /content-type: (.*?)\r\n/.exec(text)![1]!, bytes: Buffer.from(text.slice(text.indexOf('\r\n\r\n') + 4, -2), 'latin1') });
      meta = JSON.parse(part(first!).bytes.toString('utf8'));
      content = part(second!);
    } else meta = JSON.parse(String(init.body));

    if (method === 'POST' && !id) {
      const parent = meta.parents?.[0] === 'root' ? 'raiz' : (meta.parents?.[0] ?? 'raiz');
      if (!this.files.has(parent)) return no(404, 'notFound');
      const file = this.add(meta.name ?? 'Untitled', meta.mimeType ?? content?.type ?? 'application/octet-stream', { parents: [parent], modifiedTime: new Date().toISOString() });
      if (content && !(await this.fill(file, content.bytes, content.type))) return no(400, 'badRequest', 'Bad conversion');
      return Response.json(this.show(file, query.get('fields')));
    }
    if (method === 'PATCH') {
      if (meta.parents) return no(403, 'fieldNotWritable', 'The parents field is not directly writable in update requests.');
      if (content && !(await this.fill(known!, content.bytes, content.type))) return no(400, 'badRequest', 'Bad conversion');
      const add = query.get('addParents');
      const gone = query.get('removeParents')?.split(',') ?? [];
      Object.assign(known!, meta, { parents: [...(known!.parents ?? []).filter((one) => !gone.includes(one)), ...(add ? [add === 'root' ? 'raiz' : add] : [])] });
      return Response.json(this.show(known!, query.get('fields')));
    }
    return no(405, 'notAllowed', `Nobody should ask for ${method} ${path}`);
  }

  private sheet(method: string, path: string, query: URLSearchParams, init: RequestInit): Response {
    const [, id, range, append] = /^\/v4\/spreadsheets\/([^/]+)\/values\/(.+?)(:append)?$/.exec(path)!;
    const file = this.files.get(id!);
    if (file?.mimeType !== own('spreadsheet')) return no(400, 'FAILED_PRECONDITION', 'This operation is not supported for this document');
    if (method === 'GET') return Response.json({ range: `'Hoja 1'!${range}`, majorDimension: 'ROWS', ...(file.rows?.length ? { values: file.rows } : {}) });
    if (!append || query.get('valueInputOption') !== 'USER_ENTERED') return no(400, 'INVALID_ARGUMENT');
    const { values } = JSON.parse(String(init.body));
    this.appended.push({ id: id!, cell: range!, how: query.get('insertDataOption')!, values });
    file.rows = [...(file.rows ?? []), ...values.map((row: any[]) => row.map((value) => String(value ?? '')))];
    return Response.json({ updates: { updatedRows: values.length } });
  }
}
