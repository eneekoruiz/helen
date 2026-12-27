import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fixed, Movement } from '../src/lib/contract.ts';
import {
  compareCarInsurance,
  compareTariffs,
  compareTravel,
  flightChange,
  habitPattern,
  habitReferral,
  habitView,
  parseCarCoverage,
  parseInternetBill,
  savingsPlan,
  travelModeNote,
  type CarPolicy,
  type HabitPlan,
  type InternetBill,
  type TravelOffer,
} from '../src/lib/ideasB.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { setLifeMode } from '../src/server/equipo.ts';
import {
  addHabitPlan,
  addItineraryItem,
  addSavingsGoal,
  addTravelSource,
  compareCarQuotesAndSave,
  compareTariffsAndSave,
  compareTravelAndSave,
  decideCut,
  ideasBView,
  markHabitDay,
  noteHabitMoment,
  recordFlightUpdate,
  saveCarPolicy,
  saveInternetBill,
  saveItinerary,
  tickIdeasB,
  watchFlight,
} from '../src/server/ideasB.ts';
import { NO_INICIATIVA } from '../src/server/iniciativa.ts';
import { NO_MONEY } from '../src/server/money.ts';
import { setLevel } from '../src/server/permisos.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { setFeature } from '../src/server/switches.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
const TODAY = '2026-12-22';
async function open(
  said = 'hotel vuelo coche itinerario ahorro factura de internet seguro de coche mi vuelo habito recaida',
  now = NOW,
): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}
const queue = async () => (await open()).docs.read('iniciativa', NO_INICIATIVA).helenQueue;
const movement = (patch: Partial<Movement>): Movement => ({
  id: `v${Math.random()}`,
  at: '2026-12-01T10:00:00Z',
  kind: 'gasto',
  total: 1000,
  category: 'ocio',
  ...patch,
});

async function seedMoney(ctx: Context): Promise<void> {
  const fixed: Fixed[] = [
    { id: 'f1', kind: 'gasto', total: 3000, who: 'Gimnasio Ejemplo', what: 'Cuota gimnasio', every: 'month', from: '2026-01-05', times: 11 },
  ];
  const movements: Movement[] = [
    movement({ id: 'i1', kind: 'ingreso', total: 90000, at: '2026-10-01T10:00:00Z', category: undefined, what: 'Nómina' }),
    movement({ id: 'i2', kind: 'ingreso', total: 90000, at: '2026-11-01T10:00:00Z', category: undefined, what: 'Nómina' }),
    movement({ id: 'i3', kind: 'ingreso', total: 90000, at: '2026-12-01T10:00:00Z', category: undefined, what: 'Nómina' }),
    // ocio: 180 €/month over the last 90 days; comida: 120 €/month; casa (essential): 400 €/month.
    ...['2026-10-10', '2026-11-10', '2026-12-10'].map((day, i) => movement({ id: `o${i}`, at: `${day}T10:00:00Z`, total: 18000, category: 'ocio', what: 'Cine y copas' })),
    ...['2026-10-11', '2026-11-11', '2026-12-11'].map((day, i) => movement({ id: `c${i}`, at: `${day}T10:00:00Z`, total: 12000, category: 'comida', what: 'Menús' })),
    ...['2026-10-12', '2026-11-12', '2026-12-12'].map((day, i) => movement({ id: `h${i}`, at: `${day}T10:00:00Z`, total: 40000, category: 'casa', what: 'Alquiler' })),
    movement({ id: 'g1', at: '2026-12-05T10:00:00Z', total: 3000, who: 'Gimnasio Ejemplo', what: 'Cuota gimnasio', category: 'salud' }),
  ];
  await ctx.docs.update('money', NO_MONEY, () => ({ ...NO_MONEY, fixed, movements }));
}

// ---------------------------------------------------------------- travel comparison

const hotel = (patch: Partial<TravelOffer>): TravelOffer => ({
  id: 'h1',
  kind: 'hotel',
  name: 'Hotel Ejemplo',
  provider: 'Proveedor Ejemplo',
  cents: 30000,
  cancellation: 'sin',
  at: '2026-12-22T10:00:00Z',
  from: 'helen',
  ...patch,
});

