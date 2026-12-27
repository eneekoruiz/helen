/**
 * Helen runner: the small always-on process Vercel cannot be.
 *
 * Exposes POST /terminal and POST /browser behind a Bearer token, with the
 * same allowlist as web/src/lib/respaldo.ts (keep the two in sync) and
 * web/src/server/sandbox.ts. No dependencies: Node >= 22 only.
 *
 * Honest limits:
 * - This is process-level containment, not a VM. `node`/`python3` need
 *   HELEN_SANDBOX_CODE=1 here and can then try the network and read what
 *   this user can read: run it on a throwaway VPS/container that holds no
 *   secrets of Eneko's, ideally with egress firewall rules.
 * - The browser drives Chromium over CDP when a binary is present
 *   (HELEN_CHROMIUM_BIN or `chromium`/`google-chrome` on PATH). Without
 *   one, /browser answers «próximamente» instead of pretending. Public
 *   domains only, no credentials: password selectors are refused, and a
 *   page redirecting to a private host has its result discarded (the
 *   runner must still sit on an isolated network: Chromium resolves DNS
 *   itself, so literal-host checks cannot stop every rebinding trick).
 *
 * Env: HELEN_RUNNER_TOKEN (required, long random), PORT (8787),
 * HELEN_SANDBOX_CODE=1 (opt-in code execution), HELEN_CHROMIUM_BIN,
 * HELEN_CHROMIUM_NO_SANDBOX=1 (only inside a container that needs it).
 */
import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, constants, mkdtemp, rm } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';

const TOKEN = process.env.HELEN_RUNNER_TOKEN?.trim() ?? '';
const PORT = Number(process.env.PORT || 8787);
const OUTPUT_CAP = 20_000;
const cap = (text) => (text.length > OUTPUT_CAP ? { text: text.slice(0, OUTPUT_CAP), truncated: true } : { text, truncated: false });

