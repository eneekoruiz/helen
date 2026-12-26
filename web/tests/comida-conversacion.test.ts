import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Attachment } from '../src/lib/contract.ts';
import { chipLabel, foodChips } from '../src/lib/comidaChat.ts';
import { lines } from '../src/lib/control.ts';
import type { HelenState } from '../src/lib/contract.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
async function open(said = '', files?: Attachment[]): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: MADRID, said, files });
}
const photo: Attachment = { name: 'dieta.jpg', mime: 'image/jpeg', data: Buffer.from('foto').toString('base64') };

test('a photo attached in the normal chat offers food routes, plate and diet first', () => {
  const chips = foodChips([{ name: 'plato.jpg', mime: 'image/jpeg' }]);
  assert.match(chips[0]!, /Esto me lo he comido/);
  assert.ok(chips.some((chip) => chip.startsWith('Esta es mi dieta')));
  assert.deepEqual(chips.map(chipLabel), ['Me lo he comido', 'Es mi dieta', 'Es una etiqueta', 'Es la carta']);
  assert.deepEqual(foodChips([{ name: 'dieta.pdf', mime: 'application/pdf' }]).map(chipLabel), ['Es mi dieta', 'Me lo he comido']);
  assert.deepEqual(foodChips([]), []);
});

test('food tools are offered for a bare photo in chat, no section needed', async () => {
  new World();
  const names = toolDeclarations(await open('', [photo])).map(({ name }) => name);
  for (const tool of ['plato', 'dieta', 'comidas']) assert.ok(names.includes(tool), tool);
});

test('a diet sent by photo in chat is learned only with his yes, author and date kept', async () => {
  const world = new World();
  const proposed = await runTool(
    'dieta',
    {
      hacer: 'guardar',
      nombre: 'Definición',
      autor: 'la nutricionista',
      quien: 'nutricionista',
      kcal_dia: 2200,
      no_se_lee: ['la cantidad de arroz'],
      comidas: [{ dias: [], momento: 'comida', que: 'Pollo con arroz', kcal: 700, proteina_g: 50 }],
    },
    await open('esta es mi dieta, guárdala', [photo]),
  );
  assert.match(proposed.done!, /¿Me la aprendo así\?/);
  assert.match(proposed.done!, /la de la nutricionista/);
  assert.equal(world.doc('diet')?.diets.length ?? 0, 0, 'nothing learned before his yes');

  const done = await runApproved(proposed.ask!.run, await open('sí, guárdala'));
  assert.match(done.done!, /Guardada tu dieta/);
  const [diet] = world.doc('diet').diets;
  assert.deepEqual([diet.author, diet.authorKind, diet.active, diet.source], ['la nutricionista', 'nutricionista', true, 'foto']);
  assert.ok(diet.savedAt, 'with the date it was learned');
});

test('without a diet she asks for it in conversation when food comes up, and only then', async () => {
  new World();
  assert.match(situation(await open('qué ceno hoy')), /No tiene ninguna dieta guardada.*en la conversación/);
  assert.ok(!situation(await open('qué tengo hoy')).includes('ninguna dieta'));
});

test('food is out of the bottom menu and lives as secondary management in Control', () => {
  const nav = readFileSync(new URL('../src/components/Nav.tsx', import.meta.url), 'utf8');
  assert.ok(!nav.includes("'/recipes'"), 'no Comida in the bottom nav');
  const empty = { errands: [], watches: [], automations: [], history: [], devices: [], logs: [], diets: [] } as unknown as HelenState;
  assert.match(lines(empty, NOW).comida.text, /mándasela a Helen en la conversación/);
});
