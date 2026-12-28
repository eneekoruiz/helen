import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanVisual,
  correlate,
  CULTURE,
  gameRight,
  gameStats,
  habitStrength,
  LESSONS,
  levelOf,
  missionsFor,
  noteGap,
  openGaps,
  pickGame,
  sayCorrelation,
  schedule,
  suspectedGaps,
  visualText,
  xpForLevel,
} from '../src/lib/profesor.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, say, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
async function open(said = 'preguntas, profesora, lagunas, juego, lección y práctica', now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}
const run = async (tool: string, args: object, ctx?: Context) => runTool(tool, args, ctx ?? (await open()));
const said = async (tool: string, args: object, ctx?: Context): Promise<string> => {
  const { done, result } = await run(tool, args, ctx);
  return done ?? (result as { error?: string }).error ?? JSON.stringify(result);
};

// ---------------------------------------------------------------- pure sums

test('point 64: a lucky or hedged right answer does not count as known', () => {
  assert.deepEqual(schedule(undefined, 0, true, 'seguro'), { step: 0, dueIn: 1, confirmations: 1, known: false }, 'right the first time comes back tomorrow');
  assert.equal(schedule(2, 2, true, 'dudando').dueIn, 1, 'unsure sends it back to tomorrow however far it had got');
  assert.equal(schedule(2, 2, true, 'sin_decir').known, false);
  assert.deepEqual(schedule(3, 3, true, 'seguro'), { step: 4, dueIn: null, confirmations: 4, known: true }, 'learnt after the last interval, confirmed');
  assert.equal(schedule(3, 0, true, 'seguro').dueIn, 16, 'without two confident rights it waits at the last interval');
  assert.equal(schedule(1, 1, false, 'seguro').confirmations, 0, 'a miss wipes the confirmations');
});

test('point 7: gaps keep related topics, priority, and suspected similar gaps that ask first', () => {
  let n = 0;
  const made = { id: () => `g${++n}`, at: '2026-12-22T10:00:00Z', subject: 'Redes', topic: 'Subnetting', related: ['Máscaras', 'CIDR'] };
  let gaps = noteGap([], made, 'fallo');
  gaps = noteGap(gaps, made, 'dudando');
  const [gap] = openGaps(gaps);
  assert.equal(gap!.topic, 'Subnetting');
  assert.deepEqual(gap!.related, ['Máscaras', 'CIDR']);
  assert.deepEqual(suspectedGaps(gaps).map(({ topic }) => topic), ['Máscaras', 'CIDR'], 'related and untested: suspected, not asserted');
  // Checked and right, sure of himself: the suspicion goes away.
  gaps = noteGap(gaps, { ...made, topic: 'Máscaras', related: [] }, 'seguro');
  assert.deepEqual(suspectedGaps(gaps).map(({ topic }) => topic), ['CIDR']);
  // Checked and wrong: it becomes a real gap.
  gaps = noteGap(gaps, { ...made, topic: 'CIDR', related: [] }, 'fallo');
  assert.equal(openGaps(gaps).length, 2);
  // Confident rights clearly outnumbering the fails close a gap.
  for (let i = 0; i < 5; i++) gaps = noteGap(gaps, { ...made, related: [] }, 'seguro');
  assert.equal(openGaps(gaps).find(({ topic }) => topic === 'Subnetting'), undefined);
});

