import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, actionSchema } from '../../src/server/actions.ts';
import { pending, readCleanup, resolve, startScan, tickCleanup, work } from '../../src/server/cleanup.ts';
import { createContext, type Context } from '../../src/server/context.ts';
import { transport } from '../../src/server/extras/page.ts';
import { finishConnect, startConnect } from '../../src/server/google/auth.ts';
import { RemoteStore } from '../../src/server/recordatorios.ts';
import { shortcut } from '../../src/server/shortcuts.ts';
import { runApproved, runTool } from '../../src/server/tools/index.ts';
import { setUni } from '../../src/server/uni.ts';
import { NOW, token } from '../fakes.ts';
import { Google, SCOPES } from './fake.ts';
import { Mailbox, type Fake } from './fake-mailbox.ts';

const ORIGIN = 'https://helen.example.com';
const DAY = 86_400_000;
const MODIFY = `${SCOPES} https://www.googleapis.com/auth/gmail.modify`;

async function context(said = '', later = 0): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: new Date(NOW.getTime() + later), timeZone: 'Europe/Madrid', said });
}
async function setup(mails: Fake[], granted = MODIFY) {
  const google = new Google();
  google.granted = granted;
  google.account = 'yo@gmail.com';
  const ctx = await context();
  const { url, cookie } = startConnect(new Request(`${ORIGIN}/api/google/connect`), ctx.store.accountId, ctx.docs);
  await finishConnect(new Request(`${ORIGIN}/api/google/callback?${'code=abc'}&state=${new URL(url).searchParams.get('state')}`, { headers: { cookie: cookie.split(';')[0]! } }), ctx.store.accountId, ctx.docs);
  return { google, box: new Mailbox(mails) };
}
const does = async (request: object, later = 0) => act(actionSchema.parse({ action: 'cleanup', ...request }), await context('', later));
const view = async (later = 0) => readCleanup(await context('', later));
async function finish() {
  for (let i = 0; i < 50 && pending(await context()); i += 1) await work(await context());
}
const scan = async () => {
  await does({ do: 'scan' });
  await finish();
};
const pile = async (key: string) => (await view()).piles.find((one) => one.key === key);

let n = 0;
const mail = (from: string, subject: string, days: number, labels: string[] = ['INBOX', 'UNREAD'], extra: Partial<Fake> = {}): Fake => ({ id: `m${(n += 1)}`, from, subject, days, labels: [...labels], ...extra });
const many = (count: number, make: () => Fake) => Array.from({ length: count }, make);

