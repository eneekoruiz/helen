/**
 * Sandbox terminal + browser, honest about where each piece can run.
 *
 * - Reading a public web page is free in the cloud: fetch behind the SSRF
 *   guard (`safeWebUrl`), DNS answers checked for private addresses, every
 *   redirect revalidated, body and time capped. No page JavaScript runs.
 * - A terminal and a clicking browser need a real process, which free
 *   serverless (Vercel) does not give: they run only on the runner
 *   (`runner/` in the repo root, a small VPS) reached over HTTPS with
 *   HELEN_RUNNER_URL + HELEN_RUNNER_TOKEN, or locally when this same code
 *   runs on that runner/PC with HELEN_SANDBOX=runner. Without either, the
 *   answer is «próximamente» with the cost, never a fake result.
 * - `node`/`python3` are code execution, not a sandbox: a plain process on
 *   the runner is not network- or filesystem-isolated from the runner
 *   itself (env is stripped of secrets and cwd is a fresh temp dir, but
 *   code can still try the network and read what the runner user can read).
 *   They therefore need an extra opt-in on the executing machine,
 *   HELEN_SANDBOX_CODE=1, and the runner must hold no secrets of Eneko's.
 *   The other allowlisted commands have no network capability of their own.
 */
import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { htmlToText, safeWebUrl, sandboxCommandAllowed } from '../lib/respaldo.ts';

export type SandboxEnv = Record<string, string | undefined>;
export interface SandboxOptions {
  env?: SandboxEnv;
  fetchFn?: typeof fetch;
  /** Hostname -> addresses, injectable for tests. Defaults to real DNS. */
  resolveFn?: (host: string) => Promise<string[]>;
}

export const RUNNER_COST =
  'Próximamente de pago: exige un runner propio (VPS pequeño con Chromium, orientativo 4-8 €/mes según proveedor y RAM; precio no verificado con ningún proveedor concreto) o el PC de Eneko encendido. El nivel gratuito de Vercel no sostiene un proceso persistente ni un navegador real. Hasta contratar/desplegar el runner y poner HELEN_RUNNER_URL y HELEN_RUNNER_TOKEN en Vercel, esto no está activo.';

export type TerminalResult =
  | { ok: true; status: 'done'; where: 'runner-local' | 'runner-remoto'; command: string; exitCode: number | null; stdout: string; stderr: string; truncated: boolean }
  | { ok: false; status: 'proximamente' | 'rechazado' | 'error'; why: string };

export type BrowserAction = 'leer' | 'goto' | 'click' | 'texto';
export interface BrowserInput { action: BrowserAction; url: string; selector?: string; text?: string }
export type BrowserResult =
  | { ok: true; status: 'done'; where: 'nube-gratis' | 'runner-remoto'; action: BrowserAction; url: string; httpStatus?: number; title?: string; text: string; truncated?: boolean }
  | { ok: false; status: 'proximamente' | 'rechazado' | 'error'; why: string };

const OUTPUT_CAP = 20_000;
const cap = (text: string): { text: string; truncated: boolean } =>
  text.length > OUTPUT_CAP ? { text: text.slice(0, OUTPUT_CAP), truncated: true } : { text, truncated: false };

/** Runner delegation is configured only with both variables, over HTTPS (http only to localhost, for dev). */
export function runnerTarget(env: SandboxEnv): { url: URL; token: string } | { problem: string } | null {
  const raw = env.HELEN_RUNNER_URL?.trim();
  const token = env.HELEN_RUNNER_TOKEN?.trim();
  if (!raw && !token) return null;
  if (!raw || !token) return { problem: 'Configuración incompleta: hacen falta HELEN_RUNNER_URL y HELEN_RUNNER_TOKEN, las dos.' };
  let url: URL;
  try { url = new URL(raw); } catch { return { problem: 'HELEN_RUNNER_URL no es una URL válida.' }; }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')))
    return { problem: 'HELEN_RUNNER_URL debe ser HTTPS sin credenciales en la URL (http solo vale en localhost).' };
  if (token.length < 16) return { problem: 'HELEN_RUNNER_TOKEN es demasiado corto: usa un token largo y aleatorio.' };
  return { url, token };
}

