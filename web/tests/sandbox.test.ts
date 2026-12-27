import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { test } from 'node:test';
import { sandboxCommandAllowed } from '../src/lib/respaldo.ts';
import { capability } from '../src/server/capabilities.ts';
import { execSandboxLocal, readWeb, runBrowser, runTerminal, sandboxStatus } from '../src/server/sandbox.ts';

const publicDns = async () => ['93.184.216.34'];
const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

test('allowlist: sin metacaracteres, secretos ni escapes del cwd temporal', () => {
  assert.equal(sandboxCommandAllowed('ls /tmp').ok, true);
  assert.equal(sandboxCommandAllowed('echo hola').ok, true);
  for (const bad of [
    'rm -rf /',
    'echo hola; cat /etc/passwd',
    'echo $(cat .env)',
    'cat .env',
    'cat ../.env',
    'cat ../../etc/passwd',
    'ls ..',
    'grep --file=/etc/passwd x',
    'cat ~/.ssh/id_rsa',
    'curl https://example.com',
    '',
  ])
    assert.equal(sandboxCommandAllowed(bad).ok, false, bad);
});

test('ejecutor local solo con flag: echo/date de verdad, sin shell ni secretos en el entorno', async () => {
  const env = { HELEN_SANDBOX: 'runner', HELEN_SANDBOX_CODE: '1', PATH: process.env.PATH, CLAVE_PRIVADA: 'no-debe-salir' };
  const echo = await runTerminal('echo hola-sandbox', { env });
  assert.equal(echo.ok, true);
  if (echo.ok) {
    assert.equal(echo.stdout.trim(), 'hola-sandbox');
    assert.equal(echo.where, 'runner-local');
    assert.equal(echo.exitCode, 0);
  }
  const date = await runTerminal('date +%Y', { env });
  assert.equal(date.ok, true);
  if (date.ok) assert.match(date.stdout.trim(), /^\d{4}$/);
  const leak = await runTerminal('node -e console.log(String(process.env.CLAVE_PRIVADA))', { env });
  assert.equal(leak.ok, true);
  if (leak.ok) assert.equal(leak.stdout.trim(), 'undefined');
  // Absolute paths under /tmp pass the policy but not the executor.
  const escape = await execSandboxLocal('cat /tmp/lo-que-sea', env);
  assert.equal(escape.ok, false);
});

test('node/python3 exigen HELEN_SANDBOX_CODE=1 en la máquina que ejecuta', async () => {
  const result = await runTerminal('node -e console.log(1)', { env: { HELEN_SANDBOX: 'runner', PATH: process.env.PATH } });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.why, /HELEN_SANDBOX_CODE=1/);
});

test('sin runner ni flag: próximamente con coste, y en Vercel nunca se ejecuta', async () => {
  for (const env of [{}, { HELEN_SANDBOX: 'runner', VERCEL: '1' }, { HELEN_RUNNER_URL: 'https://runner.example.com' }]) {
    const result = await runTerminal('echo hola', { env });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 'proximamente');
      assert.match(result.why, /runner|HELEN_RUNNER/);
    }
  }
  const click = await runBrowser({ action: 'click', url: 'https://example.com/', selector: 'a' }, { env: {} });
  assert.equal(click.ok, false);
  if (!click.ok) {
    assert.equal(click.status, 'proximamente');
    assert.match(click.why, /€\/mes/);
  }
  assert.equal(sandboxStatus({}).browserRead.available, true);
  assert.equal(sandboxStatus({}).terminal.available, false);
});

test('con runner configurado delega por HTTPS con Bearer y capa la salida', async () => {
  const seen: { url?: string; auth?: string; body?: string } = {};
  const fetchFn = (async (url: URL, init: RequestInit) => {
    seen.url = String(url);
    seen.auth = String((init.headers as Record<string, string>).authorization);
    seen.body = String(init.body);
    return Response.json({ ok: true, status: 'done', exitCode: 0, stdout: 'x'.repeat(30_000), stderr: '' });
  }) as typeof fetch;
  const env = { HELEN_RUNNER_URL: 'https://runner.example.com', HELEN_RUNNER_TOKEN: 'token-largo-de-prueba-1234' };
  const result = await runTerminal('echo hola', { env, fetchFn });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.where, 'runner-remoto');
    assert.equal(result.stdout.length, 20_000);
    assert.equal(result.truncated, true);
  }
  assert.equal(seen.url, 'https://runner.example.com/terminal');
  assert.equal(seen.auth, 'Bearer token-largo-de-prueba-1234');
  assert.match(seen.body ?? '', /echo hola/);
  // http to a public host is refused before any request.
  const insecure = await runTerminal('echo hola', { env: { ...env, HELEN_RUNNER_URL: 'http://runner.example.com' }, fetchFn });
  assert.equal(insecure.ok, false);
});