test('point 43: visual explanations are bounded data, drawn or said, never external images', () => {
  const table = cleanVisual({ kind: 'tabla', title: 'Capas', columns: ['Capa', 'Ejemplo'], rows: [['Red', 'IP'], ['Transporte', 'TCP', 'extra']] });
  assert.deepEqual(table, { kind: 'tabla', title: 'Capas', columns: ['Capa', 'Ejemplo'], rows: [['Red', 'IP'], ['Transporte', 'TCP']] });
  assert.match(visualText(table!), /Capa \| Ejemplo\nRed \| IP/);
  const diagram = cleanVisual({
    kind: 'diagrama',
    title: 'Petición',
    nodes: [{ id: 'a', label: 'Navegador' }, { id: 'b', label: 'Servidor' }],
    edges: [{ from: 'a', to: 'b', label: 'pide' }, { from: 'a', to: 'fantasma' }],
  });
  assert.equal(diagram?.kind === 'diagrama' && diagram.edges.length, 1, 'edges to nowhere are dropped');
  assert.match(visualText(diagram!), /Navegador → Servidor \(pide\)/);
  assert.equal(cleanVisual({ kind: 'tabla', columns: ['Una'], rows: [['x']] }), null);
  assert.equal(cleanVisual({ kind: 'imagen', url: 'https://example.com/x.png' }), null, 'no external images');
  assert.equal(cleanVisual('una tabla'), null);
});

test('point 8: her own bank, forgiving answers, weak categories come up more', () => {
  assert.ok(CULTURE.length >= 48);
  assert.equal(new Set(CULTURE.map(({ id }) => id)).size, CULTURE.length);
  const berlin = CULTURE.find(({ id }) => id === 'h1')!;
  assert.equal(gameRight(berlin, 'creo que en 1989'), true);
  assert.equal(gameRight(berlin, 'en 1991'), false);
  const history = Array.from({ length: 6 }, (_, i) => ({ id: `x${i}`, category: 'Historia', right: false, at: '' }));
  const stats = gameStats(history);
  assert.deepEqual(stats.improve, ['Historia']);
  const picked = pickGame(history, 5, 42);
  assert.equal(picked.length, 5);
  assert.equal(new Set(picked.map(({ id }) => id)).size, 5, 'no repeats in a round');
});

test('points 44 and 45: missions from what is pending, levels, and a habit one bad day cannot break', () => {
  const missions = missionsFor('2026-12-22', { due: 4, gaps: 2, nextLesson: 'La cafeína' });
  assert.deepEqual(missions.map(({ kind }) => kind), ['repaso', 'laguna', 'leccion']);
  assert.equal(missionsFor('2026-12-22', { due: 0, gaps: 0 }).length, 2, 'game and practice when nothing presses');
  assert.equal(xpForLevel(1), 0);
  assert.deepEqual(levelOf(0), { level: 1, xp: 0, nextAt: 100, missing: 100 });
  assert.equal(levelOf(100).level, 2);
  assert.equal(levelOf(299).level, 2);
  assert.equal(levelOf(300).level, 3);
  const strong = habitStrength(Array(30).fill(true));
  assert.ok(strong > 0.99);
  const oneBadDay = habitStrength([...Array(30).fill(true), false]);
  assert.ok(oneBadDay > 0.9, `one bad day barely moves it (${oneBadDay})`);
  const aWeekOff = habitStrength([...Array(30).fill(true), ...Array(7).fill(false)]);
  assert.ok(aWeekOff < oneBadDay && aWeekOff > 0.5, 'decay is gradual, not a cliff');
  assert.equal(habitStrength([]), 0);
});

