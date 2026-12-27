import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lineOf } from '../../src/lib/ahora.ts';
import type { AgentSession, HelenState, TaskItem } from '../../src/lib/contract.ts';
import { ago, clock, dayAt, dayHeading, dayName, daysFrom, when } from '../../src/lib/dates.ts';
import { greet, suggestions, usual } from '../../src/lib/greeting.ts';
import { placesFor } from '../../src/lib/sessions.ts';
import { NO_MONEY } from '../../src/server/money.ts';

const now = new Date(2026, 11, 22, 16, 30);
const at = (days: number, hours = 0, minutes = 0) => new Date(2026, 11, 22 + days, hours, minutes).toISOString();
const task = (title: string, due: string | null = null): TaskItem => ({ id: title, title, list: 'Personal', listId: 'p', due, done: false, priority: 'normal' });

const empty: HelenState = {
  turns: [], overdue: [], today: [], upcoming: [], undated: [], shopping: [], doneToday: 0, events: [], meals: [], diets: [], money: NO_MONEY, logs: [], history: [], whens: [], lists: [], emergency: null, errands: [], contacts: [], watches: [],
  automations: [], timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, devices: [], mode: { mode: 'normal' },
};

test('dates are said the way he says them', () => {
  assert.equal(daysFrom(at(1, 0, 5), now), 1);
  assert.equal(dayName(at(0, 9), now), 'hoy');
  assert.equal(dayName(at(-1), now), 'ayer');
  assert.equal(dayName(at(2), now), 'jueves');
  assert.equal(dayName(at(12), now), '3 ene');
  assert.equal(dayName(new Date(2028, 0, 3).toISOString(), now), '3 ene 2028');
  assert.equal(when(at(1, 17), false, now), 'mañana 17:00');
  assert.equal(when(at(1), true, now), 'mañana');
  assert.equal(clock(at(0, 0, 5)), '00:05');
  assert.equal(dayHeading(at(2), now), 'Jueves 24');
  assert.match(dayHeading(at(20), now), /^Lunes, 11 de enero$|^Lunes 11 de enero$/);
  assert.equal(ago(at(0, 16, 25), now), 'hace 5 min');
  assert.equal(ago(at(-1, 10), now), 'ayer');
  assert.equal(dayAt(now, 1, 9), at(1, 9));
});

test('a normal day: what there is, without asking', () => {
  const greeting = greet({ ...empty, today: [task('Repasar Redes', at(0, 17)), task('Pagar el alquiler')], overdue: [task('Llamar a la aseguradora', at(-1))] }, 'Eneko', now);
  assert.equal(greeting.hello, 'Buenas tardes, Eneko.');
  assert.equal(greeting.text, 'Tienes 2 cosas para hoy y una atrasada.');
  assert.deepEqual(greeting.cards.map((card) => card.kind), ['tasks']);
});

test('only one thing: she says which one', () => {
  assert.equal(greet({ ...empty, today: [task('Repasar el tema 4', at(0, 17))] }, 'Eneko', now).text, 'Tienes una cosa para hoy: repasar el tema 4 a las 17:00.');
});

test('nothing today: she says what comes next', () => {
  assert.equal(greet({ ...empty, upcoming: [task('Dentista', at(1, 10))] }, '', now).text, 'Hoy no tienes nada apuntado. Lo siguiente es Dentista, mañana.');
  assert.equal(greet(empty, '', now).hello, 'Buenas tardes.');
  assert.equal(greet(empty, 'Eneko', new Date(2026, 11, 22, 2)).hello, 'Buenas noches, Eneko.');
  assert.equal(greet(empty, 'Eneko', now).text, 'Hoy no tienes nada apuntado.');
});

test('she insists with the cleaning, and stops once the plan is on', () => {
  const plan = { listId: 'casa', list: 'Limpieza', active: false, stage: 2 as const, daysLeft: 9, daysSinceLast: 12, essentials: [task('Barrer')], pending: 5 };
  const pressing = greet({ ...empty, today: [task('Estudiar'), task('Correr')], emergency: plan }, 'Eneko', now);
  assert.equal(pressing.text, 'Tienes 2 cosas para hoy, y llevas 12 días sin limpiar. ¿Hacemos aunque sea el plan de emergencia?');
  assert.deepEqual(pressing.cards.map((card) => card.kind), ['tasks', 'emergency']);
  assert.match(greet({ ...empty, emergency: { ...plan, active: true, stage: 4 } }, 'Eneko', now).text, /sigue en marcha\.$/);
  assert.doesNotMatch(greet({ ...empty, emergency: { ...plan, stage: 1 } }, 'Eneko', now).text, /emergencia/);
});

