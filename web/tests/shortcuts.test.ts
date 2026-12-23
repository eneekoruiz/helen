import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Channel, ChatEvent } from '../src/lib/contract.ts';
import { talk } from '../src/server/chat.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { all, NOW, read, say, token, World } from './fakes.ts';

async function turn(text: string, channel: Channel = 'web') {
  const store = new RemoteStore(token());
  await store.load();
  return read(await all<ChatEvent>(talk({ request: { text }, store, channel, timeZone: 'Europe/Madrid', now: NOW })));
}
const plain = (text: string) => text.replaceAll('\u00a0', ' ');

test('what he asks every day is answered without the model, however he starts or ends the sentence', async () => {
  const world = new World();
  world.list('compras', 'Compras');
  world.list('citas', 'Citas', { listType: 'events' });
  world.add('Llamar al taller', { dueDate: '2026-12-22T17:00:00.000Z' });
  world.add('Sacar la basura', { dueDate: '2026-12-21T23:00:00.000Z' });
  world.add('Pagar el seguro', { dueDate: '2026-12-19T23:00:00.000Z' });
  world.add('Dentista', { dueDate: '2026-12-22T16:00:00.000Z', categoryId: 'citas' });
  world.add('Leche', { categoryId: 'compras' });
  world.add('Huevos', { categoryId: 'compras' });

  const today = await turn('A ver Elen, ¿qué tengo hoy y eso?');
  assert.equal(today.text, 'Hoy tienes Dentista a las 17:00, sacar la basura y llamar al taller a las 18:00. Se te ha pasado pagar el seguro.');
  assert.equal(today.of('card').length, 2);
  assert.equal((await turn('qué tengo mañana')).text, 'Mañana no tienes nada apuntado.');
  assert.match((await turn('¿Qué me falta por comprar?')).text, /^Te faltan (leche y huevos|huevos y leche)\.$/);
  assert.equal((await turn('quién me debe dinero')).text, 'Nadie te debe nada, y tú tampoco debes nada.');
  assert.equal(world.asked.length, 0, 'not one call to the model');
  const { turns } = world.doc('chat');
  assert.deepEqual([turns.length, turns[0].text, turns[1].cards.length], [8, 'A ver Elen, ¿qué tengo hoy y eso?', 2], 'and it is part of the conversation');
});

test('his accounts too, and a name is a name', async () => {
  const world = new World();
  world.list('user_preferences_helen_money', '', { helen: { movements: [{ id: 'a', at: '2026-12-20T11:00:00.000Z', kind: 'me_deben', total: 2000, who: 'Javi García' }] } });
  assert.equal(plain((await turn('cuánto me debe Javi')).text), 'Javi García te debe 20 €, desde el 20 de diciembre.');
  assert.equal(plain((await turn('¿Cuánto me deben?')).text), 'Javi García te debe 20 €, desde el 20 de diciembre. Tú no debes nada.');
  assert.equal((await turn('cuánto he gastado este mes')).text, 'En diciembre no has apuntado ningún gasto.');
  assert.equal(world.asked.length, 0);
});

test('anything with more to it is for the model', async () => {
  const world = new World();
  for (const text of ['qué tengo hoy que sea de la uni', 'qué tengo hoy y apúntame leche', 'quién me debe más dinero', 'cuánto me debe Javi desde noviembre', 'qué tengo esta semana']) {
    world.replies = [say('Lo miro.')];
    await turn(text);
  }
  assert.equal(world.asked.length, 5);
  world.list('compras', 'Compras');
  for (let i = 0; i < 12; i += 1) world.add(`Cosa ${i}`, { categoryId: 'compras' });
  world.replies = [say('- Cosa 1')];
  await turn('qué me falta por comprar', 'telegram');
  assert.equal(world.asked.length, 6, 'a long list, where he cannot see it, is written by the model');
  assert.match((await turn('qué me falta por comprar')).text, /^Tienes 12 cosas en la lista/);
  assert.equal(world.asked.length, 6);
});
