import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fitting, hoursOn, laundryNext, laundrySays, sayHours, stillFor, stillSays, valuesOf, type Laundry, type Move, type PlaceHours } from '../src/lib/reglas.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { createContext } from '../src/server/context.ts';
import { transport } from '../src/server/extras/page.ts';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { readReglas, refreshHours, reglasNext, savePlaceHours, setRule } from '../src/server/reglas.ts';
import { presence } from '../src/server/spots.ts';
import { tick } from '../src/server/tick.ts';
import { runTool } from '../src/server/tools/index.ts';
import { NOW, say, token, World } from './fakes.ts';

const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const open = async (minutes = 0, said = '') => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: at(minutes), timeZone: 'Europe/Madrid', said });
};
const real = transport.get;
afterEach(() => void (transport.get = real));
const phone = (world: World) => {
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  let seen = 0;
  return () => {
    const all = world.messages.map(({ text }: any) => text.replace(/\n/g, ' · '));
    return all.slice(seen, (seen = all.length));
  };
};
/** What his phone tells. */
const tells = async (minutes: number, told: object) => takeIn(await open(minutes), hereBody.parse(told));
const runs = async (minutes: number, name: string, args: object, said = '') => {
  const out = await runTool(name, args, await open(minutes, said));
  return out.done ?? (out.result as any).error;
};

test('the washing machine: at home when it ends, and again until he hangs it', async () => {
  const world = new World();
  const told = phone(world);
  await tells(0, { que: 'llego', sitio: 'casa' });
  assert.match(await runs(0, 'lavadora', { hacer: 'puesta' }, 'he puesto la lavadora'), /¿Cuánto tarda la lavadora\?/);
  assert.equal(await runs(0, 'lavadora', { hacer: 'puesta', minutos: 60 }, 'he puesto la lavadora, tarda una hora'), 'Acaba a las 15:20. Te aviso.');
  await tick(await open(59));
  assert.deepEqual(told(), []);
  await tick(await open(60));
  assert.deepEqual(told(), ['La lavadora · Ya ha acabado. Toca tender.']);
  await tick(await open(75));
  assert.deepEqual(told(), [], 'not every minute');
  await tick(await open(90));
  assert.deepEqual(told(), ['La lavadora · ¿Has tendido ya? Lleva 30 min dentro.']);
  await act(actionSchema.parse({ action: 'laundry', do: 'tendida' }), await open(91));
  await tick(await open(125));
  assert.deepEqual(told(), []);
  // The next time it already knows how long it takes.
  assert.match(await runs(200, 'lavadora', { hacer: 'puesta' }, 'lavadora puesta'), /^Acaba a las 18:40/);
});

test('out of home it waits for him, proposes asking somebody every hour, and at four hours it has to go in again', async () => {
  const world = new World();
  const told = phone(world);
  await tells(0, { que: 'llego', sitio: 'casa' });
  await runs(0, 'lavadora', { hacer: 'puesta', minutos: 30 }, 'lavadora');
  await tells(10, { que: 'salgo', sitio: 'casa' });
  assert.equal(presence(await open(30)).where, 'fuera');
  await tick(await open(30));
  assert.deepEqual(told(), [], 'when it ends he is out: silence');
  await tick(await open(90));
  assert.deepEqual(told(), ['La lavadora sigue sin tender · Acabó hace 1 h y estás fuera. ¿Le pides a alguien que la tienda?']);
  await tick(await open(120));
  assert.deepEqual(told(), []);
  await tells(130, { que: 'llego', sitio: 'casa' });
  assert.deepEqual(told(), ['La lavadora · Ya estás en casa: acabó hace 1 h 40 min. Tiéndela.'], 'at the moment he gets in');
  await tells(140, { que: 'salgo', sitio: 'casa' });
  await tick(await open(150));
  assert.deepEqual(told(), ['La lavadora sigue sin tender · Acabó hace 2 h y estás fuera. ¿Le pides a alguien que la tienda?']);
  await tick(await open(270));
  assert.deepEqual(told(), ['La lavadora, otra vez · La ropa lleva 4 h dentro y mojada: ya olerá a humedad. Toca volver a poner la lavadora.']);
  await tick(await open(330));
  assert.deepEqual(told(), [], 'and nothing else about it');
  await act(actionSchema.parse({ action: 'laundry', do: 'puesta' }), await open(331));
  assert.equal(readReglas((await open()).docs).laundry!.late, undefined);
});

