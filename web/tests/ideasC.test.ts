import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeHtml,
  checkCrossword,
  creationOrderText,
  crosswordStreak,
  localFeed,
  makeCrossword,
  podcastRss,
  quizOfDay,
  VIDEO_TEMPLATES,
  webProposal,
  yearProposal,
  type LocalItem,
} from '../src/lib/ideasC.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { addNews } from '../src/server/hogar.ts';
import {
  addFurniture,
  addLocalItems,
  addPodcastShow,
  answerCrossword,
  answerQuiz,
  createOrder,
  delegateCreation,
  ideasCView,
  makeEpisode,
  moveFurniture,
  saveRoom,
  saveYear,
  tickIdeasC,
} from '../src/server/ideasC.ts';
import { NO_INICIATIVA } from '../src/server/iniciativa.ts';
import { setLevel } from '../src/server/permisos.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
const TODAY = '2026-12-22';
async function open(
  said = 'crucigrama quiz podcast selfie video bailando resumen instagram habitacion 3d clonar web novedades cerca tour',
  now = NOW,
): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}
const queue = async () => (await open()).docs.read('iniciativa', NO_INICIATIVA).helenQueue;

// ---------------------------------------------------------------- crossword

test('ideasC: crossword generator crosses words consistently, same puzzle all day, themed rotation', () => {
  for (const theme of ['cocina', 'espacio', 'musica', 'naturaleza', 'deporte', 'tecnologia']) {
    for (let offset = 0; offset < 60; offset++) {
      const day = new Date(Date.UTC(2027, 0, 1 + offset)).toISOString().slice(0, 10);
      const puzzle = makeCrossword(day, theme);
      assert.ok(puzzle.entries.length >= 8, `${theme} ${day}: ${puzzle.entries.length} entries`);
      const cells = new Map<string, string>();
      for (const entry of puzzle.entries) {
        assert.equal(entry.length, entry.answer.length);
        [...entry.answer].forEach((letter, i) => {
          const row = entry.row + (entry.dir === 'v' ? i : 0);
          const col = entry.col + (entry.dir === 'h' ? i : 0);
          assert.equal(puzzle.grid[row]![col], '.');
          const key = `${row},${col}`;
          if (cells.has(key)) assert.equal(cells.get(key), letter, 'crossings agree');
          cells.set(key, letter);
        });
      }
    }
  }
  assert.deepEqual(makeCrossword(TODAY), makeCrossword(TODAY), 'deterministic per day');
  assert.notEqual(makeCrossword(TODAY).theme, makeCrossword('2026-12-23').theme, 'theme rotates daily');
  const puzzle = makeCrossword(TODAY);
  const guesses = Object.fromEntries(puzzle.entries.map(({ id, answer }) => [id, answer.toLowerCase()]));
  assert.equal(checkCrossword(puzzle, guesses).done, true);
  assert.equal(crosswordStreak(['2026-12-20', '2026-12-21', TODAY], TODAY), 3);
  assert.equal(crosswordStreak(['2026-12-20', '2026-12-21'], TODAY), 2, 'today still open keeps the streak');
});

test('ideasC: crossword played and tracked; answers hidden in the view until done or revealed', async () => {
  new World();
  const view = ideasCView(await open());
  assert.ok(view.crossword.puzzle.entries.every((entry) => entry.answer === undefined), 'no answers leak');
  const puzzle = makeCrossword(TODAY);
  const first = puzzle.entries[0]!;
  const partial = await answerCrossword(await open(), { [first.id]: first.answer.toLowerCase() });
  assert.deepEqual(partial.right, [first.id]);
  assert.equal(partial.done, false);
  const all = Object.fromEntries(puzzle.entries.map(({ id, answer }) => [id, answer]));
  const done = await answerCrossword(await open(), all);
  assert.equal(done.done, true);
  assert.equal(done.streak, 1);
  assert.ok(ideasCView(await open()).crossword.puzzle.entries.every((entry) => entry.answer), 'answers shown once done');
  const seen = await runTool('crucigrama_diario', { hacer: 'ver' }, await open());
  assert.match(seen.done!, /Crucigrama de hoy/);
});

// ---------------------------------------------------------------- quiz

