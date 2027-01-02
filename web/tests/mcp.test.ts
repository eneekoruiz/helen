import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { GET, POST } from '../src/app/api/mcp/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { act } from '../src/server/actions.ts';
import { readApprovals } from '../src/server/approvals.ts';
import { createContext } from '../src/server/context.ts';
import { receive } from '../src/server/pcRoute.ts';
import { RemoteStore, resetCopies, resetService } from '../src/server/recordatorios.ts';
import { EMAIL, NOW, say, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const NEW = '2026-07-28';
const signed = (path: string, body: object, headers: object = {}) => new Request(ORIGIN + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const his = async (now: Date = NOW) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid' });
};

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  resetCopies();
  resetService();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
  cookie = (await signIn(signed('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
});
const key = async (...scopes: string[]): Promise<string> => ((await (await make(signed('/api/devices', { name: 'Muse', agent: { scopes } }, { cookie }), undefined)).json()) as any).token;

let last = 0;
/** As the clients of before July: `initialize` first, and nothing else in the headers. */
const old = async (bearer: string, method: string, params: object = {}) => {
  const reply = await POST(signed('/api/mcp', { jsonrpc: '2.0', id: (last += 1), method, params }, { authorization: `Bearer ${bearer}` }));
  return { status: reply.status, body: (await reply.json()) as any };
};
/** As the ones of now: no handshake, and the version in each request. */
const now = async (bearer: string, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
  const reply = await POST(
    signed('/api/mcp', { jsonrpc: '2.0', id: (last += 1), method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': NEW, 'io.modelcontextprotocol/clientCapabilities': {} } } }, { authorization: `Bearer ${bearer}`, 'mcp-protocol-version': NEW, 'mcp-method': method, ...(params.name ? { 'mcp-name': String(params.name) } : {}), ...headers }),
  );
  return { status: reply.status, body: (await reply.json()) as any };
};
const uses = async (bearer: string, name: string, args: object = {}) => {
  const { body } = await now(bearer, 'tools/call', { name, arguments: args });
  return { failed: Boolean(body.result?.isError), out: JSON.parse(body.result.content[0].text) };
};

test('both ways of speaking work: the handshake of before and the one without it', async () => {
  const muse = await key('capabilities:read', 'local:read');
  const hello = await old(muse, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
  assert.equal(hello.body.result.protocolVersion, '2025-06-18');
  assert.match(hello.body.result.instructions, /needs_approval/);
  const seen = await POST(signed('/api/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, { authorization: `Bearer ${muse}` }));
  assert.deepEqual([seen.status, await seen.text()], [202, '']);
  assert.deepEqual((await old(muse, 'ping')).body.result, {});
  assert.deepEqual((await old(muse, 'tools/list')).body.result.tools.map(({ name }: any) => name), ['estado', 'mis_peticiones', 'retirar_peticion', 'avisos', 'portapapeles']);

  const found = await now(muse, 'server/discover');
  assert.deepEqual([found.body.result.resultType, found.body.result.supportedVersions[0], found.body.result.cacheScope], ['complete', NEW, 'private']);
  const list = await now(muse, 'tools/list');
  assert.equal(list.body.result.ttlMs, 300_000);
  assert.equal(list.body.result._meta['io.modelcontextprotocol/serverInfo'].name, 'helen');
  assert.ok(list.body.result.tools.every((tool: any) => tool.inputSchema.type === 'object' && tool.description && /^[a-z_]{1,64}$/.test(tool.name)));
  // Each kind of client only has its own.
  assert.deepEqual([(await now(muse, 'ping')).status, (await now(muse, 'ping')).body.error.code], [404, -32601]);
  assert.equal((await old(muse, 'resources/list')).body.error.code, -32601);
});

test('what does not fit is refused as the norm says', async () => {
  const muse = await key('local:read');
  const mismatch = await now(muse, 'tools/call', { name: 'estado' }, { 'mcp-name': 'otra' });
  assert.deepEqual([mismatch.status, mismatch.body.error.code], [400, -32020]);
  assert.equal((await now(muse, 'tools/call', { name: 'estado' }, { 'mcp-name': `=?base64?${Buffer.from('estado').toString('base64')}?=` })).status, 200);
  const future = await POST(signed('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: `Bearer ${muse}`, 'mcp-protocol-version': '2030-01-01' }));
  const said = (await future.json()) as any;
  assert.deepEqual([future.status, said.error.code, said.error.data.supported[0]], [400, -32022, NEW]);
  assert.equal((await now(muse, 'tools/call', { name: 'no_existe' })).body.error.code, -32602);
  assert.equal((await GET(new Request(`${ORIGIN}/api/mcp`))).status, 405);
  assert.equal((await POST(new Request(`${ORIGIN}/api/mcp`, { method: 'POST', body: '{' }))).status, 400);
  assert.equal((await POST(signed('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { origin: 'http://otra.example' }))).status, 403);
});

test('without a good key there is nothing to see, and a key only sees its own', async () => {
  for (const bearer of ['', 'hln_inventada', token()]) {
    const reply = await POST(signed('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, bearer ? { authorization: `Bearer ${bearer}` } : {}));
    assert.deepEqual([reply.status, reply.headers.get('www-authenticate')], [401, 'Bearer realm="Helen", resource_metadata="https://helen.example/.well-known/oauth-protected-resource/api/mcp"'], bearer);
  }
  const watcher = await key('sessions:monitor');
  assert.deepEqual((await now(watcher, 'tools/list')).body.result.tools.map(({ name }: any) => name), ['conversaciones_ia']);
  const denied = await uses(watcher, 'contestar_ia', { id: 's1', hacer: 'seguir', turn: 'x' });
  assert.deepEqual([denied.failed, denied.out.scope], [true, 'sessions:respond']);
});

test('Muse watches his conversations, answers one with his yes and hears how it ended', async () => {
  await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: ['helen'], sessions: [{ id: 's1', agent: 'claude', project: 'helen', goal: 'Arregla la portada', state: 'waiting', why: 'question', ask: '¿Rojo o azul?', last: 'Dudo.', updatedAt: NOW.toISOString() }] }, await his());
  const muse = await key('sessions:monitor', 'sessions:respond', 'capabilities:read');
  const [one] = (await uses(muse, 'conversaciones_ia')).out.sessions;
  assert.equal(one.question, '¿Rojo o azul?');
  const { failed, out } = await uses(muse, 'contestar_ia', { id: 's1', hacer: 'contestar', texto: 'Azul', turn: one.turn });
  assert.deepEqual([failed, out.status], [false, 'needs_approval']);
  await act({ action: 'approval', id: out.approval.id, ok: true }, await his());
  assert.equal((await uses(muse, 'mis_peticiones', { id: out.approval.id })).out.approval.status, 'done');
  assert.match(world.doc('pc').jobs[0].goal, /Azul/);
});

test('all her tools are within reach: looking is direct, noting takes its permission and the rest waits for him', async () => {
  world.add('Llamar al dentista');
  const reader = await key('tools:read');
  const all = (await uses(reader, 'herramientas')).out.tools;
  assert.ok(all.length > 60, `${all.length}`);
  assert.ok(!all.some(({ name }: any) => ['contrasena', 'permisos', 'por_aprobar', 'borrar_tareas_ok'].includes(name)));
  assert.ok((await uses(reader, 'herramientas', { buscar: 'gimnasio' })).out.tools.some(({ name }: any) => name === 'entreno'));
  assert.ok((await uses(reader, 'herramientas', { nombre: 'dieta' })).out.arguments.properties.hacer);
  assert.match(JSON.stringify((await uses(reader, 'ver_tareas', { buscar: 'dentista' })).out), /dentista/);
  assert.equal((await uses(reader, 'usar', { herramienta: 'contrasena', argumentos: { hacer: 'guardar' } })).failed, true);

  const water = { hacer: 'agua', agua_ml: 300 };
  const asked = await uses(reader, 'usar', { herramienta: 'cuerpo', argumentos: water });
  assert.deepEqual([asked.out.status, asked.out.approval.detail], ['needs_approval', 'Cuerpo. Hacer: agua; agua ml: 300']);
  const writer = await key('tools:read', 'tools:write');
  const done = await uses(writer, 'cuerpo', water);
  assert.match(done.out.said, /300 ml/);
  assert.equal(readApprovals(await his()).length, 1);
  assert.equal((await uses(writer, 'apuntar', { cosas: [{ titulo: 'Comprar pilas' }] })).failed, false);
  assert.ok(world.titled('Comprar pilas'));
  // Eneko (2027-01-01): one flat task too, direct over MCP, «cuando puedas» with no date, never needs_approval.
  world.list('personal', 'Personal');
  const flat = await uses(writer, 'apuntar', { titulo: 'Lugares: banco tapado en Pontika para lluvia (2-3 personas)', lista: 'Personal', notas: 'Entre Asociación de Pontika y Club de Jubilados Arramendipe', cuando: 'cuando puedas' });
  assert.equal(flat.failed, false);
  assert.notEqual(flat.out.status, 'needs_approval');
  assert.equal(flat.out.result.apuntado[0].cuando, 'sin fecha');
  assert.equal(flat.out.result.apuntado[0].lista, 'Personal');
  assert.ok(world.titled('Lugares: banco tapado en Pontika para lluvia (2-3 personas)'));
  assert.equal(readApprovals(await his()).length, 1);
  assert.equal(world.doc('history').entries.at(-1).what, 'Muse. Apuntado: Lugares: banco tapado en Pontika para lluvia (2-3 personas).');
  // recurrencePattern over MCP: seasonal plants, then changed by ref.
  const seasonal = { type: 'seasonal', summerDays: 14, winterDays: 21 };
  const plants = await uses(writer, 'apuntar', { titulo: 'Regar plantas prueba', lista: 'Personal', recurrencePattern: seasonal });
  assert.deepEqual(plants.out.result.apuntado[0].recurrencePattern, seasonal);
  assert.deepEqual(world.titled('Regar plantas prueba')!.recurrencePattern, seasonal);
  const changed = await uses(writer, 'usar', { herramienta: 'cambiar_tareas', argumentos: { cambios: [{ cual: plants.out.result.apuntado[0].ref, recurrencePattern: { type: 'weekdays', days: [1, 3, 5] } }] } });
  assert.deepEqual(changed.out.result.cambiado[0].recurrencePattern, { type: 'weekdays', days: [1, 3, 5] });
  // Eneko (2027-01-01): deleting tasks he explicitly asked for is direct over MCP, in a batch too, never needs_approval.
  await uses(writer, 'apuntar', { cosas: [{ titulo: 'Comprar tornillos' }] });
  const removed = await uses(writer, 'usar', { herramienta: 'borrar_tareas', argumentos: { cuales: ['pilas', 'tornillos'] } });
  assert.equal(removed.failed, false);
  assert.notEqual(removed.out.status, 'needs_approval');
  assert.equal(removed.out.result.borrado.length, 2);
  assert.ok(world.titled('Comprar pilas')!.deleted_at);
  assert.ok(world.titled('Comprar tornillos')!.deleted_at);
  assert.equal((await uses(writer, 'apuntar', { cosas: [{ titulo: 'Banco', notas: 'mi contraseña es Gato_Azul-2931' }] })).failed, true);
});

test('she can be asked in plain words, and what he leaves for Muse is there', async () => {
  const muse = await key('ask', 'tools:read', 'jobs:read', 'jobs:write');
  world.replies = [say('Hoy tienes la tarde libre.')];
  assert.match((await uses(muse, 'preguntar_a_helen', { mensaje: '¿cómo tiene la tarde?' })).out.text, /tarde libre/);
  await (await his()).docs.update<any>('iniciativa', {}, (doc) => ({ ...doc, helenQueue: [{ id: 'q1', what: 'Reserva mesa', at: NOW.toISOString(), status: 'pendiente' }], runs: [], recurring: [], proposals: [], rules: [], sources: [] }));
  const { out } = await uses(muse, 'encargos');
  assert.deepEqual(out.queue.map(({ id }: any) => id), ['q1']);
  assert.equal((await uses(muse, 'encargo', { id: 'q1', hacer: 'hecho', texto: 'Mesa a las 21:00' })).failed, false);
  assert.deepEqual((await uses(muse, 'encargos')).out.queue, []);
});

test('ordenador is there even with no computer connected, and says so instead of inventing one', async () => {
  const reader = await key('tools:read');
  const listed = (await now(reader, 'tools/list')).body.result.tools;
  const card = listed.find(({ name }: any) => name === 'ordenador');
  assert.ok(card, 'ordenador in tools/list');
  assert.ok(card.inputSchema.properties.hacer.enum.includes('ver'));
  assert.ok((await uses(reader, 'herramientas', { buscar: 'ordenador' })).out.tools.some(({ name }: any) => name === 'ordenador'));

  const seen = await uses(reader, 'ordenador', { hacer: 'ver' });
  assert.equal(seen.failed, false);
  assert.deepEqual([seen.out.result.hay_ordenadores, seen.out.result.en_linea, seen.out.result.ordenadores], [false, 0, []]);
  assert.match(seen.out.result.nota, /ningún ordenador conectado/);
  assert.match(seen.out.said, /Ningún ordenador conectado/);

  // Looking needs no permission; changing the pace does, and even then nothing is applied to a computer that is not there.
  assert.equal((await uses(reader, 'ordenador', { hacer: 'ritmo', valor: 'silencioso' })).out.status, 'needs_approval');
  const muse = await key('tools:read', 'devices:control');
  const pace = await uses(muse, 'ordenador', { hacer: 'ritmo', valor: 'silencioso' });
  assert.equal(pace.failed, false);
  assert.deepEqual([pace.out.result.guardado, pace.out.result.ritmo, pace.out.result.encargado_a], ['silencioso', 'silencioso', []]);
  assert.match(pace.out.said, /no se ha aplicado a ninguno/);
  assert.equal((await uses(muse, 'ordenador', { hacer: 'ver' })).out.result.ritmo.manual, 'silencioso');

  const wake = await uses(muse, 'ordenador', { hacer: 'encender' });
  assert.equal(wake.failed, true);
  assert.match(wake.out.message, /ningún ordenador conectado/);
});

test('ordenador sees who is on line, charges the pace to them and wakes the other through them', async () => {
  const before = new Date(NOW.getTime() - 10 * 60_000);
  await receive({ device: { id: 'portatil', name: 'Portátil', kind: 'portatil' }, version: '1', projects: [], can: ['power'], lan: { mac: 'aa:bb:cc:dd:ee:ff', broadcast: '192.168.1.255' } }, await his(before));
  await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: [], can: ['power', 'wake'], power: { cpuMax: 50, mode: 'silencioso' } }, await his());
  const muse = await key('tools:read', 'devices:control');

  const seen = (await uses(muse, 'ordenador', { hacer: 'ver' })).out;
  assert.deepEqual([seen.result.hay_ordenadores, seen.result.en_linea], [true, 1]);
  const laptop = seen.result.ordenadores.find(({ equipo }: any) => equipo === 'Portátil');
  assert.deepEqual([laptop.estado, laptop.despertar.puede, laptop.despertar.via], ['desconectado', true, 'Torre']);
  assert.ok(!JSON.stringify(seen).includes('aa:bb'), 'the network address never leaves');

  // The receipt: Torre read back 50 %, so silencioso is confirmed, not just charged; pleno waits for its ack.
  const quiet = await uses(muse, 'ordenador', { hacer: 'ritmo', valor: 'silencioso' });
  assert.deepEqual([quiet.out.result.confirmado_a, quiet.out.result.esperando_acuse], [['Torre'], []]);
  assert.match(quiet.out.said, /confirmado por Torre/);
  const pace = await uses(muse, 'ordenador', { hacer: 'ritmo', valor: 'pleno' });
  assert.deepEqual(pace.out.result.encargado_a, ['Torre']);
  assert.deepEqual(pace.out.result.confirmado_a, []);
  assert.deepEqual(pace.out.result.esperando_acuse.map(({ equipo }: any) => equipo), ['Torre']);
  assert.match(pace.out.said, /se confirma cuando el ordenador lo lea de vuelta/);
  assert.deepEqual(pace.out.result.sin_aplicar.map(({ equipo }: any) => equipo), ['Portátil']);

  const wake = await uses(muse, 'ordenador', { hacer: 'encender', equipo: 'Portátil' });
  assert.equal(wake.failed, false);
  assert.deepEqual([wake.out.result.equipo, wake.out.result.via], ['Portátil', 'Torre']);
  const job = world.doc('pc').jobs.find(({ action }: any) => action === 'wake');
  assert.deepEqual([job.kind, job.device], ['do', 'torre']);
});