/** Local execution only where Eneko opted in, and never inside Vercel serverless. */
export const localSandboxOn = (env: SandboxEnv): boolean => env.HELEN_SANDBOX === 'runner' && !env.VERCEL;

export function sandboxStatus(env: SandboxEnv = process.env) {
  const runner = runnerTarget(env);
  const remote = runner !== null && !('problem' in runner);
  const local = localSandboxOn(env);
  return {
    browserRead: { available: true, where: 'nube-gratis' as const, why: 'Lector web con fetch y guardia SSRF: gratis, sin JavaScript de la página.' },
    browserClick: {
      available: remote,
      where: remote ? ('runner-remoto' as const) : null,
      why: remote ? 'Navegador con clics en el runner, dominios públicos y sin credenciales de Eneko.' : runner && 'problem' in runner ? runner.problem : RUNNER_COST,
    },
    terminal: {
      available: remote || local,
      where: remote ? ('runner-remoto' as const) : local ? ('runner-local' as const) : null,
      codeAllowed: env.HELEN_SANDBOX_CODE === '1',
      why: remote
        ? 'Terminal acotada en el runner (lista permitida, sin shell, timeout 10 s).'
        : local
          ? 'Terminal acotada en esta máquina (HELEN_SANDBOX=runner).'
          : runner && 'problem' in runner
            ? runner.problem
            : RUNNER_COST,
    },
  };
}

// ---------------------------------------------------------------- terminal

/** Extra executor hardening on top of the allowlist: absolute paths only as plain `/tmp`. */
function executorReject(args: string[]): string | null {
  if (args.some((a) => a.startsWith('/') && a !== '/tmp')) return 'En el ejecutor solo valen rutas relativas al cwd temporal (y «ls /tmp»).';
  return null;
}

/**
 * Runs one allowlisted command with execFile and no shell, in a fresh temp
 * cwd, with a secret-free minimal env. Callers gate this behind
 * HELEN_SANDBOX=runner (or the runner server itself); it never runs just
 * because a request asked.
 */
