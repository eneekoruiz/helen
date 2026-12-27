import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  alarmAfterRing,
  cleanStreamUrl,
  findDevice,
  handover,
  matchRoutine,
  parsePodcastFeed,
  quickAnswer,
  rainChange,
  snooze,
  whoSpeaks,
  type Alarm,
} from '../src/lib/altavoz.ts';
import { classifySession, decide, failureTest, handoffOrder, spendView } from '../src/lib/permisos.ts';
import { canAnswer, how, moves } from '../src/lib/sessions.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import {
  addAlarm,
  addBook,
  addStation,
  addVoiceProfile,
  addVoiceRoutine,
  altavozView,
  broadcast,
  intercom,
  movePlayback,
  music,
  playBook,
  playSleepSound,
  playStation,
  proposeBooking,
  registerDevice,
  snoozeAlarm,
  stepBooking,
  tickAlarms,
  tickRain,
  triggerRoutine,
} from '../src/server/altavoz.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { NO_PC } from '../src/server/docs.ts';
import { note } from '../src/server/failures.ts';
import { handoffPending, pauseAll, pendingItems, permisosView, recordSpend, resumeAll, setCap, setLevel, testForFailure, todayReport } from '../src/server/permisos.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { spotifyAuthorizeUrl, spotifyPlayback } from '../src/server/spotify.ts';
import { setFeature } from '../src/server/switches.ts';
import { suggest } from '../src/server/suggestions.ts';
import { tick } from '../src/server/tick.ts';
import { runApproved, runTool, toolDeclarations } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MADRID = 'Europe/Madrid';
async function open(said = 'musica radio alarma reserva permisos parar todo', now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: MADRID, said });
}
function telegram(world: World): void {
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_OWNER_ID: '7' });
  void world;
}
async function pcOn(ctx: Context, can: string[] = ['media', 'volume', 'notify']): Promise<void> {
  await ctx.docs.update('pc', NO_PC, () => ({
    devices: {
      torre: {
        at: ctx.now.toISOString(),
        report: { device: { id: 'torre', name: 'Torre', kind: 'sobremesa' as const }, version: '1', projects: [], tasks: [], sessions: [], quotas: [], can: can as never, tools: ['browse'] as never },
      },
    },
    jobs: [],
  }));
}

// ---------------------------------------------------------------- 81: music

test('point 81: music by computer keys, session kept, artist without a computer goes to Helen', async () => {
  new World();
  const ctx = await open();
  const delegated = await music(ctx, { do: 'poner', artist: 'Rosalía', mood: 'tranquilo' });
  assert.match(delegated.done, /en su cola/);
  assert.equal(delegated.playback?.source, 'helen');
  assert.equal((await open()).docs.read('iniciativa', { helenQueue: [] as unknown[] }).helenQueue.length, 1);

  await pcOn(ctx);
  const paused = await music(await open(), { do: 'pausar', source: 'pc' });
  assert.match(paused.done, /Pausada en Torre/);
  const jobs = (await open()).docs.read('pc', NO_PC).jobs;
  assert.deepEqual(jobs.map((job) => (job.kind === 'do' ? job.arg : job.kind)), ['play']);
  const skipped = await music(await open(), { do: 'saltar', source: 'pc' });
  assert.match(skipped.done, /Siguiente/);
});

