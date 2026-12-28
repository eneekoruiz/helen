import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Card } from '../src/lib/contract.ts';
import { createContext } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const open = async (said: string, channel: 'web' | 'telegram' = 'web', more: object = {}) => {
  resetCopies();
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said, channel, ...more });
};
const does = async (args: object, said = 'cambia tus ajustes', channel?: 'telegram') => runTool('ajustes', args, await open(said, channel));
let w: World;
beforeEach(() => {
  w = new World();
});

test('she changes her own settings when he says so', async () => {
  assert.equal((await does({ hacer: 'horas_tranquilas', desde: 'las 11 y media de la noche', hasta: 'las 9 de la mañana' })).done, 'Hecho: de 23:30 a 09:00 no te aviso, salvo lo que tenga hora.');
  assert.equal((await does({ hacer: 'maximo_avisos', numero: 4 })).done, 'Hecho: como mucho 4 avisos al día. Lo que tiene hora suena igual.');
  assert.deepEqual(w.doc('settings').quiet, { from: '23:30', to: '09:00', max: 4 });
  assert.equal((await does({ hacer: 'cara', cara: 'buho' })).done, 'Hecho: ahora soy búho.');
  assert.equal(w.doc('settings').look.who, 'buho');

  assert.equal((await does({ hacer: 'apagar', que: 'las sugerencias' })).done, 'Hecho: «Sugerencias» apagado.');
  assert.equal((await does({ hacer: 'apagar', que: 'paraguas' })).done, 'Hecho: «Paraguas si llueve a la vuelta» apagado.');
  assert.equal((await does({ hacer: 'apagar', que: 'paraguas' })).done, '«Paraguas si llueve a la vuelta» ya estaba apagado.');
  const { result } = await does({ hacer: 'ver' });
  const seen = result as { horas_tranquilas: string; apagado: string[]; conexiones: Record<string, string> };
  assert.equal(seen.horas_tranquilas, 'de 23:30 a 09:00');
  assert.ok(['Sugerencias', 'Paraguas si llueve a la vuelta'].every((name) => seen.apagado.includes(name)));
  assert.equal(seen.conexiones.Google, 'sin preparar en el servidor');
  assert.match(((await does({ hacer: 'apagar', que: 'la luna' })).result as any).error, /^¿Qué exactamente\?/);
});

test('what looks after him, and taking something away, wait for his tap', async () => {
  const guard = await does({ hacer: 'apagar', que: 'copias de seguridad' });
  assert.equal(guard.ask?.question, '¿Apago «Copias de seguridad»?');
  assert.equal(w.doc('switches'), undefined, 'nothing has happened yet');
  assert.equal((await runApproved(guard.ask!.run, await open('sí'))).done, '«Copias de seguridad» apagado. Para que vuelva, dime «enciende copias de seguridad».');
  assert.deepEqual(w.doc('switches').off, ['copias']);

  w.list(docId('devices'), '', { helen: { devices: [{ id: 'k'.repeat(12), name: 'Muse', kind: 'agent', createdAt: NOW.toISOString(), scopes: ['local:read'], expiresAt: '2027-03-01T00:00:00.000Z' }, { id: 's'.repeat(12), name: 'iPhone', kind: 'device', createdAt: NOW.toISOString() }] } });
  const cut = await does({ hacer: 'desconectar', conexion: 'muse' }, 'desconecta a Muse');
  assert.equal(cut.ask?.question, '¿Desconecto Muse y otras IA?');
  assert.equal((await runApproved(cut.ask!.run, await open('sí'))).done, 'Hecho: ni Muse ni otra IA pueden entrar ya.');
  const [muse, phone] = w.doc('devices').devices;
  assert.ok(muse.revokedAt && !phone.revokedAt, 'his iPhone stays');
  assert.match(((await runApproved({ tool: 'ajustes_ok', args: { hacer: 'desconectar', conexion: 'google' } }, await open('sí'))).result as any).error, /Google no está conectado/);
});

test('any connection comes with a card that makes it, and she says so when a tap is not enough yet', async () => {
  for (const conexion of ['google', 'muse', 'ordenadores', 'siri', 'telegram', 'echo', 'gestor'] as const)
    assert.deepEqual((await does({ hacer: 'conectar', conexion }, 'conéctalo')).cards, [{ kind: 'connect', what: conexion }] satisfies Card[]);
  assert.match((await does({ hacer: 'conectar', conexion: 'google' }, 'conecta google')).done!, /todavía no está preparado en el servidor/);
  Object.assign(process.env, { GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'una-clave-de-prueba' });
  for (const conexion of ['google', 'muse', 'ordenadores']) assert.equal((await does({ hacer: 'conectar', conexion }, 'conéctalo')).done, 'Aquí lo tienes, se hace con un toque.');
  assert.match((await does({ hacer: 'conectar', conexion: 'google' }, 'conecta google', 'telegram')).done!, /en la conversación de Helen/);
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
});

test('when something is missing the card comes by itself', async () => {
  const drive = await runTool('drive', { hacer: 'buscar', que: 'apuntes' }, await open('busca los apuntes en mi drive'));
  assert.deepEqual(drive.cards, [{ kind: 'connect', what: 'google' }]);
  assert.match(JSON.stringify(drive.result), /no le expliques los pasos/);
});

test('her voice is changed in the device he is talking from', async () => {
  assert.deepEqual((await does({ hacer: 'voz', voz: 'apagada' }, 'cállate, no hables en voz alta')).cards, [{ kind: 'voice', on: false }]);
  assert.match(((await does({ hacer: 'voz', voz: 'apagada' }, 'no hables', 'telegram')).result as any).error, /en cada aparato/);
});

test('a mail cannot change them, an agent does not even see them, and they only take room when he talks of them', async () => {
  const mail = await open('léeme ese correo');
  mail.others.read = true;
  // It was offered in the message before.
  const asked = await runTool('ajustes', { hacer: 'apagar', que: 'avisos' }, Object.assign(mail, { live: true }));
  assert.equal(asked.ask?.question, '¿Lo hago?');
  const names = (ctx: Awaited<ReturnType<typeof open>>) => toolDeclarations(ctx).map(({ name }) => name);
  assert.ok(names(await open('conéctame Google')).includes('ajustes'));
  assert.ok(!names(await open('qué tengo mañana')).includes('ajustes'));
  assert.ok(!names(await open('conéctame Google', 'web', { agent: { keyId: 'k', name: 'Muse', scopes: ['tools:write'] } })).includes('ajustes'));
});