// Same policy as sandboxCommandAllowed in web/src/lib/respaldo.ts.
const SANDBOX_COMMANDS = ['echo', 'date', 'pwd', 'ls', 'cat', 'head', 'wc', 'grep', 'node', 'python3'];
function sandboxCommandAllowed(cmd) {
  if (typeof cmd !== 'string' || !cmd.trim() || cmd.length > 2000) return { ok: false, why: 'Comando vacío o demasiado largo.' };
  if (/[;&|`$><\n\r]/.test(cmd)) return { ok: false, why: 'Sin metacaracteres de shell: un comando simple por vez.' };
  const [bin, ...args] = cmd.trim().split(/\s+/);
  if (!SANDBOX_COMMANDS.includes(bin)) return { ok: false, why: `«${bin}» no está en la lista permitida del sandbox.` };
  if (args.some((a) => /(^|\/)(\.env|.*secret.*|.*token.*|id_rsa|\.ssh)/i.test(a))) return { ok: false, why: 'Sin acceso a secretos ni claves.' };
  if (args.some((a) => a.split('/').includes('..') || a === '~' || a.startsWith('~/'))) return { ok: false, why: 'Sin salir del espacio temporal del sandbox.' };
  if (args.some((a) => /(^|=)\/(?!tmp(\/|$))/.test(a))) return { ok: false, why: 'Solo rutas del espacio temporal del sandbox.' };
  if (args.some((a) => a.startsWith('/') && a !== '/tmp')) return { ok: false, why: 'En el ejecutor solo valen rutas relativas al cwd temporal (y «ls /tmp»).' };
  return { ok: true, bin, args };
}

function safeWebUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return null;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
  if (host === '::1' || host.startsWith('[::1]')) return null;
  return u;
}

async function runTerminal(command) {
  const allowed = sandboxCommandAllowed(command);
  if (!allowed.ok) return { ok: false, status: 'rechazado', why: allowed.why };
  const { bin, args } = allowed;
  if ((bin === 'node' || bin === 'python3') && process.env.HELEN_SANDBOX_CODE !== '1')
    return { ok: false, status: 'rechazado', why: `«${bin}» exige HELEN_SANDBOX_CODE=1 en el runner: es código sin aislamiento real de red ni de disco.` };
  const cwd = await mkdtemp(join('/tmp', 'helen-sandbox-'));
  try {
    const { stdout, stderr, exitCode, overflow } = await new Promise((resolve) => {
      execFile(
        bin,
        args,
        {
          cwd,
          shell: false,
          timeout: 10_000,
          killSignal: 'SIGKILL',
          maxBuffer: 256_000,
          env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp', LANG: 'C.UTF-8', TMPDIR: cwd, PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1' },
        },
        (error, out, err) => {
          const code = error && typeof error.code === 'number' ? error.code : error ? null : 0;
          resolve({ stdout: String(out ?? ''), stderr: String(err ?? (error && code === null ? error.message : '')), exitCode: code, overflow: Boolean(error && error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') });
        },
      );
    });
    const out = cap(stdout);
    const err = cap(stderr);
    return { ok: true, status: 'done', exitCode, stdout: out.text, stderr: err.text, truncated: out.truncated || err.truncated || overflow };
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- Chromium over CDP (no dependencies)

function chromiumBin() {
  return process.env.HELEN_CHROMIUM_BIN?.trim() || null;
}

async function findChromium() {
  if (chromiumBin()) {
    try { await access(chromiumBin(), constants.X_OK); return chromiumBin(); } catch { return null; }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    const found = await new Promise((resolve) => execFile('which', [name], (error, out) => resolve(error ? null : String(out).trim() || null)));
    if (found) return found;
  }
  return null;
}

/** One page, one bounded action, then the browser dies. Actions: goto, click, texto (type into a selector). */
async function runBrowser({ action, url, selector, text }) {
  if (!['goto', 'click', 'texto'].includes(action)) return { ok: false, status: 'rechazado', why: 'Acción de navegador no permitida: goto, click o texto.' };
  if (!safeWebUrl(url)) return { ok: false, status: 'rechazado', why: 'Solo dominios públicos http(s), sin credenciales ni hosts privados.' };
  if ((action === 'click' || action === 'texto') && !selector) return { ok: false, status: 'rechazado', why: 'Para click/texto hace falta un selector CSS.' };
  if (selector && /pass|pwd|credential|otp|pin\b/i.test(selector)) return { ok: false, status: 'rechazado', why: 'Sin campos de contraseña ni códigos: nunca credenciales de Eneko.' };
  const bin = await findChromium();
  if (!bin)
    return { ok: false, status: 'proximamente', why: 'Próximamente: este runner no tiene Chromium instalado (HELEN_CHROMIUM_BIN o el Dockerfile de runner/). La terminal sí funciona; el navegador con clics, todavía no aquí.' };

  const profile = await mkdtemp(join('/tmp', 'helen-chromium-'));
  const args = [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ];
  if (process.env.HELEN_CHROMIUM_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: '/tmp', LANG: 'C.UTF-8' } });
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Chromium no arrancó en 15 s.')), 15_000);
      let seen = '';
      child.stderr.on('data', (chunk) => {
        seen += chunk;
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
        if (match) { clearTimeout(timer); resolve(match[1]); }
      });
      child.on('exit', () => { clearTimeout(timer); reject(new Error('Chromium se cerró al arrancar.')); });
      child.on('error', () => { clearTimeout(timer); reject(new Error('Chromium no se pudo arrancar.')); });
    });
    const port = new URL(wsUrl).port;
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5_000) })).json();
    const page = targets.find((one) => one.type === 'page' && one.webSocketDebuggerUrl);
    if (!page) throw new Error('Chromium no dio una página.');
    const result = await cdpSession(page.webSocketDebuggerUrl, async (send, waitEvent) => {
      await send('Page.enable');
      await send('Runtime.enable');
      await send('Page.navigate', { url });
      await waitEvent('Page.loadEventFired', 20_000).catch(() => undefined);
      if (action === 'click' || action === 'texto') {
        const script =
          action === 'click'
            ? `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return 'sin-elemento'; el.click(); return 'ok'; })()`
            : `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return 'sin-elemento'; el.focus(); el.value = ${JSON.stringify(String(text ?? '').slice(0, 1000))}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`;
        const acted = await send('Runtime.evaluate', { expression: script, returnByValue: true });
        if (acted?.result?.value !== 'ok') return { ok: false, status: 'error', why: `No encontré «${selector}» en la página.` };
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        await waitEvent('Page.loadEventFired', 5_000).catch(() => undefined);
      }
      const read = await send('Runtime.evaluate', {
        expression: `({ url: location.href, title: document.title, text: (document.body?.innerText ?? '').slice(0, ${OUTPUT_CAP + 1}) })`,
        returnByValue: true,
      });
      const value = read?.result?.value ?? {};
      if (!safeWebUrl(value.url ?? '')) return { ok: false, status: 'rechazado', why: 'La página acabó en una dirección no pública: resultado descartado (guardia SSRF).' };
      const textOut = cap(String(value.text ?? ''));
      return { ok: true, status: 'done', url: value.url, title: String(value.title ?? '').slice(0, 300), text: textOut.text, truncated: textOut.truncated };
    });
    return result;
  } catch (error) {
    return { ok: false, status: 'error', why: `El navegador del runner falló: ${String(error?.message ?? error).slice(0, 300)}` };
  } finally {
    child.kill('SIGKILL');
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Minimal CDP client over the global WebSocket (Node >= 22). */
function cdpSession(wsUrl, work) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const pending = new Map();
    const listeners = new Map();
    let nextId = 1;
    const timer = setTimeout(() => { socket.close(); reject(new Error('El navegador tardó demasiado (40 s).')); }, 40_000);
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && pending.has(message.id)) {
        const { resolve: done, reject: fail } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) fail(new Error(message.error.message ?? 'CDP error'));
        else done(message.result);
      } else if (message.method && listeners.has(message.method)) {
        for (const done of listeners.get(message.method)) done(message.params);
        listeners.delete(message.method);
      }
    };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('No pude hablar con Chromium (CDP).')); };
    socket.onopen = async () => {
      const send = (method, params = {}) =>
        new Promise((done, fail) => {
          const id = nextId++;
          pending.set(id, { resolve: done, reject: fail });
          socket.send(JSON.stringify({ id, method, params }));
        });
      const waitEvent = (method, ms) =>
        new Promise((done, fail) => {
          const list = listeners.get(method) ?? [];
          list.push(done);
          listeners.set(method, list);
          setTimeout(() => fail(new Error('timeout')), ms);
        });
      try {
        resolve(await work(send, waitEvent));
      } catch (error) {
        reject(error);
      } finally {
        clearTimeout(timer);
        socket.close();
      }
    };
  });
}

// ---------------------------------------------------------------- HTTP door

const hits = [];
const rateLimited = () => {
  const now = Date.now();
  while (hits.length && hits[0] < now - 60_000) hits.shift();
  hits.push(now);
  return hits.length > 60;
};

const authorized = (req) => {
  const given = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
  const a = Buffer.from(given);
  const b = Buffer.from(TOKEN);
  return TOKEN.length >= 16 && a.length === b.length && timingSafeEqual(a, b);
};

const reply = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

export const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://runner').pathname;
  if (req.method === 'GET' && path === '/health') return reply(res, 200, { ok: true, service: 'helen-runner' });
  if (req.method !== 'POST' || !['/terminal', '/browser'].includes(path)) return reply(res, 404, { ok: false, status: 'error', why: 'Ruta no existe: POST /terminal o POST /browser.' });
  if (!authorized(req)) return reply(res, 401, { ok: false, status: 'error', why: 'Token del runner inválido o ausente.' });
  if (rateLimited()) return reply(res, 429, { ok: false, status: 'error', why: 'Demasiadas peticiones al runner (60/min).' });
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16_000) return reply(res, 413, { ok: false, status: 'error', why: 'Petición demasiado grande.' });
  }
  let body;
  try { body = JSON.parse(raw || '{}'); } catch { return reply(res, 400, { ok: false, status: 'error', why: 'JSON inválido.' }); }
  try {
    const result = path === '/terminal' ? await runTerminal(body.command) : await runBrowser(body);
    return reply(res, result.ok ? 200 : result.status === 'proximamente' ? 501 : result.status === 'rechazado' ? 400 : 502, result);
  } catch (error) {
    return reply(res, 500, { ok: false, status: 'error', why: `El runner falló: ${String(error?.message ?? error).slice(0, 300)}` });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  if (TOKEN.length < 16) {
    console.error('HELEN_RUNNER_TOKEN falta o es demasiado corto (mínimo 16 caracteres, mejor 32+ aleatorios). No arranco sin token.');
    process.exit(1);
  }
  server.listen(PORT, () => console.log(`helen-runner escuchando en :${PORT} (terminal${process.env.HELEN_SANDBOX_CODE === '1' ? ' + código node/python3' : ''}, navegador si hay Chromium)`));
}
