import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { DemoStore } from '../../src/server/demo.ts';
import { createContext } from '../../src/server/context.ts';
import { answerHelenQueue } from '../../src/server/iniciativa.ts';
import { advanceDemo, tickErrands } from '../../src/server/gestiones/index.ts';
import { runApproved, runTool, toolDeclarations } from '../../src/server/tools/index.ts';
import { NOW, World } from '../fakes.ts';
import { contacts, doc, errand, jobs, muse, notices, open, run, yes } from './setup.ts';

beforeEach(() => void (notices.length = 0));

const scene = () => {
  const world = new World();
  contacts(world);
  muse(world);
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

test('pedir_cita shows the exact message, Muse sends it after his yes and what they answer comes back to the errand', async () => {
  const world = scene();
  const out = await run('pedir_cita', { contacto: 'el peluquero', motivo: 'cortarse el pelo', cuando: 'el jueves' });
  assert.equal(out.ask.question, '¿Le mando esto a Iker (+34600111222) por WhatsApp?');
  assert.match(out.ask.detail, /«Hola, soy Helen, la asistente virtual de Eneko\. Quería pedir cita para cortarse el pelo\. A él le viene bien el jueves 24 por la/);
  assert.deepEqual([jobs(world).length, world.doc('errands')], [0, undefined]);

  const done = await yes(out.ask);
  const [job] = jobs(world);
  assert.equal(job.errand, errand(world).id);
  assert.match(job.what, /Iker \(\+34600111222\), tal cual: «Hola, soy Helen/, 'what he saw is what is sent');
  assert.equal(done.se_lo_he_pasado_a, 'Muse');
  assert.deepEqual([errand(world).status, errand(world).sent], ['waiting', 1]);
  assert.match((await run('pedir_cita', { contacto: 'Iker', motivo: 'otra cosa' })).error, /a medias/);

  await answerHelenQueue(await open(), job.id, { result: 'Dicen que el jueves a las cinco' });
  assert.deepEqual([errand(world).status, errand(world).detail], ['needs_you', 'Muse: Dicen que el jueves a las cinco']);
  assert.equal(notices.length, 1);
});

test('without Muse it is left written for him, and nothing says that it has been sent', async () => {
  const world = new World();
  contacts(world);
  const { ask } = await run('pedir_cita', { contacto: 'Iker', motivo: 'cortarse el pelo' });
  assert.match(ask.question, /^¿Te dejo escrito esto para Iker/);
  const out = await yes(ask);
  assert.match(out.cards.find((card: any) => card.kind === 'link').href, /^https:\/\/wa\.me\/34600111222\?text=Hola/);
  assert.deepEqual([errand(world).status, errand(world).sent, jobs(world).length], ['needs_you', 0, 0]);
  assert.match(errand(world).detail, /sin enviar/);
});

test('a key that has not come for days is not somebody who is going to send it', async () => {
  const world = new World();
  contacts(world);
  muse(world, new Date(NOW.getTime() - 3 * 86_400_000));
  const { ask } = await run('pedir_cita', { contacto: 'Iker', motivo: 'cortarse el pelo' });
  await yes(ask);
  assert.equal(jobs(world).length, 0);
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
  assert.match(out.ask.detail, /Lo manda Muse/);
  assert.equal(errand(world).status, 'waiting', 'nothing closes before his yes');
  const done = await yes(out.ask);
  assert.deepEqual([errand(world).status, errand(world).at], ['done', '2026-12-24T16:00:00.000Z']);
  assert.ok(jobs(world).at(-1).what.includes('Perfecto, el jueves 24 de diciembre a las 17:00. ¡Muchas gracias!'));
  assert.match(done.apuntada, /jueves 24/);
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
  assert.equal(jobs(world).length, 0, 'and Muse no longer finds it on her list');
});

test('his own answer to them needs another yes', async () => {
  const world = scene();
  await asked(world);
  const out = await run('responder_gestion', { accion: 'contestar', mensaje: 'Su teléfono es el 600 00 00 00.' });
  assert.match(out.ask.detail, /^«Su teléfono es el 600 00 00 00\.» Lo manda Muse/);
  assert.equal(jobs(world).length, 1);
  await yes(out.ask);
  assert.ok(jobs(world).at(-1).what.includes('Su teléfono es el 600 00 00 00.'));
  assert.equal(errand(world).status, 'waiting');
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
