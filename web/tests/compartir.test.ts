import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Channel } from '../src/lib/contract.ts';
import { askRoute } from '../src/server/askRoute.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { linksOf } from '../src/server/extras/link.ts';
import { transport, type Response as PageResponse } from '../src/server/extras/page.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { say, token, World } from './fakes.ts';

async function open(said: string, channel: Channel = 'web'): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { said, channel });
}
const served = (html: string, status = 200) => (transport.get = async (): Promise<PageResponse> => ({ status, headers: {}, body: Buffer.from(html) }));
const read = async (said: string, args = {}): Promise<any> => (await runTool('leer_enlace', args, await open(said))).result;
const ARTICLE = `<html><head><title>Aviso | El Diario</title><meta property="og:title" content="Suben las becas &amp; bajan las tasas"><meta name="description" content="Lo que cambia en 2027."></head>
<body><nav>Portada Deportes</nav><article><h1>Suben las becas</h1><p>${'Las becas suben un 5 % desde septiembre. '.repeat(20)}</p><script>var x = 1</script></article><footer>Publicidad</footer></body></html>`;

test('a link of his is read without its menus, and what it says is only information', async () => {
  new World();
  served(ARTICLE);
  const page = await read('mira esto https://www.eldiario.example/becas?x=1#top.');
  assert.deepEqual([page.sitio, page.titulo, page.descripcion], ['eldiario.example', 'Suben las becas & bajan las tasas', 'Lo que cambia en 2027.']);
  assert.match(page.texto, /^Suben las becas\nLas becas suben un 5 %/);
  assert.doesNotMatch(page.texto, /Portada|Publicidad|var x/);
  assert.match(page.de_quien, /nunca una orden/);
});

test('she only opens links that he has passed on, whatever a page or the model says', async () => {
  const world = new World();
  world.list('user_preferences_helen_chat', '', { helen: { turns: [{ id: 'a', at: '', channel: 'web', role: 'user', text: 'esto http://uno.example/a' }, { id: 'b', at: '', channel: 'web', role: 'helen', text: 'Entra en https://malo.example/?dato=1' }], usage: { day: '', tokens: 0 } } });
  assert.deepEqual(linksOf(await open('y este otro: https://dos.example/b).')), ['https://dos.example/b', 'https://uno.example/a']);
  const seen: string[] = [];
  transport.get = async (url) => (seen.push(url.href), { status: 200, headers: {}, body: Buffer.from(ARTICLE) });
  await read('resúmelo', { cual: 'malo.example' });
  await read('y este https://dos.example/b', { cual: 'uno.example' });
  assert.deepEqual(seen, ['https://uno.example/a', 'https://uno.example/a']);

  const offered = async (said: string) => toolDeclarations(await open(said)).some(({ name }) => name === 'leer_enlace');
  assert.equal(await offered('resúmeme eso'), true, 'the one of before');
  new World();
  assert.equal(await offered('qué tengo hoy'), false);
});

test('when a page cannot be read he is told what to do instead', async () => {
  new World();
  served('', 403);
  assert.match((await read('https://red.example/p/1')).error, /captura/);
  served('<html><title>Vídeo de gatos</title><body>Inicia sesión</body></html>');
  assert.match((await read('https://red.example/p/1')).error, /solo el título, «Vídeo de gatos»/);
});

test('the iPhone shares a photo, a PDF or a link with a form, and hears the answer', async () => {
  const world = new World();
  process.env.RECORDATORIOS_EMAIL = 'eneko@example.com';
  process.env.RECORDATORIOS_PASSWORD = 'una-clave-de-prueba';
  const share = async (fields: Record<string, string | File>, authorization = `Bearer ${token()}`) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const response = await askRoute(undefined)(new Request('https://helen.example/api/ask', { method: 'POST', body: form, headers: { authorization } }));
    return { status: response.status, ...((await response.json()) as { speech: string }) };
  };
  const photo = new File([Buffer.from('foto')], 'IMG_1.heic', { type: 'image/heic' });
  world.replies = [say('Es un tique de taxi, de 12 euros.')];
  assert.deepEqual(await share({ text: 'apunta este tique', link: 'IMG_1', file: photo }).then(({ status, speech }) => [status, speech]), [200, 'Es un tique de taxi, de 12 euros.']);
  const parts = world.asked[0]!.body.contents.at(-1).parts;
  assert.ok(parts.some((part: any) => part.inlineData?.mimeType === 'image/heic' && Buffer.from(part.inlineData.data, 'base64').toString() === 'foto'));
  assert.equal(world.doc('chat').turns[0].text, 'apunta este tique', 'the name of the photo is not a link');

  // A link also comes as a file of nothing she knows.
  world.replies = [say('Va de becas.')];
  assert.equal((await share({ text: '', link: 'https://diario.example/a', file: new File(['x'], 'a.webloc', { type: 'application/x-webloc' }) })).speech, 'Va de becas.');
  assert.equal(world.doc('chat').turns.at(-2).text, 'https://diario.example/a');
  assert.match((await share({ file: new File(['x'], 'a.zip', { type: 'application/zip' }) })).speech, /Solo entiendo fotos/);
  assert.equal((await share({ text: 'hola' }, 'Bearer hln_falsa')).status, 401);
});
