import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Card, Channel, ChatEvent, ChatRequest, HelenState, Turn } from '../src/lib/contract.ts';
import { DOTS } from '../src/lib/secret.ts';
import { talk } from '../src/server/chat.ts';
import { createContext } from '../src/server/context.ts';
import { liveTurns } from '../src/server/live.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { guardSecret } from '../src/server/secrets.ts';
import { stateRoute } from '../src/server/stateRoute.ts';
import { findTool, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { all, call, NOW, read, say, token, World } from './fakes.ts';

let world: World;
beforeEach(() => {
  world = new World();
  process.env.HELEN_URL = 'https://helen.example';
});
const context = async (said = '', channel: Channel = 'web', extra: object = {}) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { timeZone: 'Europe/Madrid', channel, now: NOW, said, ...extra });
};
/** What she had just answered, with her cards. */
const answered = (cards: Card[], minutes = 2): void => {
  const turns: Turn[] = [{ id: 'a', at: new Date(NOW.getTime() - minutes * 60_000).toISOString(), channel: 'web', role: 'helen', text: 'Escríbela aquí.', cards }];
  world.lists.set('user_preferences_helen_chat', { id: 'user_preferences_helen_chat', name: 'chat', version: 1, helen: { turns, usage: { day: '', tokens: 0 } } });
};
const about = (cards: Card[]) => cards.map((card) => (card.kind === 'secret' ? [card.what, card.service, card.user] : [card.kind]));

test('what he gives away goes to a card with what it is about, and nothing of it comes out of there', async () => {
  const said: Array<[string, string[], unknown[], string, string]> = [
    ['apunta que la de Netflix es perro123', ['perro123'], [['contraseña', 'Netflix', undefined]], '', 'Una contraseña de Netflix'],
    ['la contraseña de Spotify es Gato_77 con el usuario ane@example.com', ['Gato_77'], [['contraseña', 'Spotify', 'ane@example.com']], '', 'Una contraseña de Spotify'],
    ['el pin del móvil es 4821', ['4821'], [['PIN', 'Móvil', undefined]], '', 'Un PIN de Móvil'],
    ['he vendido dos de 20 a javi y apunta que la de Netflix es perro123, y leche', ['perro123'], [['contraseña', 'Netflix', undefined]], 'he vendido dos de 20 a javi, apunta leche', `he vendido dos de 20 a javi y apunta que la de Netflix es ${DOTS}, y leche`],
    ['la de netflix es perro123 y la de spotify es gato456', ['perro123', 'gato456'], [['contraseña', 'Netflix', undefined], ['contraseña', 'Spotify', undefined]], '', 'Una contraseña de Netflix y una contraseña de Spotify'],
    // The browser has covered it already.
    [`la contraseña de netflix es ${DOTS}`, ['•'], [['contraseña', 'Netflix', undefined]], '', 'Una contraseña de Netflix'],
  ];
  for (const [text, values, cards, rest, kept] of said) {
    const guarded = guardSecret(text, await context(text))!;
    assert.deepEqual([about(guarded.cards), guarded.said, guarded.kept], [cards, rest, kept], text);
    for (const value of values) assert.ok(!JSON.stringify({ ...guarded, kept: guarded.kept.replaceAll(DOTS, '') }).includes(value), text);
  }
  assert.equal(guardSecret('la de Netflix es perro123', await context())!.reply, 'Te la he puesto en la tarjeta, para que la lleves a tu gestor. Yo no me la quedo.');
  assert.equal(guardSecret('el pin del móvil es 4821', await context())!.reply, 'Te lo he puesto en la tarjeta, para que lo lleves a tu gestor. Yo no me lo quedo.');
  assert.match(guardSecret('mándale a Ane la contraseña del wifi, que es casa1234', await context())!.reply, /^Eso no lo mando yo, que tendría que leerlo\. Te la he puesto/);
  for (const nothing of ['', 'he olvidado la contraseña', 'cambia la contraseña del wifi', 'recuérdame cambiar el pin', 'apunta leche', 'perro123']) assert.equal(guardSecret(nothing, await context(nothing)), null, nothing);
});

