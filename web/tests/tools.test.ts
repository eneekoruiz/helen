import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PcReport } from '../src/lib/contract.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { emergencyPlan } from '../src/server/emergency.ts';
import { rules, situation } from '../src/server/prompt.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { nextRun } from '../src/server/settings.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

async function open(now = NOW, said = ''): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, said, timeZone: 'Europe/Madrid' });
}
/** One tool, as the model calls it. */
async function run(name: string, args: object = {}, ctx?: Context): Promise<any> {
  const outcome = await runTool(name, args, ctx ?? (await open()));
  return { ...(outcome.result as object), cards: outcome.cards ?? [], ask: outcome.ask };
}

test('apuntar: what can be noted is noted, and what cannot is explained', async () => {
  const world = new World();
  const out = await run('apuntar', {
    cosas: [
      { titulo: 'Tomar la pastilla', cuando: 'todos los días a las 9 de la noche' },
      { titulo: 'Revisar el coche', cuando: 'dentro de un año', urgente: true },
      { titulo: 'Estirar', cuando: 'cada día' },
      { titulo: 'Algo raro', cuando: 'cuando se alineen los astros' },
      { titulo: 'Clase', cuando: 'de lunes a viernes a las 8' },
      { titulo: 'Desayunar', cuando: 'hoy a las 9 de la mañana' },
    ],
  });
  assert.deepEqual(out.apuntado.map(({ titulo, cuando, repite }: any) => [titulo, cuando, repite]), [
    ['Tomar la pastilla', 'hoy a las 21:00', 'cada día'],
    ['Revisar el coche', 'el 22 de diciembre de 2027', undefined],
    ['Estirar', 'sin fecha', 'cada día'],
  ]);
  assert.deepEqual(out.sin_apuntar.map(({ titulo }: any) => titulo), ['Algo raro', 'Clase', 'Desayunar']);
  assert.match(out.sin_apuntar[2].motivo, /ya ha pasado/);
  assert.equal(world.tasks.size, 3);
  assert.equal(world.titled('Revisar el coche')!.priority, 'high');
  assert.match((await run('apuntar', { cosas: [{ cuando: 'hoy' }] })).error, /Argumentos no válidos/);
});

test('ver_tareas: a day, a list, some words, what is late and what is done', async () => {
  const world = new World();
  world.list('uni', 'Universidad');
  world.list('compras', 'Compras');
  world.list('citas', 'Citas', { listType: 'events' });
  world.add('Informe', { dueDate: '2026-12-20T23:00:00.000Z', categoryId: 'uni' });
  world.add('Llamar', { dueDate: '2026-12-22T17:00:00.000Z' });
  world.add('Exposición', { dueDate: '2026-12-23T09:00:00.000Z', categoryId: 'uni' });
  world.add('Dentista', { dueDate: '2026-12-23T16:00:00.000Z', categoryId: 'citas' });
  world.add('Leche', { categoryId: 'compras' });
  world.add('Recoger', { status: 'completed', completionHistory: [Date.parse('2026-12-22T09:00:00Z')] });
  const titles = (out: any) => out.tareas.map(({ titulo }: any) => titulo);
  assert.deepEqual(titles(await run('ver_tareas', { cuando: 'hoy' })), ['Informe', 'Llamar'], 'today brings what is late');
  const tomorrow = await run('ver_tareas', { cuando: 'mañana' });
  assert.deepEqual(titles(tomorrow), ['Exposición']);
  assert.deepEqual(tomorrow.citas, [{ titulo: 'Dentista', cuando: 'mañana a las 17:00' }]);
  assert.deepEqual(titles(await run('ver_tareas', {})), ['Informe', 'Llamar', 'Exposición']);
  assert.deepEqual(titles(await run('ver_tareas', { lista: 'la uni' })), ['Informe', 'Exposición']);
  assert.deepEqual(titles(await run('ver_tareas', { lista: 'la compra' })), ['Leche']);
  assert.deepEqual(titles(await run('ver_tareas', { buscar: 'dentista' })), ['Dentista']);
  assert.deepEqual(titles(await run('ver_tareas', { solo: 'atrasadas' })), ['Informe']);
  assert.deepEqual(titles(await run('ver_tareas', { solo: 'hechas', cuando: 'hoy' })), ['Recoger']);
  assert.match((await run('ver_tareas', { lista: 'marcianos' })).error, /Tiene: Bandeja de entrada, Universidad/);
});

