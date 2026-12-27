import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  analyzeHtml,
  checkCrossword,
  crosswordStreak,
  localFeed,
  localKind,
  makeCrossword,
  quizOfDay,
  webProposal,
  type LocalItem,
} from '../src/lib/ideasC.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_PC } from '../src/server/docs.ts';
import { headlines } from '../src/server/extras/news.ts';
import { transport } from '../src/server/extras/page.ts';
import { addNews } from '../src/server/hogar.ts';
import {
  addFurniture,
  addLocalItems,
  addPodcastShow,
  answerCrossword,
  answerQuiz,
  ideasCView,
  makeEpisode,
  moveFurniture,
  saveRoom,
  tickIdeasC,
} from '../src/server/ideasC.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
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

/** The web as the tests want it: the address asked for, and what it answers. Anything else is not there. */
const asked: string[] = [];
const real = transport.get;
function web(answer: (url: URL) => string | undefined): void {
  asked.length = 0;
  transport.get = async (url) => {
    asked.push(url.href);
    const body = answer(url);
    return { status: body === undefined ? 404 : 200, headers: {}, body: Buffer.from(body ?? '') };
  };
}
afterEach(() => void (transport.get = real));
const feed = (...items: Array<{ title: string; about?: string; source?: string; at?: string; link?: string }>): string =>
  `<rss><channel><title>Bing</title>${items
    .map(({ title, about = '', source, at = 'Tue, 22 Dec 2026 08:00:00 GMT', link = 'https://example.org/noticia' }) => `<item><title>${title}</title><link>${link}</link><description>${about}</description><pubDate>${at}</pubDate>${source ? `<News:Source>${source}</News:Source>` : ''}</item>`)
    .join('')}</channel></rss>`;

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

test('ideasC: headlines keep who tells them and when, with the real link, and nothing without a date', async () => {
  web(() => feed(
    { title: 'Un robot &amp;quot;dobla&amp;quot; ropa', about: '&lt;b&gt;Lo consigue&lt;/b&gt; en un laboratorio.', source: 'Diario Ejemplo', link: 'http://www.bing.com/news/apiclick.aspx?ref=x&amp;url=https%3a%2f%2fdiario.example%2frobot&amp;c=1' },
    { title: 'Sin fecha', source: 'Otro', at: 'ayer' },
  ));
  assert.deepEqual(await headlines('robótica', MADRID), [
    { title: 'Un robot "dobla" ropa', summary: 'Lo consigue en un laboratorio.', source: 'Diario Ejemplo', url: 'https://diario.example/robot', day: TODAY },
  ]);
  assert.match(asked[0]!, /^https:\/\/www\.bing\.com\/news\/search\?q=rob%C3%B3tica&format=rss/);
});

test('ideasC: an episode has only news with a source, tells nothing twice, and without news there is none', async () => {
  new World();
  const show = await addPodcastShow(await open(), { topic: 'robótica', cadenceDays: 7 });
  web(() => feed());
  await assert.rejects(async () => makeEpisode(await open(), show.id), /no hay episodio/);
  await addNews(await open(), [
    { headline: 'Un robot aprende a doblar ropa', summary: 'Lo ha conseguido en un laboratorio universitario.', topic: 'robótica', source: 'Diario Ejemplo', url: 'https://example.org/robot', at: '2026-12-21T09:00:00Z' },
    { headline: 'Lluvia el fin de semana', summary: 'Sin relación con el tema.', topic: 'tiempo', source: 'Diario Ejemplo', at: '2026-12-21T09:00:00Z' },
  ]);
  web(() => feed({ title: 'Robots en el hospital', about: 'Reparten medicinas.', source: 'Otro Diario' }, { title: 'Una noticia vieja', source: 'Otro Diario', at: 'Mon, 02 Nov 2026 08:00:00 GMT' }));
  const made = await makeEpisode(await open(), show.id);
  assert.deepEqual(made.sources.map(({ headline }) => headline), ['Un robot aprende a doblar ropa', 'Robots en el hospital'], 'only the topic, only recent');
  assert.match(made.script.join('\n'), /Lo cuenta Diario Ejemplo, el 21 de diciembre/);
  assert.equal(ideasCView(await open()).podcast.shows[0]!.nextDay, '2026-12-29', 'cadence moves on');
  await assert.rejects(async () => makeEpisode(await open(), show.id), /nada nuevo/);
  assert.match((await runTool('podcast_tema', { hacer: 'leer' }, await open())).done!, /^Hola, soy Helen\. Esto es Tu pódcast de robótica/);
});