test('ideasB: hotels compared on the total with taxes, cancellation and reviews; cheapest and best both named', () => {
  const ranked = compareTravel(
    [
      hotel({ id: 'a', name: 'Barato sin cancelación', cents: 27000, taxesCents: 3000 }),
      hotel({
        id: 'b',
        name: 'Con cancelación gratis',
        cents: 33000,
        totalIsFinal: true,
        cancellation: 'gratis',
        cancelUntil: '2027-04-01',
        perks: ['desayuno'],
        reviews: [{ source: 'Fuente Ejemplo', rating: 4.8, count: 2000 }],
      }),
      hotel({ id: 'c', name: 'Sin datos', cents: 50000, cancellation: 'desconocida' }),
    ],
    { nights: 3, budgetCents: 40000, needs: ['desayuno'] },
  );
  const byId = new Map(ranked.map((one) => [one.id, one]));
  assert.equal(byId.get('a')?.totalCents, 30000, 'base + taxes, not the base alone');
  assert.equal(byId.get('b')?.totalCents, 33000, 'a final total is not taxed twice');
  assert.equal(byId.get('b')?.perNightCents, 11000);
  assert.equal(ranked[0]?.id, 'b', 'free cancellation and real reviews beat a slightly cheaper no-refund room');
  assert.match(byId.get('a')!.why, /el total más barato/);
  assert.match(byId.get('b')!.why, /cancelación gratis hasta el 1 de abril/);
  assert.ok(byId.get('c')!.warnings.some((warning) => warning.includes('no dice la cancelación')));
  assert.ok(byId.get('c')!.warnings.some((warning) => warning.includes('presupuesto')));
  assert.ok(byId.get('a')!.warnings.some((warning) => warning.includes('desayuno')));
});

test('ideasB: flights name stops and duration, cars warn about the deposit apart from the total', () => {
  const flights = compareTravel([
    hotel({ id: 'f1', kind: 'vuelo', name: 'Directo', cents: 12000, totalIsFinal: true, cancellation: 'parcial', stops: 0, durationMin: 130 }),
    hotel({ id: 'f2', kind: 'vuelo', name: 'Con escala', cents: 9000, taxesCents: 2000, cancellation: 'sin', stops: 1, durationMin: 400 }),
  ]);
  assert.match(flights.find(({ id }) => id === 'f1')!.why, /directo/);
  assert.match(flights.find(({ id }) => id === 'f2')!.why, /1 escala/);
  const cars = compareTravel([
    hotel({ id: 'c1', kind: 'coche', name: 'Compacto', cents: 15000, totalIsFinal: true, cancellation: 'gratis', depositCents: 60000, mileageKm: 'ilimitado' }),
    hotel({ id: 'c2', kind: 'coche', name: 'Pequeño', cents: 12000, totalIsFinal: true, cancellation: 'gratis', mileageKm: 300 }),
  ]);
  assert.equal(cars.find(({ id }) => id === 'c1')?.totalCents, 15000, 'the deposit is not part of the price');
  assert.ok(cars.find(({ id }) => id === 'c1')!.warnings.some((warning) => warning.includes('depósito')));
  assert.match(cars.find(({ id }) => id === 'c1')!.why, /km ilimitados/);
});

