import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActionRequest, PcReport } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { readWhens } from '../src/server/byHand.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_CONTACTS, NO_MEMORY } from '../src/server/docs.ts';
import { publicWatches } from '../src/server/extras/watch.ts';
import { resetLimits } from '../src/server/http.ts';
import { readLogs } from '../src/server/logs.ts';
import { pairRoute } from '../src/server/pair.ts';
import { receive } from '../src/server/pcRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { NOW, token, World } from './fakes.ts';

async function ctx(): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid' });
}
const does = async (request: ActionRequest) => act(actionSchema.parse(request), await ctx());

test('a task is written and changed field by field', async () => {
  const world = new World();
  await does({ action: 'saveTask', task: { title: 'Renovar el DNI', due: '2027-01-10T09:30:00Z', allDay: false, priority: 'high', notes: 'Foto nueva' } });
  const made = world.titled('Renovar el DNI')!;
  assert.deepEqual([made.priority, made.description, made.dueDate], ['high', 'Foto nueva', '2027-01-10T09:30:00.000Z']);
  // Only what he has touched: the rest stays.
  await does({ action: 'saveTask', task: { id: made.id, title: 'Renovar el pasaporte', due: null, allDay: true } });
  const now = world.titled('Renovar el pasaporte')!;
  assert.deepEqual([now.id, now.priority, now.description, now.dueDate], [made.id, 'high', 'Foto nueva', undefined]);
  await assert.rejects(does({ action: 'saveTask', task: { notes: 'sin nada' } }), /necesita un título/);
});

test('an appointment of Recordatorios is changed where it is, with its place in the notes', async () => {
  const world = new World();
  world.list('citas', 'Citas', { kind: 'event' });
  const c = await ctx();
  const event = await c.calendar.add({ title: 'Dentista', start: '2026-12-28T16:00:00.000Z', location: 'Calle Mayor 3', notes: 'Llevar la radiografía' });
  await does({ action: 'saveEvent', event: { id: event.id, title: 'Dentista', start: '2026-12-29T17:00:00Z', location: 'Calle Nueva 1' } });
  const raw = world.titled('Dentista')!;
  assert.deepEqual([raw.dueDate, raw.description], ['2026-12-29T17:00:00.000Z', 'Lugar: Calle Nueva 1\nLlevar la radiografía']);
  await assert.rejects(does({ action: 'saveEvent', event: { title: 'Al revés', start: '2026-12-29T17:00:00Z', end: '2026-12-29T16:00:00Z' } }), /antes de empezar/);
  await does({ action: 'deleteEvent', id: event.id });
  assert.ok(world.titled('Dentista')!.deleted_at);
});

test('what she knows about him: seen, corrected, forgotten, and never a password', async () => {
  new World();
  await does({ action: 'saveFact', fact: { text: 'Es vegetariano' } });
  const [fact] = (await does({ action: 'facts' }))!.facts!;
  await does({ action: 'saveFact', fact: { id: fact!.id, text: 'Ya no es vegetariano' } });
  assert.deepEqual((await ctx()).docs.read('memory', NO_MEMORY).facts.map(({ text }) => text), ['Ya no es vegetariano']);
  await assert.rejects(does({ action: 'saveFact', fact: { text: 'mi contraseña de Netflix es Tigre2026!' } }), /van en tu gestor/);
  await does({ action: 'deleteFact', id: fact!.id });
  assert.equal((await does({ action: 'facts' }))!.facts!.length, 0);
});

test('what she says when something happens, whatever it is about', async () => {
  new World();
  await does({ action: 'saveWhen', when: { on: 'sitio', about: 'a casa', what: 'Sacar la basura', always: true } });
  await does({ action: 'saveWhen', when: { on: 'tema', about: 'TFG', what: 'Pregunta lo de la beca' } });
  const all = readWhens(await ctx());
  assert.deepEqual(all.map(({ id: _, ...item }) => item), [
    { on: 'sitio', about: 'casa', what: 'Sacar la basura', always: true },
    { on: 'tema', about: 'TFG', what: 'Pregunta lo de la beca' },
  ]);
  // It may even become something else.
  await does({ action: 'saveWhen', when: { id: all[0]!.id, on: 'ia', about: 'Claude', what: 'Sacar la basura' } });
  assert.deepEqual(readWhens(await ctx()).map(({ on }) => on), ['tema', 'ia']);
  // If the new one cannot be, the old one stays.
  await assert.rejects(does({ action: 'saveWhen', when: { id: all[1]!.id, on: 'mensaje', about: 'Javi', what: 'Ya' } }), /WhatsApp lo lleva Helen de Muse/);
  for (const { id } of readWhens(await ctx())) await does({ action: 'deleteWhen', id });
  assert.equal(readWhens(await ctx()).length, 0);
});

