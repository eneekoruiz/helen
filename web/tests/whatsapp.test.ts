import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PcReport, Unanswered } from '../src/lib/contract.ts';
import { needsHim } from '../src/lib/greeting.ts';
import { pile, sinceWhen } from '../src/lib/whatsapp.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { receive } from '../src/server/pcRoute.ts';
import { findPeople, peopleFromWhatsApp } from '../src/server/people.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { shortcut as quick } from '../src/server/shortcuts.ts';
import { buildState } from '../src/server/state.ts';
import { runTool } from '../src/server/tools/index.ts';
import { nextWaiting, tickWaiting, whatsappMorning } from '../src/server/whatsapp.ts';
import { NOW, token, World } from './fakes.ts';

const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const iso = (minutes: number) => at(minutes).toISOString();
const ctx = async (minutes = 0, said = '') => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: at(minutes), timeZone: 'Europe/Madrid', said });
};
const JAVI = '+34600111222';
const LEIRE = '+34600333444';
const left = (extra: Partial<Unanswered> = {}): Unanswered => ({ phone: LEIRE, name: 'Leire', since: iso(-50 * 60), last: iso(-48 * 60), texts: 0, audios: 3, seconds: 245, due: iso(-60), ...extra });
const report = (extra: Partial<PcReport> = {}): PcReport => ({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', tools: ['whatsapp'], ...extra });
const tells = async (minutes: number, extra: Partial<PcReport> = {}) => receive(report(extra), await ctx(minutes));
const does = async (minutes: number, request: object) => act(actionSchema.parse({ action: 'talk', ...request }), await ctx(minutes));
const shown = async (minutes: number) => (await buildState(await ctx(minutes))).whatsapp!;
function phone(world: World) {
  process.env.TELEGRAM_BOT_TOKEN = '1:prueba';
  process.env.TELEGRAM_OWNER_ID = '7';
  return () => world.messages.map(({ text, buttons }) => [text, ...buttons.map((button: any) => button.text)].join(' | '));
}

test('he writes from here, sees it go out and reads the answer in the same place', async () => {
  const world = new World();
  const heard = phone(world);
  await tells(0);
  await does(1, { phone: JAVI, name: 'Javi', do: 'escribir', text: '¿Quedamos a las 6?' });
  assert.deepEqual((await shown(1)).talks[0]!.lines.map(({ text, state }) => [text, state]), [['¿Quedamos a las 6?', 'sending']]);
  const first = await tells(2);
  assert.deepEqual([first.jobs[0]!.kind, first.watch, first.next], ['whatsapp', [JAVI], 10], 'and it waits for his answer, coming back soon');
  await tells(3, { results: [{ job: first.jobs[0]!.id, ok: true }] });
  assert.equal((await shown(3)).talks[0]!.lines[0]!.state, undefined);

  const answer = { id: 'm1', from: JAVI, text: 'Vale, ¿en la biblio?', at: iso(4) };
  await tells(4, { messages: [answer] });
  await tells(5, { messages: [answer] });
  const talk = (await shown(5)).talks[0]!;
  assert.deepEqual([talk.name, talk.fresh, talk.lines.map(({ text }) => text)], ['Javi', 1, ['¿Quedamos a las 6?', 'Vale, ¿en la biblio?']]);
  assert.deepEqual(heard(), ['Javi te ha contestado\nVale, ¿en la biblio?']);
  assert.equal(needsHim(await buildState(await ctx(5)), at(5)), 1);
  await does(6, { phone: JAVI, do: 'visto' });
  assert.equal((await shown(6)).talks[0]!.fresh, 0);

  // He goes on from his phone: here it is seen too, and nobody tells him what he has just written.
  await tells(7, { messages: [{ id: 'm2', from: JAVI, text: 'Sí, a las 6', at: iso(7), mine: true }] });
  assert.equal((await shown(7)).talks[0]!.lines.at(-1)!.mine, true);
  assert.equal(heard().length, 1);
});

test('one that does not go out says so, and nobody else gets in', async () => {
  new World();
  await tells(0);
  await does(1, { phone: JAVI, name: 'Javi', do: 'escribir', text: 'Hola' });
  const { jobs } = await tells(2);
  await tells(3, { results: [{ job: jobs[0]!.id, ok: false, message: 'Ese número no tiene WhatsApp.' }], messages: [{ id: 'x', from: '+34699999999', text: 'Oferta', at: iso(3) }] });
  const { talks } = await shown(3);
  assert.deepEqual([talks.length, talks[0]!.lines[0]!.state], [1, 'failed']);
  // A week later it is not an answer any more, unless he wants to see that conversation here.
  assert.deepEqual((await tells(8 * 24 * 60)).watch, []);
  await does(8 * 24 * 60, { phone: JAVI, do: 'seguir', name: 'Javi' });
  assert.deepEqual((await tells(8 * 24 * 60 + 1)).watch, [JAVI]);
  await does(8 * 24 * 60 + 2, { phone: JAVI, do: 'quitar' });
  assert.deepEqual((await shown(8 * 24 * 60 + 3)).talks, []);
});

test('a password they send him does not stay written here', async () => {
  new World();
  await tells(0);
  await does(1, { phone: JAVI, name: 'Javi', do: 'escribir', text: '¿Cuál es la clave del wifi?' });
  await tells(2, { messages: [{ id: 'm1', from: JAVI, text: 'La contraseña del wifi es Perro-Verde-88', at: iso(2) }] });
  assert.doesNotMatch(JSON.stringify(await shown(2)), /Perro-Verde/);
});

test('whoever he has left without an answer is told once, and his answer to it counts', async () => {
  const world = new World();
  const heard = phone(world);
  const waiting = [left(), left({ phone: JAVI, name: 'Javi', due: iso(600), audios: 0, seconds: 0, texts: 1, asks: true }), left({ phone: '+34600555666', name: 'Tienda', seldom: true })];
  const looks = async (minutes: number) => {
    await tells(minutes, { whatsapp: { recent: [], waiting } });
    await tickWaiting(await ctx(minutes));
  };
  await looks(0);
  await looks(5);
  assert.deepEqual(heard(), ['No has contestado a Leire\nTe ha mandado 3 audios (4 min), desde hace 2 días. | Luego | No hace falta']);
  assert.equal(nextWaiting(await ctx(5)), Date.parse(iso(600)));
  assert.match(whatsappMorning(await ctx(5)), /te falta contestar a Leire \(3 audios \(4 min\)\)/);
  assert.deepEqual((await shown(5)).waiting.map(({ name, seldom }) => [name, Boolean(seldom)]), [['Leire', false], ['Javi', false], ['Tienda', true]]);

  await does(6, { phone: LEIRE, do: 'luego' });
  assert.deepEqual((await shown(6)).waiting.map(({ name }) => name), ['Javi', 'Tienda']);
  await looks(24 * 60);
  assert.equal(heard().length, 2, 'later is later, and then she says it again, with Javi too');
  assert.match(heard()[1]!, /2 personas sin contestar/);
});

test('she learns who needs no answer', async () => {
  new World();
  for (const [i, last] of [-300, -200, -100].entries()) {
    await tells(i, { whatsapp: { recent: [], waiting: [left({ last: iso(last) })] } });
    await does(i, { phone: LEIRE, do: 'no' });
    assert.deepEqual((await shown(i)).waiting, []);
  }
  await tells(10, { whatsapp: { recent: [], waiting: [left({ last: iso(5) })] } });
  assert.equal((await shown(10)).waiting[0]!.seldom, true);
  await does(11, { phone: LEIRE, do: 'avisar' });
  assert.equal((await shown(11)).waiting[0]!.seldom, undefined);
  // Without wanting it, nothing is looked at.
  await act({ action: 'lookAtWhatsApp', on: false }, await ctx(12));
  assert.deepEqual([(await tells(13)).look, (await shown(13)).waiting], [false, []]);
});

test('by voice, without the model reading anything', async () => {
  new World();
  const whatsapp = { recent: [], waiting: [left({ asks: true })] };
  await tells(0, { whatsapp });
  for (const said of ['¿A quién tengo sin contestar?', '¿A quién no he contestado?', '¿Quién está esperando respuesta?', '¿Qué WhatsApps me faltan por responder?']) assert.match((await quick(said, await ctx(1, said)))?.text ?? '', /Leire, 3 audios \(4 min\) desde hace 2 días/, said);
  await does(1, { phone: JAVI, name: 'Javi', do: 'escribir', text: '¿Vienes?' });
  await tells(2, { whatsapp, messages: [{ id: 'm1', from: JAVI, text: 'Llego en diez minutos', at: iso(2) }] });
  for (const said of ['¿Qué me ha contestado Javi?', '¿Me ha contestado Javi?', 'Léeme los whatsapps de Javi']) assert.match((await quick(said, await ctx(3, said)))?.text ?? '', /Javi: «Llego en diez minutos»/, said);
  const none = await runTool('whatsapps', { hacer: 'leer', quien: 'Leire' }, await ctx(4, 'whatsapp de Leire'));
  assert.match(none.done ?? '', /Leire te ha mandado 3 audios \(4 min\) y no le has contestado/);
  await runTool('whatsapps', { hacer: 'no_hace_falta', quien: 'Leire' }, await ctx(5, 'a Leire no hace falta'));
  assert.match((await quick('¿A quién tengo sin contestar?', await ctx(6, '¿A quién tengo sin contestar?')))!.text, /No tienes a nadie/);
});

test('he chooses among the people of his WhatsApp, the last ones first', async () => {
  new World();
  const c = await ctx();
  await peopleFromWhatsApp(c.docs, [{ name: 'Leire Etxeberria', phone: LEIRE }, { name: 'Javi', phone: JAVI }]);
  await tells(0, { whatsapp: { recent: [{ phone: JAVI, name: 'Javi' }, { phone: LEIRE }], waiting: [] } });
  assert.deepEqual((await findPeople(await ctx(1), '', 'whatsapp')).slice(0, 2).map(({ to }) => to), [JAVI, LEIRE]);
  assert.deepEqual((await findPeople(await ctx(1), 'leir', 'whatsapp')).map(({ name }) => name), ['Leire Etxeberria']);
});

test('how much and since when, as he would say it', () => {
  assert.equal(pile({ texts: 2, audios: 1, seconds: 40 }), 'un audio (40 s) y 2 mensajes');
  assert.equal(sinceWhen(iso(-5 * 60), NOW), 'desde hace 5 h');
  assert.equal(sinceWhen(iso(-26 * 60), NOW), 'desde hace un día');
});