test('an errand that needs him goes first', () => {
  const errand = { id: 'e', kind: 'cita' as const, title: 'Peluquería', via: 'whatsapp' as const, status: 'needs_you' as const, detail: 'Javi solo puede el sábado a las diez.', createdAt: at(0), updatedAt: at(0) };
  const greeting = greet({ ...empty, errands: [errand] }, 'Eneko', now);
  assert.match(greeting.text, /^Javi solo puede/);
  assert.equal(greeting.cards[0]?.kind, 'errand');
});

test('the ideas depend on what is going on and never repeat', () => {
  assert.ok(suggestions(null, now).length >= 3);
  const ideas = suggestions({ ...empty, overdue: [task('a')], shopping: [task('leche')] }, now);
  assert.equal(ideas[0], 'Ayúdame con lo atrasado');
  assert.equal(new Set(ideas).size, ideas.length);
  assert.equal(ideas.length, 3);
});

test('what he always asks for has its place among them, and what has a number in it does not', () => {
  const said = (text: string, day: number) => ({ id: `${text}${day}`, at: new Date(2026, 11, day, 9).toISOString(), channel: 'web' as const, role: 'user' as const, text });
  const turns = [said('¿Qué tal he dormido?', 20), said('qué tal he dormido', 21), said('ponme 10 minutos', 20), said('ponme 10 minutos', 21), said('gracias', 21), said('gracias', 21)];
  assert.deepEqual(usual(turns), ['¿Qué tal he dormido?']);
  assert.ok(suggestions({ ...empty, turns, overdue: [task('a')], shopping: [task('leche')] }, now).includes('¿Qué tal he dormido?'));
});

test('the line under her face: his yes before anything, then what asks him, then what moves', () => {
  const session = (extra: Partial<AgentSession>): AgentSession => ({ id: 's', agent: 'claude', project: 'helen', goal: 'Arreglar', state: 'working', last: '', updatedAt: at(0), ...extra });
  const pc = (...sessions: AgentSession[]) => ({ id: 'p', name: 'Torre', kind: 'sobremesa' as const, at: at(0), online: true, repos: [], tasks: [], sessions, quotas: [], projects: ['helen', 'otro'], can: [] });
  const line = (state: Partial<HelenState>, how = {}) => lineOf({ ...empty, ...state }, now, how).text;
  const waits = { id: 'a', at: at(0), by: 'Muse', question: '¿Lo hago?', confirm: 'Sí', cancel: 'No', status: 'pending' as const, until: at(1) };
  assert.equal(line({}), 'Todo al día');
  assert.equal(line({ today: [task('a')] }), 'Una cosa para hoy');
  assert.equal(line({ today: [task('a')], devices: [pc(session({}))] }), 'Claude trabaja en helen');
  assert.equal(line({ devices: [pc(session({}), session({ id: 't', state: 'waiting', why: 'question' }))] }), 'Claude te pregunta');
  assert.equal(line({ devices: [pc(session({ state: 'waiting', why: 'question' }))], approvals: [waits] }), 'Una cosa espera tu sí');
  assert.equal(line({ approvals: [{ ...waits, until: at(-1) }] }), 'Todo al día', 'what is out of date asks for nothing');
  assert.equal(line({ approvals: [waits] }, { live: { status: 'Mirando tu correo', text: '' } }), 'Mirando tu correo');
  assert.deepEqual(placesFor([pc(session({}))], session({})), [], 'not while it works');
  const other = { ...pc(), id: 'q', name: 'Portátil', online: false, projects: ['Helen'] };
  const stuck = session({ state: 'stopped', why: 'quota' });
  assert.deepEqual(placesFor([pc(stuck), other], stuck).map(({ label }) => label), ['Codex en Torre', 'Claude en Portátil, cuando se encienda', 'Codex en Portátil, cuando se encienda']);
});