test('a page to watch starts again if it is another page, and not if only the rhythm changes', async () => {
  new World();
  await does({ action: 'saveWatch', watch: { what: 'Que salgan las notas', url: 'https://gaur.ehu.eus/notas', every: 'hour' } });
  const c = await ctx();
  await c.docs.update('watches', { watches: [] as any[] }, ({ watches }) => ({ watches: watches.map((watch) => ({ ...watch, checkedAt: NOW.toISOString(), last: 'Todavía no' })) }));
  const [watch] = publicWatches((await ctx()).docs);
  await does({ action: 'saveWatch', watch: { ...pick(watch!), every: 'day' } });
  assert.deepEqual(publicWatches((await ctx()).docs).map(({ every, last }) => [every, last]), [['day', 'Todavía no']]);
  await does({ action: 'saveWatch', watch: { ...pick(watch!), below: 20 } });
  assert.deepEqual(publicWatches((await ctx()).docs).map(({ below, last, checkedAt }) => [below, last, checkedAt]), [[20, undefined, null]]);
  await assert.rejects(does({ action: 'saveWatch', watch: { what: 'La red de casa', url: 'http://192.168.1.1/', every: 'day' } }));
});
const pick = ({ id, what, url, every }: { id: string; what: string; url: string; every: 'hour' | 'day' }) => ({ id, what, url, every });

test('contacts and notebooks are also made by hand, and a birthday can be taken away', async () => {
  new World();
  await does({ action: 'saveContact', contact: { name: 'Ane', phone: '600 11 22 33', birthday: '03-14' } });
  const people = async () => (await ctx()).docs.read('contacts', NO_CONTACTS).contacts;
  const [ane] = await people();
  assert.deepEqual([ane!.phone, ane!.birthday], ['+34600112233', '03-14']);
  await does({ action: 'saveContact', contact: { id: ane!.id, name: 'Ane', birthday: '' } });
  assert.equal((await people())[0]!.birthday, undefined);
  await does({ action: 'saveLogBook', book: { name: 'Horas de sueño', fields: [{ key: 'c1', name: 'Horas', type: 'numero' }] } });
  assert.deepEqual(readLogs((await ctx()).docs).map(({ name }) => name), ['Horas de sueño']);
});

const join = (code: string) => pairRoute(new Request('https://helen.example.com/api/pc/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }), undefined as never);
const report = (extra: Partial<PcReport> = {}): PcReport => ({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', ...extra });

test('a computer joins with a code that works once, and one he removes does not come back by itself', async () => {
  new World();
  resetLimits();
  const { code } = (await does({ action: 'pairDevice' }))!;
  assert.match(code!, /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  assert.equal((await join('AAAA-AAAA')).status, 404);
  const first = await join(code!.toLowerCase());
  assert.equal((await first.json()).token, token());
  assert.equal((await join(code!)).status, 404, 'once');

  await receive(report(), await ctx());
  await does({ action: 'forgetDevice', id: 'torre' });
  assert.equal((await receive(report(), await ctx())).leave, true);
  assert.equal((await ctx()).pc.state().length, 0);
  assert.equal((await receive(report({ hello: true }), await ctx())).leave, undefined);
  assert.equal((await ctx()).pc.state().length, 1);
  assert.equal((await receive(report(), await ctx())).leave, undefined);

  // Whoever tries codes one after another is stopped.
  const tries = await Promise.all(Array.from({ length: 12 }, () => join('BBBB-BBBB')));
  assert.equal(tries.at(-1)!.status, 429);
});
