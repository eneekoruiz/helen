import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatEvent, ChatRequest } from '../src/lib/contract.ts';
import { talk, yesOrNo } from '../src/server/chat.ts';
import { docId } from '../src/server/docs.ts';
import { MODELS } from '../src/server/gemini.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { claimsDone, oneThing } from '../src/server/think.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

async function turn(request: Partial<ChatRequest>, options: { now?: Date; channel?: 'web' | 'alexa'; signal?: AbortSignal } = {}) {
  const store = new RemoteStore(token());
  await store.load();
  const events = await all<ChatEvent>(talk({ request, store, channel: options.channel ?? 'web', timeZone: 'Europe/Madrid', now: options.now ?? NOW, signal: options.signal }));
  return read(events);
}
/** What the model got back from its tools. */
const results = (world: World, step = 1) => world.asked[step]!.body.contents.at(-1).parts.map((part: any) => part.functionResponse);

test('does several things from one messy sentence', async () => {
  const world = new World();
  world.list('compras', 'Compras');
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Llamar al dentista', cuando: 'el jueves' }] }), call('compra', { poner: ['leche'] })], say('Hecho: el jueves llamas al dentista, y la leche está en la compra.')];
  const { text, of, types } = await turn({ text: 'apúntame que tengo que llamar al dentista mañana bueno no mejor el jueves y leche' });
  assert.equal(text, 'Apuntado: Llamar al dentista, pasado mañana. En la compra: Leche.\n', 'he hears it as soon as it is done, once');
  assert.equal(types.at(-1), 'done');
  assert.equal(world.titled('Llamar al dentista')!.dueDate, '2026-12-23T23:00:00.000Z');
  assert.equal(world.titled('Leche')!.categoryId, 'compras');
  assert.deepEqual(of('card').map(({ card }: any) => `${card.kind} ${card.action}`), ['tasks created', 'tasks created']);

  const [first, second] = world.asked;
  assert.equal(first!.model, 'gemini-3.5-flash-lite');
  assert.equal(first!.body.generationConfig.thinkingConfig.thinkingLevel, 'minimal');
  assert.match(first!.body.contents.at(-1).parts[0].text, /<situacion>\nAhora: martes 22 de diciembre de 2026, 14:20/);
  const [asked, answered] = second!.body.contents.slice(-2);
  assert.match(asked.parts[0].thoughtSignature, /^firma-/, 'the parts of the model go back as they came');
  assert.deepEqual(answered.parts.map((part: any) => part.functionResponse.id), asked.parts.map((part: any) => part.functionCall.id));
  assert.equal(answered.parts[0].functionResponse.response.apuntado[0].cuando, 'pasado mañana');

  const doc = world.doc('chat');
  assert.deepEqual(doc.turns.map((item: any) => item.role), ['user', 'helen']);
  assert.equal(doc.turns[1].cards.length, 2);
  assert.equal(doc.usage.tokens, (2 * (1000 + 20 * 5)) / 4);
});

test('a correction in the next message changes what was made, and knows what is on screen', async () => {
  const world = new World();
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Llamar al dentista', cuando: 'el jueves a las 9' }] })], say('El jueves a las nueve.')];
  await turn({ text: 'recuérdame llamar al dentista el jueves a las 9' });
  world.replies = [[call('cambiar_tareas', { cuales: ['Llamar al dentista'], cuando: 'mejor el viernes' })], say('Vale, el viernes a las nueve.')];
  const { text } = await turn({ text: 'no mejor el viernes' });
  assert.equal(text, 'Cambiado: Llamar al dentista, el viernes a las 9:00.\n');
  assert.equal(world.tasks.size, 1);
  assert.equal(world.titled('Llamar al dentista')!.dueDate, '2026-12-25T08:00:00.000Z', 'the hour he did not mention stays');
  assert.equal(world.asked.length, 2, 'one short sentence, one call to the model');
  const { contents } = world.asked[1]!.body;
  assert.deepEqual(contents.map(({ role }: any) => role), ['user', 'model', 'user']);
  assert.match(contents.at(-1).parts[0].text, /En pantalla, por orden: Llamar al dentista/);
});

test('it is known when he has only asked for one thing', () => {
  for (const said of ['apunta leche', 'Recuérdame llamar al dentista el jueves a las 9.', 'le he vendido a Ane una de 20', 'ya he hecho la colada']) assert.ok(oneThing(said), said);
  for (const said of ['apunta leche y dime qué tengo', 'pon pan, huevos', 'apunta leche. ¿qué hora es?', 'recuérdame lo del coche pero mañana', 'una de 20 a Ane luego llama a Iker', '']) assert.ok(!oneThing(said), said);
});