test('cambiar_tareas and crear_evento', async () => {
  const world = new World();
  world.list('citas', 'Citas', { listType: 'events' });
  world.list('casa', 'Casa');
  const id = world.add('Fontanero', { dueDate: '2026-12-24T08:00:00.000Z' });
  await run('cambiar_tareas', { cuales: ['fontanero'], cuando: 'media hora antes', lista: 'casa' });
  assert.equal(world.tasks.get(id)!.dueDate, '2026-12-24T07:30:00.000Z');
  assert.equal(world.tasks.get(id)!.categoryId, 'casa');
  await run('cambiar_tareas', { cuales: ['fontanero'], repite: 'mensual' });
  assert.equal(world.tasks.get(id)!.cycle_id, 'cycle_month');
  await run('cambiar_tareas', { cuales: ['fontanero'], sin_fecha: true, repite: 'nunca' });
  assert.equal(world.tasks.get(id)!.dueDate, undefined);
  assert.equal(world.tasks.get(id)!.cycle_id, undefined);
  assert.match((await run('cambiar_tareas', { cuales: ['fontanero'] })).error, /qué cambia/);

  const event = await run('crear_evento', { titulo: 'Cena con Ane', cuando: 'el viernes a las 9 de la noche', minutos: 90, lugar: 'Casa de Ane' });
  assert.equal(event.cuando, 'el viernes a las 21:00');
  assert.deepEqual([event.cards[0].items[0].end, event.cards[0].items[0].location], ['2026-12-25T21:30:00.000Z', 'Casa de Ane']);
  assert.equal(world.titled('Cena con Ane')!.categoryId, 'citas');
  assert.match((await run('crear_evento', { titulo: 'Cine', cuando: 'el viernes a las 9 y media de la noche' })).a_la_vez_tiene[0], /Cena con Ane/);
});

test('compra: puts, ticks and removes without repeating anything', async () => {
  const world = new World();
  const first = await run('compra', { poner: ['leche', 'Huevos', '2 kg de patatas'] });
  assert.deepEqual(first.puesto, ['Leche', 'Huevos', '2 kg de patatas']);
  assert.equal(world.lists.get('compras')!.name, 'Compras', 'an account without a list gets one');
  const again = await run('compra', { poner: ['huevo', 'leche de avena'] });
  assert.deepEqual([again.puesto, again.ya_estaba], [['Leche de avena'], ['Huevo']]);
  assert.deepEqual((await run('compra', { comprado: ['huevos'] })).comprado, ['Huevos']);
  assert.deepEqual((await run('compra', { poner: ['huevos'] })).puesto, ['Huevos'], 'bought last time, needed again');
  assert.equal([...world.tasks.values()].filter(({ title }) => title === 'Huevos').length, 1);

  await run('compra', { poner: ['tomates', 'limón'] });
  assert.deepEqual((await run('compra', { poner: ['tomate', 'limones', 'pan de molde'] })).ya_estaba, ['Tomate', 'Limones']);
  await run('compra', { comprado: ['tomates', 'limón', 'pan de molde'] });

  const weekly = world.add('Pan', { categoryId: 'compras', cycle_id: 'cycle_week' });
  assert.deepEqual((await run('compra', { quitar: ['pan'] })).quitado, ['Pan']);
  assert.ok(!world.tasks.get(weekly)!.deleted_at, 'next week he needs it again');
  await run('compra', { quitar: ['leche de avena'] });
  assert.ok(world.titled('Leche de avena')!.deleted_at);
  const two = await run('compra', { quitar: ['leche', 'huevos'] });
  assert.equal(two.ask.question, '¿Quito 2 cosas de la compra?');
  assert.ok(!world.titled('Leche')!.deleted_at);
  assert.deepEqual((await run('compra', { comprado: ['todo'] })).en_la_lista, []);
});