test('point 81: Spotify is official OAuth, Premium said plainly, token only from the environment', async () => {
  new World();
  await assert.rejects(spotifyPlayback('poner', { query: 'x' }), /Premium/);
  process.env.HELEN_SPOTIFY_CLIENT_ID = 'cliente-de-prueba';
  assert.match(spotifyAuthorizeUrl('https://example.com/callback', 'estado'), /accounts\.spotify\.com\/authorize.*user-modify-playback-state/);
  process.env.HELEN_SPOTIFY_ACCESS_TOKEN = 'token-de-prueba';
  const forbidden = (async () => new Response('{}', { status: 403 })) as typeof fetch;
  await assert.rejects(spotifyPlayback('seguir', {}, forbidden), /necesita Premium/);
  const calls: string[] = [];
  const ok = (async (url: string) => {
    calls.push(url);
    return url.includes('/search')
      ? Response.json({ tracks: { items: [{ uri: 'spotify:track:1', name: 'Tema', artists: [{ name: 'Artista' }] }] } })
      : new Response(null, { status: 204 });
  }) as typeof fetch;
  const out = await spotifyPlayback('poner', { query: 'Artista' }, ok);
  assert.match(out.done, /Tema.*Artista/);
  assert.ok(calls.some((url) => url.includes('/me/player/play')));
});

// ---------------------------------------------------------------- 82: radio and podcasts

test('point 82: configurable public streams, podcast RSS episodes, no credentials in addresses', async () => {
  new World();
  const ctx = await open();
  assert.equal(cleanStreamUrl('https://user:pass@example.com/radio'), null);
  await assert.rejects(addStation(ctx, { name: 'Mala', kind: 'radio', url: 'ftp://example.com/x' }), /no vale/);
  await addStation(ctx, { name: 'Radio Ejemplo', kind: 'radio', url: 'https://example.com/radio.mp3' });
  const played = await playStation(await open(), 'Radio Ejemplo');
  assert.equal(played.playback.url, 'https://example.com/radio.mp3');
  const feed = '<rss><channel><item><title>Episodio &amp; uno</title><enclosure url="https://example.com/e1.mp3" type="audio/mpeg"/><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>';
  assert.deepEqual(parsePodcastFeed(feed).map(({ title, url }) => [title, url]), [['Episodio & uno', 'https://example.com/e1.mp3']]);
  const out = await runTool('altavoz', { hacer: 'radio', nombre: 'Radio Ejemplo' }, await open());
  assert.match(String(out.done), /Suena Radio Ejemplo/);
});

// ---------------------------------------------------------------- 83: rain

test('point 83: rain warns once when it becomes likely, and the switch stops it', async () => {
  const hours = [
    { at: '2026-12-22T15:00:00', rain: 20 },
    { at: '2026-12-22T18:00:00', rain: 80 },
  ];
  assert.equal(rainChange(hours, new Date('2026-12-22T14:20:00'), [])?.rain, 80);
  assert.equal(rainChange(hours, new Date('2026-12-22T14:20:00'), ['2026-12-22T18']), null, 'told once');
  const world = new World();
  telegram(world);
  const ctx = await open();
  await ctx.docs.update('memory', { facts: [] }, () => ({ facts: [{ id: 'c', text: 'Su ciudad para el tiempo es Bilbao', at: NOW.toISOString() }] }));
  // Demo forecast rains on some days; the watch only needs the machinery and the dedupe.
  await tickRain(await open());
  const toldAfterFirst = altavozView(await open()).rainWatch;
  assert.equal(toldAfterFirst, true);
  await setFeature(await open(), 'altavoz', false);
  const before = world.messages.length;
  await tickRain(await open('x', new Date(NOW.getTime() + 3_600_000)));
  assert.equal(world.messages.length, before, 'off means no rain notices');
});

// ---------------------------------------------------------------- 84: alarms

test('point 84: named alarms with snooze, repeating alarms move on, reminders stay tasks', async () => {
  const alarm: Alarm = { id: 'a', label: 'Entrenar', at: '2026-12-23T06:00:00.000Z', days: [3], snoozeMinutes: 10, state: 'pendiente' };
  assert.equal(snooze(alarm, NOW).snoozedUntil, new Date(NOW.getTime() + 600_000).toISOString());
  assert.equal(alarmAfterRing(alarm, NOW).state, 'pendiente');
  assert.equal(alarmAfterRing({ ...alarm, days: [] }, NOW).state, 'hecha');

  const world = new World();
  telegram(world);
  const ctx = await open();
  const made = await addAlarm(ctx, { label: 'Pasta', at: new Date(NOW.getTime() - 60_000).toISOString(), snoozeMinutes: 5 });
  await tickAlarms(await open());
  assert.match(world.messages.map(({ text }) => text).join(' '), /Pasta.*reloj del móvil/);
  const pospuesta = await snoozeAlarm(await open(), made.id);
  assert.equal(pospuesta.state, 'pospuesta');
  const out = await runTool('altavoz', { hacer: 'alarma', que: 'ver' }, await open());
  assert.match(String(out.done), /Pasta/);
});

