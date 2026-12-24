import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from '../../src/server/actions.ts';
import { createContext, type Context } from '../../src/server/context.ts';
import { detailsView, holidayOn } from '../../src/server/extras/details.ts';
import { tickHouse } from '../../src/server/extras/house.ts';
import { morningExtras } from '../../src/server/extras/index.ts';
import { bagLine, coatLine, leaveLine, tickOut, tickPcOff } from '../../src/server/extras/out.ts';
import { RemoteStore } from '../../src/server/recordatorios.ts';
import { runRoutine } from '../../src/server/routines.ts';
import type { Notice } from '../../src/server/tool.ts';
import { runTool } from '../../src/server/tools/index.ts';
import { NOW, token, World } from '../fakes.ts';

const sent: Notice[] = [];
/** Words that bring the three tools to the table. */
const SAID = 'regado, basura, prestado, devuelto, talla, cenar, tardo, mochila, festivo, paraguas, tiendo, correr';
/** A moment of that week in Madrid. */
const on = (day: number, time = '14:20') => new Date(`2026-12-${day}T${time}:00+01:00`);

async function open(now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return { ...createContext(store, { now, timeZone: 'Europe/Madrid', said: SAID }), notify: async (n) => (sent.some((old) => old.id === n.id) ? false : (sent.push(n), true)) };
}
async function run(name: string, args: object, now = NOW): Promise<any> {
  const outcome = await runTool(name, args, await open(now));
  return { ...(outcome.result as object), done: outcome.done };
}
const texts = () => sent.splice(0).map((n) => n.text);
const off = async (id: string) => act({ action: 'setDetails', toggle: { id: id as 'trash', on: false } }, await open());
function world(): World {
  sent.length = 0;
  return new World();
}

