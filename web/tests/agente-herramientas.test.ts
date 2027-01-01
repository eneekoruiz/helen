import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOOKS, mayAsk, mayWrite, onlyLooks, WRITES } from '../src/server/agentTools.ts';
import { createContext } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { agentTools, findTool, runTool, toolNames } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MUSE = { keyId: 'clavedemuse1', name: 'Muse' };
const ctx = async (writes = false) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', channel: 'agent', agent: { ...MUSE, scopes: writes ? ['tools:read', 'tools:write'] : ['tools:read'] }, live: true });
};
const enumOf = (name: string): string[] => {
  const { properties = {} } = findTool(name)!.parameters as { properties?: Record<string, { enum?: string[] }> };
  return properties.hacer?.enum ?? Object.keys(properties);
};
const callOf = (name: string, what: string): Record<string, unknown> => ('hacer' in ((findTool(name)!.parameters as any).properties ?? {}) ? { hacer: what } : { [what]: 'hoy' });

test('the lists only name tools and options that exist, and nothing is in both', () => {
  for (const [list, table] of Object.entries({ LOOKS, WRITES }))
    for (const [name, may] of Object.entries(table)) {
      assert.ok(findTool(name), `${list}: ${name}`);
      for (const one of may) assert.ok(enumOf(name).includes(one), `${list}: ${name} ${one}`);
    }
  for (const [name, may] of Object.entries(WRITES)) for (const one of may) assert.ok(!LOOKS[name]?.includes(one), `${name} ${one}`);
  assert.ok(Object.keys(LOOKS).every((name) => !findTool(name)!.readOnly), 'the ones that only look are already in');
});

/** Her own bookkeeping does not count: who has done what, and when the panel was last put together. */
test('what is said to only look changes nothing of his', async () => {
  for (const [name, may] of Object.entries(LOOKS))
    for (const what of may) {
      const world = new World();
      const c = await ctx();
      const before = JSON.stringify([...world.lists.values(), ...world.tasks.values()]);
      await runTool(name, callOf(name, what), c);
      assert.deepEqual([c.tasks.undo().length, c.docs.undo().length], [0, 0], `${name} ${what} changes something`);
      const after = [...world.lists.values(), ...world.tasks.values()].filter(({ id }: any) => !/helen_(supervisor|team|failures|nudges)$/.test(id) && !(name === 'panel_dia' && /helen_ideas$/.test(id)));
      assert.equal(JSON.stringify(after), before, `${name} ${what} writes something`);
    }
});

test('without its permission an agent changes nothing, and with it everything runs direct (Eneko, 2027-01-01)', async () => {
  new World();
  const wants = { hacer: 'agua', agua_ml: 250 };
  const asked = await runTool('cuerpo', wants, await ctx());
  assert.deepEqual([asked.ask!.detail, asked.ask!.run.tool], ['Cuerpo. Hacer: agua; agua ml: 250', 'cuerpo']);
  const c = await ctx(true);
  const done = await runTool('cuerpo', wants, c);
  assert.equal(done.ask, undefined);
  assert.ok(c.docs.touched > 0);
  // Sending and what is not in the list are always his. Deleting his tasks is direct with write permission (Eneko, 2027-01-01): it is undoable.
  assert.equal(mayWrite(findTool('borrar_tareas')!, { cuales: ['uno'] }, { ...MUSE, scopes: ['tools:write'] }), true, 'borrar_tareas');
  // Noting is direct too, batch or one flat task (Eneko, 2027-01-01).
  assert.equal(mayWrite(findTool('apuntar')!, { cosas: [{ titulo: 'Uno' }] }, { ...MUSE, scopes: ['tools:write'] }), true, 'apuntar lote');
  assert.equal(mayWrite(findTool('apuntar')!, { titulo: 'Uno', lista: 'Personal', notas: 'x', cuando: 'cuando puedas' }, { ...MUSE, scopes: ['tools:write'] }), true, 'apuntar plana');
  assert.equal(mayWrite(findTool('apuntar')!, { titulo: 'Uno' }, { ...MUSE, scopes: [] }), false, 'apuntar sin permiso');
  // Sending, finances and Drive too: his chat confirmation is the approval, never needs_approval.
  for (const [name, args] of [ ['redactar_correo', { para: 'x', cuerpo: 'y' }], ['finanzas', { hacer: 'borrar' }], ['drive', { hacer: 'compartir' }], ['encargar_ia', { encargo: 'algo' }]] as const) {
    const tool = findTool(name)!;
    assert.equal(mayWrite(tool, args, { ...MUSE, scopes: ['tools:write', 'devices:control'] }), true, name);
    assert.equal(mayWrite(tool, args, { ...MUSE, scopes: ['tools:read'] }), false, `${name} sin permiso`);
  }
  // A list of arguments with one that is not there is not half allowed.
  assert.equal(onlyLooks(findTool('comidas')!, { ver: 'hoy', borrar: 'x' }), false);
  assert.equal(onlyLooks(findTool('el_tiempo')!, { lugar: 'Lisboa', vive_alli: true }), false);
});

test('some things are not even asked: secrets, permissions, closing and saying yes to itself', async () => {
  new World();
  for (const name of ['contrasena', 'permisos', 'por_aprobar', 'cerrar_todo', 'supervisor', 'familia']) {
    const out = await runTool(name, { hacer: 'ver' }, await ctx(true));
    assert.match(JSON.stringify(out.result), /solo Eneko/, name);
    assert.equal(out.ask, undefined);
  }
  const names = agentTools(await ctx()).map(({ name }) => name);
  assert.ok(names.includes('dieta') && names.includes('entreno') && names.includes('finanzas'));
  assert.ok(!names.some((name) => !mayAsk(findTool(name)!)));
  assert.ok(toolNames().length > names.length);
});
