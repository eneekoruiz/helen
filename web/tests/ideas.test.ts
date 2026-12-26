import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fixed, Matter, Movement } from '../src/lib/contract.ts';
import {
  buildNewspaper,
  compareProducts,
  dayPlan,
  detectSubscriptions,
  dropClaim,
  parseMemoryImport,
  proposeOutfits,
  summarizeReviews,
  triage,
  type ProductOffer,
} from '../src/lib/ideas.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_MEMORY } from '../src/server/docs.ts';
import { rankOf } from '../src/server/facts.ts';
import { NO_HOGAR } from '../src/server/hogar.ts';
import {
  addGarment,
  addSource,
  chooseMemoryImport,
  ideasView,
  outfitsOf,
  recordPrice,
  saveStyle,
  startMemoryImport,
  tickIdeas,
  undoMemoryImport,
  watchPrice,
} from '../src/server/ideas.ts';
import { NO_INBOX } from '../src/server/inbox.ts';
import { NO_INICIATIVA } from '../src/server/iniciativa.ts';
import { NO_MONEY } from '../src/server/money.ts';
import { setLevel } from '../src/server/permisos.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
const TODAY = '2026-12-22';
async function open(said = 'suscripciones correo importante comparar precio estilo importar memoria panel periodico reclamar', now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}
const matter = (patch: Partial<Matter>): Matter => ({
  id: 'm1',
  account: 'eneko@example.com',
  kind: 'suscripcion',
  who: 'Netflix',
  address: 'info@netflix.com',
  what: 'Se renueva tu plan Estándar mensual',
  amount: 1299,
  due: '2026-12-25',
  link: 'https://www.netflix.com/account',
  at: '2026-12-20T10:00:00Z',
  ...patch,
});
const movement = (patch: Partial<Movement>): Movement => ({ id: 'v1', at: '2026-11-22T10:00:00Z', kind: 'gasto', total: 1199, who: 'Spotify', what: 'Spotify Premium', ...patch });
const queue = async () => (await open()).docs.read('iniciativa', NO_INICIATIVA).helenQueue;

async function seedMailAndMoney(ctx: Context): Promise<void> {
  await ctx.docs.update('inbox', NO_INBOX, () => ({
    matters: [
      matter({}),
      matter({ id: 'm2', who: 'Disney+', address: 'hola@disneyplus.com', what: 'Tu prueba gratis pasa a cobrar', amount: 899, due: '2026-12-24', link: undefined }),
      matter({ id: 'm3', kind: 'respuesta', who: 'Ane', address: 'ane@example.com', what: 'Te pregunta si vas el sábado', amount: undefined, due: undefined, link: undefined }),
      matter({ id: 'm4', kind: 'entrega', who: 'Correos', address: 'avisos@correos.es', what: 'Tu paquete llega', amount: undefined, due: '2026-12-23', link: undefined }),
    ],
    rules: [],
    seen: {},
  }));
  const fixed: Fixed[] = [{ id: 'f1', kind: 'gasto', total: 1199, who: 'Spotify', what: 'Spotify Premium', every: 'month', from: '2026-01-22', times: 11 }];
  await ctx.docs.update('money', NO_MONEY, () => ({
    ...NO_MONEY,
    fixed,
    movements: [
      movement({ id: 'v0', at: '2026-09-22T10:00:00Z', total: 1099 }),
      movement({ id: 'v1', at: '2026-10-22T10:00:00Z' }),
      movement({ id: 'v2', at: '2026-11-22T10:00:00Z' }),
      movement({ id: 'v3', at: '2026-12-22T10:00:00Z' }),
    ],
  }));
}

// ---------------------------------------------------------------- subscriptions

test('ideas: subscriptions from mail, fixed lines and repeated charges, with yearly cost and signals', async () => {
  new World();
  const ctx = await open();
  await seedMailAndMoney(ctx);
  const view = await ideasView(await open());
  const byWho = new Map(view.subscriptions.map((one) => [one.who, one]));
  assert.equal(byWho.get('Netflix')?.annualCents, Math.round((1299 * 365) / 30));
  assert.ok(byWho.get('Netflix')?.sources.includes('correo'));
  assert.ok(byWho.get('Netflix')?.signals.some((signal) => signal.includes('otro servicio de vídeo')));
  assert.ok(byWho.get('Disney+')?.signals.some((signal) => signal.includes('prueba')));
  assert.equal(byWho.get('Spotify')?.period, 'mes');
  assert.ok(byWho.get('Spotify')?.sources.includes('fijo en tus cuentas'));
  assert.ok(view.subscriptionsYearCents > 0);
  // Pure detection says the same without the server.
  const pure = detectSubscriptions({ matters: [matter({})], fixed: [], movements: [], today: TODAY });
  assert.equal(pure[0]?.who, 'Netflix');
  assert.equal(pure[0]?.status, 'detectada');
});

