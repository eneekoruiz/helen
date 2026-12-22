import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repeatsIn, understandSpan, understandWhen } from '../src/server/when.ts';
import { clock, dayOf, instant } from '../src/server/time.ts';

const timeZone = 'Europe/Madrid';
/** Tuesday 22 December 2026, 14:20 in Madrid. */
const now = new Date('2026-12-22T13:20:00Z');

const show = (when: { at: Date; allDay: boolean } | null) => when && (when.allDay ? dayOf(when.at, timeZone) : `${dayOf(when.at, timeZone)} ${clock(when.at, timeZone)}`);

const cases: Record<string, string | null> = {
  // day and nothing else
  hoy: '2026-12-22',
  mañana: '2026-12-23',
  'pasado mañana': '2026-12-24',
  'pasado por la tarde': '2026-12-24 17:00',
  'el jueves 24': '2026-12-24',
  'el miércoles día 30 a las 6': '2026-12-30 18:00',
  'a partir del lunes': '2026-12-28',
  'mañana o pasado': '2026-12-23',
  'el jueves': '2026-12-24',
  'este viernes': '2026-12-25',
  'el viernes que viene': '2026-12-25',
  'el próximo lunes': '2026-12-28',
  'el martes': '2026-12-29',
  'este martes': '2026-12-22',
  'el jueves de la semana que viene': '2026-12-31',
  'la semana que viene': '2026-12-28',
  'este finde': '2026-12-26',
  'el fin de semana': '2026-12-26',
  'el 3 de marzo': '2027-03-03',
  'el tres de marzo': '2027-03-03',
  '3 de marzo de 2028': '2028-03-03',
  'el 23 de diciembre del año que viene': '2027-12-23',
  '15/1': '2027-01-15',
  '15/01/2027': '2027-01-15',
  'el 29 de febrero': '2028-02-29',
  'el día 5': '2027-01-05',
  'el 30': '2026-12-30',
  'el 15 del mes que viene': '2027-01-15',
  'a finales de mes': '2026-12-31',
  'a final de mes': '2026-12-31',
  'a primeros de mes': '2027-01-01',
  'a mediados de enero': '2027-01-15',
  'a finales de febrero': '2027-02-28',
  'el mes que viene': '2027-01-01',
  'en abril': '2027-04-01',
  'el año que viene': '2027-01-01',
  Nochebuena: '2026-12-24',
  'el día de Reyes': '2027-01-06',
  'en Navidad': '2026-12-25',
  '2027-02-10': '2027-02-10',
  // so long from now
  'en 3 días': '2026-12-25',
  'en tres semanas': '2027-01-12',
  'dentro de una semana': '2026-12-29',
  'dentro de un par de semanas': '2027-01-05',
  'dentro de un mes': '2027-01-22',
  'en un mes y medio': '2027-02-05',
  'dentro de medio año': '2027-06-22',
  'dentro de un año': '2027-12-22',
  'en año y medio': '2028-06-22',
  'en 20 minutos': '2026-12-22 14:40',
  'en media hora': '2026-12-22 14:50',
  'en tres cuartos de hora': '2026-12-22 15:05',
  'en una hora': '2026-12-22 15:20',
  'en hora y media': '2026-12-22 15:50',
  'dentro de dos horas y cuarto': '2026-12-22 16:35',
  'en un par de horas': '2026-12-22 16:20',
  'en 3 días a las 9': '2026-12-25 9:00',
  // vague
  luego: '2026-12-22 17:30',
  'más tarde': '2026-12-22 17:30',
  'en un rato': '2026-12-22 15:20',
  'hoy más tarde': '2026-12-22 17:30',
  'en 2h': '2026-12-22 16:20',
  'en cinco minutitos': '2026-12-22 14:25',
  ahora: '2026-12-22 14:20',
  // clock time alone: the next time his clock shows it
  'a las 9': '2026-12-22 21:00',
  'a las nueve': '2026-12-22 21:00',
  'a las 5': '2026-12-22 17:00',
  'a las 5 y media': '2026-12-22 17:30',
  'a las cinco menos cuarto': '2026-12-22 16:45',
  'a la una': '2026-12-23 13:00',
  'a la una menos cuarto': '2026-12-23 12:45',
  'a las 21:30': '2026-12-22 21:30',
  'a las 9 de la mañana': '2026-12-23 9:00',
  'a las 9:15 am': '2026-12-23 9:15',
  'a las 17 h': '2026-12-22 17:00',
  'sobre las 8': '2026-12-22 20:00',
  // day and time
  'mañana a las 9': '2026-12-23 9:00',
  'mañana a las nueve de la noche': '2026-12-23 21:00',
  'mañana a las 5': '2026-12-23 17:00',
  'mañana a las 10 y 20': '2026-12-23 10:20',
  'el jueves a las 5 y media de la tarde': '2026-12-24 17:30',
  'el jueves a las diecisiete treinta': '2026-12-24 17:30',
  'mañana a las 5 30': '2026-12-23 17:30',
  'a las 9 en punto': '2026-12-22 21:00',
  'a las ocho y pico': '2026-12-22 20:00',
  'hoy a las 8': '2026-12-22 20:00',
  'el 3 de enero a las 11': '2027-01-03 11:00',
  'el lunes a las 12': '2026-12-28 12:00',
  'mañana a las 12 de la noche': '2026-12-23 23:59',
  'el viernes sobre las 7 de la mañana': '2026-12-25 7:00',
  '2027-01-10T18:00': '2027-01-10 18:00',
  // parts of the day
  'esta tarde': '2026-12-22 17:00',
  'esta noche': '2026-12-22 21:00',
  'mañana por la mañana': '2026-12-23 9:00',
  'mañana por la tarde': '2026-12-23 17:00',
  'el jueves por la noche': '2026-12-24 21:00',
  'por la mañana': '2026-12-23 9:00',
  'mañana a primera hora': '2026-12-23 8:00',
  'mañana al mediodía': '2026-12-23 14:00',
  'después de comer': '2026-12-22 16:00',
  'mañana después de cenar': '2026-12-23 22:00',
  'antes de dormir': '2026-12-22 23:00',
  'mañana a primera hora de la tarde': '2026-12-23 17:00',
  'mañana de madrugada': '2026-12-23 6:00',
  // repeated
  'todos los lunes a las 8': '2026-12-28 8:00',
  'cada día a las 9 de la noche': '2026-12-22 21:00',
  'todas las noches': '2026-12-22 21:00',
  // not a date
  'cuando llegue a casa': null,
  'cuando pueda': null,
  'un día de estos': null,
  'el lunes y el jueves': null,
  '30 de febrero': null,
  'el 45': null,
  'a las 27': null,
  '': null,
};