test('she cannot say something is done when no tool did it', async () => {
  const world = new World();
  world.replies = [say('¡Hecho! ', 'Te lo he apuntado para mañana.'), [call('apuntar', { cosas: [{ titulo: 'Comprar sellos', cuando: 'mañana' }] })], say('Apuntado para mañana.')];
  const { text } = await turn({ text: 'mañana sellos' });
  assert.equal(text, 'Apuntado: Comprar sellos, mañana.\n', 'the false claim never reached him');
  assert.match(world.asked[1]!.body.contents.at(-1).parts[0].text, /no está hecho/);
  assert.ok(world.titled('Comprar sellos'));

  const stubborn = new World();
  stubborn.replies = [say('Apuntado.'), say('Te lo he apuntado para mañana, de verdad.')];
  assert.equal((await turn({ text: 'mañana sellos' })).text, 'Eso no lo he llegado a hacer. ¿Me lo dices de otra manera?');

  for (const claim of ['Hecho.', 'Vale, te lo apunto para mañana.', 'Te aviso a las cinco.', 'He borrado las dos.', 'Listo, queda guardado.', 'Apuntada la leche.']) assert.ok(claimsDone(claim), claim);
  for (const fine of ['Hoy tienes tres cosas.', 'No lo he apuntado porque falta el día.', '¿Te lo apunto para mañana?', 'La práctica se entrega a las doce.', 'Eso ya estaba apuntado.']) assert.ok(!claimsDone(fine), fine);
});

test('what is left after telling what she did is done and told too', async () => {
  const world = new World();
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan' }] })], [call('ver_tareas', { cuando: 'mañana' })], say('Mañana no tienes nada.')];
  const { text, of } = await turn({ text: 'apunta pan y qué tengo mañana' });
  assert.equal(text, 'Apuntado: Pan.\nMañana no tienes nada.');
  assert.equal((of('done')[0]!.turn as any).text, 'Apuntado: Pan.\nMañana no tienes nada.');

  const loud = new World();
  loud.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan' }] })]];
  assert.equal((await turn({ text: 'apunta pan' }, { channel: 'alexa' })).text, 'Apuntado: Pan.\n', 'a speaker does not wait for the model again');
});

test('a tool that fails is told to the model, not to him', async () => {
  const world = new World();
  world.replies = [[call('completar_tareas', { cuales: ['taller'] })], say('No tenía nada del taller apuntado.')];
  const { text, of } = await turn({ text: 'ya he llamado al taller' });
  assert.match(results(world)[0].response.error, /No hay ninguna tarea que se parezca/);
  assert.equal(text, 'No tenía nada del taller apuntado.');
  assert.equal(of('card').length, 0);
});

test('when his data does not answer she says it, and an ended session stops everything', async () => {
  const world = new World();
  const store = new RemoteStore(token());
  await store.load();
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan' }] })], say('No he podido: tu lista no responde.')];
  world.down = true;
  const { text } = read(await all<ChatEvent>(talk({ request: { text: 'pan' }, store, channel: 'web', now: NOW })));
  assert.equal(text, 'No he podido: tu lista no responde.');
  assert.match(results(world)[0].response.error, /Recordatorios no responde/);

  const other = new World();
  const old = new RemoteStore(token());
  await old.load();
  old.token = token('otra@example.com');
  other.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan' }] })]];
  await assert.rejects(all(talk({ request: { text: 'pan' }, store: old, channel: 'web', now: NOW })), /sesión ha caducado/);
});