test('ideas: cancelling asks first, delegates to Helen with his yes and never says cancelled', async () => {
  new World();
  const ctx = await open();
  await seedMailAndMoney(ctx);
  const asked = await runTool('suscripciones', { hacer: 'cancelar', cual: 'Netflix' }, await open());
  assert.ok(asked.ask, 'asks before cancelling');
  assert.equal((await queue()).length, 0, 'nothing delegated before his yes');
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /cola de Helen/);
  assert.match(done.done!, /No consta cancelada/);
  assert.equal((await queue()).length, 1);
  assert.match((await queue())[0]!.what, /Cancela la suscripción.*Netflix/);
  assert.match((await queue())[0]!.what, /no pagues nada/);
  const view = await ideasView(await open());
  assert.equal(view.subscriptions.find(({ who }) => who === 'Netflix')?.status, 'delegada_helen');
  // His own way: the service page, and only his word marks it cancelled.
  const own = await runTool('suscripciones', { hacer: 'cancelar', cual: 'Disney+', via: 'yo' }, await open());
  const left = await runApproved(own.ask!.run, await open());
  assert.match(left.done!, /no entro con tu contraseña|propuesta para cancelar/);
  const marked = await runTool('suscripciones', { hacer: 'ya_cancelada', cual: 'Disney+' }, await open());
  assert.match(marked.done!, /cancelada por ti/);
});

// ---------------------------------------------------------------- triage and day plan

test('ideas: triage keeps only what matters, with reasons, and the day plan joins mail, calendar and tasks', () => {
  const matters = [
    matter({ id: 'a', kind: 'plazo', who: 'Universidad', what: 'Entrega de la práctica', amount: undefined, due: TODAY }),
    matter({ id: 'b', kind: 'respuesta', who: 'Ane', what: 'Te pregunta si vas', amount: undefined, due: undefined }),
    matter({ id: 'c', kind: 'entrega', who: 'Correos', what: 'Paquete en camino', amount: undefined, due: '2027-01-20' }),
    matter({ id: 'd', kind: 'factura', who: 'Luz', what: 'Factura de diciembre', amount: 6000, due: '2026-12-23' }),
  ];
  const { important, waiting } = triage(matters, TODAY);
  assert.deepEqual(important.map(({ matter: one }) => one.id).sort(), ['a', 'b', 'd']);
  assert.deepEqual(waiting.map(({ matter: one }) => one.id), ['c']);
  assert.ok(important.every(({ why }) => why.length > 3));
  const plan = dayPlan({
    today: TODAY,
    matters,
    events: [{ id: 'e1', title: 'Clase de redes', start: `${TODAY}T09:00:00`, end: `${TODAY}T11:00:00`, location: 'Aula 3' }],
    tasks: [
      { id: 't1', title: 'Repasar apuntes', list: 'Hoy', listId: 'l1', due: '2026-12-21T12:00:00Z', done: false, priority: 'high' },
      { id: 't2', title: 'Comprar pan', list: 'Hoy', listId: 'l1', due: `${TODAY}T12:00:00Z`, done: false, priority: 'normal' },
    ],
  });
  assert.match(plan.text, /Clase de redes/);
  assert.match(plan.text, /Correo importante/);
  assert.match(plan.text, /Vencida · Repasar apuntes/);
  assert.match(plan.text, /Entregas y plazos/);
});

// ---------------------------------------------------------------- comparator

const offer = (patch: Partial<ProductOffer>): ProductOffer => ({
  id: 'o1',
  what: 'Auriculares X200',
  shop: 'Tienda A',
  cents: 8000,
  at: '2026-12-22T10:00:00Z',
  from: 'dicho',
  ...patch,
});

test('ideas: reviews are weighted by count and named by source; no reviews, no invented rating', () => {
  const summary = summarizeReviews([
    { source: 'FuenteUno', rating: 5, count: 3, pros: ['cómodos'] },
    { source: 'FuenteDos', rating: 4, count: 1000, pros: ['cómodos', 'buena batería'], cons: ['estuche grande'] },
  ]);
  assert.equal(summary.count, 1003);
  assert.equal(summary.rating, 4);
  assert.match(summary.text, /FuenteUno/);
  assert.match(summary.text, /A favor: cómodos/);
  assert.equal(summarizeReviews([]).rating, null);
  assert.match(summarizeReviews([]).text, /no invento/);
});