// ---------------------------------------------------------------- room

test('ideasC: room plan clamps, overlaps warn, rug does not, and turning goes both ways', async () => {
  new World();
  await assert.rejects(async () => saveRoom(await open(), { name: 'mi cuarto', widthM: Number.NaN, depthM: 3.5 }), /cuánto mide/, 'the size is not made up');
  const plan = await saveRoom(await open(), { name: 'mi cuarto', widthM: 4, depthM: 3.5 });
  await addFurniture(await open(), plan.id, { kind: 'cama', x: 0, y: 0 });
  await addFurniture(await open(), plan.id, { kind: 'alfombra', x: 0.5, y: 0.5 });
  const withDesk = await addFurniture(await open(), plan.id, { kind: 'escritorio', x: 3.9, y: 3.4 });
  const desk = withDesk.furniture.find(({ kind }) => kind === 'escritorio')!;
  assert.ok(desk.x + desk.w <= 4 && desk.y + desk.d <= 3.5, 'clamped inside the room');
  assert.deepEqual(ideasCView(await open()).rooms[0]!.warnings, [], 'rug under the bed is fine');
  const moved = await moveFurniture(await open(), plan.id, 'Escritorio', { x: 0.2, y: 0.2 });
  assert.equal(moved.furniture.length, 3);
  assert.ok(ideasCView(await open()).rooms[0]!.warnings.some((line) => line.includes('solapan')), 'overlap is named');
  const rot = async () => ideasCView(await open()).rooms[0]!.plan.furniture.find(({ kind }) => kind === 'escritorio')!.rot;
  await runTool('habitacion_3d', { hacer: 'girar', mueble: 'Escritorio' }, await open());
  assert.equal(await rot(), 90);
  await runTool('habitacion_3d', { hacer: 'girar', mueble: 'Escritorio' }, await open());
  assert.equal(await rot(), 0);
});

// ---------------------------------------------------------------- clone a web