test('it rests while he sleeps, and it is Muse who tells him if he wants it so', async () => {
  const values = valuesOf('lavadora');
  const ended: Laundry = { id: 'l', startedAt: at(-60).toISOString(), endsAt: NOW.toISOString() };
  assert.equal(laundrySays(ended, 'desconocida', at(1), values)!.text, 'Ya ha acabado. Toca tender.', 'not knowing where he is, it is not silent');
  const once = laundrySays(ended, 'desconocida', at(1), values)!.next;
  assert.equal(laundrySays(once, 'desconocida', at(95), values), null, 'but it does not insist by the clock either');
  assert.match(laundrySays(once, 'casa', at(95), values)!.text, /^¿Has tendido ya\?/, 'as soon as he is known to be at home, it does');
  assert.equal(laundryNext(ended, 'fuera', values), at(60).getTime());
  assert.equal(laundryNext({ ...ended, toldAt: at(5).toISOString() }, 'casa', values), at(35).getTime());
  const world = new World();
  const told = phone(world);
  await setRule(await open(), 'lavadora', { by: 'muse' });
  await runs(0, 'lavadora', { hacer: 'puesta', minutos: 10 }, 'lavadora');
  await tick(await open(12));
  assert.deepEqual(told(), []);
  assert.equal(readReglas((await open()).docs).laundry!.times, 1, 'but how it goes is kept, for Muse to see');
  // At four in the morning, the third time waits until he is up.
  const night = new World();
  const said = phone(night);
  await tells(11 * 60, { que: 'llego', sitio: 'casa' });
  await runs(11 * 60, 'lavadora', { hacer: 'puesta', minutos: 5 }, 'lavadora');
  for (const minutes of [11 * 60 + 5, 11 * 60 + 35, 11 * 60 + 65, 11 * 60 + 95]) await tick(await open(minutes));
  assert.equal(said().filter((text) => /lavadora/i.test(text)).length, 2);
});

test('an hour without moving, wherever he is; any walk starts it again, and with nobody looking nothing is said', async () => {
  const world = new World();
  const told = phone(world);
  await tells(0, { que: 'movimiento' });
  await tells(50, { que: 'quieto', cuando: at(0).toISOString() });
  assert.deepEqual(told(), []);
  await tells(61, { que: 'quieto', cuando: at(0).toISOString() });
  assert.deepEqual(told(), ['Levántate un rato · Llevas 1 h 1 min sin moverte. Levántate y date un paseo, aunque sea corto.']);
  await tells(65, { que: 'quieto', cuando: at(0).toISOString() });
  assert.deepEqual(told(), [], 'once an hour');
  await tells(70, { que: 'movimiento' });
  await tells(125, { que: 'quieto', cuando: at(70).toISOString() });
  assert.deepEqual(told(), []);
  await tick(await open(150));
  assert.deepEqual(told(), [], 'nobody has looked for 25 minutes: he may have walked');
  const move: Move = { last: at(0).toISOString(), seenAt: at(0).toISOString() };
  assert.equal(stillFor(move, at(30)), null);
  const seen = { ...move, seenAt: at(90).toISOString() };
  assert.equal(stillSays(seen, at(90), 3, valuesOf('quieto')), null, 'he sleeps');
  assert.equal(stillSays({ ...seen, local: true }, at(90), 12, valuesOf('quieto')), null, 'his phone says it');
});

const GYM: Omit<PlaceHours, 'id'> = { name: 'Polideportivo de Villaejemplo', week: [['08:00-14:00', '16:00-20:00'], ...Array(5).fill(['06:30-22:00']), ['08:00-22:00']], special: [{ day: '2026-12-24', hours: ['06:30-14:00'], why: 'Nochebuena' }, { day: '2026-12-25', hours: [], why: 'Navidad' }], sources: [] };

test('the hours of a day, and only the days that are less than usual are worth a word', async () => {
  const place = { ...GYM, id: 'g' };
  assert.deepEqual([hoursOn(place, '2026-12-22').less, hoursOn(place, '2026-12-24').less, hoursOn(place, '2026-12-25').less], [false, true, true]);
  assert.equal(sayHours(hoursOn(place, '2026-12-27').hours), 'de 08:00 a 14:00 y de 16:00 a 20:00');
  const world = new World();
  const told = phone(world);
  await savePlaceHours(await open(), GYM);
  const day = (n: number, hour: number) => (n * 24 + hour) * 60 - (14 * 60 + 20);
  await tick(await open(day(1, 8)));
  assert.deepEqual(told().filter((text) => /Polideportivo/.test(text)), [], 'the 23rd is as always');
  await tick(await open(day(2, 7)));
  assert.deepEqual(told().filter((text) => /Polideportivo/.test(text)), []);
  await tick(await open(day(2, 8)));
  assert.deepEqual(told().filter((text) => /Polideportivo/.test(text)), ['Hoy Polideportivo de Villaejemplo abre menos · Abre de 06:30 a 14:00, por Nochebuena. Lo normal es de 06:30 a 22:00.']);
  await tick(await open(day(3, 8)));
  assert.deepEqual(told().filter((text) => /Polideportivo/.test(text)), ['Hoy Polideportivo de Villaejemplo cierra · Es por Navidad. Mañana de 08:00 a 22:00.']);
  assert.equal(await runs(0, 'horario', { hacer: 'abre', cuando: 'el viernes' }, '¿el viernes abre el gimnasio?'), 'Polideportivo de Villaejemplo cierra el viernes (Navidad). Es lo que me dijiste: no tengo su web para comprobarlo.');
});