/** Open-Meteo, with the rain at some hours of the 22nd and a cold morning on the 23rd. */
function sky(w: World, wet: number[] = []): void {
  const days = ['2026-12-22', '2026-12-23'];
  const time = days.flatMap((day) => Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, '0')}:00`));
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('geocoding')) return Response.json({ results: [{ name: 'Villa', latitude: 1, longitude: 1 }] });
    if (url.includes('api.open-meteo'))
      return Response.json({
        daily: { time: days, weather_code: [61, 1], temperature_2m_max: [14, 9], temperature_2m_min: [9, 1], precipitation_probability_max: [wet.length ? 90 : 0, 0] },
        hourly: {
          time,
          temperature_2m: time.map((at) => (at === '2026-12-23T08:00' ? 2 : 12)),
          precipitation_probability: time.map((at) => (at.startsWith(days[0]!) && wet.includes(Number(at.slice(11, 13))) ? 90 : 0)),
          relative_humidity_2m: time.map(() => 60),
          is_day: time.map((at) => Number(Number(at.slice(11, 13)) >= 9 && Number(at.slice(11, 13)) < 18)),
        },
      });
    return real(input, init);
  }) as typeof fetch;
  w.lists.set('user_preferences_helen_memory', { id: 'user_preferences_helen_memory', name: 'x', version: 1, helen: { facts: [{ id: 'f', text: 'Vive en Villa', at: NOW.toISOString() }] } });
}

test('bins: at his hour, on their days, once, and silent when off', async () => {
  world();
  assert.match((await run('casa', { hacer: 'basura', que: 'orgánico', dias: ['martes', 'jueves'] })).done, /martes y jueves.*21:00/);
  await tickHouse(await open(on(22, '20:00')));
  assert.deepEqual(texts(), []);
  await tickHouse(await open(on(22, '21:05')));
  await tickHouse(await open(on(22, '21:40')));
  assert.deepEqual(texts(), ['Hoy toca sacar orgánico.']);
  await off('trash');
  await tickHouse(await open(on(24, '21:05')));
  assert.deepEqual(texts(), []);
});

test('chores by the last time, loans after a month, and both can be settled', async () => {
  world();
  await run('casa', { hacer: 'cada', que: 'las sábanas', cada_dias: 15 });
  assert.match((await run('casa', { hacer: 'hecho', que: 'sábanas' })).done, /dentro de 15 días/);
  await run('casa', { hacer: 'prestado', que: 'el taladro', quien: 'Mikel' });
  const later = async (days: number) => tickHouse(await open(new Date(on(22, '11:00').getTime() + days * 86_400_000)));
  await later(14);
  assert.deepEqual(texts(), []);
  await later(15);
  await later(15);
  assert.deepEqual(texts(), ['Toca las sábanas: hace 15 días.']);
  await later(30);
  assert.equal(sent.filter((n) => n.title === 'Prestado').length, 1);
  assert.match(texts().join(), /Mikel tiene el taladro/);
  assert.equal((await run('casa', { hacer: 'ver' })).prestado.length, 1);
  assert.match((await run('casa', { hacer: 'devuelto' })).done, /ya no tiene el taladro/);
  assert.equal((await run('casa', { hacer: 'ver' })).prestado.length, 0);
  await off('chores');
  await later(90);
  assert.deepEqual(texts(), []);
});

test('sizes and models are kept, replaced and removed by hand', async () => {
  world();
  await run('casa', { hacer: 'dato', que: 'tóner', valor: 'TN-1000' });
  await run('casa', { hacer: 'dato', que: 'Toner', valor: 'TN-2420' });
  const [line, ...rest] = detailsView(await open()).house;
  assert.equal(line!.text, 'Toner: TN-2420');
  assert.equal(rest.length, 0);
  await act({ action: 'forgetDetail', id: line!.id }, await open());
  assert.deepEqual(detailsView(await open()).house, []);
});

test('dinner: what expires first', async () => {
  const w = world();
  w.list('cad', 'Caducidades');
  w.add('Yogures', { categoryId: 'cad', dueDate: on(24, '12:00').toISOString() });
  w.add('Pollo', { categoryId: 'cad', dueDate: on(23, '12:00').toISOString() });
  assert.deepEqual((await run('casa', { hacer: 'cenar' })).caduca_pronto.map((x: any) => x.que), ['Pollo', 'Yogures']);
});

test('time to leave: in the good morning and once at the hour', async () => {
  const w = world();
  w.list('ev', 'Eventos', { type: 'events' });
  w.add('Clase en la uni', { categoryId: 'ev', dueDate: on(23, '09:00').toISOString() });
  await run('salir', { hacer: 'tardo', sitio: 'uni', minutos: 20 });
  assert.match(await leaveLine(await open(on(23, '08:00'))), /a las 9:00, sal a las 8:40\./);
  await tickOut(await open(on(23, '08:00')));
  assert.deepEqual(texts(), []);
  await tickOut(await open(on(23, '08:36')));
  await tickOut(await open(on(23, '08:45')));
  assert.equal(sent.filter((n) => n.title === 'Hora de salir').length, 1);
  texts();
  await off('leave');
  assert.equal(await leaveLine(await open(on(23, '08:00'))), '');
});

test('bedtime before an early day, once and before the hour', async () => {
  const w = world();
  w.list('ev', 'Eventos', { type: 'events' });
  w.add('Vuelo', { categoryId: 'ev', dueDate: on(23, '07:00').toISOString() });
  await tickOut(await open(on(22, '20:00')));
  assert.deepEqual(texts(), []);
  await tickOut(await open(on(22, '21:30')));
  await tickOut(await open(on(22, '21:45')));
  assert.deepEqual(texts(), ['Acuéstate sobre las 22:00 para dormir 8 horas.']);
  await off('bedtime');
  await tickOut(await open(on(22, '21:30')));
  assert.deepEqual(texts(), []);
});

test('holidays: national, Good Friday and his own; the eve says it once', async () => {
  world();
  const ctx = await open();
  assert.equal(holidayOn(ctx, '2026-04-03'), 'Viernes Santo');
  assert.equal(holidayOn(ctx, '2027-03-26'), 'Viernes Santo');
  assert.equal(holidayOn(ctx, '2026-12-28'), null);
  await run('salir', { hacer: 'festivo', que: 'la fiesta del pueblo', fecha: 'el 28 de diciembre' });
  assert.equal(holidayOn(await open(), '2027-12-28'), 'la fiesta del pueblo');
  await tickOut(await open(on(27, '18:00')));
  await tickOut(await open(on(27, '19:00')));
  assert.deepEqual(texts(), ['Mañana es la fiesta del pueblo: si te falta algo, compra hoy.']);
  await off('holiday');
  await tickOut(await open(on(24, '18:00')));
  assert.deepEqual(texts(), []);
});

test('umbrella for the way back, a coat for tomorrow and the backpack', async () => {
  const w = world();
  sky(w, [20]);
  assert.match(await morningExtras(await open(on(22, '08:00'))), /coge paraguas, que a la vuelta, sobre las 20:00, llueve\./);
  assert.match(await coatLine(await open(on(22, '22:00'))), /Mañana 2 grados a primera hora: coge abrigo\./);
  await run('salir', { hacer: 'mochila', que: 'la raqueta', dias: ['miércoles'] });
  assert.equal(await bagLine(await open(on(22, '22:00'))), 'Para mañana, mete en la mochila la raqueta.');
  assert.equal(await bagLine(await open(on(23, '22:00'))), '');
  const night = await runRoutine(await open(on(22, '22:00')), { kind: 'noche', what: '', lastAt: null });
  assert.match(night!.text, /coge abrigo\. Para mañana, mete/);
  for (const id of ['umbrella', 'coat', 'bag']) await off(id);
  assert.doesNotMatch(await morningExtras(await open(on(22, '08:00'))), /vuelta/);
  assert.equal((await coatLine(await open(on(22, '22:00')))) + (await bagLine(await open(on(22, '22:00')))), '');
});

test('when to hang the washing and when to run, around the rain and his calendar', async () => {
  const w = world();
  sky(w, [15, 16]);
  w.list('ev', 'Eventos', { type: 'events' });
  w.add('Clase', { categoryId: 'ev', dueDate: on(22, '17:00').toISOString() });
  assert.equal((await run('el_tiempo', { para: 'tender' }, on(22, '12:00'))).done, 'Tiende mañana a las 9:00: cuatro horas de luz sin lluvia.');
  assert.equal((await run('el_tiempo', { para: 'correr' }, on(22, '16:00'))).done, 'Sal a correr mañana a las 9:00: 12 grados, sin lluvia y con luz.');
  await off('run');
  assert.match((await run('el_tiempo', { para: 'correr' })).error, /apagado/);
});

test('a computer left on at night: asked once, not if it is kept on or busy', async () => {
  world();
  const pc = (id: string, extra: object) => ({ id, name: id, kind: 'pc', online: true, can: ['shutdown'], tasks: [], sessions: [], ...extra });
  const at = async (now: Date) => {
    const ctx = await open(now);
    Object.assign(ctx.pc, { state: () => [pc('Torre', {}), pc('Servidor', { always: true }), pc('Portátil', { tasks: [{ status: 'running' }] })] });
    return ctx;
  };
  await tickPcOff(await at(on(22, '21:00')));
  await tickPcOff(await at(on(22, '22:10')));
  await tickPcOff(await at(on(22, '22:40')));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.buttons!.map((b) => b.label), ['Sí, apágalo', 'Déjalo']);
  assert.match(texts()[0]!, /^Torre sigue/);
  await off('pcoff');
  await tickPcOff(await at(on(23, '22:10')));
  assert.equal(sent.length, 0);
});