// ---------------------------------------------------------------- 85/86/90: wake, routines, kiosk handover

test('points 85, 86 and 90: voice routines trigger by phrase, unclear triggers none, music moves rooms', async () => {
  new World();
  const ctx = await open();
  await addVoiceRoutine(ctx, { phrase: 'modo cine', order: 'Apaga las luces y pon una película' });
  assert.deepEqual(await triggerRoutine(await open(), 'Helen, modo cine'), { order: 'Apaga las luces y pon una película', phrase: 'modo cine' });
  assert.equal(matchRoutine([{ id: '1', phrase: 'cine', order: 'x', on: true }, { id: '2', phrase: 'modo cine', order: 'y', on: true }], 'modo cine') !== null, true);
  const unclear = matchRoutine(
    [
      { id: '1', phrase: 'cine', order: 'x', on: true },
      { id: '2', phrase: 'cine', order: 'y', on: true },
    ],
    'cine',
  );
  assert.ok(unclear && 'unclear' in unclear);

  await registerDevice(await open(), { name: 'Tablet cocina', room: 'cocina', kind: 'tablet', kiosk: true });
  await addStation(await open(), { name: 'Radio Ejemplo', kind: 'radio', url: 'https://example.com/r.mp3' });
  await playStation(await open(), 'Radio Ejemplo');
  const moved = await movePlayback(await open(), 'cocina');
  assert.equal(moved.room, 'cocina');
  assert.ok(altavozView(await open()).inbox.some(({ text }) => text.includes('Sigue aquí')));
  assert.equal(handover(moved, { deviceId: 'x', room: 'salón' }, new Date(NOW.getTime() + 60_000)).positionSec, moved.positionSec + 60);
  assert.ok(findDevice(altavozView(await open()).devices, 'cocina'));
});

// ---------------------------------------------------------------- 87/88: broadcast and intercom

test('points 87 and 88: notices to every device, intercom to a registered room only', async () => {
  const world = new World();
  telegram(world);
  const ctx = await open();
  await pcOn(ctx);
  await registerDevice(await open(), { name: 'Tablet cocina', room: 'cocina', kind: 'tablet', kiosk: true });
  const channels = await broadcast(await open(), 'Aviso', 'La comida está lista');
  assert.ok(channels.includes('Telegram y push') && channels.includes('Torre') && channels.some((one) => one.includes('cocina')));
  const said = await intercom(await open(), { to: 'cocina', text: 'Ven a comer', kind: 'voz' });
  assert.equal(said.message.kind, 'voz');
  await assert.rejects(intercom(await open(), { to: 'baño', text: 'hola' }), /Sin un aparato en la habitación/);
});

// ---------------------------------------------------------------- 89: quick answers

test('point 89: quick answers are worked out, never invented', () => {
  assert.equal(quickAnswer('¿cuánto es 17 por 6?'), '17 × 6 = 102.');
  assert.equal(quickAnswer('el 15 por ciento de 200'), 'El 15 % de 200 es 30.');
  assert.match(quickAnswer('10 km en millas')!, /6,214 millas/);
  assert.match(quickAnswer('cuántos fahrenheit son 20 grados')!, /68 °F/);
  assert.equal(quickAnswer('¿cuál es la capital de Francia?'), null, 'that is for the model, with search when it changes');
  assert.equal(quickAnswer('5 entre 0'), 'Eso no se puede dividir entre cero.');
});