test('ideasB: search delegated to Helen, booking asks first and stops before paying, never says booked', async () => {
  new World();
  const searched = await runTool(
    'viajes_buscar',
    { hacer: 'buscar', tipo: 'hotel', donde: 'Lisboa', entrada: '2027-04-03', salida: '2027-04-06', personas: 2, necesita: ['desayuno'] },
    await open(),
  );
  assert.match(searched.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /TOTAL con tasas/);
  assert.match((await queue())[0]!.what, /No reserves ni pagues/);
  assert.equal(ideasBView(await open()).comparisons[0]?.status, 'buscando_helen');

  const comparison = await compareTravelAndSave(
    await open(),
    { kind: 'hotel', to: 'Lisboa', checkIn: '2027-04-03', checkOut: '2027-04-06', guests: 2 },
    [
      { name: 'Hotel Uno', provider: 'Proveedor Uno', euros: 270, taxesEuros: 30, cancellation: 'sin' },
      { name: 'Hotel Dos', provider: 'Proveedor Dos', euros: 330, totalIsFinal: true, cancellation: 'gratis', cancelUntil: '2027-04-01', url: 'https://example.com/hotel-dos' },
    ],
  );
  assert.equal(ideasBView(await open()).comparisons.length, 1, 'the pending search is replaced by the comparison');
  const asked = await runTool('viajes_buscar', { hacer: 'reservar', comparacion: comparison.id }, await open());
  assert.ok(asked.ask, 'asks before booking');
  assert.match(asked.ask!.question, /en total con tasas/);
  assert.equal((await queue()).length, 1, 'nothing delegated before his yes');
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /Parará antes de pagar/);
  assert.match(done.done!, /no consta reservada/);
  assert.match((await queue())[1]!.what, /para ANTES de pagar/);
  assert.equal(ideasBView(await open()).comparisons[0]?.status, 'delegada_helen');
  // His own way: the link, and only his word marks it booked.
  const ownWay = await runTool('viajes_buscar', { hacer: 'reservar', comparacion: comparison.id, via: 'yo' }, await open());
  const left = await runApproved(ownWay.ask!.run, await open());
  assert.match(left.done!, /example\.com\/hotel-dos/);
  const marked = await runTool('viajes_buscar', { hacer: 'ya_reservada', comparacion: comparison.id }, await open());
  assert.match(marked.done!, /reservado por ti/);
  // No offers, no invented comparison; sources carry no credentials.
  await assert.rejects(
    compareTravelAndSave(await open(), { kind: 'vuelo', to: 'Roma', checkIn: '2027-05-01' }, [{ name: 'X', provider: 'Y', euros: 50 }]),
    /no invento precios/,
  );
  await assert.rejects(addTravelSource(await open(), { name: 'Mala', searchUrl: 'https://user:pass@example.com/?q={q}' }), /sin usuario ni contraseña/);
  const source = await addTravelSource(await open(), { name: 'Viajes Ejemplo', kind: 'hotel', searchUrl: 'https://example.com/buscar?q={q}' });
  assert.equal(source.kind, 'hotel');
});

// ---------------------------------------------------------------- itinerary and modes

test('ideasB: itinerary saved and ordered, travel mode integrated, outside items warned', async () => {
  new World();
  const itinerary = await saveItinerary(await open(), { name: 'Lisboa', fromDay: '2026-12-21', toDay: '2026-12-24' });
  await addItineraryItem(await open(), itinerary.id, { day: '2026-12-23', time: '10:00', kind: 'actividad', title: 'Tranvía 28', place: 'Alfama' });
  await addItineraryItem(await open(), itinerary.id, { day: '2026-12-21', time: '07:30', kind: 'vuelo', title: 'Vuelo a Lisboa', status: 'reservado_por_el' });
  await addItineraryItem(await open(), itinerary.id, { day: '2026-12-30', kind: 'otro', title: 'Fuera de fechas' });
  const view = ideasBView(await open());
  const [entry] = view.itineraries;
  assert.deepEqual(entry!.itinerary.items.map(({ title }) => title).slice(0, 1), ['Tranvía 28'], 'stored as given');
  assert.match(entry!.text, /21 de diciembre, 07:30: Vuelo a Lisboa/);
  assert.ok(entry!.text.indexOf('Vuelo a Lisboa') < entry!.text.indexOf('Tranvía 28'), 'read in day and hour order');
  assert.ok(entry!.warnings.some((warning) => warning.includes('fuera del viaje')));
  assert.match(view.modeNote, /sin modo viaje/);
  await setLifeMode(await open(), 'viaje');
  assert.match(ideasBView(await open()).modeNote, /modo viaje está puesto/);
  assert.match(travelModeNote({ ...itinerary, fromDay: '2026-12-23', toDay: '2026-12-26' }, null, TODAY), /empieza mañana/);
  const seen = await runTool('itinerario', { hacer: 'ver' }, await open());
  assert.match(seen.done!, /Itinerario de Lisboa/);
});

// ---------------------------------------------------------------- flight tracking

test('ideasB: flight watch records changes with their source and delegates the check to Helen', async () => {
  new World();
  await watchFlight(await open(), { code: 'IB3456', day: '2026-12-23', from: 'Bilbao', to: 'Lisboa', scheduledDepart: '07:30', scheduledArrive: '08:45' });
  const { watch, change } = await recordFlightUpdate(await open(), 'IB3456', {
    status: 'retrasado',
    depart: '08:15',
    gate: 'B4',
    source: 'Helen',
  });
  assert.equal(change.important, true);
  assert.match(change.text, /45 min más tarde/);
  assert.match(change.text, /puerta B4/);
  assert.match(change.text, /según Helen/);
  assert.equal(watch.history.length, 1);
  const calm = flightChange(watch, { at: NOW.toISOString(), status: 'retrasado', depart: '08:15', gate: 'B4', source: 'Helen' });
  assert.equal(calm.changed, false);
  const checked = await runTool('vuelo_seguimiento', { hacer: 'revisar' }, await open());
  assert.match(checked.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /IB3456/);
  assert.match((await queue())[0]!.what, /no inventes su estado/);
  // The heartbeat asks Helen once for a stale flight, then waits.
  new World();
  await watchFlight(await open(), { code: 'VY1234', day: '2026-12-23' });
  assert.equal(await tickIdeasB(await open()), true);
  assert.equal((await queue()).length, 1);
  assert.equal(await tickIdeasB(await open()), false, 'second tick does not ask again');
});