test('ideasC: daily quiz is five own questions, result with history, never a diagnosis', async () => {
  new World();
  const quiz = quizOfDay(TODAY);
  assert.equal(quiz.questions.length, 5);
  assert.deepEqual(quizOfDay(TODAY), quiz, 'same quiz all day');
  await assert.rejects(async () => answerQuiz(await open(), { [quiz.questions[0]!.id]: 'creador' }), /Faltan respuestas/);
  const answers = Object.fromEntries(quiz.questions.map(({ id }) => [id, 'creador' as const]));
  const result = await answerQuiz(await open(), answers);
  assert.equal(result.profile, 'creador');
  assert.equal(result.scores.creador, 5);
  const view = ideasCView(await open());
  assert.equal(view.quiz.result?.profile, 'creador');
  assert.match(view.quiz.historyText, /1 quiz hecho: creador 1/);
  const seen = await runTool('quiz_personalidad', { hacer: 'ver' }, await open());
  assert.match(seen.done!, /no un diagnóstico/);
});

// ---------------------------------------------------------------- podcast

test('ideasC: podcast scripted only from sourced news, RSS honest about audio, delegation when empty', async () => {
  new World();
  const show = await addPodcastShow(await open(), { topic: 'robótica', cadenceDays: 7, minutes: 5 });
  const empty = await makeEpisode(await open(), show.id);
  assert.match(empty.delegated!, /encargado a Helen/);
  assert.equal((await queue()).length, 1);
  assert.match((await queue())[0]!.what, /Sin fuente y fecha no vale/);

  await addNews(await open(), [
    { headline: 'Un robot aprende a doblar ropa', summary: 'Lo ha conseguido en un laboratorio universitario.', topic: 'robótica', source: 'Diario Ejemplo', url: 'https://example.org/robot', at: '2026-12-21T09:00:00Z' },
    { headline: 'Lluvia el fin de semana', summary: 'Sin relación con el tema.', topic: 'tiempo', source: 'Diario Ejemplo', at: '2026-12-21T09:00:00Z' },
  ]);
  const made = await makeEpisode(await open(), show.id);
  assert.ok(made.episode);
  assert.equal(made.episode!.sources.length, 1, 'only the topic piece, with source');
  assert.match(made.episode!.script.join('\n'), /Lo cuenta Diario Ejemplo, el 2026-12-21/);
  assert.equal(ideasCView(await open()).podcast.shows[0]!.nextDay, '2026-12-29', 'cadence moves on');
  const rss = podcastRss(show, [made.episode!]);
  assert.match(rss, /<rss version="2\.0">/);
  assert.match(rss, /sin audio/, 'script-only episode says so');
  assert.ok(!rss.includes('<enclosure'), 'no faked audio file');
  const withAudio = podcastRss(show, [{ ...made.episode!, audioUrl: 'https://example.org/ep.mp3' }]);
  assert.match(withAudio, /<enclosure url="https:\/\/example\.org\/ep\.mp3"/);
});

// ---------------------------------------------------------------- creation: games and videos

test('ideasC: eight video templates and selfie/christmas games; consent and photo gate the delegation', async () => {
  assert.deepEqual(
    VIDEO_TEMPLATES.map(({ id }) => id),
    ['baile', 'ventisca', 'pelicula90', 'tomas_falsas', 'ballet', 'regalo', 'rave', 'rehacer'],
  );
  new World();
  const order = await createOrder(await open(), { kind: 'video', template: 'baile' });
  await assert.rejects(async () => delegateCreation(await open(), order.id, true), /falta tu foto/);
  const withPhoto = await createOrder(await open(), { kind: 'juego_selfie', template: 'portada', inputRef: 'Drive: selfie.jpg' });
  await assert.rejects(async () => delegateCreation(await open(), withPhoto.id), /tu sí para usar esa foto/);
  assert.equal((await queue()).length, 0, 'nothing delegated without consent');
  const out = await delegateCreation(await open(), withPhoto.id, true);
  assert.equal(out.order.status, 'encargado_helen');
  const orderText = (await queue())[0]!.what;
  assert.match(orderText, /No lo subas a ningún tercero sin su sí expreso/);
  assert.match(orderText, /No publiques nada ni gastes dinero sin su sí/);
  assert.match(creationOrderText(out.order), /revista inventada/);
});

