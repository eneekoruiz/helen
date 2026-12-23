import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, Draft } from '../../src/lib/contract.ts';
import { act, actionSchema } from '../../src/server/actions.ts';
import { createContext, type Context } from '../../src/server/context.ts';
import { accounts, accountSaid } from '../../src/server/google/accounts.ts';
import { finishConnect, startConnect } from '../../src/server/google/auth.ts';
import { findPeople } from '../../src/server/people.ts';
import { RemoteStore } from '../../src/server/recordatorios.ts';
import { runTool } from '../../src/server/tools/index.ts';
import { NOW, token } from '../fakes.ts';
import { Google, mail } from './fake.ts';

const ORIGIN = 'https://helen.example.com';
async function context(said = ''): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said });
}
async function connect(google: Google, email: string) {
  google.account = email;
  const ctx = await context();
  const { url, cookie } = startConnect(new Request(`${ORIGIN}/api/google/connect`), ctx.store.accountId);
  await finishConnect(new Request(`${ORIGIN}/api/google/callback?${'code=abc'}&state=${new URL(url).searchParams.get('state')}`, { headers: { cookie: cookie.split(';')[0]! } }), ctx.store.accountId, ctx.docs);
}
const draftOf = (cards: Card[] | undefined): Draft => cards!.flatMap((card) => (card.kind === 'draft' ? [card.draft] : []))[0]!;
const does = async (request: unknown, said = '') => (await act(actionSchema.parse(request), await context(said)))!;
const write = async (args: object, said = '') => {
  const { cards, done, result } = await runTool('redactar_correo', { cuerpo: 'Mañana no puedo ir.', ...args }, await context(said));
  return { draft: cards ? draftOf(cards) : undefined, done, result: result as any };
};

test('several accounts, called as he calls them', async () => {
  const google = new Google();
  google.aliases['yo@example.com'] = ['tienda@example.com'];
  await connect(google, 'yo@example.com');
  await connect(google, 'yo001@ikasle.ehu.eus');
  await connect(google, 'laotra@example.com');
  const { docs } = await context();
  assert.deepEqual(accounts(docs).map(({ email, name, main }) => [email, name, main]), [['yo@example.com', 'personal', true], ['yo001@ikasle.ehu.eus', 'universidad', false], ['laotra@example.com', 'laotra', false]]);
  const which = (said: string) => accountSaid(docs, said)?.from;
  assert.deepEqual(['la cuenta de la universidad', 'uni', 'mi correo de siempre', 'la secundaria', 'desde la de tienda', 'yo001@ikasle.ehu.eus'].map(which), ['yo001@ikasle.ehu.eus', 'yo001@ikasle.ehu.eus', 'yo@example.com', 'laotra@example.com', 'tienda@example.com', 'yo001@ikasle.ehu.eus']);
  assert.equal(which('la del trabajo'), undefined);

  await does({ action: 'mailAccount', email: 'laotra@example.com', name: 'trabajo', main: true });
  assert.deepEqual(accounts((await context()).docs).map(({ email, name }) => [email, name]), [['laotra@example.com', 'trabajo'], ['yo@example.com', 'personal'], ['yo001@ikasle.ehu.eus', 'universidad']]);
  // Connecting one again renews it and changes nothing else.
  await connect(google, 'yo@example.com');
  assert.equal(accounts((await context()).docs)[0]!.name, 'trabajo');
});