test('ideasC: she reads the web and its style sheet, proposes his own version and his AI builds it with his yes', async () => {
  const html = `<!doctype html><html><head><title>Estudio Ejemplo</title><link rel="stylesheet" href="/estilo.css?a=1&amp;b=2"><link rel="icon" href="/x.png"></head>
  <body><header><nav><a href="/">Inicio</a></nav></header><main><section><h1>Hola</h1><article><h2>Proyecto</h2></article></section>
  <form><button>Enviar</button></form></main><footer>Pie</footer></body></html>`;
  const css = 'body{font-family:"Inter",sans-serif;color:#123;background:#f8fafc}h1{color:#112233}.i{font-family:var(--iconos)}';
  const analysis = analyzeHtml(`${html}\n${css}`, '2026-12-22T10:00:00Z');
  assert.equal(analysis.title, 'Estudio Ejemplo');
  assert.ok(analysis.structure.includes('cabecera'));
  assert.deepEqual([analysis.colors, analysis.fonts], [['#112233', '#f8fafc'], ['Inter']], 'a short colour is the long one');
  const proposal = webProposal({ url: 'https://example.org', goal: 'Mi portfolio', analysis });
  assert.match(proposal.notes.join(' '), /No se copia código, textos, imágenes, logotipos ni marcas/);
  assert.ok(proposal.sections.some((section) => section.includes('Formulario')));

  new World();
  web(({ pathname }) => (pathname === '/' ? html : pathname === '/estilo.css' ? css : undefined));
  const seen = await runTool('clonar_web', { hacer: 'mirar', url: 'https://example.org', para_que: 'Mi portfolio' }, await open());
  assert.match(seen.done!, /colores #112233, #f8fafc y letra Inter/);
  assert.deepEqual(asked, ['https://example.org/', 'https://example.org/estilo.css?a=1&b=2']);
  for (const url of ['http://insegura.example', 'https://192.168.1.1/', 'https://localhost/'])
    assert.match(JSON.stringify((await runTool('clonar_web', { hacer: 'mirar', url }, await open())).result), /https|no es una página pública/, url);

  await (await open()).docs.update('pc', NO_PC, () => ({
    devices: { casa: { at: NOW.toISOString(), report: { device: { id: 'casa', name: 'PC de casa', kind: 'sobremesa' as const }, version: '1', projects: ['tfg'], tasks: [], sessions: [], quotas: [], can: [] } } },
    jobs: [],
  }));
  const order = await runTool('clonar_web', { hacer: 'construir', url: 'example.org' }, await open());
  assert.equal(order.ask!.run.tool, 'encargar_ia_ok', 'the same way as any other work for his AI');
  assert.match(order.ask!.detail!, /No copies código.*No publiques ni despliegues nada/s);
});

// ---------------------------------------------------------------- local news

test('ideasC: local news only with source and day; alerts first and past plans drop', async () => {
  const item = (patch: Partial<LocalItem>): LocalItem => ({ id: Math.random().toString(), kind: 'otro', title: 'Cosa', detail: 'Detalle', source: 'Fuente Ejemplo', day: TODAY, at: '2026-12-22T10:00:00Z', ...patch });
  const shown = localFeed(
    [
      item({ kind: 'plan_gratis', title: 'Concierto gratis', eventDay: '2026-12-24' }),
      item({ kind: 'alerta', title: 'Aviso de viento' }),
      item({ kind: 'plan_gratis', title: 'Plan pasado', eventDay: '2026-12-20' }),
      item({ kind: 'restaurante', title: 'Sin fuente', source: '' }),
      item({ kind: 'corte', title: 'Corte de agua', day: '2026-12-21' }),
    ],
    TODAY,
  );
  assert.deepEqual(shown.map(({ title }) => title), ['Aviso de viento', 'Corte de agua', 'Concierto gratis']);
  new World();
  await assert.rejects(async () => addLocalItems(await open(), [{ title: 'Sin fuente', source: '', day: TODAY }]), /Sin fuente y fecha/);
});

test('ideasC: what each piece is about, by its words', () => {
  assert.deepEqual(
    ['Aviso naranja por viento', 'Cortes de tráfico por obras', 'Entrada libre en el museo', 'Abre una taberna en el puerto', 'Dimite el concejal', 'Un recorte de gastos'].map(localKind),
    ['alerta', 'corte', 'plan_gratis', 'restaurante', undefined, undefined],
  );
});

test('ideasC: she looks every day at what is told about where he lives, and at the feeds he reads', async () => {
  const world = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_OWNER_ID: '7' });
  web(({ hostname, searchParams }) =>
    hostname === 'ayto.example'
      ? feed({ title: 'Sin agua en la calle Mayor', link: 'https://ayto.example/agua' })
      : searchParams.get('q')?.includes('cortes')
        ? feed({ title: 'Obras en el centro de Villaejemplo', source: 'Diario Local' }, { title: 'Obras en otra ciudad', source: 'Diario Local' }, { title: 'Obras de Villaejemplo de hace un mes', source: 'Diario Local', at: 'Sun, 22 Nov 2026 08:00:00 GMT' })
        : feed({ title: 'Fiestas en Villaejemplo', source: 'Agenda Local' }),
  );
  const read = async (hacer: string, more = {}, now = NOW) => runTool('novedades_locales', { hacer, ...more }, await open(undefined, now));
  assert.match(JSON.stringify((await read('buscar')).result), /de qué zona/);
  assert.match((await read('fuente', { fuente: 'Ayuntamiento', url: 'https://ayto.example/rss' })).done!, /la miro cada día/);
  const first = await read('zona', { zona: 'Villaejemplo, Gipuzkoa' });
  assert.deepEqual(first.done!.split('\n').map((line) => line.split('.')[0]), ['corte o obra: Obras en el centro de Villaejemplo', 'corte o obra: Sin agua en la calle Mayor', 'plan gratis: Fiestas en Villaejemplo']);
  assert.deepEqual(first.cards!.map((card) => card.kind === 'link' && card.hint), ['Diario Local', 'Ayuntamiento', 'Agenda Local']);

  const tomorrow = new Date(NOW.getTime() + 86_400_000);
  assert.equal(await tickIdeasC(await open()), false, 'today she has already looked');
  assert.equal(await tickIdeasC(await open(undefined, tomorrow)), true);
  assert.equal(world.messages.length, 0, 'nothing new, nothing said');
  web(({ searchParams }) => (searchParams.get('q')?.includes('aviso') ? feed({ title: 'Alerta por viento en Villaejemplo', source: 'Diario Local', at: 'Thu, 24 Dec 2026 07:00:00 GMT' }) : feed()));
  const next = new Date(NOW.getTime() + 2 * 86_400_000);
  await tickIdeasC(await open(undefined, next));
  await tickIdeasC(await open(undefined, next));
  assert.deepEqual(world.messages.map(({ text }) => text.split('\n').at(-1)), ['Alerta por viento en Villaejemplo (Diario Local)']);
  web(() => undefined);
  assert.match(JSON.stringify((await read('buscar', {}, next)).result), /no puedo leer las noticias/);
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

test('ideasC: the due episode is made once, and without news it waits for tomorrow', async () => {
  const world = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_OWNER_ID: '7' });
  await addPodcastShow(await open(), { topic: 'robótica', cadenceDays: 7 });
  web(() => feed());
  assert.equal(await tickIdeasC(await open()), true);
  assert.equal(await tickIdeasC(await open()), false, 'not every fifteen minutes');
  assert.deepEqual([ideasCView(await open()).podcast.shows[0]!.nextDay, world.messages.length], ['2026-12-23', 0]);
  web(() => feed({ title: 'Robots en el hospital', about: 'Reparten medicinas.', source: 'Diario Ejemplo' }));
  const tomorrow = new Date(NOW.getTime() + 86_400_000);
  assert.equal(await tickIdeasC(await open(undefined, tomorrow)), true);
  assert.equal(await tickIdeasC(await open(undefined, tomorrow)), false, 'nothing twice');
  assert.equal(ideasCView(await open()).podcast.episodes.length, 1);
  assert.match(world.messages.at(-1)!.text, /1 pieza con su fuente/);
});