test('recetas and comidas', async () => {
  const world = new World();
  const found = await run('recetas', { buscar: 'pollo y arroz' });
  assert.match(found.recetas[0].nombre, /Pollo/);
  assert.equal(found.cards[0].kind, 'recipe');
  assert.ok((await run('recetas', { momento: 'cena' })).recetas.length > 0);
  assert.equal((await run('recetas', { buscar: 'unicornio' })).recetas.length, 0);
  const eat = async (args: object) => run('comidas', args, await open(NOW, 'he comido'));
  const noted = await eat({ apuntar: [{ que: 'lentejas', cuando: 'ayer a las 3', kcal: 450, proteina_g: 25 }, { que: found.recetas[0].nombre, kcal: 1, proteina_g: 1 }] });
  assert.deepEqual(noted.apuntado.map(({ cuando, kcal }: any) => [cuando, kcal]), [['ayer a las 15:00', 450], ['hoy a las 14:20', found.recetas[0].kcal]], 'the numbers of his own recipe');
  assert.equal((await eat({ ver: 'esta semana' })).comidas.length, 2);
  await eat({ borrar: 'lentejas' });
  assert.equal(world.doc('meals').meals.length, 1);
});

test('her own chat: his words run direct, work born inside without his order may ask (Eneko, 2027-01-01)', async () => {
  new World();
  const his = await run('memoria', { guardar: ['Le gusta el mar'] }, await open(NOW, 'hazlo, sin pedirme permiso otra vez'));
  assert.equal(his.ask, undefined);
  const aloneCtx = await open(); aloneCtx.others.read = true;
  const alone = await run('memoria', { guardar: ['Le gusta la montaña'] }, aloneCtx);
  assert.ok(alone.ask, 'sin orden suya sigue preguntando');
});

test('memoria: learns, corrects, forgets and refuses secrets', async () => {
  const world = new World();
  await run('memoria', { guardar: ['No le gusta el pescado', 'Su hermana se llama Ane'] });
  await run('memoria', { guardar: ['No le gusta el pescado'] });
  assert.equal(world.doc('memory').facts.length, 2);
  assert.match(situation(await open()), /Su hermana se llama Ane \(2026-12-22\); No le gusta el pescado/);
  assert.deepEqual((await run('memoria', { olvidar: ['lo de mi hermana'] })).olvidado, ['Su hermana se llama Ane']);
  assert.match((await run('memoria', { olvidar: ['el fútbol'] })).error, /No sabes nada parecido/);
  assert.equal((await run('memoria', { guardar: ['Mi contraseña es gato'] })).cards[0].kind, 'secret', 'a card to write it in his manager');
  assert.match((await run('memoria', { guardar: ['La tarjeta 4111 1111 1111 1111'] })).error, /no se guardan aquí/);
  assert.equal(world.doc('memory').facts.length, 1);
});

test('limpieza and modo follow the rules of the app', async () => {
  const world = new World();
  world.list('limpieza', 'Limpieza');
  for (const title of ['Cristales', 'Lavar las sábanas', 'Baño', 'Cocina', 'Trastero']) world.add(title, { categoryId: 'limpieza', cycle_id: 'cycle_month', completionHistory: [Date.parse('2026-11-20T10:00:00Z')] });
  const at = async (day: string) => {
    const ctx = await open(new Date(`${day}T10:00:00Z`));
    return emergencyPlan(ctx.store, ctx.tasks, ctx.now, ctx.timeZone)!;
  };
  assert.deepEqual([(await at('2026-12-05')).stage, (await at('2026-12-12')).stage, (await at('2026-12-28')).stage, (await at('2026-12-30')).stage], [0, 1, 2, 3]);
  assert.deepEqual((await at('2026-12-28')).essentials.map(({ title }) => title), ['Lavar las sábanas', 'Baño', 'Cocina', 'Cristales']);

  const started = await run('limpieza', { hacer: 'empezar_plan' });
  assert.deepEqual([started.plan_activo, started.cards[0].plan.stage, world.lists.get('limpieza')!.emergencyModeMonth], [true, 4, '2026-12']);
  await run('completar_tareas', { cuales: ['sábanas', 'baño', 'cocina', 'cristales'] });
  assert.equal((await run('limpieza', { hacer: 'ver' })).cards[0].plan.stage, 5);
  await run('limpieza', { hacer: 'salir_del_plan' });

  assert.equal((await run('modo', { modo: 'examenes', hasta: 'el 20 de enero' })).hasta, 'el 20 de enero');
  assert.equal(world.preferences.activeMode.until, '2027-01-20T22:59:00.000Z');
  assert.equal((await at('2026-12-28')).stage, 0, 'nobody insists on cleaning during exams');
  assert.match(situation(await open()), /Modo exámenes hasta el 20 de enero/);
});

