import assert from 'node:assert/strict';
import { test } from 'node:test';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { all, NOW, read, token, World } from './fakes.ts';

async function open(said = 'mi serie'): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: NOW, timeZone: 'Europe/Madrid', said });
}
/** What he hears after one use of the tool. */
async function run(args: object, ctx?: Context): Promise<string> {
  const { done, result } = await runTool('biblioteca', args, ctx ?? (await open()));
  return done ?? (result as { error?: string }).error ?? JSON.stringify(result);
}
const note = (...obras: object[]) => run({ hacer: 'apuntar', obras });
const fields = (world: World, title: string) => {
  const { mediaType, mediaStatus, mediaSeasonEpisode } = world.titled(title)!;
  return [mediaType, mediaStatus, mediaSeasonEpisode];
};

function shelf(): World {
  const world = new World();
  world.list('biblioteca_vida', 'Biblioteca de vida', { listType: 'library' });
  world.sections.set('sec_libros', { id: 'sec_libros', listId: 'biblioteca_vida', name: 'Libros', version: 1 });
  const put = (title: string, mediaType: string, mediaStatus: string, extra = {}) => world.add(title, { categoryId: 'biblioteca_vida', mediaType, mediaStatus, created_at: `2026-1${world.tasks.size % 3}-01T10:00:00.000Z`, ...extra });
  put('Severance', 'series', 'in_progress', { mediaSeasonEpisode: 'T2 E4' });
  put('The Bear', 'series', 'want_to_watch', { mediaRecommendedBy: 'Maider', mediaPlatform: 'Disney+' });
  put('Dune: parte dos', 'movie', 'want_to_watch');
  put('El problema de los tres cuerpos', 'book', 'in_progress', { mediaSeasonEpisode: 'Pág. 140 / 408' });
  put('Sapiens', 'book', 'completed', { mediaRating: 4, completionHistory: [Date.parse('2026-03-03T10:00:00Z')] });
  return world;
}

test('where he is, said in any of his ways', async () => {
  const world = shelf();
  assert.equal(await note({ titulo: 'Severance', temporada: 2, capitulo: 6 }), 'Apuntado: Severance, por el capítulo 6 de la temporada 2.');
  assert.equal(await note({ titulo: 'severance', mas: 2 }), 'Apuntado: Severance, por el capítulo 8 de la temporada 2.');
  assert.equal(await note({ titulo: 'Severance', capitulo: 9 }), 'Apuntado: Severance, por el capítulo 9 de la temporada 2.');
  assert.deepEqual(fields(world, 'Severance'), ['series', 'in_progress', 'T2 E9']);
  assert.equal(await note({ titulo: 'Severance', temporada: 3 }), 'Apuntado: Severance, por la temporada 3.', 'a new season starts from its beginning');

  assert.equal(await note({ titulo: 'los tres cuerpos', pagina: 200 }), 'Apuntado: El problema de los tres cuerpos, por la página 200.');
  assert.deepEqual(fields(world, 'El problema de los tres cuerpos'), ['book', 'in_progress', 'Pág. 200 / 408'], 'how long it is stays');
  assert.equal(await note({ titulo: 'los tres cuerpos', pagina: 408 }), 'Apuntado: El problema de los tres cuerpos, leído.');
});

test('what he wants to see goes to the library, once and with who told him', async () => {
  const world = shelf();
  assert.equal(await note({ titulo: 'Dune', tipo: 'pelicula' }, { titulo: 'el nombre del viento', tipo: 'libro', recomienda: 'Ane' }), 'Apuntado: Dune, por ver; El nombre del viento, por leer.', '«Dune: parte dos» is another one');
  const book = world.titled('El nombre del viento')!;
  assert.deepEqual([book.categoryId, book.sectionId, book.mediaRecommendedBy], ['biblioteca_vida', 'sec_libros', 'Ane']);
  assert.equal(await note({ titulo: 'the bear', tipo: 'serie', estado: 'pendiente' }), 'The Bear ya la tenías por ver.');
  assert.equal([...world.tasks.values()].filter(({ title }) => title === 'The Bear').length, 1);

  // Another thing with the same name: the book is not the film.
  assert.equal(await note({ titulo: 'Dune', tipo: 'libro' }), 'Apuntado: Dune, por leer.');
  assert.equal([...world.tasks.values()].filter(({ title }) => title === 'Dune').length, 2);
});

