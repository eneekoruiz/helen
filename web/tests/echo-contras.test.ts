import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.HELEN_SECRET = 'secreto-de-prueba-echo-contras';
const { alexaCustomEstado } = await import('../src/server/alexaEstado.ts');
const { offer, pair, vaultConnection } = await import('../src/server/vault.ts');
const { verifiedState } = await import('../src/server/verifiedAccounts.ts');

const NOW = new Date('2026-12-29T22:00:00.000Z');

/** Docs de mentira: un mapa nombre → documento, con read/update como los de verdad. */
function fakeDocs(seed: Record<string, unknown> = {}) {
  const store = new Map(Object.entries(seed));
  return {
    read: (name: string, empty: unknown) => store.get(name) ?? empty,
    update: async (name: string, empty: unknown, change: (doc: never) => unknown) => {
      const next = change((store.get(name) ?? empty) as never);
      store.set(name, next);
      return next;
    },
  } as never;
}

test('Echo sin Skill ID: estado y paso exacto de activación Custom', () => {
  const estado = alexaCustomEstado({ skillIds: [], channels: true, address: 'https://helen.example' });
  assert.equal(estado.estado, 'sin_skill_id');
  assert.equal(estado.invocacion, 'asistente helen');
  assert.equal(estado.endpoint, 'https://helen.example/api/alexa');
  assert.match(estado.paso_exacto, /developer\.amazon\.com\/alexa\/console\/ask/);
  assert.equal(estado.pasos_activacion.length, 5);
  assert.match(estado.pasos_activacion.join(' '), /ALEXA_SKILL_ID/);
  assert.match(estado.no_puede.join(' '), /Smart Home skill con account linking/);
});

test('Echo con Skill ID pero sin canales no se dice conectado', () => {
  const estado = alexaCustomEstado({ skillIds: ['amzn1.ask.skill.suya'], channels: false });
  assert.equal(estado.estado, 'sin_canales');
  assert.match(estado.paso_exacto, /RECORDATORIOS_EMAIL/);
  assert.ok(!JSON.stringify(estado).includes('amzn1.ask.skill.suya'), 'el Skill ID no sale');
});

test('Echo configurada en servidor no es probada en el Echo', () => {
  const estado = alexaCustomEstado({ skillIds: ['amzn1.ask.skill.suya'], channels: true, address: 'https://helen.example' });
  assert.equal(estado.estado, 'configurada_en_servidor');
  assert.match(estado.probada_en_echo, /no consta/);
  assert.match(estado.paso_exacto, /Alexa, abre asistente helen/);
});

test('Contras sin conectar: paso exacto, sin código ni clave', () => {
  const conexion = vaultConnection(fakeDocs(), NOW);
  assert.equal(conexion.estado, 'sin_conectar');
  assert.match(conexion.paso_exacto, /Ajustes → Gestor de contraseñas → Conectar/);
  assert.match(conexion.paso_exacto, /Ajustes → Conectar con Helen/);
});

test('Contras con código esperando y caducado se distinguen', () => {
  const esperando = vaultConnection(fakeDocs({ vault: { packets: [], offer: { print: 'huella', until: '2026-12-29T22:10:00.000Z' } } }), NOW);
  assert.equal(esperando.estado, 'codigo_esperando');
  assert.equal(esperando.codigo_hasta, '2026-12-29T22:10:00.000Z');
  assert.ok(!JSON.stringify(esperando).includes('huella'));
  const caducado = vaultConnection(fakeDocs({ vault: { packets: [], offer: { print: 'huella', until: '2026-12-29T21:00:00.000Z' } } }), NOW);
  assert.equal(caducado.estado, 'codigo_caducado');
  assert.match(caducado.paso_exacto, /caducó/);
});

test('Contras conectado de verdad: desde cuándo y qué espera', async () => {
  const docs = fakeDocs();
  const code = await offer({ docs, now: NOW } as never);
  assert.equal(vaultConnection(docs, NOW).estado, 'codigo_esperando');
  const key = { kty: 'RSA', n: 'n'.repeat(342), e: 'AQAB' } as never;
  assert.equal(await pair({ docs, now: NOW } as never, code, key), 'ok');
  const conexion = vaultConnection(docs, NOW);
  assert.equal(conexion.estado, 'conectado');
  assert.equal(conexion.desde, NOW.toISOString());
  assert.equal(conexion.paquetes_esperando, 0);
  assert.ok(!JSON.stringify(conexion).includes(code), 'el código no sale');
});

test('cuenta_verificada estado lleva la conexión con su paso', () => {
  const estado = verifiedState(fakeDocs(), NOW);
  assert.equal(estado.gestor_conectado, false);
  assert.equal(estado.conexion_contras.estado, 'sin_conectar');
  assert.match(estado.conexion_contras.paso_exacto, /Conectar con Helen/);
});