// ---------------------------------------------------------------- 91: sleep, stories, audiobooks

test('point 91: sleep sounds generated in the client, audiobook library with position', async () => {
  new World();
  const ctx = await open();
  const sound = await playSleepSound(ctx, 'mar');
  assert.equal(sound.title, 'Mar');
  assert.ok(altavozView(ctx).sleepSounds.every(({ filterHz }) => filterHz > 0));
  await addBook(await open(), { title: 'Mi audiolibro', kind: 'audiolibro', url: 'https://example.com/libro.mp3' });
  const played = await playBook(await open(), 'audiolibro');
  assert.equal(played.playback.url, 'https://example.com/libro.mp3');
  const out = await runTool('altavoz', { hacer: 'dormir', que: 'sonido', nombre: 'lluvia' }, await open());
  assert.match(String(out.done), /Lluvia.*sin archivos ni red/);
});

// ---------------------------------------------------------------- 92: bookings

test('point 92: a booking is a proposal until his yes, and paying is never a step', async () => {
  new World();
  const ctx = await open();
  const booking = await proposeBooking(ctx, { what: 'Cena para dos', where: 'Restaurante Ejemplo', when: 'viernes 21:00', people: 2, priceCents: 6000 });
  assert.equal(booking.status, 'propuesta');
  assert.equal(booking.payment, 'nunca_sola');
  const asked = await runTool('reserva', { hacer: 'proponer', que: 'Hotel una noche', precio_euros: 80 }, await open());
  assert.ok(asked.ask, 'confirmation before anything');
  assert.match(asked.ask!.detail!, /nunca paga sola/);
  const done = await runApproved(asked.ask!.run, await open());
  assert.match(String(done.done), /cola de Helen.*total exacto/);
  const stepped = await stepBooking(await open(), booking.id, 'cancelar');
  assert.equal(stepped.status, 'cancelada');
});

// ---------------------------------------------------------------- 93: who speaks

test('point 93: voice profiles are opt-in and local, unclear speakers are not guessed', async () => {
  new World();
  const ctx = await open();
  await assert.rejects(addVoiceProfile(ctx, { name: 'Eneko', consent: false }), /consentimiento/);
  const profile = await addVoiceProfile(ctx, { name: 'Eneko', consent: true });
  assert.equal(profile.localOnly, true);
  assert.deepEqual(whoSpeaks([{ name: 'Eneko', score: 0.95 }, { name: 'Otra', score: 0.4 }]), { name: 'Eneko' });
  assert.deepEqual(whoSpeaks([{ name: 'Eneko', score: 0.9 }, { name: 'Otra', score: 0.85 }]), { unclear: true });
  assert.deepEqual(whoSpeaks([{ name: 'Eneko', score: 0.5 }]), { unclear: true });
});

// ---------------------------------------------------------------- 94: call or write

test('point 94: draft whole, his yes, then a WhatsApp left prepared for Helen de Muse; calls only with the provider configured', async () => {
  new World();
  const ctx = await open('llama a Ane');
  await ctx.docs.update('contacts', { contacts: [] }, () => ({ contacts: [{ id: 'c1', name: 'Ane', phone: '+34600112233', whatsapp: true }] }));
  await pcOn(await open(), ['notify']);
  const asked = await runTool('contacto_voz', { contacto: 'Ane', via: 'whatsapp', texto: 'Llego en diez minutos' }, await open('escribe a Ane'));
  assert.ok(asked.ask);
  assert.match(asked.ask!.detail!, /Llego en diez minutos/);
  assert.match(asked.ask!.question, /Helen de Muse/);
  assert.equal(asked.ask!.confirm, 'Sí, prepáralo');
  const ready = await runApproved(asked.ask!.run, await open());
  assert.match(String(ready.done), /Preparado para Ane por WhatsApp, sin enviar/);
  assert.match(String(ready.done), /se lo encargas a Helen de Muse/);
  assert.doesNotMatch(String(ready.done), /Mandado/);
  const card = ready.cards?.find((one) => one.kind === 'draft');
  assert.ok(card && card.kind === 'draft');
  assert.deepEqual([card.draft.direct, card.draft.status, card.draft.link], [false, 'draft', 'https://wa.me/34600112233?text=Llego%20en%20diez%20minutos']);
  const call = await runTool('contacto_voz', { contacto: 'Ane', via: 'llamada', texto: 'Hola' }, await open('llama a Ane'));
  assert.match(JSON.stringify(call.result), /no_puedo_llamar|falta_su_si/);
});

