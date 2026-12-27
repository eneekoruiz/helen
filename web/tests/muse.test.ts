import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, PcReport } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { NO_PC } from '../src/server/docs.ts';
import { answerHelenQueue, NO_INICIATIVA } from '../src/server/iniciativa.ts';
import { receive } from '../src/server/pcRoute.ts';
import { findPeople, NO_PEOPLE } from '../src/server/people.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { shortcut as quick } from '../src/server/shortcuts.ts';
import { buildState } from '../src/server/state.ts';
import { runApproved, runTool } from '../src/server/tools/index.ts';
import { NOW, token, World } from './fakes.ts';

const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const ctx = async (minutes = 0, said = '') => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: at(minutes), timeZone: 'Europe/Madrid', said });
};
const JAVI = '+34600111222';
const LEIRE = '+34600333444';
const draftOf = (cards: Card[] | undefined) => cards!.find((card): card is Extract<Card, { kind: 'draft' }> => card.kind === 'draft')!.draft;

async function withJavi() {
  const c = await ctx();
  await c.docs.update('contacts', { contacts: [] }, () => ({ contacts: [{ id: 'c1', name: 'Javi', phone: JAVI }] }));
  return c;
}

/** Muse has her key and came for what there is `ago` minutes before now. */
const muse = (world: World, ago = 0) =>
  world.lists.set('user_preferences_helen_devices', {
    id: 'user_preferences_helen_devices', name: 'user_preferences_helen_devices', version: 1,
    helen: { devices: [{ id: 'clavedemuse1', name: 'Muse', kind: 'agent', createdAt: NOW.toISOString(), scopes: ['local:read', 'jobs:write'], expiresAt: at(90 * 1440).toISOString(), lastUsedAt: at(-ago).toISOString() }] },
  });
const list = async () => (await ctx()).docs.read('iniciativa', NO_INICIATIVA).helenQueue.filter(({ status }) => status === 'pendiente');

test('what Muse does is said to come later, with how to ask her for it, and nothing is left waiting', async () => {
  new World();
  for (const said of ['¿A quién tengo sin contestar?', '¿A quién no he contestado?', '¿Quién está esperando respuesta?', '¿Qué WhatsApps me faltan por responder?', '¿Qué me ha contestado Javi?', '¿Me ha contestado Javi?', 'Léeme los whatsapps de Javi']) {
    const answer = (await quick(said, await ctx(1, said)))?.text ?? '';
    assert.match(answer, /todavía no lo hago yo: próximamente\. Lo hace Muse\..*Díselo así: «.*WhatsApp»/, said);
  }
  for (const [said, label] of [['resérvame mesa el viernes', /Reservar/], ['pon música de Rosalía', /Spotify/], ['cómprame unos auriculares en Amazon', /Comprar/], ['hazme un vídeo con mi foto', /imágenes/], ['rellena el formulario de la beca', /formularios/]] as const)
    assert.match(JSON.stringify((await runTool('pasar_a_muse', { encargo: said }, await ctx(1, said))).result), label, said);
  assert.equal((await list()).length, 0);
});

test('with Muse connected his yes leaves it on her list, and what she answers reaches him', async () => {
  const world = new World();
  muse(world, 60);
  const said = 'dile a Muse que reserve mesa para dos el viernes a las nueve';
  const asked = await runTool('pasar_a_muse', { encargo: 'Reserva mesa para dos el viernes a las 21:00' }, await ctx(0, said));
  assert.deepEqual([asked.ask!.question, asked.ask!.detail], ['¿Se lo dejo a Muse?', 'Reserva mesa para dos el viernes a las 21:00']);
  assert.equal((await list()).length, 0, 'nothing before his yes');
  assert.match((await runApproved(asked.ask!.run, await ctx())).done!, /en la lista de Muse/);
  const [item] = await list();
  assert.equal(item!.what, 'Reserva mesa para dos el viernes a las 21:00');
  const notices: string[] = [];
  const c = await ctx(5);
  c.notify = async ({ text }) => (notices.push(text), true);
  await answerHelenQueue(c, item!.id, { result: 'Reservada en la calle Mayor' });
  assert.match(notices[0]!, /Reservada en la calle Mayor/);
  assert.equal((await list()).length, 0);
});

test('a Muse that has not come for two days is not somebody to leave things to', async () => {
  const world = new World();
  muse(world, 3 * 1440);
  const out = await runTool('pasar_a_muse', { encargo: 'Reserva mesa para dos' }, await ctx(0, 'reserva mesa'));
  assert.equal(out.ask, undefined);
  assert.match(out.done!, /próximamente/);
});