test('every way of saying a date', () => {
  for (const [words, expected] of Object.entries(cases)) assert.equal(show(understandWhen(words, { now, timeZone })), expected, `«${words}»`);
});

test('"este viernes" on that very day, and vague words at night', () => {
  const night = new Date('2026-12-22T21:40:00Z'); // 22:40
  const early = new Date('2026-12-22T01:00:00Z'); // 2:00
  const evening = new Date('2026-12-22T18:40:00Z'); // 19:40
  assert.equal(show(understandWhen('luego', { now: night, timeZone })), '2026-12-23 9:00');
  assert.equal(show(understandWhen('luego', { now: early, timeZone })), '2026-12-22 9:00');
  assert.equal(show(understandWhen('luego', { now: evening, timeZone })), '2026-12-22 21:00');
  const awake = new Date('2026-12-23T00:30:00Z'); // Wednesday 23, 1:30 at night
  assert.equal(show(understandWhen('mañana a las 10', { now: awake, timeZone })), '2026-12-23 10:00');
  assert.equal(show(understandWhen('pasado mañana', { now: awake, timeZone })), '2026-12-24');
  assert.equal(show(understandWhen('el miércoles', { now: awake, timeZone })), '2026-12-23');
  assert.equal(show(understandWhen('el jueves', { now: awake, timeZone })), '2026-12-24');
  assert.equal(show(understandWhen('hoy a las 6 de la tarde', { now: awake, timeZone })), '2026-12-23 18:00');
  assert.equal(show(understandWhen('esta tarde', { now: evening, timeZone })), '2026-12-22 20:30');
  assert.equal(show(understandWhen('a las 8', { now: night, timeZone })), '2026-12-23 8:00');
  assert.equal(show(understandWhen('a las 5', { now: evening, timeZone })), '2026-12-23 17:00');
});