// ---------------------------------------------------------------- savings

test('ideasB: savings goal against real spending, cuts proposed and never applied alone', async () => {
  new World();
  const ctx = await open();
  await seedMoney(ctx);
  const goal = await addSavingsGoal(await open(), { name: 'Viaje a Japón', targetEuros: 2000, savedEuros: 500, byDay: '2027-06-22' });
  const plan = ideasBView(await open()).savings.find(({ goal: one }) => one.id === goal.id)!;
  assert.equal(plan.leftCents, 150000);
  assert.equal(plan.incomeMonthlyCents, 90000);
  assert.ok(plan.neededMonthlyCents > 20000 && plan.neededMonthlyCents < 30000);
  const ocio = plan.cuts.find(({ id }) => id === 'cat-ocio');
  assert.equal(ocio?.monthlyCents, 18000);
  assert.equal(ocio?.cutCents, 3600, '20% of real leisure spending');
  const casa = plan.cuts.find(({ id }) => id === 'cat-casa');
  assert.match(casa!.why, /solo propongo revisarlo/, 'essential categories are reviewed, not cut blindly');
  assert.ok(plan.cuts.some(({ kind }) => kind === 'fijo'), 'fixed lines get their own proposal');
  assert.match(plan.verdict, /Nada se aplica solo|sin recortar/);
  await decideCut(await open(), 'cat-ocio', 'aceptada');
  const after = ideasBView(await open()).savings[0]!;
  assert.equal(after.cuts.find(({ id }) => id === 'cat-ocio')?.status, 'aceptada');
  const added = await runTool('ahorro', { hacer: 'aportar', nombre: 'Japón', aporto_euros: 1500 }, await open());
  assert.match(added.done!, /Objetivo logrado/);
  // Without real movements there are no invented cuts.
  const empty = savingsPlan(
    { id: 'g', name: 'X', targetCents: 100000, savedCents: 0, status: 'activa', at: NOW.toISOString() },
    { movements: [], fixed: [], today: TODAY },
  );
  assert.equal(empty.cuts.length, 0);
  assert.ok(empty.missing.length >= 1);
});

// ---------------------------------------------------------------- internet

const BILL_TEXT = [
  'Movistar — Factura de diciembre',
  'Fibra 600 Mb simétrica y línea móvil con 30 GB',
  'Total a pagar: 54,90 €',
  'Permanencia hasta el 15/01/2027',
].join('\n');