test('lector web gratuito: texto sin scripts, SSRF y redirecciones revalidadas', async () => {
  const fetchFn = (async (url: URL) =>
    url.hostname === 'example.com'
      ? html('<html><head><title>Hola</title></head><body><p>Texto</p><script>alert(1)</script></body></html>')
      : html('no')) as typeof fetch;
  const read = await readWeb('https://example.com/', { fetchFn, resolveFn: publicDns });
  assert.equal(read.ok, true);
  if (read.ok) {
    assert.equal(read.where, 'nube-gratis');
    assert.equal(read.title, 'Hola');
    assert.match(read.text, /Texto/);
    assert.doesNotMatch(read.text, /alert/);
  }
  for (const bad of ['http://127.0.0.1/admin', 'http://192.168.1.1/', 'https://user:pass@example.com/', 'file:///etc/passwd']) {
    const refused = await readWeb(bad, { fetchFn, resolveFn: publicDns });
    assert.equal(refused.ok, false, bad);
  }
  // Public name resolving to a private address: refused before fetching.
  let fetched = false;
  const rebinding = await readWeb('https://example.com/', {
    fetchFn: (async () => { fetched = true; return html('x'); }) as typeof fetch,
    resolveFn: async () => ['10.0.0.5'],
  });
  assert.equal(rebinding.ok, false);
  assert.equal(fetched, false);
  // Redirect to a private host is not followed; redirect to a public one is.
  const toPrivate = await readWeb('https://example.com/', {
    fetchFn: (async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } })) as typeof fetch,
    resolveFn: publicDns,
  });
  assert.equal(toPrivate.ok, false);
  const hops: string[] = [];
  const toPublic = await readWeb('https://example.com/', {
    fetchFn: (async (url: URL) => {
      hops.push(url.hostname);
      return url.hostname === 'example.com'
        ? new Response(null, { status: 301, headers: { location: 'https://www.example.org/final' } })
        : html('<p>Destino</p>');
    }) as typeof fetch,
    resolveFn: publicDns,
  });
  assert.equal(toPublic.ok, true);
  assert.deepEqual(hops, ['example.com', 'www.example.org']);
  // Binary content is not read as text.
  const pdf = await readWeb('https://example.com/x.pdf', {
    fetchFn: (async () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })) as typeof fetch,
    resolveFn: publicDns,
  });
  assert.equal(pdf.ok, false);
});

test('navegador: leer es gratis, click sin runner es próximamente, contraseñas nunca', async () => {
  const read = await runBrowser(
    { action: 'leer', url: 'https://example.com/' },
    { env: {}, fetchFn: (async () => html('<p>Gratis</p>')) as typeof fetch, resolveFn: publicDns },
  );
  assert.equal(read.ok, true);
  const password = await runBrowser(
    { action: 'texto', url: 'https://example.com/login', selector: 'input[type=password]', text: 'lo-que-sea' },
    { env: { HELEN_RUNNER_URL: 'https://runner.example.com', HELEN_RUNNER_TOKEN: 'token-largo-de-prueba-1234' } },
  );
  assert.equal(password.ok, false);
  if (!password.ok) assert.match(password.why, /credenciales/);
});

test('capacidades con estado y scopes honestos', () => {
  assert.equal(capability('local.browser.read')?.status, 'respaldo_gratuito');
  assert.equal(capability('local.browser.read')?.scope, 'local:read');
  assert.equal(capability('local.browser.read')?.available, true);
  assert.equal(capability('local.browser.click')?.status, 'proximamente_pago');
  assert.equal(capability('local.browser.click')?.available, false);
  assert.equal(capability('local.terminal')?.status, 'proximamente_pago');
  assert.equal(capability('local.terminal')?.scope, 'local:write');
  assert.equal(capability('local.terminal')?.path, '/api/agent/v2/local/terminal');
});

test('runner/server.mjs: token, terminal acotada y navegador próximamente sin Chromium', async () => {
  const port = 18_700 + Math.floor(Math.random() * 500);
  const child: ChildProcess = spawn(process.execPath, ['../../runner/server.mjs'], {
    cwd: new URL('.', import.meta.url),
    env: { ...process.env, PORT: String(port), HELEN_RUNNER_TOKEN: 'token-largo-de-prueba-1234', HELEN_CHROMIUM_BIN: '/nonexistent/chromium' },
    stdio: 'ignore',
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${base}/health`)).ok) break;
      } catch { /* not up yet */ }
      if (i > 50) throw new Error('el runner no arrancó');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const post = (path: string, body: unknown, token?: string) =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      });
    assert.equal((await post('/terminal', { command: 'echo hola' })).status, 401);
    const echo = await (await post('/terminal', { command: 'echo desde-el-runner' }, 'token-largo-de-prueba-1234')).json();
    assert.equal(echo.ok, true);
    assert.equal(echo.stdout.trim(), 'desde-el-runner');
    const refused = await post('/terminal', { command: 'cat .env' }, 'token-largo-de-prueba-1234');
    assert.equal(refused.status, 400);
    const browser = await post('/browser', { action: 'goto', url: 'https://example.com/' }, 'token-largo-de-prueba-1234');
    assert.equal(browser.status, 501);
    assert.match((await browser.json()).why, /Chromium/);
  } finally {
    child.kill('SIGKILL');
  }
});