test('finished with its stars and its day, and not ticked off', async () => {
  const world = shelf();
  assert.equal(await note({ titulo: 'Dune parte dos', estado: 'terminado', estrellas: 5, comentario: 'mejor que la primera' }), 'Apuntado: Dune: parte dos, vista, 5 estrellas.');
  const film = world.titled('Dune: parte dos')!;
  assert.deepEqual([film.status, film.mediaStatus, film.mediaRating, film.mediaNotes, film.completionHistory], ['pending', 'completed', 5, 'mejor que la primera', [NOW.getTime()]]);
  assert.equal(await run({ hacer: 'ver', titulo: 'dune parte dos' }), 'Dune: parte dos la terminaste hoy, con 5 estrellas.');
  // "No, todavía no la he acabado."
  await note({ titulo: 'Dune parte dos', estado: 'a_medias' });
  assert.deepEqual(world.titled('Dune: parte dos')!.completionHistory, []);

  assert.equal(await run({ hacer: 'apuntar', cuando: 'el sábado', obras: [{ titulo: 'The Bear', estado: 'favorito' }] }), 'Apuntado: The Bear, favorita.');
  assert.equal(await run({ hacer: 'ver', tipo: 'serie', cuando: 'este mes' }), 'Este mes has terminado The Bear, favorita.');
  assert.equal(await run({ hacer: 'ver', tipo: 'libro', estado: 'terminado', cuando: 'este año' }), 'Este año has terminado Sapiens, leído, 4 estrellas.');
  assert.equal(await run({ hacer: 'ver', tipo: 'libro', estado: 'terminado', cuando: 'este mes' }), 'No tienes ningún libro terminado este mes.');
});

test('what he is watching and what is waiting', async () => {
  shelf();
  assert.equal(await run({ hacer: 'ver' }), 'Vas por el capítulo 4 de la temporada 2 de Severance y por la página 140 de El problema de los tres cuerpos. Pendiente tienes 2 cosas: Dune: parte dos y The Bear.');
  assert.equal(await run({ hacer: 'ver', tipo: 'serie', estado: 'pendiente' }), 'Por ver tienes The Bear.');
  assert.equal(await run({ hacer: 'ver', titulo: 'the bear' }), 'The Bear la tienes por ver, en Disney+, te la recomendó Maider.');
  assert.equal(await run({ hacer: 'ver', tipo: 'pelicula', estado: 'a_medias' }), 'No tienes ninguna película a medias.');
  assert.match(await run({ hacer: 'ver', titulo: 'Juego de Tronos' }), /no hay nada que se parezca a «Juego de Tronos»\. A medias tiene: Severance/);

  const { cards } = await runTool('biblioteca', { hacer: 'ver', titulo: 'severance' }, await open());
  assert.deepEqual(cards, [{ kind: 'lines', title: 'Severance', lines: [{ name: 'Severance', note: 'Serie, a medias', value: 'T2 E4' }], place: 'lista:biblioteca_vida' }]);
});

test('an account without a library gets the same the app would make', async () => {
  const world = new World();
  assert.equal(await note({ titulo: 'Severance', tipo: 'serie', temporada: 1, capitulo: 3 }), 'Apuntado: Severance, por el capítulo 3 de la temporada 1.');
  assert.equal(world.lists.get('biblioteca_vida')!.listType, 'library');
  assert.equal(world.titled('Severance')!.categoryId, 'biblioteca_vida');

  // Another one that has a list only for that.
  const other = new World();
  other.list('l1', 'Series y pelis');
  await note({ titulo: 'Severance', tipo: 'serie' });
  assert.equal(other.titled('Severance')!.categoryId, 'l1');
  assert.equal(other.lists.has('biblioteca_vida'), false);
});

test('it is taken back like everything else, and it is found in everything of his', async () => {
  const world = shelf();
  const turn = async (text: string) => read(await all(talk({ request: { text }, store: await (async () => { const store = new RemoteStore(token()); await store.load(); return store; })(), channel: 'web', timeZone: 'Europe/Madrid', now: NOW }))).text;
  assert.equal(await turn('¿qué serie estoy viendo?'), 'Vas por el capítulo 4 de la temporada 2 de Severance.', 'without asking the model');
  assert.equal(await turn('por dónde iba en severance'), 'De Severance vas por el capítulo 4 de la temporada 2.');
  assert.equal(world.asked.length, 0);

  const ctx = await open();
  await runTool('biblioteca', { hacer: 'apuntar', obras: [{ titulo: 'Severance', capitulo: 7 }] }, ctx);
  await ctx.tasks.revert(ctx.tasks.undo());
  assert.deepEqual(fields(world, 'Severance'), ['series', 'in_progress', 'T2 E4']);
  const { result } = await runTool('buscar_en_todo', { que: 'sapiens' }, await open());
  assert.match(JSON.stringify(result), /el 3 de marzo: Sapiens, leído, 4 estrellas, libro/);
  assert.doesNotMatch(JSON.stringify(result), /tareas_y_citas/);
});

test('it is only offered when it may be about that', async () => {
  shelf();
  const offered = async (said: string) => toolDeclarations(await open(said)).some(({ name }) => name === 'biblioteca');
  for (const said of ['he visto dos capítulos más', 'voy por el 6 de severance', 'me han recomendado un libro', 'qué puedo ver esta noche', 'apúntame la peli esa de los aliens']) assert.equal(await offered(said), true, said);
  for (const said of ['press banca 3 series de 10', 'recuérdame comprar el pan', 'qué tengo mañana']) assert.equal(await offered(said), false, said);
});