test('ideasB: internet bill read as written, tariffs compared year by year, switch only with his yes', async () => {
  const parsed = parseInternetBill(BILL_TEXT);
  assert.equal(parsed.bill.provider, 'Movistar');
  assert.equal(parsed.bill.monthlyCents, 5490);
  assert.equal(parsed.bill.speedMbps, 600);
  assert.equal(parsed.bill.mobileGb, 30);
  assert.equal(parsed.bill.permanenceUntil, '2027-01-15');

  const bill: InternetBill = {
    id: 'b', provider: 'Movistar', monthlyCents: 5490, speedMbps: 600, includesMobile: true, mobileGb: 30,
    permanenceUntil: '2027-01-15', at: NOW.toISOString(), source: 'factura',
  };
  const ranked = compareTariffs(
    bill,
    [
      { id: 't1', provider: 'Barata Sin Móvil', monthlyCents: 2990, speedMbps: 600, permanenceMonths: 12, at: NOW.toISOString(), from: 'helen' },
      { id: 't2', provider: 'Igual Mejor', monthlyCents: 3990, speedMbps: 1000, includesMobile: true, mobileGb: 50, installCents: 0, promoMonths: 3, promoMonthlyCents: 1990, at: NOW.toISOString(), from: 'helen' },
    ],
    TODAY,
  );
  assert.equal(ranked[0]?.provider, 'Igual Mejor', 'same or better first, even if dearer than a worse tariff');
  assert.equal(ranked[0]?.sameOrBetter, true);
  assert.equal(ranked[0]?.firstYearCents, 1990 * 3 + 3990 * 9);
  assert.ok(ranked[0]!.savingFirstYearCents > 0);
  const worse = ranked.find(({ provider }) => provider === 'Barata Sin Móvil')!;
  assert.equal(worse.sameOrBetter, false);
  assert.ok(worse.warnings.some((warning) => warning.includes('no incluye el móvil')));
  assert.ok(worse.warnings.some((warning) => warning.includes('permanencia actual')));

  new World();
  const saved = await saveInternetBill(await open(), { text: BILL_TEXT });
  assert.equal(saved.bill.monthlyCents, 5490);
  const searched = await runTool('factura_internet', { hacer: 'buscar' }, await open());
  assert.match(searched.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /54,90/);
  await compareTariffsAndSave(await open(), [
    { provider: 'Igual Mejor', monthlyEuros: 39.9, speedMbps: 1000, includesMobile: true, mobileGb: 50 },
  ]);
  const asked = await runTool('factura_internet', { hacer: 'cambiar' }, await open());
  assert.ok(asked.ask, 'asks before switching');
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /Parará antes de contratar/);
  assert.match(done.done!, /no consta cambiado/);
  const marked = await runTool('factura_internet', { hacer: 'ya_cambiada' }, await open());
  assert.match(marked.done!, /Igual Mejor/);
});

// ---------------------------------------------------------------- car insurance

const POLICY_TEXT = [
  'Mapfre — Seguro de coche todo riesgo con franquicia de 300 €',
  'Asistencia en viaje ilimitada, vehículo de sustitución, lunas, robo e incendio',
  'Prima anual total: 612,40 €',
  'Renovación: 10/01/2027',
].join('\n');
const policy: CarPolicy = {
  id: 'p', insurer: 'Mapfre', annualCents: 61240, renewalDay: '2027-01-10',
  coverage: {
    tipo: 'todo_riesgo', franquiciaCents: 30000, asistenciaViaje: true, kmAsistencia: 'ilimitado',
    vehiculoSustitucion: true, lunas: true, robo: true, incendio: true, danosPropios: true,
  },
  at: NOW.toISOString(),
};

test('ideasB: car insurance compared field by field; same cover only when every field is there', async () => {
  const parsed = parseCarCoverage(POLICY_TEXT);
  assert.equal(parsed.insurer, 'Mapfre');
  assert.equal(parsed.annualCents, 61240);
  assert.equal(parsed.coverage.tipo, 'todo_riesgo');
  assert.equal(parsed.coverage.franquiciaCents, 30000);
  assert.equal(parsed.renewalDay, '2027-01-10');

  const ranked = compareCarInsurance(policy, [
    {
      id: 'q1', insurer: 'Barata Peor', annualCents: 42000, at: NOW.toISOString(), from: 'helen',
      coverage: { tipo: 'terceros_ampliado', franquiciaCents: 60000, asistenciaViaje: true, lunas: true },
    },
    {
      id: 'q2', insurer: 'Misma Menos', annualCents: 52000, at: NOW.toISOString(), from: 'helen',
      coverage: { ...policy.coverage },
    },
    {
      id: 'q3', insurer: 'Sin Datos', annualCents: 50000, at: NOW.toISOString(), from: 'helen',
      coverage: { tipo: 'todo_riesgo', franquiciaCents: 30000 },
    },
  ]);
  assert.equal(ranked[0]?.insurer, 'Misma Menos', 'same cover first, even if another is cheaper');
  assert.equal(ranked[0]?.sameCover, true);
  assert.equal(ranked[0]?.savingCents, 9240);
  const worse = ranked.find(({ insurer }) => insurer === 'Barata Peor')!;
  assert.equal(worse.sameCover, false);
  assert.match(worse.why, /peor en:/);
  assert.ok(worse.rows.some(({ field, verdict }) => field === 'franquicia' && verdict === 'peor'));
  const unknown = ranked.find(({ insurer }) => insurer === 'Sin Datos')!;
  assert.equal(unknown.sameCover, false, '«sin dato» is not «igual»');
  assert.match(unknown.why, /sin dato en:/);

  new World();
  await saveCarPolicy(await open(), { text: POLICY_TEXT });
  const searched = await runTool('seguro_coche', { hacer: 'buscar' }, await open());
  assert.match(searched.done!, /cola de Helen/);
  assert.match((await queue())[0]!.what, /MISMA cobertura/);
  assert.match((await queue())[0]!.what, /sin dato/);
  await compareCarQuotesAndSave(await open(), [
    { insurer: 'Misma Menos', annualEuros: 520, coverage: { ...policy.coverage, asistenciaViaje: true, vehiculoSustitucion: true } },
  ]);
  const asked = await runTool('seguro_coche', { hacer: 'cambiar' }, await open());
  assert.ok(asked.ask, 'asks before switching insurance');
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(done.done!, /Parará antes de contratar o cancelar/);
});