test('a correction keeps what he does not mention', () => {
  const from = instant('2026-12-24', 9, 0, timeZone);
  const move = (words: string) => show(understandWhen(words, { now, timeZone, from }));
  assert.equal(move('a las 10'), '2026-12-24 10:00');
  assert.equal(move('por la tarde'), '2026-12-24 17:00');
  assert.equal(move('una hora más tarde'), '2026-12-24 10:00');
  assert.equal(move('media hora antes'), '2026-12-24 8:30');
  assert.equal(move('una semana más tarde'), '2026-12-31');
  assert.equal(move('un día antes'), '2026-12-23');
  const evening = instant('2026-12-24', 21, 0, timeZone);
  assert.equal(show(understandWhen('mejor a las 8', { now, timeZone, from: evening })), '2026-12-24 20:00');
  assert.equal(understandWhen('a las 10', { now, timeZone, from })?.hasDay, false);
  assert.equal(understandWhen('el viernes', { now, timeZone, from })?.hasDay, true);
});

test('things that already happened', () => {
  const past = (words: string) => show(understandWhen(words, { now, timeZone, past: true }));
  assert.equal(past('ayer'), '2026-12-21');
  assert.equal(past('anoche'), '2026-12-21 21:00');
  assert.equal(past('el lunes'), '2026-12-21');
  assert.equal(past('el martes'), '2026-12-15');
  assert.equal(past('a las 2'), '2026-12-22 14:00');
  assert.equal(past('a las 9'), '2026-12-22 9:00');
  assert.equal(past('esta mañana'), '2026-12-22 9:00');
  assert.equal(past('hace dos horas'), '2026-12-22 12:20');
  assert.equal(past('hace 3 días'), '2026-12-19');
  assert.equal(past('ayer a las 10 de la noche'), '2026-12-21 22:00');
});

test('stretches of time', () => {
  const span = (words: string, past = false) => {
    const found = understandSpan(words, { now, timeZone, past });
    return found && `${dayOf(found.from, timeZone)}..${dayOf(new Date(found.to.getTime() - 1), timeZone)}`;
  };
  assert.equal(span('hoy'), '2026-12-22..2026-12-22');
  assert.equal(span('mañana por la tarde'), '2026-12-23..2026-12-23');
  assert.equal(span('esta semana'), '2026-12-22..2026-12-27');
  assert.equal(span('la semana que viene'), '2026-12-28..2027-01-03');
  assert.equal(span('el jueves de la semana que viene'), '2026-12-31..2026-12-31');
  assert.equal(span('este finde'), '2026-12-26..2026-12-27');
  assert.equal(span('este mes'), '2026-12-22..2026-12-31');
  assert.equal(span('el mes que viene'), '2027-01-01..2027-01-31');
  assert.equal(span('en febrero'), '2027-02-01..2027-02-28');
  assert.equal(span('los próximos 10 días'), '2026-12-22..2026-12-31');
  assert.equal(span('los próximos días'), '2026-12-22..2026-12-28');
  assert.equal(span('ayer', true), '2026-12-21..2026-12-21');
  assert.equal(span('la semana pasada', true), '2026-12-14..2026-12-20');
  assert.equal(span('este año', true), '2026-01-01..2026-12-31');
  assert.equal(span('el año pasado', true), '2025-01-01..2025-12-31');
  assert.equal(span('los últimos 30 días', true), '2026-11-23..2026-12-22');
  assert.equal(span('los últimos tres meses', true), '2026-09-23..2026-12-22');
  assert.equal(span('esta semana', true), '2026-12-21..2026-12-27');
  assert.equal(span('cuando pueda'), null);
});

test('how often', () => {
  assert.equal(repeatsIn('todos los días a las 9'), 'day');
  assert.equal(repeatsIn('cada lunes'), 'week');
  assert.equal(repeatsIn('todas las semanas'), 'week');
  assert.equal(repeatsIn('el día 5 de cada mes'), 'month');
  assert.equal(repeatsIn('cada año'), 'year');
  assert.equal(repeatsIn('el lunes a las 8'), null);
  assert.equal(repeatsIn('de lunes a viernes'), 'odd');
  assert.equal(repeatsIn('cada dos semanas'), 'odd');
});

test('clock changes', () => {
  const beforeSpring = new Date('2027-03-27T11:00:00Z');
  assert.equal(understandWhen('mañana a las 02:30', { now: beforeSpring, timeZone })?.at.toISOString(), '2027-03-28T01:30:00.000Z');
  assert.equal(understandWhen('mañana a las 9', { now: beforeSpring, timeZone })?.at.toISOString(), '2027-03-28T07:00:00.000Z');
});