test('ideas: comparator names cheapest and best value, with delivered total and euros per unit', () => {
  const ranked = compareProducts([
    offer({ id: 'barato', shop: 'Tienda A', cents: 6000, shippingCents: 500, reviews: [{ source: 'ReseñasA', rating: 3.2, count: 800 }] }),
    offer({ id: 'bueno', shop: 'Tienda B', cents: 7500, warrantyMonths: 36, returnDays: 60, reviews: [{ source: 'ReseñasB', rating: 4.8, count: 2000, pros: ['suena bien'] }] }),
    offer({ id: 'sin', shop: 'Tienda C', cents: 7000 }),
  ]);
  assert.equal(ranked[0]?.id, 'bueno');
  assert.match(ranked[0]!.why, /mejor relación calidad-precio/);
  assert.equal(ranked.find(({ id }) => id === 'barato')?.totalCents, 6500);
  assert.match(ranked.find(({ id }) => id === 'sin')!.why, /sin reseñas/);
  const byUnit = compareProducts([
    offer({ id: 'grande', what: 'Café 1 kg', cents: 1200, amount: 1, unit: 'kg' }),
    offer({ id: 'pequeno', what: 'Café 500 g', cents: 800, amount: 500, unit: 'g' }),
  ]);
  assert.equal(byUnit.find(({ id }) => id === 'grande')?.unitCents, 1200);
  assert.equal(byUnit.find(({ id }) => id === 'pequeno')?.unitCents, 1600);
});

test('ideas: searching delegates to Helen, buying asks first, sources carry no credentials', async () => {
  new World();
  await assert.rejects(addSource(await open(), { name: 'Mala', searchUrl: 'https://user:pass@tienda.example/buscar?q={q}' }), /sin usuario ni contraseña/);
  const source = await addSource(await open(), { name: 'Tienda Ejemplo', searchUrl: 'https://tienda.example/buscar?q={q}' });
  assert.equal(source.name, 'Tienda Ejemplo');
  const searched = await runTool('comparador', { hacer: 'buscar', que: 'auriculares con cancelación de ruido', presupuesto_euros: 120 }, await open());
  assert.match(searched.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /No compres nada/);
  const compared = await runTool(
    'comparador',
    {
      hacer: 'comparar',
      que: 'Auriculares X200',
      ofertas: [
        { tienda: 'Tienda A', euros: 60, envio_euros: 5, resenas: [{ fuente: 'ReseñasA', nota: 3.2, cuantas: 800 }] },
        { tienda: 'Tienda B', euros: 75, garantia_meses: 36, resenas: [{ fuente: 'ReseñasB', nota: 4.8, cuantas: 2000 }] },
      ],
    },
    await open(),
  );
  assert.match(compared.done!, /mejor relación calidad-precio/);
  assert.match(compared.done!, /No compro nada sin tu sí/);
  const asked = await runTool('comparador', { hacer: 'comprar' }, await open());
  assert.ok(asked.ask, 'asks before buying');
  const before = (await queue()).length;
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /cola de Helen/);
  assert.equal((await queue()).length, before + 1);
  assert.match((await queue()).at(-1)!.what, /total exacto/);
});

// ---------------------------------------------------------------- style

test('ideas: style profile, garments and outfits from what he has', async () => {
  new World();
  const ctx = await open();
  await saveStyle(ctx, { colors: ['negro', 'azul marino'], styles: ['minimalista'], avoid: ['amarillo'] });
  await addGarment(await open(), { name: 'Camiseta lisa', kind: 'arriba', color: 'negro', style: 'minimalista' });
  await addGarment(await open(), { name: 'Pantalón vaquero', kind: 'abajo', color: 'azul marino' });
  await addGarment(await open(), { name: 'Zapatillas blancas', kind: 'calzado', color: 'blanco' });
  await addGarment(await open(), { name: 'Camisa amarilla', kind: 'arriba', color: 'amarillo' });
  const outfits = await outfitsOf(await open(), { occasion: 'clase' });
  assert.ok(outfits.length >= 1);
  assert.match(outfits[0]!.name, /Camiseta lisa/);
  assert.match(outfits[0]!.why, /lo que te gusta/);
  const pure = proposeOutfits([], { colors: [], styles: [], brands: [], avoid: [], at: '' });
  assert.deepEqual(pure, []);
  const view = await ideasView(await open());
  assert.equal(view.garments.length, 4);
  assert.ok(view.missing.some((line) => line.includes('Drive')), 'missing Drive said plainly');
});