test('when a model is full or gone the next one answers and he never knows', async () => {
  const world = new World();
  world.replies = [{ status: 429 }, [call('ver_tareas', { cuando: 'hoy' })], { status: 404 }, { status: 503 }, say('Hoy no tienes nada.')];
  // Step one: the first is full, the second calls a tool. Step two: the second is gone, the third is full, the fourth answers.
  const { text, types } = await turn({ text: 'qué tengo hoy de la uni' });
  assert.equal(text, 'Hoy no tienes nada.');
  assert.ok(!types.includes('error'));
  assert.deepEqual(world.asked.map(({ model }) => model), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview', 'gemini-3.8-flash']);
  const last = world.asked.at(-1)!;
  const signature = last.body.contents.at(-2).parts[0].thoughtSignature;
  assert.equal(signature, 'skip_thought_signature_validator', 'another model signed that call');
});

test('without any model: an error in Spanish, or what was done if something was', async () => {
  const world = new World();
  world.replies = MODELS.map(() => ({ status: 429 }));
  await assert.rejects(turn({ text: 'hola' }), /límite de Google/);
  assert.equal(world.doc('chat'), undefined);

  const other = new World();
  other.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan', cuando: 'mañana a las 9' }] })], ...MODELS.map(() => ({ status: 503 }))];
  assert.equal((await turn({ text: 'mañana a las 9 pan' })).text, 'Apuntado: Pan, mañana a las 9:00.\n');

  const keyless = new World();
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(turn({ text: 'hola' }), /Me falta la clave de Gemini/);
  void keyless;
});

test('deleting several waits for his yes, given by voice, and only once', async () => {
  const world = new World();
  world.add('Uno');
  world.add('Dos');
  world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  const first = await turn({ text: 'borra uno y dos' });
  assert.equal(first.text, '¿Borro las dos?');
  const [{ ask }] = first.of('ask') as any;
  assert.deepEqual([ask.confirm, ask.detail], ['Sí, bórralas', 'Uno, Dos']);
  assert.ok(!('run' in ask) && !('sign' in ask), 'the browser only gets the words');
  assert.ok([...world.tasks.values()].every((task) => !task.deleted_at));

  const second = await turn({ text: 'Sí, bórralas' });
  assert.equal(second.text, 'Borrado: Uno y Dos.');
  assert.ok([...world.tasks.values()].every((task) => task.deleted_at));
  assert.equal(world.asked.at(-1)!.model, 'gemini-3.5-flash-lite');

  world.replies = [say('¿A qué te refieres?')];
  assert.equal((await turn({ text: 'sí' })).text, '¿A qué te refieres?', 'a second yes has nothing to approve');
});

test('only a clear yes to what was just asked counts', async () => {
  const world = new World();
  world.add('Uno');
  world.add('Dos');
  const ask = async () => {
    world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
    return (await turn({ text: 'borra uno y dos' })).of('ask')[0]!.ask;
  };
  const alive = () => [...world.tasks.values()].filter((task) => !task.deleted_at).length;

  await ask();
  world.replies = [say('Entonces solo la primera, ¿no?')];
  await turn({ text: 'sí pero solo la primera' });
  assert.match(world.asked.at(-1)!.body.contents.at(-1).parts[0].text, /no ha dicho ni que sí ni que no/);
  world.replies = [say('¿El qué?')];
  await turn({ text: 'sí' });
  assert.equal(alive(), 2, 'something else was said in between');

  await ask();
  assert.equal((await turn({ text: 'no, déjalo' })).text, 'Vale, lo dejo.');
  const old = await ask();
  assert.match((await turn({ text: 'Sí', confirm: { id: old.id, ok: true } }, { now: new Date(NOW.getTime() + 13 * 3_600_000) })).text, /ya no estaba pendiente/);
  const changed = await ask();
  world.doc('chat').pending.at(-1).run.args.ids = ['t1'];
  assert.match((await turn({ text: 'Sí', confirm: { id: changed.id, ok: true } })).text, /ya no estaba pendiente/, 'someone touched what was going to run');
  assert.equal(alive(), 2);

  const good = await ask();
  await turn({ text: 'Sí, bórralas', confirm: { id: good.id, ok: true } });
  assert.equal(alive(), 0);
  assert.match((await turn({ text: 'Sí, bórralas', confirm: { id: good.id, ok: true } })).text, /ya no estaba pendiente/);
});

test('yes and no', () => {
  for (const yes of ['sí', 'Si.', 'vale', 'Sí, hazlo', 'venga dale', 'claro que sí', 'ok perfecto', 'sí por favor', 'Sí, encárgalo', 'adelante Helen', 'mándaselo']) assert.equal(yesOrNo(yes), true, yes);
  for (const no of ['no', 'No, déjalo', 'mejor no', 'ahora no', 'cancela', 'no gracias', 'No, déjalas']) assert.equal(yesOrNo(no), false, no);
  for (const other of ['sí pero mañana', 'no sé', 'si llueve cancela', 'vale y apunta leche', 'silencio', 'nota', 'no, mejor el jueves', '']) assert.equal(yesOrNo(other), null, other);
});

test('takes back the last thing she did', async () => {
  const world = new World();
  const id = world.add('Reunión', { dueDate: '2026-12-23T09:00:00.000Z' });
  world.replies = [[call('cambiar_tareas', { cuales: ['reunión'], cuando: 'el viernes' })], say('Al viernes.')];
  await turn({ text: 'pasa la reunión al viernes' });
  world.replies = [say('Sin más.')];
  await turn({ text: 'gracias' });
  world.replies = [[call('deshacer')], say('Como estaba, mañana a las diez.')];
  await turn({ text: 'no, déjala como estaba' });
  assert.equal(world.tasks.get(id)!.dueDate, '2026-12-23T09:00:00.000Z');
});

test('takes back everything of the last turn, what is not a task too, and nothing older', async () => {
  const world = new World();
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Renovar el DNI' }] })], say('Apuntado.')];
  await turn({ text: 'apunta renovar el dni' });
  world.replies = [[call('comidas', { apuntar: [{ que: 'lentejas', kcal: 450, proteina_g: 25 }] })], say('Apuntadas.')];
  await turn({ text: 'he comido lentejas' });
  world.replies = [[call('deshacer')], say('Quitadas.')];
  await turn({ text: 'deshaz eso' });
  assert.deepEqual(world.doc('meals').meals, []);
  assert.ok(!world.titled('Renovar el DNI')!.deleted_at, 'that was before');
  assert.match(JSON.stringify(world.asked.at(-1)!.body.contents.at(-1)), /lentejas/i, 'she knows what she has taken away');

  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan' }] }), call('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: 12, concepto: 'cena' }] })], say('Hecho.')];
  await turn({ text: 'apunta pan y que he gastado 12 en la cena' });
  assert.equal(world.doc('money').movements.length, 1);
  world.replies = [[call('deshacer')], say('Quitado.')];
  await turn({ text: 'deshaz' });
  assert.ok(world.titled('Pan')!.deleted_at);
  assert.deepEqual(world.doc('money').movements, []);
  assert.match(JSON.stringify(world.asked.at(-1)!.body.contents.at(-1)), /"cena, 12/, 'and she can say which line of his accounts it was');
});

