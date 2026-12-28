import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { POST as make } from '../src/app/api/devices/route.ts';
import { POST } from '../src/app/api/mcp/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { ANIMALS, faceFor, LOOK, OF_PERSONA } from '../src/lib/cara.ts';
import type { PersonaId } from '../src/lib/equipo.ts';
import { PERSONAS } from '../src/server/equipo.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';
import { ownerOf } from '../src/server/team.ts';
import { EMAIL, World } from './fakes.ts';

interface Role {
  nombre: string;
  animal: string;
  local?: PersonaId;
}
/** What Muse copies too: the only place where it is written who is who. */
const CATALOGUE = JSON.parse(readFileSync(new URL('../../docs/config-helen/roles.json', import.meta.url), 'utf8')) as { por_defecto: string; roles: Record<string, Role>; falta_dibujar_en_local: string[] };

test('the two of them have the same team, with the same names and the same faces', () => {
  const { por_defecto, roles, falta_dibujar_en_local: missing } = CATALOGUE;
  assert.equal(faceFor(LOOK, { hour: 12 }).who, roles[por_defecto]!.animal, 'the usual face');
  const mirrored = Object.values(roles).filter(({ local }) => local);
  assert.deepEqual(mirrored.map(({ local }) => local).sort(), PERSONAS.map(({ id }) => id).sort());
  assert.equal(new Set(Object.values(roles).map(({ nombre }) => nombre)).size, Object.keys(roles).length);
  for (const { nombre, animal, local } of mirrored) {
    assert.equal(PERSONAS.find(({ id }) => id === local)!.name, nombre);
    if (missing.includes(animal)) assert.ok(!ANIMALS.includes(animal as never), `${animal} is drawn already: take it out of the ones that are missing`);
    else assert.equal(OF_PERSONA[local!], animal, nombre);
  }
  for (const tool of ['especialista_compra', 'comparador', 'vigilancia_precios']) assert.equal(ownerOf(tool), 'dinero', 'buying goes with who keeps the accounts');
});

test('the face that Muse is promised gets to her', async () => {
  new World();
  resetCopies();
  resetService();
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
  const post = (path: string, body: object, headers: object = {}) => new Request(`https://helen.example${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const cookie = (await signIn(post('/api/session', { email: EMAIL, password: 'una-clave-de-prueba' }), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  const { token } = (await (await make(post('/api/devices', { name: 'Muse', agent: { scopes: ['local:read'] } }, { cookie }), undefined)).json()) as { token: string };
  const reply = await POST(post('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'avisos', arguments: { hacer: 'ver' } } }, { authorization: `Bearer ${token}` }));
  const { result } = (await reply.json()) as { result: { content: [{ text: string }] } };
  assert.ok((JSON.parse(result.content[0].text) as { face?: { who: string } }).face?.who);
});