// ---------------------------------------------------------------- habits

test('ideasB: habit with warning before the trigger, pattern, streak and relapse without punishment', async () => {
  new World();
  const { plan } = await addHabitPlan(await open(), {
    habit: 'mirar el móvil en la cama',
    triggerTimes: ['22:30'],
    triggerContexts: ['en la cama'],
    replacement: 'dejo el móvil cargando fuera',
    leadMinutes: 15,
  });
  assert.match(plan.ifThen, /Si en la cama, entonces dejo el móvil/);
  const view = ideasBView(await open()).habits[0]!;
  assert.equal(view.nextTrigger?.warnAt, '22:15');
  assert.equal(view.nextTrigger?.time, '22:30');

  await noteHabitMoment(await open(), plan.id, 'en la cama');
  const { pattern } = await noteHabitMoment(await open(), plan.id, 'en la cama');
  assert.equal(pattern.total, 2);
  assert.equal(pattern.contexts[0]?.context, 'en la cama');
  assert.equal(habitPattern([{ at: '2026-12-20T22:40:00Z' }, { at: '2026-12-21T22:10:00Z' }, { at: '2026-12-21T08:00:00Z' }]).peakHours[0], '22:00');

  await markHabitDay(await open(), plan.id, 'resistio', '2026-12-20');
  await markHabitDay(await open(), plan.id, 'resistio', '2026-12-21');
  const relapse = await markHabitDay(await open(), plan.id, 'recaida', TODAY);
  assert.match(relapse.done, /sin castigo/);
  assert.match(relapse.done, /2 días resistidos/);
  const after = ideasBView(await open()).habits[0]!;
  assert.equal(after.resistedDays, 2);
  assert.equal(after.relapseDays, 1);
  assert.equal(after.bestStreak, 2);
  assert.ok(after.strength > 0, 'one relapse does not erase the strength built');
  const pure: HabitPlan = { ...plan, days: { '2026-12-20': 'resistio', '2026-12-21': 'resistio', [TODAY]: 'resistio' } };
  assert.equal(habitView(pure, TODAY).streak, 3);
});

test('ideasB: dependence or symptoms go to a professional; a substance alone is named without judgement', async () => {
  assert.match(habitReferral('beber alcohol', 'tengo temblores y abstinencia')!, /profesional/);
  assert.match(habitReferral('fumar tabaco')!, /Sin juicio/);
  assert.equal(habitReferral('mirar el móvil en la cama'), undefined);
  new World();
  const { referral } = await addHabitPlan(await open(), { habit: 'beber alcohol', triggerTimes: ['20:00'], ifThen: 'Si pica y hay mono, entonces llamo a mi médico.' });
  assert.match(referral!, /112|profesional/);
});

test('ideasB: heartbeat warns before the trigger once, pauses with life modes, tells renewals once', async () => {
  new World();
  // Madrid 14:20; trigger 14:30 with 15 minutes of lead: inside the warning window.
  await addHabitPlan(await open(), { habit: 'picar entre horas', triggerTimes: ['14:30'], replacement: 'un vaso de agua', leadMinutes: 15 });
  await saveInternetBill(await open(), { provider: 'Movistar', monthlyEuros: 54.9, permanenceUntil: '2027-01-10' });
  await saveCarPolicy(await open(), { insurer: 'Mapfre', annualEuros: 612.4, renewalDay: '2027-01-05', coverage: { tipo: 'todo_riesgo' } });
  await addSavingsGoal(await open(), { name: 'Regalo', targetEuros: 300, byDay: '2026-12-27' });
  assert.equal(await tickIdeasB(await open()), true);
  const told = (await open()).docs.read('ideasb', {} as { told?: string[] }).told ?? [];
  assert.ok(told.some((key) => key.startsWith('habito|')));
  assert.ok(told.some((key) => key.startsWith('internet|')));
  assert.ok(told.some((key) => key.startsWith('seguro|')));
  assert.ok(told.some((key) => key.startsWith('ahorro|')));
  assert.equal(await tickIdeasB(await open()), false, 'nothing is told twice');
  // In a pausing mode nobody insists with the habit warning.
  new World();
  await addHabitPlan(await open(), { habit: 'picar entre horas', triggerTimes: ['14:30'], leadMinutes: 15 });
  await setLifeMode(await open(), 'dia_malo');
  assert.equal(await tickIdeasB(await open()), false);
});