test('the same sale sent twice because the connection dropped is noted once', async () => {
  const world = new World();
  const sale = () => [[call('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'venta', quien: 'Ane', tarjetas: [{ valor: 20 }] }] })], say('.')];
  world.replies = sale();
  await turn({ text: 'una de 20 euros a ane' });
  world.replies = sale();
  assert.match((await turn({ text: 'una de 20 euros a ane' })).text, /ya está apuntado/);
  assert.equal(world.doc('money').movements.length, 1);
  world.replies = sale();
  await turn({ text: 'otra más de 20 euros a ane' });
  assert.equal(world.doc('money').movements.length, 2);
});

test('a shopping list of years is not bought in one go, and the newest goes first', async () => {
  const world = new World();
  world.list('compra', 'Compra');
  for (let i = 0; i < 20; i += 1) world.add(`Cosa ${i}`, { categoryId: 'compra', created_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() });
  world.replies = [[call('compra', { comprado: ['todo'] })], say('¿Cuáles has comprado?')];
  await turn({ text: 'ya he hecho la compra' });
  assert.ok([...world.tasks.values()].every(({ status }) => status === 'pending'));
  world.replies = [[call('compra', {})], say('Veinte cosas.')];
  const { of } = await turn({ text: 'qué me falta por comprar' });
  assert.equal((of('card')[0]!.card as any).items[0].title, 'Cosa 19');
});

test('listens to a recording, and asks again when there is nothing in it', async () => {
  const world = new World();
  world.list('uni', 'Universidad');
  world.replies = [say('¿Qué tengo hoy de la uni?'), [call('ver_tareas', { cuando: 'hoy' })], say('Nada para hoy.')];
  const { of, text } = await turn({ audio: { data: 'AAAA', mime: 'audio/mp4;codecs=mp4a' } });
  assert.equal(of('heard')[0]!.text, '¿Qué tengo hoy de la uni?');
  assert.equal(text, 'Nada para hoy.');
  const [heard] = world.asked;
  assert.equal(heard!.model, 'gemini-3.5-flash-lite');
  assert.equal(heard!.body.contents[0].parts[0].inlineData.mimeType, 'audio/m4a');
  assert.match(heard!.body.systemInstruction.parts[0].text, /Universidad/);
  assert.equal(world.doc('chat').turns[0].text, '¿Qué tengo hoy de la uni?');

  world.replies = [say('<nada>')];
  assert.match((await turn({ audio: { data: 'AAAA', mime: 'audio/webm' } })).text, /No te he oído bien/);
  assert.equal(world.doc('chat').turns.length, 2, 'silence is not part of the conversation');
});

test('photos and PDF go to the model and only their names stay', async () => {
  const world = new World();
  world.replies = [say('Es un ticket del súper.')];
  await turn({ text: 'qué es esto', files: [{ name: 'ticket.jpg', mime: 'image/jpeg', data: 'QUJD' }] });
  assert.deepEqual(world.asked[0]!.body.contents.at(-1).parts[1], { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
  assert.deepEqual(world.doc('chat').turns[0].files, ['ticket.jpg']);
  assert.match(JSON.stringify(world.asked[0]!.body.tools), /"finanzas"/, 'a photo may be a receipt');
  assert.ok(!JSON.stringify(world.doc('chat')).includes('QUJD'));
});

test('past the daily budget she gets cheaper, and far past it she stops', async () => {
  const world = new World();
  process.env.HELEN_DAILY_TOKENS = '1000';
  const one = say('{"cosas":["una cosa larga de contar"]}');
  world.replies = [one, say('Uno.'), one, say('Dos.')];
  const long = 'una cosa larga de contar '.repeat(20);
  await turn({ text: long });
  await turn({ text: long });
  assert.deepEqual(world.asked.map(({ model }) => model), ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  world.doc('chat').usage.tokens = 3001;
  await assert.rejects(turn({ text: 'tres' }), /mi tope de gasto/);
  world.replies = [say('Otro día.')];
  assert.equal((await turn({ text: 'cuatro' }, { now: new Date('2026-12-23T08:00:00Z') })).text, 'Otro día.');
});

test('a loudspeaker hears the whole question', async () => {
  const world = new World();
  world.add('Uno');
  world.add('Dos');
  world.replies = [[call('borrar_tareas', { cuales: ['uno', 'dos'] })]];
  assert.equal((await turn({ text: 'borra uno y dos' }, { channel: 'alexa' })).text, 'Uno, Dos. ¿Borro las dos?');
  assert.match(world.asked[0]!.body.systemInstruction.parts[0].text, /altavoz/);
});

test('when he leaves half way, what was done is kept', async () => {
  const world = new World();
  const gone = new AbortController();
  const store = new RemoteStore(token());
  await store.load();
  world.replies = [[call('apuntar', { cosas: [{ titulo: 'Pan' }] })]];
  for await (const event of talk({ request: { text: 'pan' }, store, channel: 'web', timeZone: 'Europe/Madrid', now: NOW, signal: gone.signal })) if (event.type === 'card') gone.abort();
  assert.ok(world.titled('Pan'));
  assert.equal(world.doc('chat').turns.at(-1).cards[0].items[0].title, 'Pan');
});

test('arriving somewhere needs no model, and what he wanted to hear about comes first', async () => {
  const world = new World();
  world.list(docId('places'), '', { helen: { items: [{ id: 'p', place: 'casa', what: 'poner la lavadora' }] } });
  assert.equal((await turn({ text: 'He llegado a casa' })).text, 'Has llegado a casa. Recuerda: poner la lavadora.');
  assert.equal(world.asked.length, 0);

  const remind = (id: string) => ({ id, on: 'tema', about: 'TFG', remind: 'mandar el índice a la tutora.', createdAt: NOW.toISOString(), times: 1, fired: 0 });
  world.list(docId('intents'), '', { helen: { intents: [remind('a')], told: [] } });
  world.replies = [say('Vamos a ello.')];
  assert.equal((await turn({ text: 'hablemos del TFG' })).text, 'Antes de que se me pase, me pediste que te recordara esto: mandar el índice a la tutora. Vamos a ello.');

  world.list(docId('intents'), '', { version: 99, helen: { intents: [remind('b')], told: [] } });
  world.replies = Array.from({ length: 9 }, () => ({ status: 503 }));
  const { text } = await turn({ text: 'el TFG otra vez' });
  assert.match(text, /mandar el índice a la tutora\. Ahora mismo no consigo pensar/, 'even when the model is down');
  assert.equal(world.doc('chat').turns.at(-1).text, text);
});
