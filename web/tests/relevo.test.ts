import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createContext, type Context } from '../src/server/context.ts';
import { seal } from '../src/server/crypto.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { exportRelevo, importRelevo, listRelevo, relevoState, setRelevoFolder } from '../src/server/relevo.ts';
import { NOW, token } from './fakes.ts';
import { Google } from './google/fake.ts';

let google: Google;

beforeEach(() => {
  google = new Google();
  google.world.list('user_preferences_helen_google', 'g', { helen: { refresh: seal('google-refresh', '1//x', 3600), email: 'yo@example.com' } });
  delete process.env.HELEN_RELEVO_FOLDER_ID;
});

async function context(): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { timeZone: 'Europe/Madrid', now: NOW });
}

test('el relevo está apagado hasta configurar la carpeta, y el entorno manda sobre Ajustes', async () => {
  const ctx = await context();
  assert.equal(relevoState(ctx).configured, false);
  await assert.rejects(exportRelevo(ctx), /apagado/);
  await assert.rejects(setRelevoFolder(ctx.docs, 'no vale'), /ID de una carpeta/);

  await setRelevoFolder(ctx.docs, 'carpeta-relevo-1');
  assert.deepEqual(relevoState(await context()), { configured: true, source: 'ajustes', folderId: 'carpeta-relevo-1', drive: true });

  process.env.HELEN_RELEVO_FOLDER_ID = 'carpeta-del-entorno';
  assert.equal(relevoState(await context()).source, 'entorno');
  delete process.env.HELEN_RELEVO_FOLDER_ID;

  await setRelevoFolder(ctx.docs, '');
  assert.equal(relevoState(await context()).configured, false);
});

test('exportar sube el paquete sin secretos, listar lo ve e importar exige confirmación y restaura', async () => {
  const folder = google.drive.add('Relevo tu Helen', 'folder', { id: 'carpeta-relevo-real' });
google.drive.files.set(folder.id, folder);
  google.world.list('casa', 'Casa');
  google.world.add('Regar las plantas', { categoryId: 'casa' });
  const ctx = await context();
  await setRelevoFolder(ctx.docs, folder.id);

  const pack = await exportRelevo(ctx);
  assert.match(pack.name, /^relevo-helen-\d{4}-\d{2}-\d{2}\.json$/);
  const saved = google.drive.named(pack.name)[0]!;
  assert.deepEqual(saved.parents, [folder.id]);
  const body = saved.bytes!.toString('utf8');
  assert.match(body, /"format": "helen-relevo"/);
  assert.doesNotMatch(body, /google-refresh|1\/\/x/, 'ningún secreto viaja en el paquete');

  assert.deepEqual((await listRelevo(await context())).map((one) => one.id), [pack.id]);

  await assert.rejects(importRelevo(await context(), pack.id, false), /Confírmalo/);
  const done = await importRelevo(await context(), pack.id, true);
  assert.equal(done.tasks, 1);

  // Un paquete fuera de la carpeta no se restaura, aunque se llame igual.
  const outside = google.drive.add(pack.name, 'application/json', { bytes: saved.bytes });
  await assert.rejects(importRelevo(await context(), outside.id, true), /no está en tu carpeta de relevo/);
});