// ---------------------------------------------------------------- 15: levels

test('point 15: levels per function, money and calls ask at any level, never blocks', async () => {
  assert.equal(decide({}, 'musica'), 'hacer');
  assert.equal(decide({ musica: 'nunca' }, 'musica'), 'nunca');
  assert.equal(decide({ compra: 'sola' }, 'compra'), 'preguntar', 'spending asks even alone');
  assert.equal(decide({ llamadas: 'sola' }, 'llamadas'), 'preguntar');
  new World();
  const ctx = await open();
  await setLevel(ctx, 'musica', 'nunca');
  const blocked = await runTool('altavoz', { hacer: 'ver' }, await open());
  assert.match(JSON.stringify(blocked.result), /nunca/);
  await setLevel(await open(), 'musica', 'consultando');
  const asked = await runTool('altavoz', { hacer: 'musica', que: 'pausar' }, await open());
  assert.ok(asked.ask, 'consultando asks first');
  const out = await runTool('permisos', { hacer: 'nivel', funcion: 'musica', nivel: 'sola' }, await open());
  assert.match(String(out.done), /queda en «sola»/);
});

// ---------------------------------------------------------------- 53: today, cost, cap

test('point 53: what she did today, what it cost, monthly cap without invented euros', async () => {
  const view = spendView([{ day: '2026-12-22', tokens: 2_000_000 }], '2026-12-22', 1_000_000);
  assert.equal(view.overCap, true);
  assert.equal(view.todayEuros, null, 'no price, no euros');
  assert.equal(spendView([{ day: '2026-12-22', tokens: 2_000_000 }], '2026-12-22', 0, 0.5).todayEuros, 1);
  new World();
  const ctx = await open();
  await recordSpend(ctx, 123_456);
  await setCap(await open(), 100_000);
  const report = todayReport(await open());
  assert.match(report.text, /123\.456 tokens.*tope/);
  const out = await runTool('permisos', { hacer: 'hoy' }, await open());
  assert.match(String(out.done), /tokens/);
  assert.equal(permisosView(await open()).spend.overCap, true);
});

// ---------------------------------------------------------------- 71: gentle stop

test('point 71: parar todo is a kind reversible pause, beside the security close', async () => {
  const world = new World();
  telegram(world);
  const ctx = await open();
  const stopped = await runTool('parar_todo', {}, ctx);
  assert.match(String(stopped.done), /sin contraseñas/);
  assert.ok(permisosView(await open()).paused);
  await tick(await open('x', new Date(NOW.getTime() + 60_000)));
  assert.deepEqual(world.messages, [], 'no initiative while paused');
  const back = await runTool('reanudar_todo', {}, await open());
  assert.match(String(back.done), /Reanudado todo/);
  assert.equal(permisosView(await open()).paused, null);
  assert.equal(await resumeAll(await open()), false);
  await pauseAll(await open(), 'un rato');
  assert.ok(permisosView(await open()).paused?.why);
});

// ---------------------------------------------------------------- 95: sessions

