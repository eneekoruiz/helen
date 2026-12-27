import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chunkText,
  classifyMail,
  compareOffers,
  effectiveExpiry,
  guestCan,
  howMuch,
  kitchenSay,
  kitchenSteps,
  learnRoute,
  monthlySavings,
  orderByRoute,
  pantryAlerts,
  parseTicket,
  radioQueue,
  radioScript,
  searchIndex,
  unitPriceCents,
  validBarcode,
  type IndexedDoc,
} from '../src/lib/hogar.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_CUERPO } from '../src/server/cuerpo.ts';
import { NO_DIET } from '../src/server/docs.ts';
import {
  addGuest,
  addNews,
  addPantry,
  askDocuments,
  compareShopping,
  guestAddShopping,
  guestOf,
  guestView,
  haService,
  haStates,
  haTransport,
  homeAssistantReady,
  indexDocument,
  learnShopRoute,
  likeBrand,
  newsScript,
  noteTicket,
  orderedShopping,
  pricesOf,
  productOf,
  readHogar,
  requireGuest,
  revokeGuest,
  saveProduct,
  setNewsTopic,
  setPantryState,
  shoppingPlan,
  startKitchen,
  tapPantry,
  tickPantry,
} from '../src/server/hogar.ts';
import { NO_MONEY } from '../src/server/money.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { recap } from '../src/server/recap.ts';
import { setFeature } from '../src/server/switches.ts';
import { runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
/** He has turned on the two that start off. */
const kitchen = (world: World) => world.lists.set('user_preferences_helen_switches', { id: 'user_preferences_helen_switches', name: 'user_preferences_helen_switches', version: 1, helen: { off: [], on: ['compra', 'despensa'] } });
async function open(said = 'despensa precio ticket documentos noticias cocina familia casa conectada luces', now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}

// ---------------------------------------------------------------- 27: own documents

test('point 27: several own documents answer at once, with sources, and nothing is invented', async () => {
  new World();
  const ctx = await open();
  await indexDocument(ctx, { name: 'Contrato del piso', source: 'Drive', text: 'La renta es de 650 euros al mes. La fianza fue de dos meses. El contrato termina el 31 de agosto de 2027.' });
  await indexDocument(ctx, { name: 'Apuntes de redes', source: 'Drive', text: 'TCP garantiza la entrega ordenada. UDP no garantiza nada, pero va más rápido para vídeo.' });
  const hits = askDocuments(ctx, '¿cuándo termina el contrato del piso y cuánto es la renta?');
  assert.ok(hits.length >= 1);
  assert.equal(hits[0]!.name, 'Contrato del piso');
  assert.match(hits[0]!.excerpt, /650 euros|31 de agosto/);
  assert.deepEqual(askDocuments(ctx, '¿qué dice de la receta de la abuela?'), [], 'no hit, no answer');
  const out = await runTool('documentos', { hacer: 'preguntar', pregunta: '¿cuánto es la renta?' }, ctx);
  assert.match(JSON.stringify(out.result), /Contrato del piso.*parte 1/);
  const none = await runTool('documentos', { hacer: 'preguntar', pregunta: '¿y la receta de la abuela?' }, ctx);
  assert.match(String(none.done), /no pone nada de eso/);
  assert.ok(chunkText('Uno. Dos. Tres.').length >= 1);
  const docs: IndexedDoc[] = [{ id: 'a', name: 'A', source: 'Drive', at: NOW.toISOString(), chunks: ['el gato duerme'] }];
  assert.equal(searchIndex(docs, 'gato')[0]!.part, 1);
});

// ---------------------------------------------------------------- 28: mail classified, drafts

test('point 28: mail is classified with its why, a suggestion and draft-worthy flags', () => {
  assert.equal(classifyMail({ subject: 'Urgente: plazo mañana', text: 'Hay que entregar mañana', from: 'profe@uni.es' }).kind, 'urge');
  const ask = classifyMail({ subject: '¿Quedamos el viernes?', text: '¿Te viene bien?', from: 'ana@example.com' });
  assert.equal(ask.kind, 'contestar');
  assert.equal(ask.draft, true);
  assert.match(ask.suggest, /borrador/);
  assert.equal(classifyMail({ subject: 'Ofertas', text: 'compra ya', from: 'no-reply@tienda.example', list: true }).kind, 'ruido');
  assert.equal(classifyMail({ subject: 'Factura de la luz', text: 'Pago pendiente de la factura', from: 'luz@example.com' }).kind, 'hacer');
  assert.equal(classifyMail({ subject: 'Re: cena', text: '¿Te viene bien?', from: 'yo@example.com', mine: true }).kind, 'esperando');
});

// ---------------------------------------------------------------- 29: news profile and radio

test('point 29: news follow his profile, muted topics stay out, radio reads in a chain', async () => {
  new World();
  const ctx = await open();
  await setNewsTopic(ctx, 'tecnología', 2);
  await setNewsTopic(ctx, 'fútbol', -1);
  await addNews(ctx, [
    { headline: 'El equipo gana el partido de fútbol', summary: 'Tres a cero.', topic: 'fútbol', source: 'Diario' },
    { headline: 'Nueva batería de tecnología', summary: 'Dura el doble.', topic: 'tecnología', source: 'Agencia' },
    { headline: 'Lluvia el fin de semana', summary: 'Paraguas el sábado.', topic: 'tiempo', source: 'Meteo' },
  ]);
  const script = newsScript(ctx);
  assert.match(script.join(' '), /Nueva batería/);
  assert.doesNotMatch(script.join(' '), /fútbol/, 'muted is out');
  assert.ok(script.findIndex((line) => line.includes('batería')) < script.findIndex((line) => line.includes('Lluvia')), 'his topic first');
  assert.match(script.at(-1)!, /eso es todo/);
  const queue = radioQueue(readHogar(ctx.docs).news ?? [], readHogar(ctx.docs).newsProfile ?? [], NOW);
  assert.equal(queue.length, 2);
  assert.ok(radioScript([])[0]!.includes('No tengo noticias'));
  const out = await runTool('noticias', { hacer: 'radio' }, ctx);
  assert.match(JSON.stringify(out.result), /guion_radio/);
});

// ---------------------------------------------------------------- 33 and 56: verified, already there

test('points 33 and 56: animated face and year recap already exist and answer', async () => {
  new World();
  const ctx = await open();
  const year = recap(ctx, '2026');
  assert.equal(year.title, 'Tu 2026');
  // The face itself is covered by tests/avatar/helen.test.ts (visemes move the mouth).
  const { visemeAt } = await import('../src/lib/speech.ts');
  assert.notEqual(visemeAt('hola', 0), 'sil');
});

// ---------------------------------------------------------------- 18/20: shopping specialist

test('points 18/20: quantities per person minus pantry, unit prices, liked brands, allergens block', async () => {
  new World();
  const ctx = await open();
  await addPantry(ctx, { name: 'Arroz', qty: 500, unit: 'g' });
  const plan = shoppingPlan(ctx, [{ name: 'Arroz', perPerson: 80, unit: 'g', pack: 1000 }], 4);
  assert.deepEqual(plan[0], { name: 'Arroz', need: 320, have: 500, buy: 0, packs: 0, unit: 'g' }, 'pantry covers it');
  assert.deepEqual(howMuch(80, 4, 100, 1000), { need: 320, buy: 220, packs: 1 });
  assert.deepEqual(unitPriceCents(95, 1, 'l'), { cents: 95, per: 'l' });
  assert.deepEqual(unitPriceCents(60, 500, 'g'), { cents: 120, per: 'kg' });

  await likeBrand(ctx, 'kétchup', 'LaQueGusta', true);
  const near = compareOffers(
    [
      { what: 'kétchup', brand: 'Barata', cents: 100, amount: 500, unit: 'g' },
      { what: 'kétchup', brand: 'LaQueGusta', cents: 105, amount: 500, unit: 'g' },
    ],
    readHogar(ctx.docs).likes ?? [],
  );
  assert.equal(near[0]!.brand, 'LaQueGusta', 'liked wins when it costs almost the same');
  assert.match(near[0]!.why, /marca que te gustó/);
  const far = compareOffers(
    [
      { what: 'kétchup', brand: 'Barata', cents: 100, amount: 500, unit: 'g' },
      { what: 'kétchup', brand: 'LaQueGusta', cents: 200, amount: 500, unit: 'g' },
    ],
    readHogar(ctx.docs).likes ?? [],
  );
  assert.equal(far[0]!.brand, 'Barata', 'spending least wins when the liked one is dear');

  await ctx.docs.update('cuerpo', NO_CUERPO, () => ({ allergens: [{ id: 'a1', name: 'frutos secos', at: NOW.toISOString() }] }));
  const compared = await compareShopping(
    ctx,
    [
      { what: 'barrita de almendra', cents: 50, amount: 100, unit: 'g' },
      { what: 'barrita de avena', cents: 80, amount: 100, unit: 'g' },
    ],
    { usual: 'barrita de avena', touchesDiet: true },
  );
  assert.equal(compared.winner!.what, 'barrita de avena', 'the allergen never wins, even cheaper');
  assert.ok(compared.proposal, 'a diet-touching change becomes a proposal for the nutritionist');
  const proposals = readHogar(ctx.docs);
  assert.ok(proposals);
  const cuerpo = ctx.docs.read('cuerpo', NO_CUERPO);
  assert.equal(cuerpo.proposals?.[0]?.kind, 'compra');
  assert.equal(cuerpo.proposals?.[0]?.status, 'pendiente', 'proposed, not applied');
});

test('points 18/20: price history also from a ticket photo, totals are not products', async () => {
  kitchen(new World());
  const ctx = await open();
  const lines = parseTicket('MERCADONA\nLECHE ENTERA 1L 0,95\nHUEVOS 12UD 2,40\nTOTAL 3,35\nTARJETA 3,35');
  assert.deepEqual(lines.map((line) => [line.what, line.cents]), [['Leche entera', 95], ['Huevos', 240]]);
  const saved = await noteTicket(ctx, 'LECHE ENTERA 1L 0,95\nPAN 0,60', 'Mercadona');
  assert.equal(saved.length, 2);
  await noteTicket(ctx, 'LECHE ENTERA 1L 1,05', 'Mercadona');
  const stats = pricesOf(ctx, 'Leche entera');
  assert.equal(stats.count, 2);
  assert.equal(stats.cheapest!.cents, 95);
  assert.equal(stats.last!.cents, 105);
  const out = await runTool('especialista_compra', { hacer: 'precios', que: 'Leche entera' }, ctx);
  assert.match(String(out.done), /más barato/);
});

// ---------------------------------------------------------------- 21/61/23: pantry, expiry, barcodes

test('points 21 and 61: tablet taps, opening and freezing recalculate expiry, low stock warns and lists', async () => {
  const world = new World();
  kitchen(world);
  const ctx = await open();
  const milk = await addPantry(ctx, { name: 'Leche', qty: 2, unit: 'l', expires: '2027-01-10', min: 1 });
  const tapped = await tapPantry(ctx, milk.id, 'gastado');
  assert.equal(tapped.item.qty, 1);
  assert.match(tapped.alert ?? '', /queda poco/i);
  assert.equal(tapped.listed, true, 'low stock goes to the shopping list');
  assert.ok(world.titled('Leche'));
  const back = await tapPantry(ctx, milk.id, 'repuesto');
  assert.equal(back.item.qty, 2);

  const opened = await setPantryState(ctx, 'Leche', 'abierto');
  assert.equal(effectiveExpiry(opened), '2026-12-26', 'opened on the 22nd, four days by default');
  const frozen = await setPantryState(ctx, 'Leche', 'congelado');
  assert.ok(effectiveExpiry(frozen)! <= '2026-12-26', 'freezing after opening keeps the earlier clock');
  const alerts = pantryAlerts([opened], '2026-12-24');
  assert.ok(alerts.some((alert) => /caduca en 2 días/.test(alert.why)));
  const later = await open(undefined, new Date('2026-12-24T13:20:00Z'));
  assert.equal(await tickPantry(later), true, 'warns once');
  assert.equal(await tickPantry(await open(undefined, new Date('2026-12-24T14:20:00Z'))), false, 'not twice');
  assert.ok(world.pushed.length >= 1);
});

test('point 23: barcodes are checked and the own catalogue learns products', async () => {
  kitchen(new World());
  const ctx = await open();
  // Real ones, of the three lengths there are: EAN-13, UPC-A and EAN-8.
  for (const code of ['4006381333931', '5901234123457', '036000291452', '96385074', '73513537']) assert.equal(validBarcode(code), true, code);
  for (const code of ['4006381333937', '5901234123450', '036000291453', '96385070']) assert.equal(validBarcode(code), false, `${code}: the check digit catches a misread`);
  await saveProduct(ctx, { barcode: '8412345678905', name: 'Leche entera', brand: 'DeCasa', amount: 1, unit: 'l' });
  assert.equal(productOf(ctx, '8412345678905')!.name, 'Leche entera');
  await assert.rejects(saveProduct(ctx, { barcode: '123', name: 'Nada' }), /no cuadra/);
  const out = await runTool('despensa', { hacer: 'codigo', codigo: '8412345678905' }, ctx);
  assert.match(String(out.done), /Leche entera/);
  const unknown = await runTool('despensa', { hacer: 'codigo', codigo: '4006381333931' }, ctx);
  assert.match(String(unknown.done), /no está en tu catálogo/);
});

test('points 18 and 20: a pack counts whole and the price kept is the one of a unit', () => {
  const read = (...lines: string[]) => parseTicket(lines.join('\n')).map(({ what, cents, amount, unit }) => [what, cents, amount, unit]);
  assert.deepEqual(read('AGUA 6X1,5L 2,10', '2 x HUEVOS 12UD 1,20 2,40', 'CEREALES 500G 2,00'), [
    ['Agua', 210, 9, 'l'],
    ['Huevos', 120, 12, 'ud'],
    ['Cereales', 200, 500, 'g'],
  ]);
  // Mercadona puts first how many, and the price of one before the whole.
  assert.deepEqual(read('1 BOLSA PLASTICO 0,15', '2 LECHE SEMI 6X1L 5,04 10,08', '1 PIZZA 3 QUESOS 2,30', 'TOTAL 12,53'), [
    ['Bolsa plastico', 15, undefined, undefined],
    ['Leche semi', 504, 6, 'l'],
    ['Pizza 3 quesos', 230, undefined, undefined],
  ]);
});

test('point 74: the timer of each step is what the recipe says', () => {
  const minutes = (step: string) => kitchenSteps(step)[0]!.timerMinutes;
  const said: Array<[string, number | undefined]> = [
    ['Hornea 1 hora y media', 90], ['Hornea una hora y media a 180 grados', 90], ['Hornea 1,5 horas', 90], ['Deja 1 h 20 a fuego lento', 80], ['Asa 1h30', 90],
    ['Deja reposar media hora', 30], ['Tres cuartos de hora en el horno', 45], ['Hora y cuarto en el horno', 75], ['Cuece 10-12 minutos', 10],
    ['Hornea 1 hora y deja reposar 10 minutos', 60], ['Precalienta a 180 grados y hornea 20 min', 20], ['Hornea 1 hora 180 grados', 60],
    ['Reposa 12 horas en la nevera', 720], ['30 segundos en el micro', undefined], ['Añade 2 huevos y mezcla', undefined],
  ];
  assert.deepEqual(said.map(([step]) => [step, minutes(step)]), said);
});

// ---------------------------------------------------------------- 31: Home Assistant

test('point 31: Home Assistant is optional, token only in the environment, fakes in tests', async () => {
  new World();
  delete process.env.HELEN_HOME_ASSISTANT_URL;
  delete process.env.HELEN_HOME_ASSISTANT_TOKEN;
  const ctx = await open();
  const ready = homeAssistantReady(ctx);
  assert.equal(ready.ready, false);
  assert.match(ready.missing ?? '', /HELEN_HOME_ASSISTANT_TOKEN/);
  await assert.rejects(haStates(ctx), /Home Assistant/);

  process.env.HELEN_HOME_ASSISTANT_URL = 'http://casa.local:8123';
  process.env.HELEN_HOME_ASSISTANT_TOKEN = 'token-de-prueba';
  const real = haTransport.fetch;
  const seen: Array<{ url: string; auth: string | null; body?: string }> = [];
  haTransport.fetch = async (url, init) => {
    seen.push({ url, auth: new Headers(init.headers).get('authorization'), body: init.body as string | undefined });
    if (url.endsWith('/api/states')) return Response.json([{ entity_id: 'light.salon', state: 'off', attributes: { friendly_name: 'Salón' } }]);
    return Response.json([{ entity_id: 'light.salon', state: 'on' }]);
  };
  try {
    assert.equal(homeAssistantReady(ctx).ready, true);
    assert.equal((await haStates(ctx, 'light'))[0]!.entity_id, 'light.salon');
    assert.match(seen[0]!.auth ?? '', /^Bearer /);
    const changed = await haService(ctx, 'light', 'turn_on', 'light.salon');
    assert.equal(changed[0]!.state, 'on');
    // Turning things on asks first: the tool answers with his yes pending.
    const asked = await runTool('casa_conectada', { hacer: 'encender', entidad: 'light.salon' }, ctx);
    assert.ok(asked.ask, 'needs his yes before touching the house');
  } finally {
    haTransport.fetch = real;
    delete process.env.HELEN_HOME_ASSISTANT_URL;
    delete process.env.HELEN_HOME_ASSISTANT_TOKEN;
  }
});

// ---------------------------------------------------------------- 42 and 75: shared expenses, savings

test('points 42 and 75: shared expenses split into debts; savings month by month', async () => {
  new World();
  const ctx = await open('gasto a medias ahorro');
  const out = await runTool('finanzas', { hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: 30, concepto: 'cena', entre: ['Javi', 'yo'] }] }, ctx);
  assert.ok(out.done || out.result);
  const debts = await runTool('finanzas', { hacer: 'ver', que: 'deudas' }, await open('deudas'));
  assert.match(JSON.stringify(debts), /Javi/);

  const months = monthlySavings([
    { id: '1', at: '2026-11-05T10:00:00Z', kind: 'ingreso', total: 100_000 },
    { id: '2', at: '2026-11-20T10:00:00Z', kind: 'gasto', total: 40_000 },
    { id: '3', at: '2026-11-21T10:00:00Z', kind: 'traspaso', total: 10_000, to: 'Ahorros' },
    { id: '4', at: '2026-12-05T10:00:00Z', kind: 'ingreso', total: 100_000 },
    { id: '5', at: '2026-12-20T10:00:00Z', kind: 'gasto', total: 130_000 },
  ]);
  assert.deepEqual(months.map((row) => [row.month, row.savedCents, row.setAsideCents]), [['2026-11', 60_000, 10_000], ['2026-12', -30_000, 0]]);
  await ctx.docs.update('money', NO_MONEY, () => ({ ...NO_MONEY, movements: [{ id: 'm1', at: '2026-12-01T10:00:00Z', kind: 'ingreso' as const, total: 50_000 }] }));
  const ahorro = await runTool('finanzas', { hacer: 'ver', que: 'ahorro' }, await open('cuánto he ahorrado'));
  assert.match(String(ahorro.done), /quedaron/);
});

