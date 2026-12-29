import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { VaultKey } from '../src/lib/contract.ts';
import { cardOf, checkSealedPacket, checkVerifiedMeta, registerVerified, sealVerifiedAccount, verifiedState } from '../src/server/verifiedAccounts.ts';
import type { Docs } from '../src/server/tool.ts';

const META = { service: 'Netflix', user: 'ene@example.com', url: 'https://www.netflix.com/login', verifiedAt: '2026-12-29T20:00:00.000Z' };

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
  assert.equal(cardOf('Lista Robinson'), 'verificada-lista-robinson');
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
  const packet = sealVerifiedAccount({ kty: 'RSA', n, e } as VaultKey, { ...META, password: ' con espacios ' });
  assert.equal(checkSealedPacket('verificada-netflix', '2026-12-29T00:00:00Z', packet).card, 'verificada-netflix');
  const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const once = bytes(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, keys.privateKey, bytes(packet.key))));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(packet.iv) }, await crypto.subtle.importKey('raw', once, 'AES-GCM', false, ['decrypt']), bytes(packet.data));
  const secret = JSON.parse(new TextDecoder().decode(plain));
  assert.equal(secret.password, ' con espacios ');
  assert.equal(secret.url, META.url);
  assert.equal(secret.verifiedAt, META.verifiedAt);
  assert.throws(() => sealVerifiedAccount({ kty: 'RSA', n, e } as VaultKey, { ...META, password: '' }), /contraseña/);
});
