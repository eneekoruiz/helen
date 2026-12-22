import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callable, findContact, roleOf, toE164 } from '../../src/server/gestiones/contacts.ts';
import { offerFor } from '../../src/server/gestiones/cycles.ts';
import { allSlots, clashes, fits, freeSlots, habits, saySlot, type FreeArgs } from '../../src/server/gestiones/slots.ts';

const timeZone = 'Europe/Madrid';
const now = new Date('2026-12-22T13:20:00Z'); // Tuesday 14:20 in Madrid
const at = (text: string) => new Date(`${text}+01:00`);
const slot = (start: string, end: string) => ({ start: at(start).toISOString(), end: at(end).toISOString() });
const args = (extra: Partial<FreeArgs> = {}): FreeArgs => ({ now, timeZone, from: now, to: at('2027-01-05T00:00'), busy: [], duration: 45, ...extra });
const spoken = (start: string, end: string) => saySlot(slot(start, end), now, timeZone);

test('phones: Spanish ones to E.164, and only those she may dial', () => {
  for (const text of ['600 11 22 33', '0034600112233', '34 600-112-233', '+34 600 112 233']) assert.equal(toE164(text), '+34600112233', text);
  assert.equal(toE164('+44 20 7946 0958'), '+442079460958');
  assert.equal(toE164('12345'), null);
  assert.equal(toE164('mi madre'), null);
  for (const ok of ['+34600112233', '+34712345678', '+34943000111', '+34810123456']) assert.ok(callable(ok), ok);
  for (const no of ['+34803123456', '+34807123456', '+34900123456', '+34902123456', '+34118118', '+34701234567', '+34112', '+442079460958', '+346001122334'])
    assert.ok(!callable(no), no);
});

test('contacts: by name or by what they are, with dictation', () => {
  const people = [
    { id: '1', name: 'Iker', role: 'peluquero' },
    { id: '2', name: 'Clínica Sol', role: 'dentista' },
  ];
  assert.equal(findContact(people, 'mi peluquero')?.id, '1');
  assert.equal(findContact(people, 'la peluqueria')?.id, '1');
  assert.equal(findContact(people, 'el dentista')?.id, '2');
  assert.equal(findContact(people, 'clinica sol')?.id, '2');
  assert.equal(findContact(people, 'iker')?.id, '1');
  assert.equal(findContact(people, 'el fontanero'), null);
  assert.equal(findContact(people, 'mi'), null);
  assert.equal(roleOf('el barbero'), 'peluquero');
});

test('free slots: opening hours, travel time, no Sundays or holidays, spread over days', () => {
  const all = allSlots(args({ busy: [slot('2026-12-23T11:00', '2026-12-23T12:00')] }));
  // Today it is 14:20: the morning is gone and the afternoon starts no sooner than three hours from now.
  assert.deepEqual(all[0], slot('2026-12-22T17:30', '2026-12-22T20:00'));
  assert.deepEqual(all.slice(1, 4), [slot('2026-12-23T09:30', '2026-12-23T10:30'), slot('2026-12-23T12:30', '2026-12-23T14:00'), slot('2026-12-23T16:30', '2026-12-23T20:00')]);
  const days = all.map((s) => s.start.slice(0, 10));
  for (const closed of ['2026-12-25', '2026-12-27', '2027-01-01', '2027-01-03']) assert.ok(!days.includes(closed), closed);
  assert.deepEqual(all.filter((s) => s.start.startsWith('2026-12-26')), [slot('2026-12-26T10:00', '2026-12-26T14:00')]);

  const five = freeSlots(args());
  assert.equal(five.length, 5);
  assert.equal(new Set(five.map((s) => s.start.slice(0, 10))).size, 5);
  const afternoons = five.filter((s) => new Date(s.start).getUTCHours() >= 14).length;
  assert.ok(afternoons >= 2 && afternoons <= 3, String(afternoons));
  assert.ok(allSlots(args({ part: 'tarde' })).every((s) => new Date(s.start).getUTCHours() >= 15));
  assert.equal(allSlots(args({ duration: 300 })).length, 0);
});

test('free slots keep the clock time across the change to summer', () => {
  const march = new Date('2027-03-26T08:00:00Z');
  const out = allSlots({ now: march, timeZone, from: march, to: new Date('2027-03-30T22:00:00Z'), busy: [], duration: 30 });
  // Monday 29 is already UTC+2: the shop still opens at 9:30.
  assert.ok(out.some((s) => s.start === '2027-03-29T07:30:00.000Z'));
  assert.ok(out.some((s) => s.start === '2027-03-27T09:00:00.000Z'), 'Saturday before the change, UTC+1');
});

test('slots in words', () => {
  assert.equal(spoken('2026-12-24T17:00', '2026-12-24T20:00'), 'el jueves 24 por la tarde a partir de las cinco');
  assert.equal(spoken('2026-12-23T09:30', '2026-12-23T12:00'), 'el miércoles 23 por la mañana hasta las doce');
  assert.equal(spoken('2026-12-23T09:30', '2026-12-23T14:00'), 'el miércoles 23 por la mañana');
  assert.equal(spoken('2026-12-23T10:45', '2026-12-23T13:30'), 'el miércoles 23 por la mañana de las once menos cuarto a la una y media');
  assert.equal(spoken('2027-01-04T16:30', '2027-01-04T20:00'), 'el lunes 4 de enero por la tarde');
});

test('a time is accepted only whole inside an approved slot and clear of the rest', () => {
  const approved = [slot('2026-12-24T17:00', '2026-12-24T20:00')];
  assert.ok(fits(approved, at('2026-12-24T17:00'), 45));
  assert.ok(fits(approved, at('2026-12-24T19:15'), 45));
  assert.ok(!fits(approved, at('2026-12-24T19:30'), 45));
  assert.ok(!fits(approved, at('2026-12-24T16:45'), 45));
  assert.ok(!fits(approved, at('2026-12-23T18:00'), 45));
  const busy = [slot('2026-12-24T18:00', '2026-12-24T19:00')];
  assert.ok(clashes(busy, at('2026-12-24T17:00'), 45), 'no time to get there');
  assert.ok(!clashes(busy, at('2026-12-24T19:30'), 30));
});

test('habits she remembers keep him busy; other facts do not', () => {
  assert.deepEqual(habits(['Los martes por la tarde tiene prácticas']), [{ days: [2], from: 900, to: 1260 }]);
  assert.deepEqual(habits(['De lunes a viernes tiene clase de 9 a 2']), [{ days: [1, 2, 3, 4, 5], from: 540, to: 840 }]);
  assert.deepEqual(habits(['Va al gimnasio los lunes y jueves a las 7']), [{ days: [1, 4], from: 1140, to: 1200 }]);
  assert.deepEqual(habits(['Los viernes no tiene clase', 'Le gusta salir los sábados', 'Tiene un gato']), []);
});

test('the offer that goes with what is due', () => {
  const people = [{ id: '1', name: 'Iker', role: 'peluquero' }];
  const offer = (title: string, done = false) => offerFor({ title, done }, people);
  assert.deepEqual(offer('Cortarme el pelo'), { question: '¿Te la pido yo?', say: 'Pídeme cita con Iker' });
  assert.equal(offer('Pedir cita del dentista')?.say, 'Pídeme la cita de «Pedir cita del dentista»');
  assert.equal(offer('Hacer la compra')?.question, '¿Te lleno el carro de Mercadona?');
  for (const title of ['Dentista, revisión', 'Comprar leche', 'Entregar la práctica']) assert.equal(offer(title), null, title);
  assert.equal(offer('Peluquería', true), null);
});