test('with the card open, what he writes goes in that same card', async () => {
  answered([{ kind: 'secret', id: 'tarjeta', what: 'contraseña', service: 'Netflix', user: 'ane' }]);
  const guarded = guardSecret('perro123', await context())!;
  assert.deepEqual([guarded.cards, guarded.kept], [[{ kind: 'secret', id: 'tarjeta', what: 'contraseña', service: 'Netflix', user: 'ane' }], 'Una contraseña de Netflix']);
  assert.notEqual(((guardSecret('la de Spotify es gato456', await context())!.cards[0]) as { id: string }).id, 'tarjeta');
  answered([{ kind: 'secret', id: 'tarjeta', what: 'contraseña', service: 'Netflix' }], 45);
  assert.equal(guardSecret('perro123', await context()), null);
});

test('where there is no card to write in, he is sent to the web without repeating it', async () => {
  for (const channel of ['alexa', 'siri', 'telegram', 'cli'] as const) {
    const { reply, cards, kept } = guardSecret('la contraseña de Netflix es perro123', await context('', channel))!;
    assert.match(reply, /^Las contraseñas no me las (?:digas en voz alta|escribas por aquí)/);
    assert.match(reply, /en la web/);
    assert.deepEqual(cards, [{ kind: 'link', label: 'Guardarla en la web', href: 'https://helen.example/?texto=Guarda+una+contrase%C3%B1a+de+Netflix' }]);
    assert.ok(!`${reply}${kept}`.includes('perro123'));
  }
});

test('the tool only knows what it is about: there is nowhere to put the password', async () => {
  const { parameters, readOnly } = findTool('contrasena')!;
  assert.deepEqual([Object.keys((parameters as { properties: object }).properties), readOnly], [['hacer', 'que', 'servicio', 'usuario', 'url', 'comprobada_el'], true]);
  const outcome = await runTool('contrasena', { hacer: 'guardar', servicio: 'Netflix', contrasena: 'perro123' }, await context('guárdame una contraseña de netflix'));
  assert.deepEqual([about(outcome.cards!), outcome.done], [[['contraseña', 'Netflix', undefined]], 'Escríbela aquí o deja que la genere: yo no la veo.']);
  assert.ok(!JSON.stringify(outcome).includes('perro123'));
  const open = await runTool('contrasena', { hacer: 'abrir_gestor' }, await context('cuál es mi contraseña de netflix'));
  assert.deepEqual([(open.cards![0] as { href: string }).href, open.done], ['https://passwordmanager-alpha.vercel.app', 'Eso está en tu gestor de contraseñas, que solo lo abres tú: yo no puedo mirarlo.']);
  assert.match((await runTool('contrasena', { hacer: 'guardar', servicio: 'Netflix' }, await context('guarda una contraseña', 'alexa'))).done!, /^Las contraseñas no me las des por aquí/);

  const offered = async (said: string) => toolDeclarations(await context(said)).some(({ name }) => name === 'contrasena');
  assert.deepEqual([await offered('genérame una contraseña para la uni'), await offered('apunta el pin del móvil'), await offered('apunta leche')], [true, true, false]);
});

test('whatever the model tries to do with one inside, it goes nowhere', async () => {
  const words = 'La contraseña de Netflix es perro123';
  const attempts: Array<[string, object]> = [
    ['apuntar', { cosas: [{ titulo: words }] }],
    ['apuntar', { cosas: [{ titulo: 'Netflix', notas: words }] }],
    ['memoria', { guardar: ['Le gusta el té', words] }],
    ['compra', { poner: [words] }],
    ['contrasena', { hacer: 'guardar', servicio: 'Netflix perro123' }],
    ['buscar_en_internet', { que: 'netflix perro123' }],
  ];
  for (const [name, args] of attempts) {
    const outcome = await runTool(name, args, await context(words));
    assert.deepEqual([about(outcome.cards!), outcome.done], [[['contraseña', 'Netflix', undefined]], 'Escríbela aquí o deja que la genere: yo no la veo.'], name);
  }
  assert.ok(!world.calls.includes('POST /api/sync/push'));
  // A hint is not one, but it is not for the memory either.
  assert.equal((await runTool('memoria', { guardar: ['Su contraseña de Netflix es la de siempre'] }, await context())).cards![0]!.kind, 'secret');
  assert.match(JSON.stringify((await runTool('memoria', { guardar: ['Su tarjeta es 4111 1111 1111 1111'] }, await context())).result), /no se guardan aquí/);
  assert.equal(world.doc('memory'), undefined);
});

