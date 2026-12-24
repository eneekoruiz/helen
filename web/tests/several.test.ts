import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatEvent, ChatRequest } from '../src/lib/contract.ts';
import { talk } from '../src/server/chat.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { manyThings } from '../src/server/split.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

async function turn(request: Partial<ChatRequest>, now = NOW) {
  const store = new RemoteStore(token());
  await store.load();
  const { text, ...rest } = read(await all<ChatEvent>(talk({ request, store, channel: 'web', timeZone: 'Europe/Madrid', now })));
  return { ...rest, text: text.replaceAll('\u00a0', ' ') };
}
const things = (...cosas: string[]) => say(JSON.stringify({ cosas }));
const pushes = (world: World) => world.calls.filter((path) => path === 'POST /api/sync/push').length;
const sale = call('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'venta', quien: 'Javi', tarjetas: [{ valor: 20, cuantas: 2 }], pagado: 30 }] });
const MESSY = 'a ver ellen que hoy ha sido un lío he vendido dos de 20 a javi me ha dado 30 y eso y recuérdamelo el viernes ah y apunta leche y qué más sí la cena con jon que no sé qué día era y cuánto me debe javi en total';

test('it is known when a message may have many things in it', () => {
  assert.ok(manyThings(MESSY));
  assert.ok(manyThings('mañana dentista a las 10 y luego comprar pan y leche, ah y dile a Iker que no voy a poder ir a lo del jueves'));
  assert.ok(!manyThings('mira es que llevo todo el día fatal y mañana tengo el examen y encima he discutido con mi madre y la verdad es que no quiero vivir así y no sé qué hacer'), 'then nothing else matters');
  for (const said of ['apunta leche', 'recuérdame el jueves a las 9 llamar al dentista para cambiar la cita', 'qué tengo mañana y pasado']) assert.ok(!manyThings(said), said);
});

test('each thing goes on its own, in his order, saved in one trip, and what she needs to know comes last', async () => {
  const world = new World();
  world.list('compras', 'Compras');
  const debt = 'Recuérdame el viernes cobrarle a Javi los 10 que me debe';
  world.replies = [
    things('He vendido dos tarjetas de 20 a Javi y me ha dado 30', debt, 'Apunta leche en la compra', 'Apunta la cena con Jon', '¿Cuánto me debe Javi en total?'),
    [sale],
    [call('apuntar', { cosas: [{ titulo: 'Cobrar a Javi', cuando: 'el viernes' }] })],
    [call('compra', { poner: ['leche'] })],
    say('¿Qué día es la cena con Jon?'),
    [call('finanzas', { hacer: 'ver', que: 'deudas', quien: 'Javi' })],
  ];
  const { text, of } = await turn({ text: MESSY });
  assert.equal(
    text,
    [
      '- Apuntado: dos de 20 € a Javi. Te ha dado 30 € y te debe 10 €.',
      '- Apuntado: Cobrar a Javi, el viernes.',
      '- En la compra: Leche.',
      '- Javi te debe 10 €, desde hoy.',
      '',
      '¿Qué día es la cena con Jon?',
    ].join('\n'),
  );
  assert.equal(pushes(world), 2, 'what was done, and the conversation');
  assert.deepEqual(of('card').map(({ card }: any) => `${card.kind} ${card.action ?? card.title}`), ['money Apuntado', 'tasks created', 'money Cuentas con Javi'], 'one card for all that was noted');
  assert.equal((of('status') as any[]).at(-1).label, 'Son 5 cosas: van Cuerpo y Dinero');

  // Each one reached the model alone, with the tools it may need.
  const [splitter, ...parts] = world.asked;
  assert.equal(splitter!.body.generationConfig.responseMimeType, 'application/json');
  assert.equal(parts.length, 5);
  assert.equal(parts[1]!.body.contents.length, 1);
  assert.equal(parts[1]!.body.contents[0].parts.at(-1).text, debt);

  // A few words are enough to answer her question.
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Cenar con Jon', cuando: 'el sábado' }] })]];
  assert.equal((await turn({ text: 'el sábado' })).text, 'Apuntado: Cenar con Jon, el sábado.\n');
  assert.match(world.asked.at(-1)!.body.contents.at(-1).parts[0].text, /está sin hacer; si te contesta, hazlo: «Apunta la cena con Jon»: ¿Qué día es la cena con Jon\?/);
});

test('one that cannot be done does not take the others with it', async () => {
  const world = new World();
  world.replies = [things('Apunta pan', 'Llama a mi madre', 'Apunta sal'), [call('compra', { poner: ['pan'] })], [call('no_existe', {})], [call('compra', { poner: ['sal'] })], { status: 400, message: 'raro' }];
  const { text } = await turn({ text: MESSY });
  assert.match(text, /^- En la compra: Pan\.\n- En la compra: Sal\.\n\nCon esto no he podido: «Llama a mi madre»\./);
  assert.ok(world.titled('Pan') && world.titled('Sal'));
});

test('when it cannot be saved nobody says it is done', async () => {
  const world = new World();
  const store = new RemoteStore(token());
  await store.load();
  world.replies = [things('Apunta pan', 'Apunta sal'), [call('compra', { poner: ['pan'] })], [call('compra', { poner: ['sal'] })]];
  world.down = true;
  const said: string[] = [];
  await assert.rejects(async () => {
    for await (const event of talk({ request: { text: MESSY }, store, channel: 'web', now: NOW })) if (event.type === 'text') said.push(event.delta);
  }, /Recordatorios no responde/);
  assert.deepEqual(said, []);

  // And the next message does not find there what was never saved.
  world.down = false;
  world.replies = [[call('compra', { quitar: ['pan'] })], say('No estaba.')];
  assert.equal((await turn({ text: 'quita el pan' })).text, 'No estaba.');
});

test('someone else writes at the same time: nothing is lost on either side', async () => {
  const world = new World();
  world.replies = [things('Javi me debe 5', 'Ane me debe 7'), ...['Javi', 'Ane'].map((quien, i) => [call('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'me_deben', quien, importe: 5 + 2 * i }] })])];
  let first = true;
  world.meanwhile = () => {
    if (!first) return;
    first = false;
    const money = { movements: [{ id: 'otro', at: NOW.toISOString(), kind: 'me_deben', total: 900, who: 'Unai' }] };
    world.lists.set('user_preferences_helen_money', { ...world.lists.get('user_preferences_helen_money'), id: 'user_preferences_helen_money', name: 'Helen', version: 5, helen: money, deleted_at: null } as any);
  };
  await turn({ text: MESSY });
  assert.deepEqual(world.doc('money').movements.map(({ who, total }: any) => `${who} ${total}`), ['Unai 900', 'Javi 500', 'Ane 700']);
});

test('several questions that need his yes are asked one at a time', async () => {
  const world = new World();
  for (const title of ['Gimnasio lunes', 'Gimnasio jueves', 'Piso uno', 'Piso dos']) world.add(title);
  world.replies = [things('Borra las del gimnasio', 'Borra las del piso'), [call('borrar_tareas', { cuales: ['gimnasio lunes', 'gimnasio jueves'] })], [call('borrar_tareas', { cuales: ['piso uno', 'piso dos'] })]];
  const first = await turn({ text: MESSY });
  assert.equal(first.of('ask').length, 1);
  assert.match((first.of('ask')[0] as any).ask.detail, /Gimnasio/i);
  const second = await turn({ text: 'sí' });
  assert.equal(world.titled('Gimnasio lunes')!.deleted_at !== undefined && world.titled('Gimnasio lunes')!.deleted_at !== null, true);
  assert.match((second.of('ask')[0] as any).ask.detail, /Piso/i, 'and now the other');
  const third = await turn({ text: 'no' });
  assert.equal(third.of('ask').length, 0);
  assert.ok(!world.titled('Piso uno')!.deleted_at);
});

test('a message that cannot be taken apart is done as it came, and the same one sent twice only once', async () => {
  const world = new World();
  world.replies = [say('no sé'), [call('apuntar', { cosas: [{ titulo: 'Una' }, { titulo: 'Otra' }] })], say('Eso es todo.')];
  assert.match((await turn({ text: MESSY })).text, /Apuntado: Una y Otra\./);
  const again = await turn({ text: MESSY }, new Date(NOW.getTime() + 60_000));
  assert.match(again.text, /^Eso me lo acabas de mandar y ya está hecho/);
  assert.equal(world.asked.length, 3);
});
