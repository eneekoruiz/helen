import { expect, test } from '@playwright/test';

/** Against the real server: these addresses are only worth something if they are exactly where the others look for them. */
test('another assistant finds by itself how to be let in', async ({ request, baseURL }) => {
  const here = new URL(baseURL!).origin;
  for (const path of ['', '/api/mcp']) {
    const resource = await (await request.get(`/.well-known/oauth-protected-resource${path}`)).json();
    expect(resource).toMatchObject({ resource: `${here}/api/mcp`, authorization_servers: [here] });
  }
  const server = await (await request.get('/.well-known/oauth-authorization-server')).json();
  expect(server).toMatchObject({ issuer: here, authorization_endpoint: `${here}/permiso`, token_endpoint: `${here}/api/oauth/token` });
  const closed = await request.post('/api/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(closed.status()).toBe(401);
  expect(closed.headers()['www-authenticate']).toContain(`${here}/.well-known/oauth-protected-resource/api/mcp`);
  expect((await request.post('/api/oauth/token', { form: { grant_type: 'password' } })).status()).toBe(400);
});
