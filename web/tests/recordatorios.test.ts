import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST as openApp } from '../src/app/api/recordatorios/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { EMAIL, token, World } from './fakes.ts';

const ORIGIN = 'https://helen.example';
const post = (path: string, body: object, headers: Record<string, string> = {}) => new Request(ORIGIN + path, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
async function signedIn(): Promise<Record<string, string>> {
  const response = await signIn(post('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined);
  return { cookie: response.headers.get('set-cookie')!.split(';')[0]! };
}

test('his app opens inside her at the place he asked for, and his session never gets to the browser', async () => {
  const world = new World();
  const mine = await signedIn();
  const ask = async (body: object, headers = mine) => (await openApp(post('/api/recordatorios', body, headers), undefined)).json() as Promise<any>;
  const APP = 'https://recordatorios-delta.vercel.app';

  assert.deepEqual(await ask({ ir: 'gimnasio' }), { url: `${APP}/?en=helen#pase=pase.de.un-minuto&ir=gimnasio`, inside: true });
  assert.equal((await ask({ ir: 'lista:biblioteca_vida' })).url, `${APP}/?en=helen#pase=pase.de.un-minuto&ir=lista:biblioteca_vida`);
  for (const ir of ['otra-cosa', 'lista:', 'hoy&pase=otro', '']) assert.equal((await ask({ ir })).url, `${APP}/?en=helen#pase=pase.de.un-minuto`, `«${ir}» is not a place`);
  assert.ok(!JSON.stringify(await ask({})).includes(token()));
  assert.ok(!world.calls.includes('GET /api/sync/pull'), 'it does not wait for his data');

  world.pass = null;
  assert.deepEqual(await ask({ ir: 'hoy' }), { url: APP, inside: false }, 'the version that cannot do it goes in a tab');
  world.down = true;
  assert.match((await ask({ ir: 'hoy' })).message, /Recordatorios no responde/);
});

test('without his account, or from another page, there is no way in', async () => {
  void new World();
  const mine = await signedIn();
  assert.equal((await openApp(post('/api/recordatorios', { ir: 'hoy' }), undefined)).status, 401, 'the demo has nothing to open');
  assert.equal((await openApp(post('/api/recordatorios', { ir: 'hoy' }, { ...mine, origin: 'https://malo.example' }), undefined)).status, 403);
});