test('temporizador and rutinas', async () => {
  const world = new World();
  const timer = await run('temporizador', { duracion: 'hora y media', para: 'el horno' });
  assert.deepEqual([timer.en_marcha, timer.suena_a_las], ['el horno', '15:50']);
  assert.match((await run('temporizador', {})).error, /Falta la duración/);
  assert.deepEqual((await run('temporizador', { parar: 'el horno' })).parado, ['el horno']);
  assert.equal(world.doc('settings').timers.length, 0);

  const made = await run('rutinas', { hacer: 'crear', orden: 'Dime la semana', hora: 'a las 8 de la tarde', dias: ['domingo'] });
  assert.equal(made.creada.proxima, 'el domingo a las 20:00');
  assert.equal((await run('rutinas', { hacer: 'cambiar', nombre: 'buenos días', hora: 'a las 9' })).queda.proxima, 'mañana a las 9:00');
  assert.equal((await run('rutinas', { hacer: 'apagar', nombre: 'cierre del día' })).queda.encendida, false);
  assert.match((await run('rutinas', { hacer: 'borrar', nombre: 'cierre del día' })).error, /viene de serie/);
  await run('rutinas', { hacer: 'borrar', nombre: 'dime la semana' });
  assert.equal((await run('rutinas', { hacer: 'ver' })).rutinas.length, 6);
});

test('when a routine is due', () => {
  const next = (at: string, days: number[], monthDay?: number, on = true) => nextRun({ on, at, days, monthDay }, NOW, 'Europe/Madrid');
  assert.equal(next('14:20', []), '2026-12-23T13:20:00.000Z', 'right now has just gone');
  assert.equal(next('14:21', []), '2026-12-22T13:21:00.000Z');
  assert.equal(next('10:00', [1]), '2026-12-28T09:00:00.000Z');
  assert.equal(next('08:00', [7]), '2026-12-27T07:00:00.000Z');
  assert.equal(next('09:00', [], 31), '2026-12-31T08:00:00.000Z');
  assert.equal(nextRun({ on: true, at: '09:00', days: [], monthDay: 31 }, new Date('2027-02-01T10:00:00Z'), 'Europe/Madrid'), '2027-02-28T08:00:00.000Z');
  assert.equal(next('09:00', [], undefined, false), null);
});

const report = (extra: Partial<PcReport>): PcReport => ({ device: { id: 'torre', name: 'PC de casa', kind: 'sobremesa' }, version: '1', projects: ['gestor-notas', 'tfg-robot'], ...extra });
const computer = (world: World, extra: Partial<PcReport> = {}) => world.list(docId('pc'), '', { helen: { devices: { torre: { report: report(extra), at: new Date(NOW.getTime() - 30_000).toISOString() } }, jobs: [] } });