// ---------------------------------------------------------------- 62/63: route and house tasks

test('point 62: the list learns the route through each shop; point 63 house tasks already tick', async () => {
  new World();
  const ctx = await open();
  await learnShopRoute(ctx, 'Mercadona', ['Pan', 'Leche', 'Huevos']);
  await learnShopRoute(ctx, 'Mercadona', ['Pan', 'Huevos', 'Leche']);
  const ordered = orderedShopping(ctx, [{ title: 'Huevos' }, { title: 'Pan' }, { title: 'Leche' }, { title: 'Café' }], 'Mercadona');
  assert.equal(ordered[0]!.title, 'Pan');
  assert.equal(ordered.at(-1)!.title, 'Café', 'not learnt yet goes last');
  const route = learnRoute(undefined, 'BM', ['A', 'B'], NOW.toISOString());
  assert.deepEqual(orderByRoute([{ title: 'B' }, { title: 'A' }], route).map(({ title }) => title), ['A', 'B']);
  // 63 was already done: chores with buttons in extras/house.ts, tickHouse in the heartbeat.
  const casa = await runTool('casa', { hacer: 'cada', que: 'las sábanas', cada_dias: 15 }, await open('sábanas cada 15 días'));
  assert.match(String(casa.done), /Te aviso/);
});