const inbox = () => [
  ...many(3, () => mail('Tienda <ofertas@tienda.example>', 'Rebajas', 60, ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'])),
  mail('Tienda <ofertas@tienda.example>', 'Tu factura de diciembre', 60, ['INBOX', 'CATEGORY_PROMOTIONS']),
  mail('Tienda <ofertas@tienda.example>', 'Rebajas guardadas', 60, ['INBOX', 'STARRED', 'CATEGORY_PROMOTIONS']),
  mail('Tienda <ofertas@tienda.example>', 'Rebajas con etiqueta', 60, ['INBOX', 'CATEGORY_PROMOTIONS', 'Label_uni']),
  mail('Ane <ane@example.org>', 'Mira esta oferta', 60, ['INBOX', 'CATEGORY_PROMOTIONS']),
  mail('Red <avisos@red.example>', 'Tienes notificaciones', 20, ['INBOX', 'CATEGORY_SOCIAL']),
  mail('Web <no-reply@web.example>', 'Tu código de verificación', 5, ['UNREAD']),
  mail('Viejo <viejo@example.net>', 'Hola', 500, ['INBOX', 'UNREAD']),
  mail('Yo <yo@gmail.com>', 'Re: plan', 100, ['SENT'], { to: 'ane@example.org' }),
  mail('Premio <premio@timo.example>', 'Has ganado', 2, ['SPAM', 'UNREAD']),
  mail('Ane <ane@example.org>', 'Fotos', 2, ['SPAM', 'UNREAD']),
];
const PROTECTED = ['Tu factura de diciembre', 'Rebajas guardadas', 'Rebajas con etiqueta', 'Mira esta oferta'];
const untouched = (box: Mailbox) => {
  for (const subject of PROTECTED) assert.ok(!box.by(subject).labels.includes('TRASH'), subject);
};

test('piles by search, without what is protected, and the good ones of the spam', async () => {
  await setup(inbox());
  await scan();
  const seen = await view();
  assert.deepEqual(seen.piles.map(({ key, count, do: what }) => [key, count, what]), [['promos', 3, 'trash'], ['social', 1, 'trash'], ['codes', 1, 'trash'], ['old', 1, 'archive'], ['spam', 1, 'trash']]);
  assert.deepEqual((await pile('promos'))!.examples[0], { from: 'Tienda', subject: 'Rebajas' });
  assert.deepEqual((await pile('spam'))!.good, [{ from: 'Ane', subject: 'Fotos' }]);
  assert.ok(seen.unread >= 5);
});

test('all that she proposes: to the bin and never deleted, with a notice, and undone as it was', async () => {
  const { google, box } = await setup(inbox());
  const before = box.snapshot();
  await scan();
  await does({ do: 'all' });
  await finish();
  assert.ok(box.by('Rebajas').labels.includes('TRASH'));
  assert.ok(box.by('Has ganado').labels.includes('TRASH') && !box.by('Has ganado').labels.includes('SPAM'));
  assert.ok(!box.by('Hola').labels.includes('TRASH') && !box.by('Hola').labels.includes('UNREAD') && !box.by('Hola').labels.includes('INBOX'), 'old unread: only read and archived');
  assert.deepEqual(box.by('Fotos').labels.sort(), ['SPAM', 'UNREAD']);
  untouched(box);
  assert.ok(box.labels.some(({ name }) => name === 'Helen/2026-12-22'));
  assert.ok(!google.world.calls.concat(box.calls).some((call) => call.startsWith('DELETE') || call.includes('batchDelete')));
  assert.match(google.world.pushed.at(-1)?.body ?? google.world.pushed.at(-1)?.text ?? '', /Gmail está al día: 6 a la papelera y 1 archivados/);

  const [lot] = (await view()).lots;
  assert.deepEqual([lot!.state, lot!.done], ['done', 7]);
  await does({ do: 'undo', id: lot!.id });
  await finish();
  assert.equal(box.snapshot(), before);
  assert.equal((await view()).lots[0]!.state, 'undone');
});

test('what is protected stays even if the search lets it through', async () => {
  const { box } = await setup(inbox());
  await scan();
  box.leaky = true;
  await does({ do: 'pile', id: (await pile('promos'))!.id });
  await finish();
  assert.ok(box.by('Rebajas').labels.includes('TRASH'));
  untouched(box);
});

test('a piece at a time, going on where it was, and two beats do not do the same one', async () => {
  const { box } = await setup(many(1200, () => mail('Tienda <ofertas@tienda.example>', 'Rebajas', 60, ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'])));
  await scan();
  await resolve(await context(), [(await pile('from:ofertas@tienda.example'))!.id]);
  const [one, two] = [await context(), await context()];
  await Promise.all([work(one, 0), work(two, 0)]);
  assert.equal(box.changes, 1, 'one of them found it taken');
  const [half] = (await view()).lots;
  assert.deepEqual([half!.state, half!.done, half!.total], ['doing', 500, 1200]);
  assert.equal(await tickCleanup(await context()), true);
  assert.equal(box.changes, 3);
  assert.deepEqual((await view()).lots.map(({ state, done }) => [state, done]), [['done', 1200]]);
});

test('when Google asks to go slower it waits and then goes on', async () => {
  const { box } = await setup(inbox());
  await scan();
  box.quota = 1;
  await does({ do: 'pile', id: (await pile('promos'))!.id });
  assert.equal((await view()).slow, true);
  assert.equal(box.changes, 0);
  const real = Date.now;
  Date.now = () => real() + 2 * 60_000;
  try {
    await finish();
  } finally {
    Date.now = real;
  }
  assert.ok(box.by('Rebajas').labels.includes('TRASH'));
});

test('what he bought, his university, what he wrote and a security alert are never in a pile to delete', async () => {
  const updates = ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'];
  const { box } = await setup([
    mail('Avisos <avisos@web.example>', 'Cambios en las condiciones', 120, updates),
    mail('Tienda <hola@tienda.example>', 'Tu pedido 4411', 120, updates),
    mail('Tienda <hola@tienda.example>', 'Gracias por tu compra', 120, updates),
    mail('Campus <campus@egela.uni.example>', 'Nueva entrega', 120, updates),
    mail('Programa <ventas@programa.example>', 'Tu licencia', 120, updates),
    mail('Yo <yo@gmail.com>', 'Re: tu paquete', 120, ['SENT'], { to: 'soporte@reparto.example' }),
    mail('Reparto <avisos@reparto.example>', 'Tu paquete está en reparto', 120, updates),
    mail('Cuenta <no-reply@cuenta.example>', 'Alerta de seguridad', 10, updates),
  ]);
  await setUni(await context(), { domains: ['uni.example'] });
  await scan();
  await does({ do: 'all' });
  await finish();
  const bin = box.mails.filter(({ labels }) => labels.includes('TRASH')).map(({ subject }) => subject);
  assert.deepEqual(bin, ['Cambios en las condiciones', 'Tu paquete está en reparto']);
  // They are there, but they no longer count. The recent one still does.
  assert.deepEqual(box.mails.filter(({ labels }) => labels.includes('UNREAD') && !labels.includes('TRASH')).map(({ subject }) => subject), ['Alerta de seguridad']);
  assert.equal((await view()).unread, 1);
});

test('pile by pile, what is left unread is offered at the end, with its number', async () => {
  const { box } = await setup(inbox());
  box.mails.push(mail('Alguien <alguien@example.net>', 'Una pregunta', 70));
  await scan();
  assert.equal(await pile('rest'), undefined);
  for (const key of ['promos', 'social', 'codes', 'old']) {
    await does({ do: 'pile', id: (await pile(key))!.id });
    await finish();
  }
  const rest = (await pile('rest'))!;
  assert.deepEqual([rest.count, rest.do, rest.examples[0]!.subject], [1, 'read', 'Una pregunta']);
  await does({ do: 'pile', id: rest.id });
  await finish();
  assert.deepEqual(box.by('Una pregunta').labels.filter((label) => !label.startsWith('Label_new')), ['INBOX']);
  assert.equal((await view()).unread, 0);
});

test('counted while he was away: he is told that it is his turn', async () => {
  const { google } = await setup(inbox());
  await startScan(await context());
  while (await tickCleanup(await context())) if (!(await view()).scanning) break;
  assert.match(JSON.stringify(google.world.pushed.at(-1)), /Ya he contado tu Gmail/);
});

test('without the permission nothing is touched, and it says which account', async () => {
  const { box } = await setup(inbox(), SCOPES);
  await scan();
  assert.deepEqual((await view()).accounts.map(({ tidies }) => tidies), [false]);
  await assert.rejects(does({ do: 'all' }), /No tengo permiso para ordenar yo@gmail.com/);
  assert.equal(box.changes, 0);
});

test('deleting everything from somebody shows it and waits for his yes', async () => {
  const { box } = await setup([...many(3, () => mail('LinkedIn <jobs@linkedin.com>', 'Empleos para ti', 90)), mail('LinkedIn <jobs@linkedin.com>', 'De ayer', 1), ...inbox()]);
  const said = 'borra todo lo de LinkedIn';
  const asks = await runTool('gmail', { hacer: 'borrar', cual: 'linkedin' }, await context(said));
  assert.match(asks.ask!.question, /¿Mando 3 correos a la papelera\?/);
  assert.match(asks.ask!.detail!, /LinkedIn: Empleos para ti/);
  assert.equal(box.changes, 0);
  await runApproved(asks.ask!.run, await context());
  assert.ok(box.by('Empleos para ti').labels.includes('TRASH'));
  assert.ok(!box.by('De ayer').labels.includes('TRASH'));
});

test('the short sentences go without the model', async () => {
  await setup(inbox());
  assert.match((await shortcut('ponme al día el gmail', await context('ponme al día el gmail')))!.text, /Puedo quitarte 7 correos|Estoy contando/);
  assert.match((await shortcut('mira si hay algo bueno en el spam', await context('mira si hay algo bueno en el spam')))!.text, /Parecen buenos: Ane|Estoy contando/);
});

test('«siempre así» deals with what arrives, once a day, and can be removed', async () => {
  const { box } = await setup(inbox());
  await scan();
  await does({ do: 'pile', id: (await pile('promos'))!.id });
  await finish();
  const [lot] = (await view()).lots;
  await does({ do: 'always', id: lot!.id, key: 'promos' });
  box.mails.push(mail('Otra <otra@otra.example>', 'Más rebajas', 40, ['INBOX', 'CATEGORY_PROMOTIONS']));
  await tickCleanup(await context('', DAY));
  assert.ok(box.by('Más rebajas').labels.includes('TRASH'));
  untouched(box);
  assert.deepEqual(box.labels.filter(({ name }) => name.startsWith('Helen/2026-12-23')).map(({ hidden }) => hidden), [true, true, true, true], 'its labels do not get in his way');
  // A day with nothing to do leaves nothing behind, and after a month the labels go and the mail stays as it is.
  await tickCleanup(await context('', 2 * DAY));
  assert.ok(!box.labels.some(({ name }) => name.startsWith('Helen/2026-12-24')));
  await tickCleanup(await context('', 32 * DAY));
  assert.deepEqual(box.labels.map(({ name }) => name), ['uni']);
  assert.ok(box.by('Más rebajas').labels.includes('TRASH'));
  const [rule] = (await view()).rules;
  await does({ do: 'forget', id: rule!.id });
  assert.equal((await view()).rules.length, 0);
});

test('leaving a list: one click only, never to a private address and never following', async () => {
  const headers = { 'List-Unsubscribe': '<https://lista.example/baja>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  const news = (from: string, extra: Record<string, string>) => many(20, () => mail(from, 'Novedades', 40, ['INBOX', 'UNREAD'], { headers: extra }));
  await setup([
    ...news('Uno <uno@lista.example>', headers),
    ...news('Dos <dos@dentro.example>', { ...headers, 'List-Unsubscribe': '<https://127.0.0.1/baja>' }),
    ...news('Tres <tres@enlace.example>', { 'List-Unsubscribe': '<https://enlace.example/baja>' }),
  ]);
  await scan();
  const posted: string[] = [];
  const real = transport.post;
  let status = 302;
  transport.post = async (url, body) => (posted.push(`${url.href} ${body}`), { status });
  try {
    const id = async (from: string) => (await pile(`from:${from}`))!.id;
    assert.deepEqual(await does({ do: 'leave', id: await id('uno@lista.example') }), { leave: { left: false, url: 'https://lista.example/baja' } });
    await assert.rejects(does({ do: 'leave', id: await id('dos@dentro.example') }), /no es una página pública/);
    assert.deepEqual(await does({ do: 'leave', id: await id('tres@enlace.example') }), { leave: { left: false, url: 'https://enlace.example/baja' } });
    status = 200;
    assert.deepEqual(await does({ do: 'leave', id: await id('uno@lista.example') }), { leave: { left: true, url: 'https://lista.example/baja' } });
    assert.deepEqual(posted, Array(2).fill('https://lista.example/baja List-Unsubscribe=One-Click'));
  } finally {
    transport.post = real;
  }
});
