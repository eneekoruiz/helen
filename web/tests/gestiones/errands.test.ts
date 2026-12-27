import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DemoStore } from '../../src/server/demo.ts';
import { createContext } from '../../src/server/context.ts';
import { advanceDemo, handleErrandResult, tickErrands } from '../../src/server/gestiones/index.ts';
import { runApproved, runTool, toolDeclarations } from '../../src/server/tools/index.ts';
import { NOW, World } from '../fakes.ts';
import { computer, contacts, doc, errand, jobs, notices, open, run, yes } from './setup.ts';

beforeEach(() => void (notices.length = 0));

const scene = () => {
  const world = new World();
  contacts(world);
  computer(world);
  return world;
};

/** Asks Iker for a haircut and says yes. Thursday the 24th in the afternoon is inside what is offered. */
async function asked(world: World) {
  const { ask } = await run('pedir_cita', { contacto: 'mi peluquero', motivo: 'cortarse el pelo.', cuando: 'el jueves' });
  await yes(ask);
  return ask;
}

test('contacts are saved once, with the number in full', async () => {
  const world = new World();
  await run('guardar_contacto', { nombre: 'Iker', que_es: 'peluquero', telefono: '600 11 22 22' });
  await run('guardar_contacto', { nombre: 'iker', telefono: '600 11 22 33' });
  assert.deepEqual(world.doc('contacts').contacts.map(({ name, role, phone }: any) => [name, role, phone]), [['iker', 'peluquero', '+34600112233']]);
  assert.match((await run('guardar_contacto', { nombre: 'Ane', telefono: '600' })).error, /teléfono completo/);
  assert.match((await run('guardar_contacto', { nombre: 'Ane', olvidar: true })).error, /Tiene: iker/);
  await run('guardar_contacto', { nombre: 'Iker', olvidar: true });
  assert.deepEqual(world.doc('contacts').contacts, []);
});

test('the approved_only tools are never offered to the model', async () => {
  scene();
  const names = toolDeclarations(await open()).map((tool) => tool.name);
  assert.ok(names.includes('pedir_cita') && names.includes('responder_gestion'));
  assert.deepEqual(names.filter((name) => name.endsWith('_ok')), []);
  assert.match((await run('pedir_cita_ok', {})).error, /No existe/);
});

test('pedir_cita shows the exact message and leaves it prepared, never sent, after his yes', async () => {
  const world = scene();
  const out = await run('pedir_cita', { contacto: 'el peluquero', motivo: 'cortarse el pelo', cuando: 'el jueves' });
  assert.match(out.ask.detail, /«Hola, soy Helen, la asistente virtual de Eneko\. Quería pedir cita para cortarse el pelo\. A él le viene bien el jueves 24 por la/);
  assert.match(out.ask.detail, /Yo no lo envío: se lo encargo a Helen de Muse/);
  assert.equal(jobs(world).length, 0);
  assert.equal(world.doc('errands'), undefined);

  const done = await yes(out.ask);
  assert.equal(jobs(world).length, 1, 'delegated to Helen de Muse through her queue, never to a computer');
  assert.equal(jobs(world)[0].kind, 'whatsapp'); assert.ok(jobs(world)[0].what.includes('+34600111222') && jobs(world)[0].what.includes(errand(world).id));
  assert.ok(jobs(world)[0].what.includes('Hola, soy Helen'), 'what he saw is what is delegated');
  assert.equal(done.delegado, 'helen-de-muse');
  assert.match(done.preparado_sin_enviar, /Hola, soy Helen/);
  const link = done.cards.find((card: any) => card.kind === 'link');
  assert.match(link.href, /^https:\/\/wa\.me\/34600111222\?text=/);
  assert.deepEqual([errand(world).status, errand(world).sent], ['waiting', 1]);
  assert.match(errand(world).detail, /Encargado a Helen de Muse/);
  assert.match((await run('pedir_cita', { contacto: 'Iker', motivo: 'otra cosa' })).error, /a medias/);
});

test('without any computer, WhatsApp is delegated to Muse and he still gets the link', async () => {
  const world = new World();
  contacts(world);
  const { ask } = await run('pedir_cita', { contacto: 'Iker', motivo: 'cortarse el pelo' });
  const out = await yes(ask);
  const link = out.cards.find((card: any) => card.kind === 'link');
  assert.match(link.href, /^https:\/\/wa\.me\/34600111222\?text=Hola/);
  assert.equal(errand(world).status, 'waiting');
});

test('unknown people and places she cannot call are explained', async () => {
  scene();
  assert.match((await run('pedir_cita', { contacto: 'el fontanero', motivo: 'un grifo' })).error, /guardar_contacto/);
  // No Twilio: the dentist has a landline, so he calls with the words ready.
  const out = await run('pedir_cita', { contacto: 'el dentista', motivo: 'una limpieza' });
  assert.equal(out.ask, undefined);
  assert.equal(out.cards[0].href, 'tel:+34943000111');
  assert.match(out.cards[0].hint, /cita para una limpieza.*Te viene bien el /);
});

test('when he tells her the time they offered, his yes prepares the acceptance and notes the appointment', async () => {
  const world = scene();
  await asked(world);
  const out = await run('responder_gestion', { accion: 'aceptar', cuando: 'el jueves a las 5' });
  assert.match(out.ask.detail, /«Perfecto, el jueves 24 de diciembre a las 17:00\. ¡Muchas gracias!»/);
  assert.match(out.ask.detail, /Yo no lo envío/);
  assert.equal(errand(world).status, 'waiting', 'nothing closes before his yes');
  const done = await yes(out.ask);
  assert.deepEqual([errand(world).status, errand(world).at], ['done', '2026-12-24T16:00:00.000Z']);
  assert.ok(jobs(world).at(-1).what.includes('Perfecto, el jueves 24 de diciembre a las 17:00. ¡Muchas gracias!'));
  assert.match(done.preparado_sin_enviar, /Perfecto, el jueves 24/);
  assert.ok(world.titled('Cita con Iker: cortarse el pelo'));
});