test('point 95: disconnected and unclear states, hard cases, never guessing', () => {
  assert.deepEqual(classifySession({ deviceOnline: false, silentMs: 20 * 60_000, working: true }), { state: 'stopped', why: 'disconnected' });
  assert.deepEqual(classifySession({ deviceOnline: true, silentMs: 0, permission: true, question: true }), { state: 'waiting', why: 'unclear' });
  assert.deepEqual(classifySession({ deviceOnline: true, silentMs: 0 }), { state: 'waiting' }, 'an older program that does not say why keeps «te toca a ti»');
  assert.deepEqual(classifySession({ deviceOnline: true, silentMs: 0, working: true, done: true }), { state: 'waiting', why: 'unclear' });
  assert.deepEqual(classifySession({ deviceOnline: true, silentMs: 0, permission: true }), { state: 'waiting', why: 'permission' });
  assert.deepEqual(classifySession({ deviceOnline: false, silentMs: 20 * 60_000, done: true }), { state: 'waiting', why: 'done' }, 'finished before disconnecting stays finished');
  const unclear = { id: 's', agent: 'claude' as const, project: 'x', goal: 'y', state: 'waiting' as const, why: 'unclear' as const, last: '', updatedAt: NOW.toISOString() };
  assert.equal(how(unclear), 'no está claro cómo está');
  assert.deepEqual(moves(unclear).map(({ label }) => label), ['Cerrar']);
  assert.equal(canAnswer(unclear), false);
  assert.equal(how({ ...unclear, why: 'disconnected' }), 'el ordenador se ha desconectado');
});

// ---------------------------------------------------------------- 100, 2, 26

test('points 100, 2 and 26: Coach inventoried, pending handed to Helen, test per failure', async () => {
  new World();
  const ctx = await open();
  const coach = await runTool('permisos', { hacer: 'coach' }, ctx);
  assert.match(String(coach.done), /eneekoruiz\/coach.*archivado.*No se borra nada/);
  await note(await open(), { kind: 'dicho', what: 'Falló con una frase de prueba.', key: 'prueba-fase9', said: 'pon música', test: { said: 'pon música tranquila', want: [{ tool: 'altavoz', hacer: 'musica', main: [] }] } });
  await suggest(await open(), { text: 'Que la tablet enseñe el tiempo', from: 'eneko' });
  const pending = pendingItems(await open());
  assert.equal(pending.length, 2);
  assert.match(handoffOrder(pending), /sin fusionar y sin subir nada sin el sí de Eneko/);
  const asked = await runTool('permisos', { hacer: 'pasar_a_helen' }, await open());
  assert.ok(asked.ask, 'his yes before handing anything over');
  const handed = await handoffPending(await open());
  assert.equal(handed.items.length, 2);
  const made = testForFailure(await open(), pending.find(({ kind }) => kind === 'fallo')!.code);
  assert.match(made.test, /Datos inventados.*altavoz/s);
  assert.match(failureTest({ n: 7, what: 'Algo', tool: 'altavoz' }), /F-7 no vuelve/);
});

// ---------------------------------------------------------------- switches and actions

test('phase 9 switches off cleanly and the buttons answer', async () => {
  new World();
  const ctx = await open();
  await setFeature(ctx, 'altavoz', false);
  const names = toolDeclarations(await open()).map(({ name }) => name);
  assert.ok(!names.includes('altavoz') && names.includes('parar_todo') && names.includes('permisos'), 'safety stays');
  const refused = await runTool('altavoz', { hacer: 'ver' }, await open());
  assert.match(JSON.stringify(refused.result), /apagados/);
  await act(actionSchema.parse({ action: 'stationAdd', name: 'Radio Ejemplo', kind: 'radio', url: 'https://example.com/r.mp3' }), await open());
  await act(actionSchema.parse({ action: 'level', id: 'musica', level: 'consultando' }), await open());
  await act(actionSchema.parse({ action: 'spendCap', capTokens: 500_000 }), await open());
  assert.equal(permisosView(await open()).spend.capTokens, 500_000);
  assert.equal(altavozView(await open()).stations.length, 1);
});
