import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST as aqui } from '../src/app/api/aqui/route.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { balance, howItGoes } from '../src/server/balance.ts';
import { createContext } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { buildState } from '../src/server/state.ts';
import { distance, homeVerdict, minutesAt, nearest, readSpots, upsert, type SpotsDoc } from '../src/server/spots.ts';
import { tick } from '../src/server/tick.ts';
import { runTool } from '../src/server/tools/index.ts';
import { token, World, NOW } from './fakes.ts';

const at = (iso: string) => new Date(iso);
const HOME = { lat: 40.0, lon: -3.0 };
const LIBRARY = { lat: 40.01, lon: -3.0 };
const spot = (id: string, name: string, type: string, where: object = {}) => ({ id, name, type, radius: 150, ...where });
const SPOTS = [spot('h', 'casa', 'casa', HOME), spot('l', 'la biblioteca', 'estudio', LIBRARY), spot('g', 'el gimnasio', 'deporte', { lat: 40.02, lon: -3.0 })];

function world(doc: Partial<SpotsDoc> = {}): World {
  const made = new World();
  process.env.TELEGRAM_BOT_TOKEN = '1:prueba';
  process.env.TELEGRAM_OWNER_ID = '7';
  made.list(docId('spots'), '', { helen: { spots: SPOTS, visits: [], health: [], ...doc } });
  made.list(docId('settings'), '', { helen: { automations: [], timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, gone: ['manana', 'noche', 'repos', 'insistir', 'semana', 'equilibrio'] } });
  return made;
}
async function open(now = NOW, said = '') {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, channel: 'cron', said });
}
const post = async (body: unknown, key: string | null = token()) => {
  const reply = await aqui(new Request('https://helen.test/api/aqui', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body) }), {});
  return { status: reply.status, ...((await reply.json()) as { ok?: boolean; di?: string }) };
};

test('distance and the nearest place he is inside of', () => {
  assert.ok(Math.abs(distance(HOME, LIBRARY) - 1112) < 10);
  assert.equal(nearest(SPOTS as never, { lat: 40.0101, lon: -3 })?.id, 'l');
  assert.equal(nearest(SPOTS as never, { lat: 40.005, lon: -3 }), undefined);
});

test('home is the house, not the neighbourhood: 60 m in, 120 m out, accuracy never widens', () => {
  const north = (metres: number, accuracy?: number) => ({ lat: HOME.lat + metres / 111_320, lon: HOME.lon, accuracy });
  // Saved radius is still 150 in the fixture; the effective home radius is 60.
  assert.equal(homeVerdict(SPOTS as never, north(20, 10)), 'casa', 'distance + accuracy inside 60 confirms home');
  assert.equal(homeVerdict(SPOTS as never, north(90, 10)), 'desconocida', 'the neighbourhood band confirms neither');
  assert.equal(homeVerdict(SPOTS as never, north(150, 10)), 'fuera', '150 m precise is out, past the exit hysteresis');
  assert.equal(homeVerdict(SPOTS as never, north(0, 200)), 'desconocida', 'a vague fix at the door confirms nothing');
  assert.equal(homeVerdict(SPOTS as never, north(90, 100)), 'desconocida', 'accuracy never widens the fence');
  assert.equal(homeVerdict(SPOTS as never, north(130, 20)), 'desconocida', 'exit needs distance − accuracy past 120');
  assert.equal(homeVerdict(SPOTS as never, north(150, 20)), 'fuera');
  assert.equal(homeVerdict(SPOTS as never, undefined), 'desconocida', 'no coordinates, no verdict');
  assert.equal(nearest(SPOTS as never, north(100, 100)), undefined, 'nearest no longer widens home by accuracy');
  assert.equal(nearest(SPOTS as never, north(20, 10))?.id, 'h');
  // Saving/upserting home normalizes the radius, and a vague fix never grows it.
  const doc = { spots: SPOTS, visits: [], health: [] } as unknown as SpotsDoc;
  assert.equal(upsert(doc, 'casa', north(0, 400)).spot.radius, 60);
  assert.equal(upsert({ spots: [], visits: [], health: [] }, 'casa', north(0, 400)).spot.radius, 60);
});