test('a time outside what he first offered is still only his call, with the exact words first', async () => {
  const world = scene();
  await asked(world);
  const out = await run('responder_gestion', { accion: 'aceptar', cuando: 'el lunes a las 10' });
  assert.match(out.ask.detail, /lunes 28 de diciembre a las 10:00/);
  assert.equal(errand(world).status, 'waiting');
  await yes(out.ask);
  assert.deepEqual([errand(world).status, errand(world).at], ['done', '2026-12-28T09:00:00.000Z']);
  assert.equal(jobs(world).length, 2, 'the asking and the acceptance, both delegated');
});

test('after five days it is dropped, once', async () => {
  const world = scene();
  await asked(world);
  const later = new Date(NOW.getTime() + 5 * 86_400_000 + 60_000);
  await tickErrands(await open(later));
  await tickErrands(await open(later));
  assert.equal(errand(world).status, 'failed');
  assert.equal(notices.length, 1);
});

test('he can cancel it', async () => {
  const world = scene();
  await asked(world);
  await run('responder_gestion', { accion: 'cancelar' });
  assert.equal(errand(world).status, 'cancelled');
  assert.equal(jobs(world).length, 0, 'cancelling takes the delegated WhatsApp back from her queue');
});

test('his own answer to them needs another yes and is left prepared, not sent', async () => {
  const world = scene();
  await asked(world);
  const out = await run('responder_gestion', { accion: 'contestar', mensaje: 'Su teléfono es el 600 00 00 00.' });
  assert.match(out.ask.detail, /^«Su teléfono es el 600 00 00 00\.» Yo no lo envío/);
  assert.equal(jobs(world).length, 1);
  const done = await yes(out.ask);
  assert.ok(jobs(world).at(-1).what.includes('Su teléfono es el 600 00 00 00.'));
  assert.equal(done.preparado_sin_enviar, 'Su teléfono es el 600 00 00 00.');
  assert.equal(errand(world).status, 'waiting');
});


test('the groceries: the cart is filled after his yes and he pays', async () => {
  const world = scene();
  world.list('compras', 'Compras');
  world.add('Leche', { categoryId: 'compras' });
  world.add('Huevos', { categoryId: 'compras' });
  world.add('Zapatillas de correr', { categoryId: 'compras' });
  assert.deepEqual((await run('llenar_carro')).su_lista.length, 3, 'his list has more than groceries: the model chooses');
  const { ask } = await run('llenar_carro', { articulos: ['Leche', 'Huevos'] });
  assert.equal(jobs(world).length, 0);
  assert.match(ask.detail, /Leche, Huevos\. No pago nada/);
  await yes(ask);
  const job = jobs(world)[0];
  assert.deepEqual([job.kind, job.recipe, job.items], ['browse', 'mercadona', ['Leche', 'Huevos']]);

  const basket = { added: [{ name: 'Leche', product: 'Leche entera', price: 0.99 }], missing: ['Huevos'], total: 0.99 };
  await handleErrandResult([{ job: job.id, ok: true, basket }], await open());
  assert.equal(errand(world).status, 'needs_you');
  assert.equal(errand(world).detail, 'Carro listo: 1 productos, 0,99 €. No he encontrado: Huevos. Revísalo y paga tú.');
  assert.equal(errand(world).link, 'https://tienda.mercadona.es/');
});

test('websites: only https and always with his yes', async () => {
  scene();
  for (const web of ['http://example.com', 'file:///etc/passwd', 'https://user:clave@example.com'])
    assert.match((await run('hacer_en_web', { objetivo: 'mirar el horario', web })).error, /no es una web/, web);
  const out = await run('hacer_en_web', { objetivo: 'mirar el horario de la biblioteca', web: 'biblioteca.example.com' });
  assert.equal(out.ask.run.args.web, 'https://biblioteca.example.com/');
});

test('demo: nothing leaves, and the other side answers after his next message', async () => {
  const world = new World();
  const store = new DemoStore(undefined, NOW, 'Europe/Madrid');
  const context = (at: Date) => createContext(store, { now: at, timeZone: 'Europe/Madrid' });
  for (const [contacto, motivo] of [['mi peluquero', 'cortarse el pelo'], ['el dentista', 'una limpieza']]) {
    const out = await runTool('pedir_cita', { contacto, motivo }, context(NOW));
    await runApproved(out.ask!.run, context(NOW));
  }
  await advanceDemo(context(new Date(NOW.getTime() + 60_000)));
  const { errands } = context(NOW).docs.read<{ errands: any[] }>('errands', { errands: [] });
  assert.deepEqual(errands.map((e) => e.status), ['done', 'done']);
  assert.deepEqual(world.calls, [], 'nothing left the server');
});

test('a doc without errands is fine', async () => {
  const world = new World();
  doc(world, 'errands', { errands: [] });
  assert.match((await run('responder_gestion', { accion: 'ya_esta' })).error, /No hay ninguna/);
  assert.equal(errand(world), undefined);
});

test('words about something else never cancel the only errand there is', async () => {
  const world = scene();
  await asked(world);
  assert.match((await run('responder_gestion', { accion: 'cancelar', gestion: 'el dentista' })).error, /Pregúntale cuál/);
  assert.equal(errand(world).status, 'waiting');
  await run('responder_gestion', { accion: 'cancelar', gestion: 'lo del peluquero' });
  assert.equal(errand(world).status, 'cancelled');
});