// ---------------------------------------------------------------- switches, levels, actions

test('ideasC: each capacity has its switch; off hides and stops its tools', async () => {
  new World();
  await setFeature(await open(), 'crucigramas', false);
  await setFeature(await open(), 'novedades_locales', false);
  const names = toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!names.includes('crucigrama_diario'));
  assert.ok(!names.includes('novedades_locales'));
  assert.ok(names.includes('quiz_personalidad'), 'the rest goes on');
  const refused = await runTool('crucigrama_diario', { hacer: 'ver' }, await open());
  assert.match((refused.result as { error: string }).error, /apagado/);
});

test('ideasC: Control actions validate and run across the lot', async () => {
  new World();
  assert.ok(actionSchema.safeParse({ action: 'ideasCCrossword', guesses: { h1: 'luna' } }).success);
  assert.ok(!actionSchema.safeParse({ action: 'ideasCRoom', name: 'X', widthM: 0, depthM: 3 }).success);
  const puzzle = makeCrossword(TODAY);
  await act({ action: 'ideasCCrossword', guesses: { [puzzle.entries[0]!.id]: puzzle.entries[0]!.answer } }, await open());
  const quiz = quizOfDay(TODAY);
  await act({ action: 'ideasCQuiz', answers: Object.fromEntries(quiz.questions.map(({ id }) => [id, 'explorador' as const])) }, await open());
  web(({ hostname }) => (hostname === 'example.org' ? '<title>Ejemplo</title><main></main>' : feed()));
  await act({ action: 'ideasCPodcast', topic: 'cine', cadenceDays: 14 }, await open());
  await act({ action: 'ideasCRoom', name: 'salón', widthM: 5, depthM: 4 }, await open());
  await act({ action: 'ideasCRoomPiece', kind: 'sofa' }, await open());
  await act({ action: 'ideasCWeb', url: 'https://example.org' }, await open());
  await act({ action: 'ideasCLocal', area: 'mi pueblo' }, await open());
  await act({ action: 'ideasCTour', step: 3 }, await open());
  const view = ideasCView(await open());
  assert.equal(view.crossword.progress?.solved.length, 1);
  assert.equal(view.quiz.result?.profile, 'explorador');
  assert.equal(view.podcast.shows[0]?.topic, 'cine');
  assert.equal(view.rooms[0]?.plan.furniture[0]?.kind, 'sofa');
  assert.equal(view.webs[0]?.url, 'https://example.org/');
  assert.equal(view.local.area, 'mi pueblo');
  assert.equal(view.tour.progress?.step, 3);
});