test('point 46: correlations need days and never claim causation', () => {
  const nextDay = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
  const days = Array.from({ length: 20 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
  const sleep = new Map(days.map((day, i) => [day, 6 + (i % 4)]));
  const mood = new Map(days.map((day, i) => [day, 2 * (6 + (i % 4))]));
  const reading = correlate('Sueño (horas)', sleep, 'Ánimo (nota)', mood, nextDay);
  assert.equal(reading?.r, 1);
  assert.equal(reading?.n, 20);
  assert.match(sayCorrelation(reading!), /no dice que uno cause el otro/);
  assert.equal(correlate('a', new Map(days.slice(0, 5).map((d) => [d, 1])), 'b', mood, nextDay), null, 'five days prove nothing');
  const flat = new Map(days.map((day) => [day, 7]));
  assert.equal(correlate('a', flat, 'b', mood, nextDay), null, 'no variation, no reading');
  // Twelve days with half a relation happen by chance too often when dozens of pairs are looked at.
  const few = (values: number[]) => new Map(values.map((value, i) => [days[i]!, value]));
  assert.equal(correlate('a', few([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'b', few([6, 2, 9, 3, 11, 1, 8, 12, 4, 7, 10, 13]), nextDay), null, 'a coincidence is not told');
});

test('point 46: his mood is put next to what he sleeps and eats, and kcal are not compared with protein', async () => {
  const world = new World();
  const days = Array.from({ length: 24 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
  const sleep = days.map((_, i) => 360 + (i % 4) * 40);
  world.journal = days.map((day, i) => ({ id: `mood-${day}`, kind: 'mood', at: `${day}T11:00:00Z`, text: '', data: { date: day, score: 1 + (i % 4) }, updatedAt: `${day}T11:00:00Z` }));
  world.list(docId('spots'), '', { helen: { spots: [], visits: [], health: days.map((day, i) => ({ day, sleepMinutes: sleep[i], steps: 5000 })) } });
  world.list(docId('meals'), '', {
    helen: { meals: days.flatMap((day, i) => ['comida', 'cena'].map((moment) => ({ id: `${day}${moment}`, at: `${day}T${moment === 'cena' ? 20 : 13}:00:00Z`, moment, text: 'x', kcal: 700 + (i % 5) * 50, protein: 40 + (i % 5) * 4 }))) },
  });
  const found = await said('profesora', { hacer: 'correlaciones' });
  assert.match(found, /Ánimo y Sueño se mueven a la vez \(relación fuerte, 24 días\)/);
  assert.doesNotMatch(found, /Kcal y Proteína/);
});

test('point 97: lessons are short, routed, and end with questions and a way deeper', () => {
  assert.ok(LESSONS.length >= 12);
  for (const lesson of LESSONS) {
    const words = lesson.body.split(/\s+/).length;
    assert.ok(words >= 90 && words <= 260, `${lesson.id}: ${words} words is about two minutes`);
    assert.equal(lesson.questions.length, 2);
    assert.ok(lesson.deeper.length > 20);
    for (const question of lesson.questions) assert.ok(question.answer >= 0 && question.answer < question.options.length);
  }
});

// ---------------------------------------------------------------- through the tools

test('a round feeds the gap register, suspects related topics, and checking clears or confirms them', async () => {
  const world = new World();
  const preguntas = [
    { pregunta: '¿Cuántos hosts caben en un /26?', respuesta: '62', tema: 'Subnetting', relacionados: ['Máscaras', 'CIDR'] },
    { pregunta: '¿Qué puerto usa HTTPS?', respuesta: 'El 443', tema: 'Puertos' },
  ];
  await said('apuntes', { hacer: 'empezar', asignatura: 'Redes', preguntas });
  world.replies = [say('{"bien":false,"comentario":"Son 62: 64 menos red y broadcast."}'), say('{"bien":true,"comentario":"Bien."}')];
  await said('apuntes', { hacer: 'responder', confianza: 'seguro' }, await open('respuesta a la pregunta: 64'));
  const end = await said('apuntes', { hacer: 'responder', confianza: 'dudando' }, await open('respuesta a la pregunta: creo que el 443'));
  assert.match(end, /dudando no cuenta como sabida/);
  assert.match(end, /Sospecho que también flojea Máscaras, CIDR/);
  const gaps = await said('profesora', { hacer: 'lagunas' });
  assert.match(gaps, /Subnetting \(Redes, prioridad media\): 1 fallo; relacionado con Máscaras, CIDR/);
  assert.match(gaps, /Sospechas sin comprobar: Máscaras \(Redes\), CIDR \(Redes\)/);
  // Checking asks the model for one question per suspicion, then runs them.
  const { result } = await run('profesora', { hacer: 'comprobar_lagunas' });
  assert.equal((result as { sospechas: unknown[] }).sospechas.length, 2);
  const check = await said('profesora', {
    hacer: 'comprobar_lagunas',
    preguntas: [
      { pregunta: '¿Qué máscara es un /24?', respuesta: '255.255.255.0', tema: 'Máscaras' },
      { pregunta: '¿Qué significa CIDR?', respuesta: 'Classless Inter-Domain Routing', tema: 'CIDR' },
    ],
  });
  assert.match(check, /Comprobamos las sospechas de Redes/);
  world.replies = [say('{"bien":true,"comentario":"Bien."}'), say('{"bien":false,"comentario":"Es Classless Inter-Domain Routing."}')];
  await said('apuntes', { hacer: 'responder', confianza: 'seguro' }, await open('respuesta a la pregunta: 255.255.255.0, seguro'));
  await said('apuntes', { hacer: 'responder', confianza: 'seguro' }, await open('respuesta a la pregunta: ni idea'));
  const after = await said('profesora', { hacer: 'lagunas' });
  assert.doesNotMatch(after, /Sospechas sin comprobar/);
  assert.match(after, /CIDR \(Redes/);
  // Pinning the priority sticks.
  assert.match(await said('profesora', { hacer: 'prioridad', tema: 'Subnetting', prioridad: 'alta' }), /prioridad alta/);
  assert.match(await said('profesora', { hacer: 'lagunas' }), /Subnetting \(Redes, prioridad alta\)/);
});

test('the culture game runs a round, keeps the score and names the improvement point', async () => {
  const world = new World();
  const first = await said('profesora', { hacer: 'juego', categoria: 'Historia' });
  assert.match(first, /Cultura general, 5 preguntas de Historia\. Pregunta 1 de 5/);
  let text = first;
  for (let i = 0; i < 5; i++) {
    const queue = world.doc('profesor').gameNow.queue as string[];
    const question = CULTURE.find(({ id }) => id === queue[0])!;
    text = await said('profesora', { hacer: 'responder_juego' }, await open(question.a));
  }
  assert.match(text, /Ronda terminada: 5 de 5\. En total llevas 5 de 5\./);
  assert.equal(world.doc('profesor').game.length, 5);
  const missions = await said('profesora', { hacer: 'misiones' });
  assert.match(missions, /Nivel 1, \d+ XP/);
});

test('a lesson: read it, answer, deepen, and the route moves on', async () => {
  const world = new World();
  const lesson = await said('profesora', { hacer: 'leccion', ruta: 'Ciencia cotidiana' });
  assert.match(lesson, /Lección de 2 minutos, ruta Ciencia cotidiana: «Por qué dormimos en ciclos»/);
  assert.match(lesson, /1\. ¿Cuánto dura más o menos un ciclo de sueño\?/);
  const done = await said('profesora', { hacer: 'responder_leccion', respuestas: [1, 0] });
  assert.match(done, /Lección hecha: «Por qué dormimos en ciclos»\. Siguiente en la ruta: «La cafeína/);
  assert.match(await said('profesora', { hacer: 'profundizar' }), /Para profundizar en «Por qué dormimos en ciclos»/);
  assert.deepEqual(world.doc('profesor').lessonsDone, ['ciencia-sueno']);
  // Failing keeps it pending, without drama.
  await said('profesora', { hacer: 'leccion', ruta: 'Ciencia cotidiana' });
  assert.match(await said('profesora', { hacer: 'responder_leccion', respuestas: [0, 2] }), /se queda pendiente/);
  assert.deepEqual(world.doc('profesor').lessonsDone, ['ciencia-sueno']);
});

test('role-play: a language scene with correction, and errors become gaps', async () => {
  const world = new World();
  const start = await said('profesora', { hacer: 'practicar', escenario: 'inglés' });
  assert.match(start, /Práctica: Pedir en una cafetería en inglés/);
  assert.match(start, /What can I get for you/);
  const turn = await said(
    'profesora',
    { hacer: 'turno_practica', error: { dicho: 'I want a coffee yesterday', mejor: 'I wanted a coffee yesterday', porque: 'ayer pide pasado' } },
    await open('I want a coffee yesterday'),
  );
  assert.match(turn, /Sigue en tu papel/);
  const end = await said('profesora', { hacer: 'terminar_practica' });
  assert.match(end, /Para pulir: «I want a coffee yesterday» → «I wanted a coffee yesterday»/);
  assert.match(end, /queda apuntado como laguna/);
  assert.match(await said('profesora', { hacer: 'lagunas' }), /pasado simple \(Idiomas \(inglés\)/);
  // A hard conversation works the same way, in Spanish.
  assert.match(await said('profesora', { hacer: 'practicar', escenario: 'decir que no' }), /Decir que no a un favor/);
  await said('profesora', { hacer: 'terminar_practica' });
});

test('habit strength and correlations read his notebooks, cautiously', async () => {
  const world = new World();
  const entries = (values: number[], key: string) =>
    values.map((value, i) => ({ id: `${key}${i}`, at: `2026-11-${String(i + 1).padStart(2, '0')}T12:00:00Z`, values: { [key]: value } }));
  const sleep = Array.from({ length: 20 }, (_, i) => 6 + (i % 4));
  world.list(docId('logs'), '', {
    helen: {
      books: [
        { id: 'sueno', name: 'Sueño', fields: [{ key: 'horas', name: 'Horas', type: 'numero', sum: false }], entries: entries(sleep, 'horas') },
        { id: 'animo', name: 'Ánimo', fields: [{ key: 'nota', name: 'Nota', type: 'numero', sum: false }], entries: entries(sleep.map((h) => h * 2), 'nota') },
        {
          id: 'leer',
          name: 'Leer',
          fields: [{ key: 'paginas', name: 'Páginas', type: 'numero' }],
          goal: { field: 'paginas', amount: 10, per: 'day', way: 'al_menos' },
          entries: entries(Array(20).fill(15), 'paginas'),
        },
      ],
    },
  });
  const habit = await said('profesora', { hacer: 'habito' });
  assert.match(habit, /Leer: fuerza \d+ de 100/);
  const found = await said('profesora', { hacer: 'correlaciones' });
  assert.match(found, /se mueven a la vez/);
  assert.match(found, /no dice que uno cause el otro/);
});

test('a visual explanation is kept as data and shown in the state', async () => {
  const world = new World();
  const text = await said('profesora', {
    hacer: 'visual',
    visual: { kind: 'comparacion', title: 'TCP frente a UDP', left: { name: 'TCP', points: ['fiable', 'ordenado'] }, right: { name: 'UDP', points: ['rápido', 'sin garantías'] } },
  });
  assert.match(text, /TCP: fiable; ordenado\./);
  assert.equal(world.doc('profesor').visual.kind, 'comparacion');
  assert.match(await said('profesora', { hacer: 'visual', visual: { kind: 'tabla', columns: ['x'], rows: [] } }), /no se sostiene/);
});

test('Leire switches off whole: not offered, not run, nothing deleted', async () => {
  const world = new World();
  await said('profesora', { hacer: 'juego' });
  await setFeature(await open(), 'profesora', false);
  const offered = toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!offered.includes('profesora') && !offered.includes('apuntes'));
  assert.match(await said('profesora', { hacer: 'lagunas' }), /está apagada/);
  assert.match(await said('apuntes', { hacer: 'empezar', asignatura: 'Redes', preguntas: [] }), /está apagada/);
  assert.ok(world.doc('profesor').gameNow, 'what she knew stays');
  await setFeature(await open(), 'profesora', true);
  assert.match(await said('profesora', { hacer: 'lagunas' }), /Sin lagunas/);
});