test('the door refuses whoever has no key, and rubbish', async () => {
  world();
  assert.equal((await post({ que: 'coche', lat: 40, lon: -3 }, null)).status, 401);
  assert.equal((await post({ que: 'coche', lat: 40, lon: -3 }, 'hln_nada')).status, 401);
  for (const bad of [{ que: 'volar' }, { que: 'llego' }, { que: 'coche' }, { que: 'salud' }, { que: 'salud', pasos: 'muchos' }, { que: 'salud', pasos: -4 }, { que: 'estoy', lat: 400, lon: 0 }, { que: 'llego', sitio: 'x', cuando: 'ayer' }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
});

test('figures as Shortcuts writes them', async () => {
  const w = world();
  assert.equal((await post({ que: 'salud', dia: '2026-12-22', pasos: '2.100', minutos: '12,5', entrenos: [{ tipo: 'Fútbol', minutos: '40' }] })).di, 'Apuntado: 2.100 pasos.');
  assert.deepEqual(w.doc('spots').health, [{ day: '2026-12-22', minutes: 13, steps: 2100, workouts: [{ minutes: 40, type: 'Fútbol' }] }]);
  await post({ que: 'coche', lat: '40,123456', lon: '-3.001', sitio: '' });
  assert.equal(w.doc('spots').car.lat, 40.123456);
  assert.equal(w.doc('spots').car.lon, -3.001);
});

test('visits close by themselves and count the time', async () => {
  const w = world();
  const real = Date.now();
  const ago = (hours: number) => new Date(real - hours * 3_600_000).toISOString();
  await post({ que: 'llego', sitio: 'biblioteca', cuando: ago(5) });
  await post({ que: 'llego', lat: 40.02, lon: -3, cuando: ago(3) });
  assert.match((await post({ que: 'salgo', sitio: 'el gimnasio', cuando: ago(2) })).di!, /^Apuntado: 1 h en el gimnasio\./);
  const [library, gym] = w.doc('spots').visits;
  assert.equal(library.out, gym.in);
  assert.ok(gym.out);
  // A way out that never arrives does not make a week of it.
  const doc = { spots: SPOTS, visits: [{ spot: 'l', in: '2026-12-20T08:00:00.000Z' }], health: [] } as unknown as SpotsDoc;
  assert.equal(minutesAt(doc, '2026-12-22', () => true, NOW, 'Europe/Madrid'), 0);
  assert.equal(minutesAt(doc, '2026-12-20', () => true, NOW, 'Europe/Madrid'), 720);
});

test('arriving says what he asked to be reminded of there', async () => {
  const w = world();
  w.list(docId('places'), '', { helen: { items: [{ id: 'r', place: 'casa', what: 'sacar la basura' }] } });
  const reply = await post({ que: 'llego', lat: 40.0001, lon: -3 });
  assert.equal(reply.di, 'Has llegado a casa. Recuerda: sacar la basura.');
  assert.ok(w.messages.some(({ text }) => text.includes('sacar la basura')));
  assert.deepEqual(w.doc('places').items, []);
});

test('the car: said, placed from the card and found again', async () => {
  const w = world();
  const ctx = await open(NOW, 'he dejado el coche aquí, planta 2');
  const parked = await runTool('sitios', { hacer: 'aparcar', nota: 'planta 2' }, ctx);
  assert.equal(parked.cards?.[0]?.kind, 'here');
  await act(actionSchema.parse({ action: 'here', as: 'coche', lat: 40.5, lon: -3.5, name: 'planta 2' }), ctx);
  const found = await runTool('sitios', { hacer: 'donde_coche' }, await open(NOW, '¿dónde he dejado el coche?'));
  assert.deepEqual(found.cards, [{ kind: 'car', car: { at: NOW.toISOString(), lat: 40.5, lon: -3.5, note: 'planta 2' } }]);
  assert.equal((await buildState(await open())).places?.car?.note, 'planta 2');
  await act({ action: 'forgetCar' }, ctx);
  assert.equal(w.doc('spots').car, undefined);
});

test('far from home for three hours is asked once', async () => {
  const w = world();
  w.pages['https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=es&lat=41.40&lon=2.17'] = JSON.stringify({ address: { city: 'Barcelona' } });
  const then = new Date(Date.now() - 4 * 3_600_000).toISOString();
  await post({ que: 'estoy', lat: 41.4, lon: 2.17, cuando: then });
  await post({ que: 'estoy', lat: 41.4, lon: 2.17 });
  await tick(await open(new Date()));
  assert.deepEqual(w.messages.map(({ text }) => text), ['Estás en Barcelona\n¿Vas de viaje?']);
  assert.equal(w.doc('spots').away.city, 'Barcelona');
  await act({ action: 'trip', yes: true }, await open());
  assert.equal(w.doc('spots').away.trip, true);
  await post({ que: 'estoy', ...HOME });
  assert.equal(w.doc('spots').away, undefined);
});

const EVENING = at('2026-12-22T18:00:00Z'); // 19:00 in Madrid
const studied = { visits: [{ spot: 'l', in: '2026-12-22T08:00:00.000Z', out: '2026-12-22T16:00:00.000Z' }], health: [{ day: '2026-12-22', steps: 2100 }] };

test('the balance proposes the least for what is at nothing, once, and «Hoy no» silences it', async () => {
  world(studied);
  const first = await balance(await open(EVENING));
  assert.equal(first?.text, '8 horas de biblioteca y 2.100 pasos. Vuélvete andando y sale casi solo.');
  assert.deepEqual(first?.buttons?.map(({ label }) => label), ['Ruta andando a casa', 'Hoy no']);
  assert.equal(await balance(await open(EVENING)), null);
  world(studied);
  const ctx = await open(EVENING);
  await act({ action: 'notToday' }, ctx);
  assert.equal(await balance(ctx), null);
});

test('each thing at nothing has its least, and what she looks at can be chosen', async () => {
  const w = world({ health: [{ day: '2026-12-22', steps: 9000 }] });
  w.list('bien', 'Bienestar');
  w.add('Beber agua', { categoryId: 'bien', title: '[D] Beber agua' });
  w.list('limpieza', 'Limpieza');
  w.add('[M] Baño', { categoryId: 'limpieza' });
  const say = async (things: string[]) => {
    const ctx = await open(EVENING);
    await ctx.docs.update('spots', { spots: [], visits: [], health: [] } as SpotsDoc, (doc) => ({ ...doc, day: undefined, balance: { things: things as never, steps: 8000, hours: 6 } }));
    return (await balance(ctx))?.text;
  };
  assert.match((await say(['estudio']))!, /bloque de 25 minutos/);
  assert.match((await say(['bienestar']))!, /beber agua/);
  assert.match((await say(['casa']))!, /De casa, solo una: (B|b)año/);
  assert.equal(await say(['gente']), undefined, 'who waits on WhatsApp is Muse\'s, not counted here');
  assert.equal(await say(['cuerpo']), undefined);
  assert.match(await howItGoes(await open(EVENING)), /9\.000 pasos/);
});

test('it learns what he does and proposes that first', async () => {
  const w = world({ health: [{ day: '2026-12-22', steps: 9000 }], day: { day: '2026-12-22', thing: 'cuerpo', told: true }, learned: { estudio: { asked: 3, done: 0 } } });
  await balance(await open(at('2026-12-23T18:00:00Z')));
  assert.deepEqual(w.doc('spots').learned.cuerpo, { asked: 1, done: 1 });
  assert.equal(w.doc('spots').day.thing, 'cuerpo');
  assert.ok(readSpots(await open(NOW)).learned);
});