test('what was said aloud is kept without it', async () => {
  const request = new Request('https://helen.example/api/live/turns', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ timeZone: 'Europe/Madrid', turns: [{ role: 'user', text: 'la contraseña de netflix es perro123' }, { role: 'helen', text: 'Vale, la de Netflix es perro123.' }], demo: null }),
  });
  const { demo } = (await (await liveTurns(() => {})(request, undefined)).json()) as { demo: unknown };
  assert.ok(demo);
  const { turns } = (await (await stateRoute(() => {})(new Request('https://helen.example/api/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ demo }) }), undefined)).json()) as HelenState;
  assert.deepEqual(turns.slice(-2).map(({ text }) => text), [`la contraseña de netflix es ${DOTS}`, `Vale, la de Netflix es ${DOTS}.`]);
});

const turn = async (request: Partial<ChatRequest>, channel: Channel = 'web', now = NOW) => {
  const store = new RemoteStore(token());
  await store.load();
  return read(await all<ChatEvent>(talk({ request, store, channel, timeZone: 'Europe/Madrid', now })));
};
/** Everything that is stored or that the model has been given. */
const everywhere = () => JSON.stringify([world.asked, [...world.lists.values()], [...world.tasks.values()], world.pushed]);

test('from what he says to the card, without the model, and without a trace of it anywhere', async () => {
  const { text, of } = await turn({ text: 'Apúntame que la contraseña de Netflix es perro123' });
  assert.equal(text, 'Te la he puesto en la tarjeta, para que la lleves a tu gestor. Yo no me la quedo.');
  assert.deepEqual(about((of('card') as Array<{ card: Card }>).map(({ card }) => card)), [['contraseña', 'Netflix', undefined]]);
  assert.equal(world.asked.length, 0);
  const [his, hers] = world.doc('chat').turns;
  assert.deepEqual([his.text, hers.cards[0].kind], ['Una contraseña de Netflix', 'secret']);

  // Now a loose word: the card is still open.
  const again = await turn({ text: 'gato456' }, 'web', new Date(NOW.getTime() + 60_000));
  assert.equal((again.of('card') as any[])[0].card.id, hers.cards[0].id);
  assert.equal(world.doc('chat').turns.at(-2).text, 'Una contraseña de Netflix');
  assert.ok(!/perro123|gato456/.test(everywhere()));
});

test('in the middle of other things, she goes on with the rest', async () => {
  world.list('compras', 'Compras');
  world.replies = [[call('compra', { poner: ['leche'] })]];
  const { text } = await turn({ text: 'apunta que la de Netflix es perro123, y leche' });
  assert.equal(text.trim(), 'Te la he puesto en la tarjeta, para que la lleves a tu gestor. Yo no me la quedo.\nEn la compra: Leche.');
  assert.equal(world.asked[0]!.body.contents.at(-1).parts.at(-1).text, 'apunta leche');
  assert.equal(world.doc('chat').turns[0].text, `apunta que la de Netflix es ${DOTS}, y leche`);
  assert.equal(world.doc('chat').turns[1].cards.length, 2);

  // The next time she remembers what they talked about, it is not there either.
  world.replies = [say('De nada.')];
  await turn({ text: 'eres la mejor del mundo' }, 'web', new Date(NOW.getTime() + 60_000));
  assert.ok(!everywhere().includes('perro123'));
});

test('dictated, or from any other place, it is not kept either', async () => {
  world.replies = [say('la contraseña del wifi es casa1234')];
  const { of } = await turn({ audio: { mime: 'audio/webm', data: 'AAAA' } });
  // Only his browser gets it back, to put it in the card.
  assert.equal((of('heard') as any[])[0].text, 'la contraseña del wifi es casa1234');
  assert.equal(world.asked.length, 1);
  for (const channel of ['telegram', 'alexa', 'siri', 'cli'] as const) assert.match((await turn({ text: 'la contraseña del wifi es casa1234' }, channel)).text, /en la web/);
  assert.equal(world.asked.length, 1);
  assert.ok(!everywhere().includes('casa1234'));
});