// ---------------------------------------------------------------- 73: family guests

test('point 73: family sees the menu and adds shopping, and nothing else', async () => {
  new World();
  const ctx = await open();
  await ctx.docs.update('diet', NO_DIET, () => ({
    diets: [{ id: 'd1', name: 'Mi dieta', from: '2026-12-01', active: true as const, meals: [{ id: 'm1', days: [], moment: 'comida' as const, text: 'Arroz con pollo' }] }],
  }));
  const { guest, code } = await addGuest(ctx, 'Mamá');
  assert.ok(code.length >= 8);
  assert.equal(guestOf(ctx, code)!.name, 'Mamá');
  assert.equal(guestOf(ctx, 'XXXX-XXXX'), undefined);
  assert.equal(guestCan(guestOf(ctx, code), 'ver_menu'), true);
  assert.equal(guestCan(guestOf(ctx, code), 'apuntar_compra'), true);
  for (const action of ['ver_dinero', 'ver_correo', 'ver_salud', 'ajustes', 'hablar'] as const) assert.equal(guestCan(guestOf(ctx, code), action), false, action);
  assert.throws(() => requireGuest(ctx, code, 'ver_dinero'), /solo para ver el menú/);
  const view = guestView(ctx);
  assert.match(JSON.stringify(view.menu), /Arroz con pollo/);
  await guestAddShopping(ctx, code, 'Pan');
  assert.match(JSON.stringify(guestView(ctx).shopping), /Pan \(lo apunta Mamá\)/);
  // The code itself is never stored.
  assert.doesNotMatch(JSON.stringify(readHogar(ctx.docs)), new RegExp(code.replace('-', '\\-')));
  await revokeGuest(ctx, guest.id);
  assert.equal(guestOf(ctx, code), undefined, 'revoked is out at once');
});