// ---------------------------------------------------------------- price drops

test('ideas: a price drop inside the window is a claim proposal; outside or tiny, it is not', async () => {
  new World();
  const watch = await watchPrice(await open(), { what: 'Monitor 27 pulgadas', shop: 'Tienda Ejemplo', paidEuros: 200, boughtDay: '2026-12-10', claimDays: 30 });
  const { claim } = await recordPrice(await open(), watch.id, 170);
  assert.equal(claim?.worth, true);
  assert.equal(claim?.dropCents, 3000);
  assert.match(claim!.draft, /devolverme la diferencia/);
  const late = dropClaim({ ...watch, currentCents: 15000, boughtDay: '2026-10-01' }, TODAY);
  assert.equal(late?.worth, false);
  assert.match(late!.why, /fuera del plazo/);
  const tiny = dropClaim({ ...watch, currentCents: 19900 }, TODAY);
  assert.equal(tiny?.worth, false);
  const asked = await runTool('vigilancia_precios', { hacer: 'reclamar', que: 'Monitor' }, await open());
  assert.ok(asked.ask, 'asks before claiming');
  assert.equal((await queue()).length, 0);
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /Reclama a Tienda Ejemplo/);
});

// ---------------------------------------------------------------- memory import

test('ideas: memory import parses candidates, leaves secrets out and starts sensitive ones unmarked', () => {
  const { candidates, secretsLeftOut } = parseMemoryImport(
    [
      'Esto es lo que sé de ti:',
      '- Le gusta el café sin azúcar.',
      '- Estudia ingeniería informática en la universidad.',
      '- Es alérgico a los frutos secos.',
      '- Su contraseña del correo es ejemplo123.',
      '- Le gusta el café sin azúcar.',
      '1. Prefiere respuestas cortas y directas.',
    ].join('\n'),
    'ChatGPT',
    ['Prefiere respuestas cortas y directas'],
  );
  assert.equal(secretsLeftOut, 1);
  assert.equal(candidates.length, 4);
  assert.equal(candidates.find(({ text }) => text.includes('café'))?.selected, true);
  assert.equal(candidates.find(({ text }) => text.includes('alérgico'))?.selected, false);
  assert.equal(candidates.find(({ text }) => text.includes('respuestas cortas'))?.selected, false);
  assert.ok(!candidates.some(({ text }) => text.includes('ejemplo123')));
});

test('ideas: chosen memory keeps author and date, undo removes exactly it, imported never outranks him', async () => {
  new World();
  const ctx = await open();
  await ctx.docs.update('memory', NO_MEMORY, () => ({ facts: [{ id: 'f0', text: 'Vive en Bilbao', at: '2026-01-01T00:00:00Z' }] }));
  const imported = await startMemoryImport(await open(), 'Claude', '- Le encanta el piano.\n- Toca la guitarra los domingos.');
  const asked = await runTool('importar_memoria', { hacer: 'guardar' }, await open());
  assert.ok(asked.ask, 'asks before remembering');
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /con autor y fecha/);
  const facts = (await open()).docs.read('memory', NO_MEMORY).facts;
  assert.equal(facts.length, 3);
  assert.ok(facts.slice(1).every(({ by, at }) => by === 'importado de Claude, elegido por Eneko' && at.startsWith('2026-12-22')));
  assert.ok(rankOf('importado de Claude, elegido por Eneko') > rankOf('Eneko'));
  const undone = await undoMemoryImport(await open(), imported.id);
  assert.equal(undone.status, 'deshecha');
  assert.deepEqual((await open()).docs.read('memory', NO_MEMORY).facts.map(({ id }) => id), ['f0']);
  // Choosing by hand through the server path too.
  const again = await startMemoryImport(await open(), 'ChatGPT', '- Le gusta madrugar.');
  const saved = await chooseMemoryImport(await open(), again.id, ['c1']);
  assert.equal(saved.status, 'guardada');
});

// ---------------------------------------------------------------- panel and newspaper