test('it goes out from the account he says, and he can change it on the card', async () => {
  const google = new Google();
  await connect(google, 'yo@example.com');
  await connect(google, 'yo001@ikasle.ehu.eus');
  google.boxes['yo001@ikasle.ehu.eus'] = { t1: [mail('Aitziber Ruiz <aitziber@ehu.eus>', 'Tutoría', '¿Vienes mañana?')] };

  const { draft, done } = await write({ para: 'Aitziber', desde: 'la de la universidad', asunto: 'Tutoría' }, 'escríbele a aitziber desde la de la uni');
  assert.deepEqual([draft!.to, draft!.toName, draft!.from, draft!.direct], ['aitziber@ehu.eus', 'Aitziber Ruiz', 'yo001@ikasle.ehu.eus', true]);
  assert.equal(done, 'Aquí lo tienes, para Aitziber Ruiz, desde la cuenta universidad. Si te parece bien, dale a enviar.');
  await does({ action: 'send', draft });
  assert.equal(google.out[0]!.by, 'yo001@ikasle.ehu.eus');

  const changed = (await does({ action: 'address', draft: (await write({ para: 'Aitziber', asunto: 'Otra' }, 'aitziber')).draft, from: 'yo001@ikasle.ehu.eus' })).draft!;
  assert.equal(changed.from, 'yo001@ikasle.ehu.eus');
  await does({ action: 'send', draft: changed });
  assert.equal(google.out[1]!.by, 'yo001@ikasle.ehu.eus');
  await assert.rejects(does({ action: 'address', draft: changed, from: 'nadie@example.com' }), /no está conectada/);
  await assert.rejects(does({ action: 'send', draft: { ...changed, from: 'yo@example.com' } }), /ya no vale/, 'not without asking for it');

  // An answer goes from the account that has the conversation.
  const answer = (await write({ hilo: 't1' })).draft!;
  assert.deepEqual([answer.to, answer.from, answer.thread], ['aitziber@ehu.eus', 'yo001@ikasle.ehu.eus', 't1']);
  assert.match((await write({ para: 'Aitziber', desde: 'la del trabajo' })).result.error, /Tiene: personal \(yo@example.com\) y universidad/);
});

test('an address is never made up: she looks for it, and if she cannot find it he says it once', async () => {
  const google = new Google();
  await connect(google, 'yo@example.com');
  google.people['yo@example.com'] = [['Aitziber Etxebarria', 'aitziber.e@ehu.eus'], ['Aitziber Lasa', 'alasa@ehu.eus']];

  const several = await write({ para: 'Aitziber' }, 'escribe a aitziber');
  assert.deepEqual(several.draft!.options!.map(({ to }) => to).sort(), ['aitziber.e@ehu.eus', 'alasa@ehu.eus']);
  assert.deepEqual([several.draft!.to, several.draft!.direct, several.done], ['', false, 'Escrito. ¿Para cuál de estas personas es?']);

  const made = (await does({ action: 'address', draft: several.draft, to: 'alasa@ehu.eus', name: 'Aitziber Lasa' })).draft!;
  assert.deepEqual([made.to, made.toName, made.direct, made.options], ['alasa@ehu.eus', 'Aitziber Lasa', true, undefined]);
  assert.equal((await write({ para: 'Aitziber' }, 'otro para aitziber')).draft!.to, 'alasa@ehu.eus', 'and from then on she knows');

  const invented = await write({ para: 'pepe.gomez@gmail.com' }, 'mándale un correo a pepe gómez');
  assert.deepEqual([invented.draft!.to, invented.draft!.toName], ['', 'pepe gomez']);
  assert.match(invented.done!, /^Escrito, pero no tengo el correo de pepe gomez\. Ponlo en la tarjeta o dímelo/);
  const dictated = await write({ para: 'pepe.gomez@gmail.com' }, 'a pepe punto gomez arroba gmail punto com');
  assert.equal(dictated.draft!.to, 'pepe.gomez@gmail.com');
  await assert.rejects(does({ action: 'address', draft: invented.draft, to: 'pepe@' }), /no es una dirección/);
});

test('the address book of his phone, for his mail and for WhatsApp, without Google', async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  new Google();
  delete process.env.GOOGLE_CLIENT_ID;
  const people = [{ name: 'Aitziber  Etxebarria', phones: ['600 11 22 33', '+34 600112233'], emails: ['Aitziber@Ehu.eus '] }, { name: 'Javi Taller', phones: ['944 12 34 56'] }, { name: 'Roto', phones: ['12'] }];
  assert.equal((await does({ action: 'importPeople', people })).count, 2);

  const message = draftOf((await runTool('redactar_whatsapp', { para: 'Aitziber', texto: 'Ya voy' }, await context('dile a aitziber que ya voy'))).cards);
  assert.deepEqual([message.to, message.toName, message.link], ['+34600112233', 'Aitziber Etxebarria', 'https://wa.me/34600112233?text=Ya%20voy']);
  const letter = (await write({ para: 'aitzi' }, 'a aitzi')).draft!;
  assert.deepEqual([letter.to, letter.from], ['aitziber@ehu.eus', undefined]);
  assert.deepEqual((await findPeople(await context(), 'jav', 'whatsapp')).map(({ name }) => name), ['Javi Taller']);
  assert.deepEqual(await findPeople(await context(), 'jav', 'gmail'), [], 'he has no address');
  await assert.rejects(does({ action: 'importPeople', people: [{ name: 'Nadie' }] }), /no hay ningún contacto/);
});