test('ideasC: creation by voice asks first; only his yes delegates, gallery keeps the result', async () => {
  new World();
  const asked = await runTool('video_generado', { hacer: 'crear', plantilla: 'ventisca', entrada: 'Drive: foto.jpg' }, await open());
  assert.ok(asked.ask, 'asks before delegating');
  assert.match(asked.ask!.detail!, /no se sube a ningún tercero/);
  assert.equal((await queue()).length, 0);
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /cola de Helen/);
  assert.equal((await queue()).length, 1);
  const gallery = await runTool('video_generado', { hacer: 'galeria' }, await open());
  assert.match(gallery.done!, /ventisca|Ventisca|encargado_helen/);
  const christmas = await runTool('juego_selfie', { hacer: 'crear', plantilla: 'postal', entrada: 'Drive: familia.jpg', que: 'Saludo: zorionak' }, await open());
  assert.ok(christmas.ask);
  await runApproved(christmas.ask!.run, await open());
  assert.match((await queue()).at(-1)!.what, /postal de Navidad/i);
});

// ---------------------------------------------------------------- Instagram year

test('ideasC: year in Instagram from counted data only; publish asks and never happens alone', async () => {
  new World();
  const partial = await saveYear(await open(), { year: 2026, posts: 42 });
  assert.ok(yearProposal(partial).missing.length >= 2, 'missing data is named');
  await assert.rejects(
    async () => runTool('resumen_instagram', { hacer: 'publicar' }, await open()).then((out) => {
      if ((out.result as { error?: string }).error) throw new Error((out.result as { error: string }).error);
      return out;
    }),
    /falta/,
  );
  await saveYear(await open(), { topMoments: ['el viaje a Lisboa', 'el concierto'], themes: ['piano', 'montaña'], reels: 12, stories: 80 });
  const proposal = await runTool('resumen_instagram', { hacer: 'propuesta' }, await open());
  assert.match(proposal.done!, /42 publicaciones, 12 reels, 80 historias/);
  assert.match(proposal.done!, /Publicar solo con tu sí/);
  const asked = await runTool('resumen_instagram', { hacer: 'publicar' }, await open());
  assert.ok(asked.ask);
  assert.equal((await queue()).length, 0, 'nothing published or delegated before his yes');
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /Publica exactamente esta propuesta aprobada/);
  const gather = await runTool('resumen_instagram', { hacer: 'reunir', cuenta: '@ejemplo', ano: 2026 }, await open());
  assert.match(gather.done!, /encargado a Helen/);
  assert.match((await queue()).at(-1)!.what, /No publiques nada/);
});

// ---------------------------------------------------------------- room

test('ideasC: room plan clamps, overlaps warn, rug does not, photo order needs his yes', async () => {
  new World();
  const plan = await saveRoom(await open(), { name: 'mi cuarto', widthM: 4, depthM: 3.5, photoRef: 'Drive: cuarto.jpg', consent: true });
  await addFurniture(await open(), plan.id, { kind: 'cama', x: 0, y: 0 });
  await addFurniture(await open(), plan.id, { kind: 'alfombra', x: 0.5, y: 0.5 });
  const withDesk = await addFurniture(await open(), plan.id, { kind: 'escritorio', x: 3.9, y: 3.4 });
  const desk = withDesk.furniture.find(({ kind }) => kind === 'escritorio')!;
  assert.ok(desk.x + desk.w <= 4 && desk.y + desk.d <= 3.5, 'clamped inside the room');
  const view = ideasCView(await open());
  assert.deepEqual(view.rooms[0]!.warnings, [], 'rug under the bed is fine');
  const moved = await moveFurniture(await open(), plan.id, 'Escritorio', { x: 0.2, y: 0.2 });
  assert.ok(moved.furniture.length === 3);
  assert.ok(ideasCView(await open()).rooms[0]!.warnings.some((line) => line.includes('solapan')), 'overlap is named');
  const asked = await runTool('habitacion_3d', { hacer: 'foto', habitacion: plan.id }, await open());
  assert.ok(asked.ask);
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /cola de Helen/);
  assert.match((await queue()).at(-1)!.what, /foto realista de esta habitación reordenada/);
  assert.match((await queue()).at(-1)!.what, /No lo subas a ningún tercero/);
});

// ---------------------------------------------------------------- clone a web