test('a WhatsApp text is left written in a draft, never sent from here', async () => {
  new World();
  await withJavi();
  const out = await runTool('redactar_whatsapp', { para: 'Javi', texto: '¿Quedamos a las 6?' }, await ctx(3, 'whatsapp a Javi'));
  const draft = draftOf(out.cards);
  assert.deepEqual([draft.direct, draft.status, draft.to], [false, 'draft', JAVI]);
  assert.match(draft.link, /^https:\/\/wa\.me\/34600111222\?text=/);
  assert.match(out.done ?? '', /Se abre en WhatsApp ya escrito y lo mandas tú/);
  // Even tapping send on the card does not send it.
  await assert.rejects(act({ action: 'send', draft }, await ctx(4)), /no los mando yo/);
});

test('an old computer still reporting WhatsApp and a browser is heard for the rest, and nothing of it is shown', async () => {
  new World();
  const old = {
    device: { id: 'torre', name: 'Torre', kind: 'sobremesa' },
    version: '1',
    tools: ['whatsapp', 'browse'],
    messages: [{ id: 'm1', from: JAVI, text: 'Llego en diez minutos', at: at(0).toISOString() }],
    whatsapp: { recent: [{ phone: JAVI, name: 'Javi' }], waiting: [] },
    people: [{ phone: LEIRE, name: 'Leire' }],
  } as unknown as PcReport;
  const reply = await receive(old, await ctx(1));
  assert.deepEqual(reply.jobs, []);
  assert.deepEqual(['watch' in reply, 'look' in reply], [false, false]);
  const state = await buildState(await ctx(2));
  assert.equal('whatsapp' in state, false);
  assert.equal('tools' in state.devices[0]!, false);
  assert.doesNotMatch(JSON.stringify(state.turns), /Llego en diez minutos/);
});

test('a WhatsApp or a website left waiting for a computer is dropped and he is told once', async () => {
  new World();
  const c = await ctx();
  const notices: string[] = [];
  c.notify = async (notice) => (notices.push(notice.text), true);
  await c.docs.update('pc', NO_PC, (doc) => ({
    ...doc,
    jobs: [
      { id: 'viejo', createdAt: at(-60).toISOString(), kind: 'whatsapp', to: JAVI, text: 'Hola', errand: 'e1', tell: true } as never,
      { id: 'web', createdAt: at(-60).toISOString(), kind: 'browse', goal: 'Llenar el carro', errand: 'e2' } as never,
    ],
  }));
  const reply = await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1' }, c);
  assert.deepEqual(reply.jobs, []);
  assert.deepEqual(notices.map((text) => text.split(' esperaba')[0]), ['Tu WhatsApp', 'Lo que ibas a hacer en una web']);
  assert.deepEqual((await ctx(1)).docs.read('pc', NO_PC).jobs, [], 'and it does not wait for the next computer');
});

test('old cards and actions of the retired view do not come back; old contacts stay findable', async () => {
  new World();
  const c = await ctx();
  await c.docs.update('chat', { turns: [], usage: { day: '', tokens: 0 } } as never, () => ({
    usage: { day: '', tokens: 0 },
    turns: [
      {
        id: 't1',
        at: at(-60).toISOString(),
        channel: 'web',
        role: 'helen',
        text: 'Esto te han contestado.',
        cards: [
          { kind: 'talk', talk: { phone: JAVI, name: 'Javi', at: at(-60).toISOString(), lines: [{ id: 'm1', text: 'Vale', at: at(-60).toISOString() }] } },
          { kind: 'unanswered', items: [{ phone: LEIRE, name: 'Leire', since: at(-60).toISOString(), last: at(-60).toISOString(), texts: 1, audios: 0, seconds: 0, due: at(-30).toISOString() }] },
        ],
      },
    ],
  }) as never);
  const state = await buildState(await ctx(1));
  assert.deepEqual(state.turns[0]?.cards, [], 'the words stay, the retired cards do not');
  assert.equal(actionSchema.safeParse({ action: 'talk', phone: JAVI, do: 'escribir', text: 'Hola' }).success, false);
  assert.equal(actionSchema.safeParse({ action: 'lookAtWhatsApp', on: true }).success, false);

  // Contacts the old link brought in are still his address book.
  await c.docs.update('people', NO_PEOPLE, (doc) => ({ ...doc, whatsapp: [{ name: 'Leire Etxeberria', phones: [LEIRE] }] }));
  assert.deepEqual((await findPeople(await ctx(2), 'leir', 'whatsapp')).map(({ name, to }) => [name, to]), [['Leire Etxeberria', LEIRE]]);
});