export async function execSandboxLocal(command: string, env: SandboxEnv = process.env): Promise<TerminalResult> {
  const allowed = sandboxCommandAllowed(command);
  if (!allowed.ok) return { ok: false, status: 'rechazado', why: allowed.why };
  const [bin, ...args] = command.trim().split(/\s+/);
  const reject = executorReject(args);
  if (reject) return { ok: false, status: 'rechazado', why: reject };
  if ((bin === 'node' || bin === 'python3') && env.HELEN_SANDBOX_CODE !== '1')
    return {
      ok: false,
      status: 'rechazado',
      why: `«${bin}» es ejecutar código sin aislamiento real de red ni de disco en el runner: exige HELEN_SANDBOX_CODE=1 en la máquina que ejecuta, a sabiendas. Sin ese flag solo corren los comandos de lectura de la lista.`,
    };
  const base = process.platform === 'win32' ? tmpdir() : '/tmp';
  const cwd = await mkdtemp(join(base, 'helen-sandbox-'));
  try {
    const { stdout, stderr, exitCode, overflow } = await new Promise<{ stdout: string; stderr: string; exitCode: number | null; overflow: boolean }>((resolve) => {
      execFile(
        bin,
        args,
        {
          cwd,
          shell: false,
          timeout: 10_000,
          killSignal: 'SIGKILL',
          maxBuffer: 256_000,
          windowsHide: true,
          encoding: 'utf8',
          env: {
            PATH: env.PATH || '/usr/local/bin:/usr/bin:/bin',
            HOME: '/tmp',
            LANG: 'C.UTF-8',
            TMPDIR: cwd,
            PYTHONDONTWRITEBYTECODE: '1',
            PYTHONNOUSERSITE: '1',
            NODE_ENV: 'production',
          },
        },
        (error, out, err) => {
          const code = error && typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : error ? null : 0;
          resolve({ stdout: String(out ?? ''), stderr: String(err ?? (error && code === null ? error.message : '')), exitCode: code, overflow: Boolean(error && (error as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') });
        },
      );
    });
    const out = cap(stdout);
    const err = cap(stderr);
    return { ok: true, status: 'done', where: 'runner-local', command, exitCode, stdout: out.text, stderr: err.text, truncated: out.truncated || err.truncated || overflow };
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function delegate(path: '/terminal' | '/browser', payload: Record<string, unknown>, env: SandboxEnv, fetchFn: typeof fetch, timeoutMs: number): Promise<Record<string, unknown> | { problem: string }> {
  const target = runnerTarget(env);
  if (!target) return { problem: RUNNER_COST };
  if ('problem' in target) return target;
  let response: Response;
  try {
    response = await fetchFn(new URL(path, target.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${target.token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
  } catch {
    return { problem: 'El runner no responde (¿está desplegado y encendido?). No consta como hecho.' };
  }
  const raw = (await response.text().catch(() => '')).slice(0, 120_000);
  let body: Record<string, unknown> | null = null;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { /* handled below */ }
  if (!body || typeof body.ok !== 'boolean')
    return { problem: `El runner contestó algo que no entiendo (HTTP ${response.status}). No consta como hecho.` };
  return body;
}

export async function runTerminal(command: string, options: SandboxOptions = {}): Promise<TerminalResult> {
  const env = options.env ?? process.env;
  const allowed = sandboxCommandAllowed(command);
  if (!allowed.ok) return { ok: false, status: 'rechazado', why: allowed.why };
  if (runnerTarget(env)) {
    const body = await delegate('/terminal', { command }, env, options.fetchFn ?? fetch, 20_000);
    if ('problem' in body) return { ok: false, status: 'proximamente', why: String(body.problem) };
    if (body.ok !== true) return { ok: false, status: body.status === 'rechazado' ? 'rechazado' : 'error', why: String(body.why ?? 'El runner lo rechazó.').slice(0, 500) };
    const out = cap(String(body.stdout ?? ''));
    const err = cap(String(body.stderr ?? ''));
    return {
      ok: true, status: 'done', where: 'runner-remoto', command,
      exitCode: typeof body.exitCode === 'number' ? body.exitCode : null,
      stdout: out.text, stderr: err.text, truncated: Boolean(body.truncated) || out.truncated || err.truncated,
    };
  }
  if (localSandboxOn(env)) return execSandboxLocal(command, env);
  return { ok: false, status: 'proximamente', why: RUNNER_COST };
}

// ---------------------------------------------------------------- web reader (free tier)

const privateIp = (ip: string): boolean => {
  const clean = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (clean.startsWith('::ffff:')) return privateIp(clean.slice(7));
  if (isIP(clean) === 6) return clean === '::1' || clean === '::' || /^f[cd]/.test(clean) || /^fe[89ab]/.test(clean) || clean.startsWith('ff');
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
};

const defaultResolve = async (host: string): Promise<string[]> =>
  isIP(host) ? [host] : (await lookup(host, { all: true })).map((one) => one.address);

/**
 * Free cloud reader: public http(s) only, DNS answers must be public
 * (a public name resolving to a private address is refused; a TOCTOU
 * rebinding between check and fetch remains possible in principle, which
 * is why no credentials or internal service may rely on this alone),
 * redirects followed manually with each hop revalidated, 10 s and
 * 512 KB caps, text extracted without running page JavaScript.
 */
export async function readWeb(rawUrl: string, options: SandboxOptions = {}): Promise<BrowserResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const resolveFn = options.resolveFn ?? defaultResolve;
  const first = safeWebUrl(rawUrl);
  if (!first) return { ok: false, status: 'rechazado', why: 'Solo URLs públicas http(s), sin credenciales en la URL ni hosts privados o locales.' };
  let url: URL = first;
  for (let hop = 0; hop <= 5; hop++) {
    let addresses: string[];
    try { addresses = await resolveFn(url.hostname); } catch { return { ok: false, status: 'error', why: `No he podido resolver ${url.hostname}.` }; }
    if (!addresses.length || addresses.some(privateIp))
      return { ok: false, status: 'rechazado', why: `${url.hostname} resuelve a una dirección no pública: no se lee (guardia SSRF).` };
    let response: Response;
    try {
      response = await fetchFn(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
        headers: { accept: 'text/html,text/plain,application/json;q=0.8', 'user-agent': 'Helen/1.0 (lector web de Eneko)' },
      });
    } catch {
      return { ok: false, status: 'error', why: `No he podido leer ${url.hostname} (red o timeout de 10 s).` };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      const next = location ? safeWebUrl(new URL(location, url).toString()) : null;
      if (!next) return { ok: false, status: 'rechazado', why: 'La página redirige a una dirección no pública o inválida: no se sigue (guardia SSRF).' };
      if (hop === 5) return { ok: false, status: 'error', why: 'Demasiadas redirecciones.' };
      url = next;
      continue;
    }
    if (!response.ok) return { ok: false, status: 'error', why: `${url.hostname} contestó HTTP ${response.status}.` };
    const type = (response.headers.get('content-type') ?? '').toLowerCase();
    if (type && !/^(text\/|application\/(json|xhtml\+xml))/.test(type))
      return { ok: false, status: 'rechazado', why: `Eso no es texto legible (${type.split(';')[0]}): el lector gratuito solo lee HTML y texto.` };
    const chunks: Uint8Array[] = [];
    let size = 0;
    let truncated = false;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 512_000) { truncated = true; await reader.cancel().catch(() => undefined); break; }
        chunks.push(value);
      }
    }
    const html = Buffer.concat(chunks).toString('utf8');
    const title = /<title[^>]*>([^<]{1,300})<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, ' ').trim();
    const text = cap(type.includes('html') || /<html[\s>]/i.test(html) ? htmlToText(html, OUTPUT_CAP) : html.slice(0, OUTPUT_CAP));
    return { ok: true, status: 'done', where: 'nube-gratis', action: 'leer', url: url.toString(), httpStatus: response.status, ...(title ? { title } : {}), text: text.text, truncated: truncated || text.truncated };
  }
  return { ok: false, status: 'error', why: 'Demasiadas redirecciones.' };
}

// ---------------------------------------------------------------- browser with clicks (runner only)

export async function runBrowser(input: BrowserInput, options: SandboxOptions = {}): Promise<BrowserResult> {
  const env = options.env ?? process.env;
  if (!safeWebUrl(input.url)) return { ok: false, status: 'rechazado', why: 'Solo dominios públicos http(s), sin credenciales en la URL ni hosts privados o locales.' };
  if (input.action === 'leer') return readWeb(input.url, options);
  if ((input.action === 'click' || input.action === 'texto') && !input.selector?.trim())
    return { ok: false, status: 'rechazado', why: 'Para click/texto hace falta un selector CSS.' };
  if (input.action === 'texto' && !input.text) return { ok: false, status: 'rechazado', why: 'Para texto hace falta el texto a escribir.' };
  if (input.selector && /pass|pwd|credential|otp|pin\b/i.test(input.selector))
    return { ok: false, status: 'rechazado', why: 'Sin campos de contraseña ni códigos: el navegador del runner nunca usa credenciales de Eneko.' };
  if (!runnerTarget(env)) return { ok: false, status: 'proximamente', why: RUNNER_COST };
  const body = await delegate(
    '/browser',
    { action: input.action, url: input.url, ...(input.selector ? { selector: input.selector.slice(0, 300) } : {}), ...(input.text ? { text: input.text.slice(0, 1000) } : {}) },
    env,
    options.fetchFn ?? fetch,
    45_000,
  );
  if ('problem' in body) return { ok: false, status: 'proximamente', why: String(body.problem) };
  if (body.ok !== true)
    return { ok: false, status: body.status === 'proximamente' ? 'proximamente' : body.status === 'rechazado' ? 'rechazado' : 'error', why: String(body.why ?? 'El runner no pudo con el navegador.').slice(0, 600) };
  const text = cap(String(body.text ?? ''));
  return {
    ok: true, status: 'done', where: 'runner-remoto', action: input.action,
    url: typeof body.url === 'string' && safeWebUrl(body.url) ? body.url : input.url,
    ...(typeof body.title === 'string' ? { title: body.title.slice(0, 300) } : {}),
    text: text.text, truncated: Boolean(body.truncated) || text.truncated,
  };
}