test('ideasC: web analysis reads structure and style only; proposal is her own, build asks first', async () => {
  const html = `<!doctype html><html><head><title>Estudio Ejemplo</title><style>body{font-family:Inter, sans-serif;color:#112233;background:#f8fafc}h1{color:#112233}</style></head>
  <body><header><nav><a href="/">Inicio</a></nav></header><main><section><h1>Hola</h1><article><h2>Proyecto</h2></article></section>
  <form><button>Enviar</button></form></main><footer>Pie</footer></body></html>`;
  const analysis = analyzeHtml(html, 'el', '2026-12-22T10:00:00Z');
  assert.equal(analysis.title, 'Estudio Ejemplo');
  assert.ok(analysis.structure.includes('cabecera'));
  assert.ok(analysis.colors.includes('#112233'));
  assert.deepEqual(analysis.fonts, ['Inter']);
  const proposal = webProposal({ url: 'https://example.org', goal: 'Mi portfolio', analysis });
  assert.match(proposal.notes.join(' '), /No se copia código, textos, imágenes, logotipos ni marcas/);
  assert.ok(proposal.sections.some((section) => section.includes('Formulario')));

  new World();
  await runTool('clonar_web', { hacer: 'guardar', url: 'https://example.org', para_que: 'Mi portfolio' }, await open());
  const analyzed = await runTool('clonar_web', { hacer: 'analizar', html }, await open());
  assert.match(analyzed.done!, /Propuesta propia/);
  const asked = await runTool('clonar_web', { hacer: 'construir' }, await open());
  assert.ok(asked.ask);
  assert.equal((await queue()).length, 0);
  await runApproved(asked.ask!.run, await open());
  assert.match((await queue())[0]!.what, /en una rama/);
  assert.match((await queue())[0]!.what, /No despliegues ni publiques sin su sí/);
  const refused = await runTool('clonar_web', { hacer: 'guardar', url: 'http://insegura.example' }, await open());
  assert.match((refused.result as { error: string }).error, /https/);
});

// ---------------------------------------------------------------- local news

test('ideasC: local news only with source and day; alerts first, past plans drop, search delegates', async () => {
  const item = (patch: Partial<LocalItem>): LocalItem => ({
    id: Math.random().toString(),
    kind: 'otro',
    title: 'Cosa',
    detail: 'Detalle',
    source: 'Fuente Ejemplo',
    day: TODAY,
    from: 'helen',
    at: '2026-12-22T10:00:00Z',
    ...patch,
  });
  const feed = localFeed(
    [
      item({ kind: 'plan_gratis', title: 'Concierto gratis', eventDay: '2026-12-24' }),
      item({ kind: 'alerta', title: 'Aviso de viento' }),
      item({ kind: 'plan_gratis', title: 'Plan pasado', eventDay: '2026-12-20' }),
      item({ kind: 'restaurante', title: 'Sin fuente', source: '' }),
      item({ kind: 'corte', title: 'Corte de agua', day: '2026-12-21' }),
    ],
    TODAY,
  );
  assert.deepEqual(feed.map(({ title }) => title), ['Aviso de viento', 'Corte de agua', 'Concierto gratis']);

  new World();
  await assert.rejects(async () => addLocalItems(await open(), [{ title: 'Sin fuente', source: '', day: TODAY }]), /Sin fuente y fecha/);
  const items = await addLocalItems(await open(), [
    { kind: 'restaurante', title: 'Bar nuevo en la plaza', detail: 'Abrió ayer.', source: 'Diario Local', day: TODAY, url: 'https://example.org/bar' },
  ]);
  assert.equal(items.length, 1);
  await runTool('novedades_locales', { hacer: 'zona', zona: 'mi barrio' }, await open());
  await runTool('novedades_locales', { hacer: 'fuente', fuente: 'Ayuntamiento', url: 'https://example.org/avisos' }, await open());
  const searched = await runTool('novedades_locales', { hacer: 'buscar' }, await open());
  assert.match(searched.done!, /encargadas a Helen/);
  assert.match((await queue()).at(-1)!.what, /Ayuntamiento/);
  assert.match((await queue()).at(-1)!.what, /Sin fuente y fecha no vale/);
  const seen = await runTool('novedades_locales', { hacer: 'ver' }, await open());
  assert.match(seen.done!, /Lo cuenta Diario Local, el 2026-12-22/);
});

// ---------------------------------------------------------------- tour and tick

test('ideasC: tour walks her capacities with face and voice lines, progress kept', async () => {
  new World();
  const start = await runTool('tour_capacidades', { hacer: 'empezar' }, await open());
  assert.match(start.done!, /Paso 1 de 10/);
  const next = await runTool('tour_capacidades', { hacer: 'siguiente' }, await open());
  assert.match(next.done!, /Paso 2 de 10/);
  assert.equal(ideasCView(await open()).tour.progress?.step, 1);
  assert.ok(ideasCView(await open()).tour.steps.every(({ face, say }) => face && say.length > 10));
});

