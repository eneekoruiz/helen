// Las dos webs de verdad, cada una en su dirección y con sus cabeceras. Helen con una cuenta inventada en memoria; el gestor con la CSP de su vercel.json
import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import { Readable } from 'node:stream';
const here = path.dirname(new URL(import.meta.url).pathname); const web = process.env.WEB; const PM = '/home/claude/passwordmanager';
const { World, EMAIL, say, call } = await import(`${web}/tests/fakes.ts`);
const world = new World(); Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba', HELEN_URL: 'https://mi-coach-nutricional.vercel.app', VERCEL_ENV: 'production' });
world.list('compras', 'Compras'); world.list('p', 'Personal'); world.add('Llamar al taller', { categoryId: 'p', dueDate: new Date().toISOString() });
const tls = { key: fs.readFileSync(`${here}/key.pem`), cert: fs.readFileSync(`${here}/cert.pem`) };
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const file = (res, roots, name, index, headers = {}) => { const found = roots.map((r) => r + name).find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? index; res.writeHead(200, { ...headers, 'content-type': types[path.extname(found)] ?? 'application/octet-stream' }); fs.createReadStream(found).pipe(res); };
const routes = {}; for (const d of fs.readdirSync(`${web}/src/app/api`, { recursive: true })) if (d.endsWith('route.ts')) routes['/api/' + path.dirname(d)] = await import(`file://${web}/src/app/api/${d}`);
/** Todo lo que le llega a Helen, para buscar en ello lo que no tendría que estar. */
const log = [];
https.createServer(tls, async (req, res) => {
  const url = new URL(req.url, `https://${req.headers.host}`);
  if (url.pathname === '/__log') return res.end(JSON.stringify({ log, world: [[...world.lists.values()], [...world.tasks.values()], world.asked, world.pushed] }));
  if (url.pathname === '/__reply') { world.replies.push([call('compra', { poner: ['leche'] })]); return res.end('ok'); }
  const mod = routes[url.pathname]; const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks);
  log.push(`${req.method} ${req.url} ${body}`);
  if (mod?.[req.method]) { try { const out = await mod[req.method](new Request(url, { method: req.method, headers: req.headers, ...(body.length ? { body } : {}) }), { params: Promise.resolve({}) }); res.writeHead(out.status, Object.fromEntries(out.headers)); if (out.body) Readable.fromWeb(out.body).pipe(res); else res.end(); } catch (e) { console.error(e); res.writeHead(500); res.end('{}'); } return; }
  if (url.pathname.startsWith('/api/')) { res.writeHead(404); return res.end('{}'); }
  file(res, [`${here}/../harness/out`, `${web}/public`], url.pathname, `${here}/../harness/out/index.html`);
}).listen(4443, () => console.log('helen 4443'));
const headers = Object.fromEntries(JSON.parse(fs.readFileSync(`${PM}/vercel.json`, 'utf8')).headers[0].headers.map(({ key, value }) => [key, value]));
https.createServer(tls, (req, res) => file(res, [`${here}/../pm/out`], new URL(req.url, 'https://x').pathname, `${here}/../pm/out/index.html`, headers)).listen(4444, () => console.log('gestor 4444'));