test('it looks at its web and at the calendar hung there, and says so when it cannot', async () => {
  const world = new World();
  const seen: string[] = [];
  transport.get = async (url) => {
    seen.push(url.pathname);
    return url.pathname.endsWith('.pdf')
      ? { status: 200, headers: {}, body: Buffer.from('%PDF-1.7 calendario') }
      : { status: 200, headers: {}, body: Buffer.from('<h1>Instalaciones</h1><a href="/docs/Calendario2026.pdf">Calendario 2026</a><a href="/docs/Tarifas2026.pdf">Tarifas</a><a href="/docs/Calendario2019.pdf">Calendario 2019</a>') };
  };
  world.replies = [say(JSON.stringify({ especiales: [{ dia: '2026-12-23', horas: ['06:30-14:00'], motivo: 'obras' }, { dia: 'pronto', horas: [] }, { dia: '2026-12-30', horas: ['a las diez'] }], anios: [2026] }))];
  const place = await savePlaceHours(await open(), { ...GYM, sources: ['https://pueblo.example/instalaciones'] });
  const said = await runs(0, 'horario', { hacer: 'abre', cuando: 'mañana' }, '¿mañana abre el poli?');
  assert.equal(said, 'Polideportivo de Villaejemplo abre de 06:30 a 14:00 mañana (obras), menos de lo normal. Lo acabo de mirar en su web.');
  assert.deepEqual(seen, ['/instalaciones', '/docs/Calendario2026.pdf']);
  assert.ok(JSON.stringify(world.asked[0]!.body.contents).includes('application/pdf'));
  const kept = readReglas((await open()).docs).hours![0]!;
  assert.deepEqual(kept.special.map(({ day }) => day), ['2026-12-23', '2026-12-24', '2026-12-25'], 'what is not a day or an hour is left out');
  // Nothing new there: it is not read again with the model.
  assert.equal((await refreshHours(await open(24 * 60), place.id)).checkedAt, at(24 * 60).toISOString());
  assert.equal(world.asked.length, 1);
  assert.match(await runs(24 * 60, 'horario', { hacer: 'abre', cuando: 'el 1 de enero' }, '¿abre el 1 de enero?'), /El calendario de 2027 todavía no lo han puesto/);
  transport.get = async () => ({ status: 500, headers: {}, body: Buffer.from('') });
  assert.match(await runs(3 * 24 * 60, 'horario', { hacer: 'abre', cuando: 'mañana' }, '¿abre mañana?'), /ahora no he podido abrirla/);
});

test('what one changes the other gets to know, and nothing that does not fit goes in', async () => {
  assert.deepEqual(fitting('lavadora', { insiste: 45, fuera: 1, otra: 3 }), { params: { insiste: 45 }, wrong: ['fuera va de 30 a 240', 'no hay ningún «otra»'] });
  new World();
  assert.equal(await runs(0, 'avisos_lugar', { hacer: 'cambiar', cual: 'lavadora', numeros: { insiste: 45 } }, 'que la lavadora insista cada 45 minutos'), 'Lavadora: insiste cada 45 min. Se lo dejo dicho a Muse para que haga lo mismo.');
  const [change] = readReglas((await open()).docs).changes!;
  assert.deepEqual([change!.from, change!.status, change!.params], ['helen', 'pendiente', { insiste: 45 }]);
  // Muse, through her API.
  const req = (body?: object) => new Request('https://helen.example/x', { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const bad = await agentV2Routes.changeRule(req({ id: 'lavadora', params: { insiste: 1 } }), undefined);
  assert.equal(bad.status, 409);
  assert.equal((await agentV2Routes.changeRule(req({ id: 'lavadora', what: 'dos cosas' }), undefined)).status, 400);
  await assert.rejects(act(actionSchema.parse({ action: 'ruleChange', id: change!.id, status: 'aplicado' }), await open()), /no está pendiente para ti/, 'she cannot say that Muse has done it');
  assert.ok(reglasNext(await open()).every((time) => time > 0));
});