test('ideasC: heartbeat makes the due episode once and refreshes local news weekly', async () => {
  new World();
  const show = await addPodcastShow(await open(), { topic: 'robótica', cadenceDays: 7 });
  await addNews(await open(), [
    { headline: 'Robots en el hospital', summary: 'Ayudan a repartir medicinas.', topic: 'robótica', source: 'Diario Ejemplo', at: '2026-12-22T08:00:00Z' },
  ]);
  await runTool('novedades_locales', { hacer: 'zona', zona: 'mi barrio' }, await open());
  assert.equal(await tickIdeasC(await open()), true);
  assert.equal(ideasCView(await open()).podcast.episodes.length, 1);
  assert.ok(show.id);
  const before = (await queue()).length;
  assert.equal(await tickIdeasC(await open()), false, 'nothing twice');
  assert.equal((await queue()).length, before);
});

// ---------------------------------------------------------------- switches, levels, actions

test('ideasC: each capacity has its switch; off hides and stops its tools', async () => {
  new World();
  await setFeature(await open(), 'crucigramas', false);
  await setFeature(await open(), 'videos_generados', false);
  await setFeature(await open(), 'novedades_locales', false);
  const names = toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!names.includes('crucigrama_diario'));
  assert.ok(!names.includes('video_generado'));
  assert.ok(!names.includes('novedades_locales'));
  assert.ok(names.includes('quiz_personalidad'), 'the rest goes on');
  const refused = await runTool('crucigrama_diario', { hacer: 'ver' }, await open());
  assert.match((refused.result as { error: string }).error, /apagado/);
});

test('ideasC: permission levels: delegating to Helen in nunca blocks videos and Instagram', async () => {
  new World();
  await setLevel(await open(), 'helen', 'nunca');
  const refused = await runTool('video_generado', { hacer: 'crear', plantilla: 'baile', entrada: 'Drive: foto.jpg' }, await open());
  assert.match((refused.result as { error: string }).error, /nunca/);
  assert.equal((await queue()).length, 0);
});

test('ideasC: Control actions validate and run across the lot', async () => {
  new World();
  assert.ok(actionSchema.safeParse({ action: 'ideasCCrossword', guesses: { h1: 'luna' } }).success);
  assert.ok(!actionSchema.safeParse({ action: 'ideasCRoom', name: 'X', widthM: 0, depthM: 3 }).success);
  const puzzle = makeCrossword(TODAY);
  await act({ action: 'ideasCCrossword', guesses: { [puzzle.entries[0]!.id]: puzzle.entries[0]!.answer } }, await open());
  const quiz = quizOfDay(TODAY);
  await act({ action: 'ideasCQuiz', answers: Object.fromEntries(quiz.questions.map(({ id }) => [id, 'explorador' as const])) }, await open());
  await act({ action: 'ideasCPodcast', topic: 'cine', cadenceDays: 14, minutes: 8 }, await open());
  await act({ action: 'ideasCCreation', kind: 'video', template: 'rave', inputRef: 'Drive: foto.jpg', consent: true }, await open());
  await act({ action: 'ideasCYear', year: 2026, posts: 10, topMoments: ['un viaje'], themes: ['cine'] }, await open());
  await act({ action: 'ideasCRoom', name: 'salón', widthM: 5, depthM: 4 }, await open());
  await act({ action: 'ideasCRoomPiece', kind: 'sofa' }, await open());
  await act({ action: 'ideasCWeb', url: 'https://example.org' }, await open());
  await act({ action: 'ideasCLocal', area: 'mi pueblo' }, await open());
  await act({ action: 'ideasCTour', step: 3 }, await open());
  const view = ideasCView(await open());
  assert.equal(view.crossword.progress?.solved.length, 1);
  assert.equal(view.quiz.result?.profile, 'explorador');
  assert.equal(view.podcast.shows[0]?.topic, 'cine');
  assert.equal(view.creations[0]?.status, 'encargado_helen');
  assert.equal(view.year?.summary.posts, 10);
  assert.equal(view.rooms[0]?.plan.furniture[0]?.kind, 'sofa');
  assert.equal(view.webs[0]?.url, 'https://example.org');
  assert.equal(view.local.area, 'mi pueblo');
  assert.equal(view.tour.progress?.step, 3);
  assert.ok(view.missing.some((line) => line.includes('nunca sola') || line.includes('solo con tu sí')));
});