// ---------------------------------------------------------------- 74: kitchen mode

test('point 74: kitchen mode in big steps, timers found, hands-free words understood', async () => {
  new World();
  const ctx = await open();
  const steps = kitchenSteps('1. Bate los huevos.\n2. Deja reposar 10 minutos.\n3. A la sartén, 2 minutos por lado.');
  assert.equal(steps.length, 3);
  assert.equal(steps[1]!.timerMinutes, 10);
  assert.equal(kitchenSay('siguiente'), 'siguiente');
  assert.equal(kitchenSay('repite eso'), 'repite');
  assert.equal(kitchenSay('pon el temporizador'), 'temporizador');
  const kitchen = await startKitchen(ctx, { id: 'r1', name: 'Tortilla', category: 'cena', kcal: 300, protein: 20, carbs: 10, fats: 20, ingredients: [{ name: 'Huevos', amount: 4, unit: 'ud' }], instructions: 'Bate. Cuaja 5 minutos.', tags: [], servings: 2 }, 4);
  assert.equal(kitchen.ingredients[0]!.amount, 8, 'scaled to the people');
  const out = await runTool('cocina', { hacer: 'decir', dicho: 'siguiente', paso: 1 }, ctx);
  assert.match(String(out.done), /Paso 2 de 2/);
});

