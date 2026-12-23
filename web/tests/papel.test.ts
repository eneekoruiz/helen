import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext, type Context } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const PHOTO = [{ name: 'foto.jpg', mime: 'image/jpeg', data: 'AAAA' }];
async function open(said = 'esta garantía', files = PHOTO): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said, files });
}
async function run(args: object, ctx?: Context) {
  const { done, result, cards } = await runTool('papel', args, ctx ?? (await open()));
  const link = cards?.find((card) => card.kind === 'link');
  return { says: (done ?? (result as { error: string }).error).replaceAll('\u00a0', ' '), draft: link?.kind === 'link' ? new URL(link.href) : null };
}

test('an invoice is noted until its warranty ends, and the manager opens with it written', async () => {
  const world = new World();
  const { says, draft } = await run({ que: 'lavadora Bosch', tipo: 'factura', comprado: '12 de marzo de 2026', tienda: 'Eroski', importe: 449.9, devolver_hasta: '2 de enero' });
  assert.equal(says, 'Apuntado en Caducidades: Lavadora Bosch, con garantía hasta el 12 de marzo de 2029, los tres años que marca la ley. Te aviso 15 días antes. Y el 2 de enero se acaba el plazo para devolverlo. La foto guárdala en tu gestor: te lo abro ya relleno.');
  const raw = world.titled('Lavadora Bosch')!;
  assert.deepEqual([raw.categoryId, raw.dueDate, raw.expirationType, raw.description.replaceAll('\u00a0', ' '), raw.alerts.map(({ type, offsetMinutes }: any) => [type, offsetMinutes])], ['caducidades', '2029-03-11T23:00:00.000Z', 'other', 'Eroski, 449,90 €, comprado el 12 de marzo', [['before', 21600]]]);
  assert.equal(world.lists.get('caducidades')!.listType, 'caducidades');
  assert.equal(world.titled('Último día para devolver: lavadora bosch')!.dueDate, '2027-01-01T23:00:00.000Z');
  assert.equal(draft!.hash, '#/nueva' + '?tipo=factura&titulo=Lavadora+Bosch&tienda=Eroski&importe=449.9&fecha=2026-03-12&caduca=2029-03-12');
  assert.equal(draft!.search, '', 'nothing of it goes to a server in the address');
});

test('a document is renewed in its place, and its number is not written anywhere', async () => {
  const world = new World();
  world.list('caducidades', 'Mis caducidades', { listType: 'caducidades' });
  world.add('DNI', { categoryId: 'caducidades', dueDate: '2026-12-30T23:00:00.000Z' });
  const { says } = await run({ que: 'DNI 12345678Z', tipo: 'documento', caduca: '3 de marzo de 2036' });
  assert.equal(says, 'Apuntado en Caducidades: DNI, hasta el 3 de marzo de 2036. Te aviso un mes antes. La foto guárdala en tu gestor: te lo abro ya relleno.');
  assert.equal([...world.tasks.values()].length, 1);
  assert.deepEqual([world.titled('DNI')!.dueDate, world.titled('DNI')!.expirationType], ['2036-03-02T23:00:00.000Z', 'card']);
  await run({ que: 'Pasaporte AAB123456', tipo: 'documento', caduca: '3 de marzo de 2036' });
  await run({ que: 'Seguro ES91 2100 0418 4502 0005 1332', tipo: 'contrato', caduca: '1 de junio' });
  assert.doesNotMatch(JSON.stringify([...world.tasks.values(), ...world.lists.values()]), /12345678|AAB123456|2100/);
  assert.ok(world.titled('Pasaporte') && world.titled('Seguro'));
});

test('without a date she asks, and what has already run out is told', async () => {
  const world = new World();
  assert.match((await run({ que: 'DNI', tipo: 'documento' })).says, /pregúntaselo: no te lo inventes/);
  assert.match((await run({ que: 'Lavadora', tipo: 'factura' })).says, /Falta cuándo lo compró/);
  assert.match((await run({ que: 'ITV', tipo: 'documento', caduca: '3 de marzo de 2024' })).says, /ITV: caducó el 3 de marzo de 2024/);
  assert.equal(world.tasks.size, 0);
  const offered = async (said: string, files = PHOTO) => toolDeclarations(await open(said, files)).some(({ name }) => name === 'papel');
  assert.deepEqual([await offered('', PHOTO), await offered('el dni me caduca en marzo', []), await offered('qué tengo hoy', [])], [true, true, false]);
});
