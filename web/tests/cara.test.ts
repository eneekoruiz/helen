import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faceFor, feel, LOOK, moodOf } from '../src/lib/cara.ts';
import type { ChatEvent } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { talk } from '../src/server/chat.ts';
import { createContext } from '../src/server/context.ts';
import { setPersona } from '../src/server/equipo.ts';
import { hereBody, takeIn } from '../src/server/hereRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { reglasView } from '../src/server/reglas.ts';
import { buildState } from '../src/server/state.ts';
import { all, call, NOW, say, token, World } from './fakes.ts';

test('each moment has its animal, the one who talks goes first, and what he turns off does not change her', () => {
  const who = (around: Partial<Parameters<typeof faceFor>[1]>, look = LOOK) => faceFor(look, { hour: 12, ...around }).who;
  assert.equal(who({}), 'helen', 'nothing known: she is herself');
  assert.equal(who({ at: 'casa' }), 'helen');
  assert.equal(who({ at: 'casa', awake: 3 }), 'despertador');
  assert.equal(who({ at: 'casa', awake: 45 }), 'helen', 'it goes back');
  assert.equal(who({ at: 'deporte' }), 'zorro');
  assert.equal(who({ at: 'clase' }), 'buho');
  assert.equal(who({ at: 'fuera' }), 'mapache');
  assert.equal(who({ at: 'casa', hour: 23 }), 'nocturno');
  assert.equal(who({ at: 'deporte', hour: 23 }), 'zorro');
  assert.equal(who({ at: 'casa', speaker: 'dinero' }), 'pinguino');
  assert.deepEqual([who({ speaker: 'casa' }), who({ speaker: 'correo' })], ['pulpo', 'pulpo'], 'the octopus is for cleaning and for mail, and for nothing else');
  assert.equal(who({ at: 'fuera' }, { ...LOOK, off: ['calle'] }), 'helen');
  assert.equal(who({ at: 'deporte' }, { ...LOOK, who: 'helen' }), 'helen');
  assert.equal(who({ at: 'deporte', speaker: 'dinero' }, { ...LOOK, who: 'buho' }), 'buho');
});

test('she takes what he says as anyone would, and most of it asks for no face', () => {
  assert.equal(feel('¡He aprobado Redes!'), 'happy');
  assert.equal(feel('Hoy me duele la espalda'), 'concerned');
  assert.equal(feel('ya no me duele la espalda'), null);
  assert.equal(feel('he aprobado, pero estoy agobiado'), 'concerned');
  assert.equal(feel('¿En serio?'), 'surprised');
  assert.equal(feel('apunta comprar leche'), null);
});

test('what she is doing always shows; the rest, as much as he wants and less at night', () => {
  const [many, usual, few] = (['muchas', 'normal', 'pocas'] as const).map((faces) => ({ ...LOOK, faces }));
  assert.equal(moodOf(few!, 12, { phase: 'listening' }), 'listening');
  assert.equal(moodOf(many!, 12, { phase: 'thinking', feeling: 'happy' }), 'happy', 'before the words, the face');
  assert.equal(moodOf(many!, 12, { phase: 'speaking', feeling: 'happy' }), 'speaking');
  assert.equal(moodOf(usual!, 12, { phase: 'thinking', feeling: 'happy' }), 'thinking');
  assert.equal(moodOf(usual!, 12, { phase: 'idle', pleased: true }), 'happy');
  assert.equal(moodOf(few!, 12, { phase: 'idle', pleased: true, wrong: true }), 'idle');
  assert.equal(moodOf(usual!, 23, { phase: 'idle', pleased: true }), 'idle');
  assert.equal(moodOf(many!, 12, { phase: 'idle', still: 130 }), 'tired');
  assert.equal(moodOf(usual!, 12, { phase: 'idle', still: 130 }), 'idle');
  assert.equal(moodOf(usual!, 12, { phase: 'idle', shut: true }), 'sleeping');
});

const MINUTE = 60_000;
const open = async (now: Date) => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, timeZone: 'Europe/Madrid', said: '' });
};
const at = (clock: string) => new Date(`2026-12-22T${clock}:00+01:00`);
const moves = async (clock: string, day = 22) => {
  const when = new Date(at(clock).getTime() + (day - 22) * 24 * 60 * MINUTE);
  await takeIn(await open(when), hereBody.parse({ que: 'movimiento', cuando: when.toISOString() }));
};

test('the first time he moves in the morning is waking up; getting up at night is not, nor a long while at the desk', async () => {
  new World();
  const face = async (clock: string) => reglasView(await open(at(clock))).face;
  await moves('23:50', 21);
  await moves('03:10');
  assert.equal(reglasView(await open(at('03:11'))).woke, undefined);
  await moves('07:40');
  assert.deepEqual(await face('07:45'), { who: 'despertador', why: 'despertar' });
  assert.deepEqual(await face('08:20'), { who: 'helen' });
  await moves('11:30');
  assert.deepEqual(await face('11:31'), { who: 'helen' });
  await takeIn(await open(at('18:00')), hereBody.parse({ que: 'llego', sitio: 'gimnasio' }));
  assert.deepEqual(await face('18:01'), { who: 'zorro', why: 'gimnasio' });
  // He keeps her as he wants, and with that Muse gets the same one.
  await act(actionSchema.parse({ action: 'setLook', look: { who: 'momento', faces: 'pocas', off: ['gimnasio'] } }), await open(at('18:02')));
  assert.deepEqual(await face('18:02'), { who: 'mapache', why: 'calle' });
  assert.equal((await buildState(await open(at('18:02')))).look!.faces, 'pocas');
});

test('the specialist who answers signs it, unless he has turned that one off', async () => {
  const world = new World();
  const ask = async (minutes: number) => {
    world.replies = [[call('finanzas', { hacer: 'ver' })], say('Nadie te debe nada.')];
    const store = new RemoteStore(token());
    await store.load();
    const events = await all<ChatEvent>(talk({ request: { text: `¿cómo van mis cuentas? ${minutes}` }, store, channel: 'web', timeZone: 'Europe/Madrid', now: new Date(NOW.getTime() + minutes * MINUTE) }));
    return events.flatMap((event) => (event.type === 'done' ? [event.turn.who] : []))[0];
  };
  assert.equal(await ask(0), 'dinero');
  await setPersona(await open(NOW), 'dinero', { off: true });
  assert.equal(await ask(5), undefined);
});