// ---------------------------------------------------------------- switches and actions

test('what is new can be switched off without deleting; the shopping specialist and the pantry wait for him, and his list does not', async () => {
  new World();
  const ctx = await open();
  const offered = async () => toolDeclarations(await open()).map(({ name }) => name);
  for (const tool of ['documentos', 'noticias', 'casa_conectada', 'familia', 'cocina', 'compra']) assert.ok((await offered()).includes(tool), tool);
  for (const tool of ['despensa', 'especialista_compra']) assert.ok(!(await offered()).includes(tool), tool);
  await setFeature(ctx, 'despensa', true);
  assert.ok((await offered()).includes('despensa'));
  await addPantry(ctx, { name: 'Leche', qty: 1, unit: 'l' });
  await setFeature(ctx, 'despensa', false);
  const refused = await runTool('despensa', { hacer: 'ver' }, await open());
  assert.match(JSON.stringify(refused.result), /despensa.*apagad/i);
  assert.equal(readHogar((await open()).docs).pantry?.length, 1, 'off deletes nothing');
  await setFeature(ctx, 'informacion', false);
  assert.match(JSON.stringify((await runTool('noticias', { hacer: 'ver' }, await open())).result), /apagad/);
  // The tablet buttons go through actions, with the tap as permission.
  const item = readHogar((await open()).docs).pantry![0]!;
  const done = await act(actionSchema.parse({ action: 'pantryTap', id: item.id, do: 'repuesto' }), await open());
  assert.equal(done?.pantry?.qty, 2);
  const guest = await act(actionSchema.parse({ action: 'guestAdd', name: 'Hermana' }), await open());
  assert.ok(guest?.guestCode);
});