// ---------------------------------------------------------------- switches, levels and actions

test('ideasB: each capacity has its switch; off hides and stops its tools', async () => {
  new World();
  await setFeature(await open(), 'viajes_buscar', false);
  await setFeature(await open(), 'habitos', false);
  const names = toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!names.includes('viajes_buscar'));
  assert.ok(!names.includes('itinerario'), 'the itinerary goes with travel search');
  assert.ok(!names.includes('romper_habito'));
  assert.ok(names.includes('ahorro'), 'the rest goes on');
  const refused = await runTool('romper_habito', { hacer: 'ver' }, await open());
  assert.match((refused.result as { error: string }).error, /apagado/);
});

test('ideasB: permission levels: reservas nunca blocks travel, compra nunca blocks the bill', async () => {
  new World();
  await setLevel(await open(), 'reservas', 'nunca');
  const refused = await runTool('viajes_buscar', { hacer: 'buscar', tipo: 'hotel', donde: 'Lisboa', entrada: '2027-04-03', salida: '2027-04-06' }, await open());
  assert.match((refused.result as { error: string }).error, /nunca/);
  assert.equal((await queue()).length, 0);
  await setLevel(await open(), 'compra', 'nunca');
  const refusedBill = await runTool('factura_internet', { hacer: 'ver' }, await open());
  assert.match((refusedBill.result as { error: string }).error, /nunca/);
});

test('ideasB: Control actions validate and run: search, itinerary, flight, savings, bill, policy, habit', async () => {
  new World();
  assert.ok(actionSchema.safeParse({ action: 'ideasBTravelSearch', kind: 'hotel', to: 'Lisboa', checkIn: '2027-04-03', checkOut: '2027-04-06' }).success);
  assert.ok(!actionSchema.safeParse({ action: 'ideasBSavings', name: 'X', targetEuros: -5 }).success);
  await act({ action: 'ideasBTravelSearch', kind: 'hotel', to: 'Lisboa', checkIn: '2027-04-03', checkOut: '2027-04-06' }, await open());
  await act({ action: 'ideasBItinerary', name: 'Lisboa', fromDay: '2027-04-03', toDay: '2027-04-06' }, await open());
  await act({ action: 'ideasBItineraryItem', day: '2027-04-04', time: '10:00', kind: 'actividad', title: 'Tranvía 28' }, await open());
  await act({ action: 'ideasBFlight', code: 'IB3456', day: '2027-04-03' }, await open());
  await act({ action: 'ideasBSavings', name: 'Japón', targetEuros: 2000, byDay: '2027-12-01' }, await open());
  await act({ action: 'ideasBInternet', text: BILL_TEXT }, await open());
  await act({ action: 'ideasBCar', text: POLICY_TEXT }, await open());
  await act({ action: 'ideasBHabit', habit: 'mirar el móvil en la cama', triggerTimes: ['22:30'], replacement: 'lo dejo fuera' }, await open());
  await act({ action: 'ideasBHabitDo', do: 'resistio' }, await open());
  const view = ideasBView(await open());
  assert.equal(view.comparisons[0]?.status, 'buscando_helen');
  assert.match(view.itineraries[0]!.text, /Tranvía 28/);
  assert.equal(view.flightWatches[0]?.code, 'IB3456');
  assert.equal(view.savings[0]?.goal.name, 'Japón');
  assert.equal(view.internet.bill?.provider, 'Movistar');
  assert.equal(view.car.policy?.insurer, 'Mapfre');
  assert.equal(view.habits[0]?.today, 'resistio');
  assert.ok(view.missing.some((line) => line.includes('antes de pagar')));
});