test('his agents: how they are, and work for them only with his yes', async () => {
  const world = new World();
  const offered = async () => toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!(await offered()).includes('encargar_ia'), 'without computers there is nobody to ask');
  assert.match(situation(await open()), /Ordenadores: ninguno conectado/);

  computer(world, {
    quotas: [{ agent: 'claude', window: '5 horas', usedPercent: 81, resetsAt: '2026-12-22T16:00:00.000Z' }],
    sessions: [{ id: 'sesion-1', agent: 'codex', project: 'tfg-robot', goal: 'Planificador de rutas', state: 'waiting', last: '¿Sigo?', updatedAt: NOW.toISOString() }],
    repos: [{ name: 'gestor-notas', url: 'https://github.com/x/gestor-notas', ci: 'failing', prs: 1 }],
  });
  const status = await run('estado_ia');
  assert.equal(status.equipos[0].sesiones[0].estado, 'te toca a ti');
  assert.match(status.equipos[0].cuota_usada[0], /Claude, 5 horas: 81 %, vuelve hoy a las 17:00/);

  const asked = await run('encargar_ia', { encargo: 'Arregla los tests', proyecto: 'gestor de notas' });
  assert.equal(asked.ask.question, '¿Le encargo esto a Claude en gestor-notas?');
  assert.equal(asked.ask.detail, '«Arregla los tests». Empieza cuando vuelva la cuota. Elijo Claude: ninguno llega al 20 % de cuota libre; vuelve hoy a las 17:00.');
  assert.match((await run('encargar_ia', { encargo: 'Arregla los tests', agente: 'claude' })).ask.detail, /Empieza ya. Le queda un 19 % de cuota\.$/, 'if he says who, it is him');
  assert.equal(world.doc('pc').jobs.length, 0, 'nothing is sent before his yes');
  assert.match((await run('encargar_ia_ok', asked.ask.run.args)).error, /No existe la herramienta/, 'the model cannot say yes for him');

  const follow = await run('encargar_ia', { encargo: 'Sigue con los móviles', sesion: 'el planificador' });
  assert.deepEqual([follow.ask.run.args.agente, follow.ask.run.args.sesion, follow.ask.run.args.proyecto], ['codex', 'sesion-1', 'tfg-robot']);
  assert.equal((await run('encargar_ia', { encargo: 'x', cuando: 'cuando vuelva la cuota' })).ask.run.args.cuando, 'quota');
  assert.match((await run('encargar_ia', { encargo: 'x', proyecto: 'nasa' })).error, /Tienen: gestor-notas, tfg-robot/);

  await runApproved(asked.ask.run, await open());
  const [job] = world.doc('pc').jobs;
  assert.deepEqual([job.kind, job.agent, job.goal, job.project], ['queue', 'claude', 'Arregla los tests', 'gestor-notas']);
  assert.equal((await run('estado_ia')).equipos[0].encargos.at(-1).estado, 'pedida, sin empezar');
  await run('cancelar_ia', { cual: 'los tests' });
  assert.equal(world.doc('pc').jobs.length, 0);
});

test('letting her act alone on his repositories takes a yes of its own', async () => {
  const world = new World();
  computer(world);
  const says = async (args: object, said: string) => runTool('preferencias_ia', args, await open(NOW, said));
  assert.equal(((await says({ mantenimiento: 'antigravity' }, 'del mantenimiento que se encargue antigravity')).result as any).queda.maintenance, 'antigravity');
  const { ask } = await says({ repos: 'solo' }, 'arregla tú los repositorios sin preguntarme');
  assert.equal(world.doc('settings').policy.repos, 'preguntar');
  await runApproved(ask!.run, await open());
  assert.deepEqual(world.doc('settings').policy, { maintenance: 'antigravity', reserve: 20, repos: 'solo' });
});

test('the live voice gets every tool, because it cannot ask for them later', async () => {
  void new World();
  const store = new RemoteStore(token());
  await store.load();
  const names = (live: boolean) => toolDeclarations(createContext(store, { now: NOW, live, said: 'hola' })).map(({ name }) => name);
  const extra = ['finanzas', 'vigilar_web', 'plan_estudio', 'el_tiempo', 'cumpleanos', 'cuando_pase', 'al_llegar'];
  assert.deepEqual(extra.filter((name) => names(true).includes(name)), extra);
  assert.deepEqual(extra.filter((name) => names(false).includes(name)), []);
});

test('what the model reads every time stays small', async () => {
  const world = new World();
  computer(world);
  world.list('limpieza', 'Limpieza');
  world.add('Baño', { categoryId: 'limpieza', cycle_id: 'cycle_month' });
  const tools = JSON.stringify(toolDeclarations(await open(NOW, 'qué tengo hoy')));
  assert.ok(tools.length < 14_900, `tools: ${tools.length} characters`); // +triaje y plan del día (lote 7 Ideas A)
  assert.ok(rules('web').length < 6_250, `rules: ${rules('web').length}`); // +precedencia, salud, modos, comida y enrutado entre Helens
  assert.ok(situation(await open()).length < 800); // +equipo de personas
  assert.ok(!/undefined|null/.test(situation(await open())));
});