test('ideas: panel sums every area and the newspaper prints calendar, deliveries, weather and his news', async () => {
  new World();
  const ctx = await open();
  await seedMailAndMoney(ctx);
  await ctx.docs.update('hogar', NO_HOGAR, () => ({
    newsProfile: [{ topic: 'tecnología', weight: 2, at: '2026-12-01T00:00:00Z' }],
    news: [{ id: 'n1', headline: 'Nueva versión de TypeScript', summary: 'Resumen', topic: 'tecnología', source: 'Fuente Ejemplo', at: '2026-12-22T08:00:00Z' }],
  }));
  const view = await ideasView(await open());
  assert.ok(view.panel.lines.some(({ area }) => area === 'Suscripciones'));
  assert.ok(view.panel.waitingTotal >= 1);
  assert.match(view.newspaper.text, /Tu periódico/);
  assert.match(view.newspaper.text, /NOTICIAS DE TU PERFIL/);
  assert.match(view.newspaper.text, /TypeScript \(Fuente Ejemplo\)/);
  assert.ok(view.newspaper.missing.some((line) => line.includes('tiempo')));
  const paper = buildNewspaper({
    day: TODAY,
    dayName: 'martes 22 de diciembre',
    plan: dayPlan({ today: TODAY, matters: [matter({ kind: 'entrega', who: 'Correos', what: 'Tu paquete llega', amount: undefined, due: TODAY })], events: [], tasks: [] }),
    weather: 'Bilbao: nubes, entre 6° y 13°, probabilidad de lluvia 10%.',
    news: [],
    subscriptions: view.subscriptions,
  });
  assert.match(paper.text, /EL TIEMPO/);
  assert.match(paper.text, /Bilbao/);
  assert.match(paper.text, /SUSCRIPCIONES QUE SE RENUEVAN/);
});

test('ideas: morning tick refreshes panel and newspaper once, tells renewals and delegates stale price checks', async () => {
  new World();
  const ctx = await open();
  await seedMailAndMoney(ctx);
  await watchPrice(await open(), { what: 'Teclado mecánico', shop: 'Tienda Ejemplo', paidEuros: 90, boughtDay: '2026-12-20' });
  assert.equal(await tickIdeas(await open()), true);
  const doc = (await open()).docs.read('ideas', {} as { panelDay?: string; toldRenewals?: string[] });
  assert.equal(doc.panelDay, TODAY);
  assert.ok((doc.toldRenewals ?? []).length >= 1, 'renewal within 3 days told once');
  assert.equal((await queue()).length, 1, 'stale price check delegated');
  assert.match((await queue())[0]!.what, /Revisa el precio/);
  assert.equal(await tickIdeas(await open()), false, 'second tick the same day does nothing again');
  assert.equal((await queue()).length, 1);
});

// ---------------------------------------------------------------- switches, levels and actions

test('ideas: each capacity has its switch; off hides and stops its tools', async () => {
  new World();
  await setFeature(await open(), 'comparador', false);
  const names = toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!names.includes('comparador'));
  assert.ok(names.includes('suscripciones'), 'the rest goes on');
  const refused = await runTool('comparador', { hacer: 'ver' }, await open());
  assert.match((refused.result as { error: string }).error, /apagado/);
  await setFeature(await open(), 'comparador', true);
  assert.ok(toolDeclarations(await open()).map(({ name }) => name).includes('comparador'));
});

test('ideas: permission level nunca on shopping blocks the comparator', async () => {
  new World();
  await setLevel(await open(), 'compra', 'nunca');
  const refused = await runTool('comparador', { hacer: 'buscar', que: 'auriculares' }, await open());
  assert.match((refused.result as { error: string }).error, /nunca/);
  assert.equal((await queue()).length, 0);
});

test('ideas: Control actions validate and run: import, choose, subscription decision, refresh', async () => {
  new World();
  const ctx = await open();
  await seedMailAndMoney(ctx);
  assert.ok(actionSchema.safeParse({ action: 'ideasImport', source: 'ChatGPT', text: '- Le gusta el café sin azúcar.' }).success);
  assert.ok(!actionSchema.safeParse({ action: 'ideasWatch', what: 'Monitor', shop: 'Tienda', paidEuros: -5 }).success);
  await act({ action: 'ideasImport', source: 'ChatGPT', text: '- Le gusta el café sin azúcar.\n- Es alérgico al marisco.' }, await open());
  const view = await ideasView(await open());
  const imported = view.imports.find(({ status }) => status === 'esperando_eleccion')!;
  assert.equal(imported.candidates.length, 2);
  await act({ action: 'ideasImportChoose', id: imported.id, marked: ['c1'] }, await open());
  assert.equal((await open()).docs.read('memory', NO_MEMORY).facts.length, 1);
  await act({ action: 'ideasSubscription', id: 'netflix', do: 'queda' }, await open());
  assert.equal((await ideasView(await open())).subscriptions.find(({ id }) => id === 'netflix')?.status, 'queda');
  await act({ action: 'ideasRefresh' }, await open());
  assert.equal((await open()).docs.read('ideas', {} as { panelDay?: string }).panelDay, TODAY);
});
