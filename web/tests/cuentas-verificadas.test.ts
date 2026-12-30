import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { PUT, DELETE, POST } from '../src/app/api/vault/route.ts';
import type { VaultKey } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { buildState } from '../src/server/state.ts';
import { runTool } from '../src/server/tools/index.ts';
import type { Docs } from '../src/server/tool.ts';
import { offer, unlink } from '../src/server/vault.ts';
import { cardOf, checkSealedPacket, checkVerifiedMeta, leaveVerified, registerVerified, sealVerifiedAccount, verifiedState } from '../src/server/verifiedAccounts.ts';
import { EMAIL, token, World } from './fakes.ts';

const META = { service: 'Netflix', user: 'ene@example.com', url: 'https://www.netflix.com/login', verifiedAt: new Date(Date.now() - 3_600_000).toISOString() };

const fakeDocs = (): Docs & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>();
  return {
    data,
    read: (name, empty) => (data.get(name) as typeof empty) ?? empty,
    update: async (name, empty, change) => {
      const next = change((data.get(name) as typeof empty) ?? empty);
      data.set(name, next);
      return next;
    },
  } as Docs & { data: Map<string, unknown> };
};

test('la prueba se valida como en Contras: https y fecha que no sea futura', () => {
  assert.equal(checkVerifiedMeta(META).service, 'Netflix');
  assert.throws(() => checkVerifiedMeta({ ...META, url: 'http://netflix.com' }), /https/);
  assert.throws(() => checkVerifiedMeta({ ...META, verifiedAt: '2999-01-01' }), /fecha/);
  assert.throws(() => checkVerifiedMeta({ ...META, url: undefined as never }), /https/);
  assert.match(cardOf('Lista Robinson'), /^verificada-lista-robinson-[0-9a-f]{10}$/);
  assert.equal(cardOf(' NETFLIX', 'Ene@Example.com'), cardOf('Netflix', 'ene@example.com'));
  assert.notEqual(cardOf('Netflix', 'otra@example.com'), cardOf('Netflix', 'ene@example.com'));
  assert.ok(cardOf('Un servicio con un nombre larguísimo de verdad', 'x').length <= 40, 'cabe en el buzón');
});

test('registrar sin contraseña deja falta_contrasena, nunca en_buzon', async () => {
  const docs = fakeDocs();
  const ctx = { docs, now: new Date('2026-12-29T22:00:00Z') };
  const [record] = await registerVerified(ctx, [META]);
  assert.equal(record!.status, 'falta_contrasena');
  const state = verifiedState(docs);
  assert.deepEqual(state.faltan_contrasena, ['Netflix']);
  assert.deepEqual(state.en_buzon, []);
  assert.equal(state.gestor_conectado, false);
});

test('sealVerifiedAccount sella como Contras: solo la privada lo abre, con url y verifiedAt', async () => {
  const keys = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const { n, e } = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const packet = await sealVerifiedAccount({ kty: 'RSA', n, e } as VaultKey, { ...META, password: ' con espacios ' });
  assert.equal(checkSealedPacket('verificada-netflix', '2026-12-29T00:00:00Z', packet).card, 'verificada-netflix');
  const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const once = bytes(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, keys.privateKey, bytes(packet.key))));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(packet.iv) }, await crypto.subtle.importKey('raw', once, 'AES-GCM', false, ['decrypt']), bytes(packet.data));
  const secret = JSON.parse(new TextDecoder().decode(plain));
  assert.equal(secret.password, ' con espacios ');
  assert.equal(secret.url, META.url);
  assert.equal(secret.verifiedAt, META.verifiedAt);
  await assert.rejects(sealVerifiedAccount({ kty: 'RSA', n, e } as VaultKey, { ...META, password: '' }), /contraseña/);
});

const HERE = 'https://helen.example';
const PASSWORD = 'una-clave-de-prueba';
const onlyHim = () => Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: PASSWORD, HELEN_PUBLIC_URL: HERE });
const ctx = async (said = '') => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { said });
};
/** Contras conectado de verdad, con su código y su clave. */
async function connected(): Promise<{ key: VaultKey; ask: (method: 'GET' | 'DELETE', body?: object) => Promise<Response> }> {
  const { publicKey } = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const { n, e } = await crypto.subtle.exportKey('jwk', publicKey);
  const key = { kty: 'RSA', n, e } as VaultKey;
  const code = await offer(await ctx());
  const headers = { authorization: `Bearer ${code}`, 'content-type': 'application/json' };
  assert.equal((await PUT(new Request(`${HERE}/api/vault`, { method: 'PUT', headers, body: JSON.stringify({ key }) }))).status, 200);
  return { key, ask: async (method, body) => DELETE(new Request(`${HERE}/api/vault`, { method, headers, body: body && JSON.stringify(body) })) };
}
const how = async () => verifiedState((await ctx()).docs).cuentas.map(({ user, status }) => [user, status]);

