// Las dos mitades de verdad, juntas: lo que cifra el navegador de Helen pasa por su servidor y lo abre el gestor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
const WEB = '/home/claude/wt/gestor/web', PM = '/home/claude/passwordmanager/src';
const { lock, makePassword } = await import(`${WEB}/src/lib/client/vault.ts`);
const { VAULT_APP } = await import(`${WEB}/src/lib/contract.ts`);
const { secretSaid } = await import(`${WEB}/src/lib/secret.ts`);
const { POST: signIn } = await import(`${WEB}/src/app/api/session/route.ts`);
const box = await import(`${WEB}/src/app/api/vault/route.ts`);
const linkRoute = await import(`${WEB}/src/app/api/vault/link/route.ts`);
const { stateRoute } = await import(`${WEB}/src/server/stateRoute.ts`);
const { World, EMAIL } = await import(`${WEB}/tests/fakes.ts`);
const pm = await import(`${PM}/services/helen.ts`);
const { createIdentity, createPlatform } = await import(`${PM}/utils/identity.ts`);

const world = new World();
Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
const seen = []; const inner = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  if (!String(url).startsWith(pm.HELEN_ORIGIN)) return inner(url, init);
  const req = new Request(url, { method: init.method, headers: { ...init.headers, origin: VAULT_APP }, body: init.body });
  seen.push(`${init.method} ${init.body ?? ''}`);
  const res = await box[init.method](req);
  // Lo que miraría el navegador del gestor antes de dejarle leer la respuesta.
  assert.equal(res.headers.get('access-control-allow-origin'), VAULT_APP);
  return res;
};
const H = 'https://helen.example';
const mine = { origin: H, 'content-type': 'application/json' };
mine.cookie = (await signIn(new Request(`${H}/api/session`, { method: 'POST', headers: mine, body: JSON.stringify({ email: EMAIL, password: 'una-clave-de-prueba' }) }))).headers.get('set-cookie').split(';')[0];
const post = async (route, path, body) => { const r = await route(new Request(H + path, { method: 'POST', headers: mine, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
const state = async () => (await (await stateRoute(() => {})(new Request(`${H}/api/state`, { headers: mine }))).json());

test('de lo que dice a la bóveda, y el buzón se queda vacío', async () => {
  const { code } = await post(linkRoute.POST, '/api/vault/link', {});
  const link = await pm.pairWithHelen(code);
  const { vault } = await state();
  const said = secretSaid('apúntame que la contraseña de Netflix es Caballo-Verde_77 con el usuario ane@example.com', []);
  const [{ what, value, service, user }] = said.secrets;
  const entries = [{ what, service, user, password: value, note: 'La del salón, ñ, € y 🐴' }, { what: 'contraseña', service: 'Spotify', user: '', password: makePassword(), note: '' }, { what: 'PIN', service: 'Móvil', user: '', password: '4821', note: '' }];
  for (const [i, entry] of entries.entries()) assert.equal((await post(box.POST, '/api/vault', { card: `c${i}`, since: vault.since, ...(await lock(entry, vault.key)) })).status, 200);

  const { secrets, broken } = await pm.collectFromHelen(link);
  assert.deepEqual([secrets.map(({ id, ...rest }) => rest), broken], [entries, []]);

  // Se guardan donde propone, y entonces se borran.
  let identities = [{ ...createIdentity('ane@example.com'), platforms: [createPlatform('Netflix', { accessMethods: [{ id: 'm', type: 'PASSWORD', password: 'la-de-antes' }] })] }];
  for (const secret of secrets) {
    const { places, best } = pm.placesFor(identities, secret);
    const next = pm.putInPlace(places.find(({ id }) => id === best), secret);
    identities = identities.some(({ id }) => id === next.id) ? identities.map((other) => (other.id === next.id ? next : other)) : [...identities, next];
    assert.ok(pm.isSaved(secret, identities, []), secret.service);
    await pm.dropFromHelen(link, secret.id);
  }
  assert.deepEqual(identities[0].platforms.map((p) => [p.name, p.accessMethods[0].password, p.passwordHistory?.length ?? 0]), [['Netflix', 'Caballo-Verde_77', 1], ['Spotify', entries[1].password, 0], ['Móvil', '4821', 0]]);
  assert.deepEqual(await pm.collectFromHelen(link), { secrets: [], broken: [] });
  assert.equal((await state()).vault.waiting, 0);

  const everything = JSON.stringify([[...world.lists.values()], [...world.tasks.values()], world.asked, seen, said.kept, said.covered]);
  for (const { password } of entries) assert.ok(!everything.includes(password), password);
  for (const secret of [code, JSON.parse(link.privateKey).d]) assert.ok(!everything.includes(secret));

  await pm.unlinkHelen(link);
  assert.equal((await state()).vault, undefined);
  await assert.rejects(pm.collectFromHelen(link), /no reconoce este código/);
  await pm.unlinkHelen(link);
});

test('lo más largo que cabe en las cajas también llega', async () => {
  const { code } = await post(linkRoute.POST, '/api/vault/link', {});
  const link = await pm.pairWithHelen(code);
  const { vault } = await state();
  const entry = { what: 'código', service: '🐴'.repeat(40), user: 'ñ'.repeat(120), password: '€'.repeat(200), note: '"\\\n'.repeat(333) };
  const reply = await post(box.POST, '/api/vault', { card: 'c', since: vault.since, ...(await lock(entry, vault.key)) });
  assert.equal(reply.status, 200, reply.message);
  const { secrets } = await pm.collectFromHelen(link);
  assert.deepEqual({ ...secrets[0], id: undefined }, { ...entry, note: entry.note.trim(), id: undefined });
});
