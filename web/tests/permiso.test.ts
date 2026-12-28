import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { GET as listed } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { mcpRoute } from '../src/server/mcp.ts';
import { backTo, oauthRoutes } from '../src/server/oauth.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';
import { EMAIL, World } from './fakes.ts';

const HERE = 'https://helen.example';
const BACK = 'https://muse.example/vuelta?de=helen';
const DAY = 86_400_000;
const call = (path: string, body?: unknown, headers: Record<string, string> = {}) => new Request(HERE + path, { method: body === undefined ? 'GET' : 'POST', headers: { host: 'helen.example', ...(body === undefined || body instanceof URLSearchParams ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: body instanceof URLSearchParams ? body : JSON.stringify(body) }) });
const read = async (pending: Response | Promise<Response>): Promise<{ status: number; body: any; headers: Headers }> => { const response = await pending; return { status: response.status, body: await response.json(), headers: response.headers }; };

let world: World;
let cookie: string;
beforeEach(async () => {
  world = new World();
  cookie = (await signIn(call('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  // None of this may need his password in the server.
  delete process.env.RECORDATORIOS_EMAIL;
  delete process.env.RECORDATORIOS_PASSWORD;
  resetCopies();
  resetService();
});

const verifier = randomBytes(40).toString('base64url');
async function register(uris = [BACK], name = 'Muse') {
  return read(oauthRoutes.register(call('/api/oauth/register', { client_name: name, redirect_uris: uris }), undefined));
}
const asked = (client: string, more: Record<string, string> = {}) => ({ response_type: 'code', client_id: client, redirect_uri: BACK, state: 'a b&c', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', scope: 'helen', resource: `${HERE}/api/mcp`, ...more });
const allow = (ask: object, may: string[] | undefined = ['hacer'], headers: Record<string, string> = { cookie, origin: HERE }) => read(oauthRoutes.allow(call('/api/oauth/authorize', { ask, ...(may ? { may } : {}) }, headers), undefined));
const trade = (fields: Record<string, string>) => read(oauthRoutes.token(call('/api/oauth/token', new URLSearchParams(fields)), undefined));

test('Muse finds the way by itself, he taps once and she gets a key of her own', async () => {
  const closed = await mcpRoute(call('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }));
  assert.equal(closed.status, 401);
  const where = /resource_metadata="([^"]+)"/.exec(closed.headers.get('www-authenticate')!)![1]!;
  const { body: resource } = await read(oauthRoutes.resource(call(new URL(where).pathname), undefined));
  assert.equal(resource.resource, `${HERE}/api/mcp`);
  const { body: server } = await read(oauthRoutes.server(call('/.well-known/oauth-authorization-server'), undefined));
  assert.equal(server.issuer, resource.authorization_servers[0]);
  assert.deepEqual([server.authorization_endpoint, server.token_endpoint, server.registration_endpoint], ['permiso', 'api/oauth/token', 'api/oauth/register'].map((path) => `${HERE}/${path}`));
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);

  const { status, body: client } = await register();
  assert.equal(status, 201);
  assert.equal(client.client_secret, undefined, 'nothing to keep');
  const ask = asked(client.client_id);
  const seen = await read(oauthRoutes.asking(call(`/api/oauth/authorize?${new URLSearchParams(ask)}`, undefined, { cookie }), undefined));
  assert.deepEqual(seen.body, { name: 'Muse', host: 'muse.example', here: false });

  const to = new URL((await allow(ask, ['hacer', 'pc'])).body.to);
  assert.equal(to.origin + to.pathname, 'https://muse.example/vuelta');
  assert.deepEqual([to.searchParams.get('de'), to.searchParams.get('state'), to.searchParams.get('iss')], ['helen', 'a b&c', HERE]);
  const code = to.searchParams.get('code')!;
  const got = await trade({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: BACK, code_verifier: verifier });
  assert.equal(got.status, 200, JSON.stringify(got.body));
  assert.equal(got.body.token_type, 'Bearer');
  assert.ok(got.body.expires_in > 7 * 86_400 && got.body.expires_in <= 20 * 86_400, 'she comes back before the session in it ends');

  const tools = await read(mcpRoute(call('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: `Bearer ${got.body.access_token}` })));
  assert.ok(tools.body.result.tools.some(({ name }: any) => name === 'estado'));
  const [key] = (await read(listed(call('/api/devices', undefined, { cookie }), undefined))).body.devices;
  assert.equal(key.name, 'Muse', 'it is in his list, to take it away');
  assert.ok(key.scopes.includes('devices:control') && key.scopes.includes('tools:write') && !key.scopes.includes('home:control') && !key.scopes.includes('finance:request'));
  assert.ok(!JSON.stringify([...world.lists.values()]).includes(got.body.access_token.slice(20, 60)), 'the key itself is not kept');

  assert.equal((await trade({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: BACK, code_verifier: verifier })).body.error, 'invalid_grant', 'a code is good once');
});

test('without his tap, with other words or from another website nothing comes out', async () => {
  const { body: client } = await register();
  const ask = asked(client.client_id);
  const good = async () => new URL((await allow(ask)).body.to).searchParams.get('code')!;
  const no = await allow(ask, null as never);
  assert.equal(new URL(no.body.to).searchParams.get('error'), 'access_denied');
  assert.equal(new URL(no.body.to).searchParams.get('code'), null);
  for (const wrong of [{ code_verifier: 'otro' }, { client_id: 'otro' }, { redirect_uri: 'https://muse.example/otra' }])
    assert.equal((await trade({ grant_type: 'authorization_code', code: await good(), client_id: client.client_id, redirect_uri: BACK, code_verifier: verifier, ...wrong })).body.error, 'invalid_grant', JSON.stringify(wrong));
  assert.equal(world.doc('devices')?.devices?.length ?? 0, 0, 'and no key is left behind');

  assert.equal((await allow(ask, ['hacer'], { origin: HERE })).status, 401, 'signed out');
  assert.equal((await allow(ask, ['hacer'], { cookie, origin: 'https://malo.example' })).status, 403, 'from another website');
  for (const more of [{ redirect_uri: 'https://malo.example/vuelta' }, { redirect_uri: `${BACK}&x=1` }, { client_id: `${client.client_id}x` }, { code_challenge_method: 'plain' }, { code_challenge: '' }, { response_type: 'token' }] as Array<Record<string, string>>)
    assert.equal((await allow(asked(client.client_id, more))).status, 400, JSON.stringify(more));
});

test('a client can only bring him back over https, or to a program of the same computer', async () => {
  for (const bad of ['http://muse.example/v', 'javascript:alert(1)', 'https://yo@muse.example/v', 'https://muse.example/v#x', 'muse://v', 'nada']) assert.equal(backTo(bad), null, bad);
  assert.equal((await register(['http://muse.example/v'])).body.error, 'invalid_redirect_uri');
  assert.equal((await register([])).body.error, 'invalid_client_metadata');
  const { body: client } = await register(['http://127.0.0.1:1234/vuelta'], '<b>Claude</b> Code');
  assert.equal(client.client_name, 'bClaudeb Code', 'a name is only words');
  assert.equal((await allow(asked(client.client_id, { redirect_uri: 'http://127.0.0.1:9999/vuelta' }))).status, 200, 'the port changes each time');
  assert.equal((await allow(asked(client.client_id, { redirect_uri: 'http://127.0.0.1:9999/otra' }))).status, 400);
});

test('she renews it by herself, and when he takes it away she cannot', async () => {
  const { body: client } = await register();
  const code = new URL((await allow(asked(client.client_id))).body.to).searchParams.get('code')!;
  const { body: first } = await trade({ grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: BACK, code_verifier: verifier });
  const again = (token: string) => trade({ grant_type: 'refresh_token', refresh_token: token, client_id: client.client_id });
  const soon = await again(first.refresh_token);
  assert.equal(soon.status, 200);
  assert.equal(soon.body.access_token, first.access_token, 'too soon for another one: the same goes on');
  assert.ok(soon.body.expires_in > 6 * 86_400 && soon.body.expires_in <= 7 * 86_400);

  const key = world.doc('devices').devices[0];
  key.createdAt = new Date(Date.now() - 20 * DAY).toISOString();
  resetCopies();
  const next = await again(first.refresh_token);
  assert.equal(next.status, 200, JSON.stringify(next.body));
  assert.notEqual(next.body.access_token, first.access_token);
  const list = (token: string) => mcpRoute(call('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: `Bearer ${token}` }));
  assert.equal((await list(next.body.access_token)).status, 200);

  for (const one of world.doc('devices').devices) one.revokedAt = new Date().toISOString();
  resetCopies();
  assert.equal((await again(next.body.refresh_token)).body.error, 'invalid_grant');
  assert.equal((await trade({ grant_type: 'password' })).body.error, 'unsupported_grant_type');
});