test('dos cuentas del mismo sitio no se pisan, y cada una se cierra cuando Contras la recoge', async () => {
  const world = new World();
  onlyHim();
  const { key, ask } = await connected();
  const other = { ...META, user: 'trabajo@example.com' };
  for (const [meta, password] of [[META, 'una'], [other, 'otra']] as const) await leaveVerified(await ctx(), meta, await sealVerifiedAccount(key, { ...meta, password }));
  const packets = () => world.doc('vault').packets as Array<{ id: string; card: string }>;
  assert.equal(packets().length, 2, 'la segunda no borra la primera');
  assert.deepEqual(await how(), [[META.user, 'en_buzon'], [other.user, 'en_buzon']]);
  assert.equal((await ask('DELETE', { id: packets()[0]!.id })).status, 200);
  assert.deepEqual(await how(), [[META.user, 'recogida'], [other.user, 'en_buzon']]);
  // Lo que esperaba se va con la conexión: esa contraseña hay que volver a escribirla.
  await unlink((await ctx()).docs);
  assert.deepEqual(await how(), [[META.user, 'falta_contrasena'], [other.user, 'falta_contrasena']]);
});

test('Muse la prueba, Eneko la ve en su web, escribe la contraseña y queda cerrada', async () => {
  const world = new World();
  onlyHim();
  const cookie = (await signIn(new Request(`${HERE}/api/session`, { method: 'POST', headers: { host: 'helen.example', origin: HERE, 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  const { key } = await connected();
  const muse = { ...(await ctx()), agent: { keyId: 'k1', name: 'Muse', scopes: ['tools:write'] }, behalf: 'Muse' };
  const { done } = await runTool('cuenta_verificada', { hacer: 'registrar', cuentas: [{ servicio: 'Netflix', usuario: META.user, url: META.url, comprobada_el: META.verifiedAt }] }, muse);
  assert.match(done!, /^Apuntada: Netflix\. Falta la contraseña de Netflix/);
  const [item] = (await buildState(await ctx())).signups!.items;
  assert.deepEqual(item, { key: cardOf('Netflix', META.user), site: 'Netflix', user: META.user, kind: 'verified', url: META.url, verifiedAt: META.verifiedAt });

  // Pedirla hablando abre la misma tarjeta, con su dirección y su fecha.
  const { cards } = await runTool('contrasena', { hacer: 'guardar', servicio: 'netflix' }, await ctx('guarda la contraseña de netflix'));
  assert.deepEqual(cards, [{ kind: 'secret', id: item!.key, what: 'contraseña', service: 'netflix', user: META.user, url: META.url, verifiedAt: META.verifiedAt }]);
  const since = verifiedState((await ctx()).docs).desde;
  const packet = await sealVerifiedAccount(key, { ...META, password: 'la suya' });
  resetCopies();
  const sent = await POST(new Request(`${HERE}/api/vault`, { method: 'POST', headers: { host: 'helen.example', origin: HERE, 'content-type': 'application/json', cookie }, body: JSON.stringify({ card: item!.key, since, ...packet }) }), undefined);
  assert.equal(sent.status, 200, await sent.text());
  assert.equal((world.doc('vault').packets as unknown[]).length, 1);
  assert.deepEqual(await how(), [[META.user, 'en_buzon']]);
  assert.equal((await buildState(await ctx())).signups, undefined, 'ya no espera nada de él');
});

test('lo que Contras tiraría al abrir se dice antes de que la escriba, y lo que no le hace falta no vuelve', async () => {
  const world = new World();
  for (const bad of [{ url: 'http://netflix.com' }, { url: 'https://net flix.com' }, { comprobada_el: 'ayer' }, { comprobada_el: '2999-01-01' }]) {
    const { result, cards } = await runTool('contrasena', { hacer: 'guardar', servicio: 'Netflix', ...bad }, await ctx('guarda la contraseña'));
    assert.equal(cards, undefined, JSON.stringify(bad));
    assert.match(JSON.stringify(result), /https|fecha/);
  }
  const add = async (service: string) => (await registerVerified(await ctx(), [{ ...META, service }]))[0]!;
  const { card } = await add('Netflix');
  await act(actionSchema.parse({ action: 'signup', do: 'ignore', keys: [card] }), await ctx());
  await add('Netflix');
  assert.deepEqual(await how(), [[META.user, 'descartada']], 'aunque la vuelvan a probar');
  assert.equal((await buildState(await ctx())).signups, undefined);

  // Lo que se guardó antes de distinguirlas por usuario sigue siendo la misma cuenta.
  world.list(docId('cuentasverificadas'), '', { helen: { accounts: [{ ...META, note: '', card: 'verificada-netflix', status: 'falta_contrasena', updatedAt: META.verifiedAt }] } });
  resetCopies();
  assert.equal((await add('Netflix')).card, card);
  assert.equal((await how()).length, 1);

  // No crece sin fin, y lo que sobra antes es lo que ya está resuelto.
  const many = Array.from({ length: 300 }, (_, i) => ({ ...META, note: '', service: `S${i}`, card: cardOf(`S${i}`, META.user), status: i ? 'falta_contrasena' : 'descartada', updatedAt: META.verifiedAt }));
  world.list(docId('cuentasverificadas'), '', { helen: { accounts: many } });
  resetCopies();
  await add('Uno más');
  assert.equal((await how()).length, 300);
  await assert.rejects(add('Y otro'), /Ya hay 300/);
});
