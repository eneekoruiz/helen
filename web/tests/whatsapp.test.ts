import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, PcReport } from '../src/lib/contract.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { NO_PC } from '../src/server/docs.ts';
import { receive } from '../src/server/pcRoute.ts';
import { findPeople, NO_PEOPLE } from '../src/server/people.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { shortcut as quick } from '../src/server/shortcuts.ts';
import { buildState } from '../src/server/state.ts';
import { runTool } from '../src/server/tools/index.ts';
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

test('by voice, WhatsApp questions are handed to Helen de Muse, without reading anything here', async () => {
  new World();
  for (const said of ['¿A quién tengo sin contestar?', '¿A quién no he contestado?', '¿Quién está esperando respuesta?', '¿Qué WhatsApps me faltan por responder?', '¿Qué me ha contestado Javi?', '¿Me ha contestado Javi?', 'Léeme los whatsapps de Javi']) {
    const answer = (await quick(said, await ctx(1, said)))?.text ?? '';
    assert.match(answer, /WhatsApp lo lleva Helen de Muse/, said);
    assert.doesNotMatch(answer, /vincular|ordenador encendido con WhatsApp/, said);
  }
  for (const args of [{ hacer: 'leer', quien: 'Leire' }, { hacer: 'sin_contestar' }, { hacer: 'no_hace_falta', quien: 'Leire' }]) {
    const out = await runTool('whatsapps', args, await ctx(2, 'whatsapp de Leire'));
    assert.deepEqual(out.result, { delegado: 'helen-de-muse', canal: 'cola/API' });
    assert.match(out.done ?? '', /Yo no lo vinculo, no lo leo ni lo envío desde aquí/);
  }
});

test('a WhatsApp text is left written in a draft, never sent from here', async () => {
  new World();
  await withJavi();
  const out = await runTool('redactar_whatsapp', { para: 'Javi', texto: '¿Quedamos a las 6?' }, await ctx(3, 'whatsapp a Javi'));
  const draft = draftOf(out.cards);
  assert.deepEqual([draft.direct, draft.status, draft.to], [false, 'draft', JAVI]);
  assert.match(draft.link, /^https:\/\/wa\.me\/34600111222\?text=/);
  assert.match(out.done ?? '', /se lo encargas a Helen de Muse: yo no lo envío/);

  // Even tapping send on the card does not send it: the refusal says who carries it.
  await assert.rejects(act({ action: 'send', draft }, await ctx(4)), /WhatsApp lo lleva Helen de Muse/);

  // The whatsapps tool with a text and a person leaves the same kind of draft.
  const handed = await runTool('whatsapps', { hacer: 'mandar', quien: 'Javi', texto: 'Llego en diez minutos' }, await ctx(5, 'manda un whatsapp a Javi'));
  assert.equal(draftOf(handed.cards).direct, false);
  assert.match(handed.done ?? '', /texto preparado en la tarjeta/);
});

test('an old computer still reporting WhatsApp is heard for the rest, and nothing of it is shown', async () => {
  new World();
  const old = {
    device: { id: 'torre', name: 'Torre', kind: 'sobremesa' },
    version: '1',
    tools: ['whatsapp', 'browse'],
    messages: [{ id: 'm1', from: JAVI, text: 'Llego en diez minutos', at: at(0).toISOString() }],
    whatsapp: { recent: [{ phone: JAVI, name: 'Javi' }], waiting: [{ phone: LEIRE, name: 'Leire', since: at(-60).toISOString(), last: at(-60).toISOString(), texts: 1, audios: 0, seconds: 0, due: at(-30).toISOString() }] },
    people: [{ phone: LEIRE, name: 'Leire' }],
  } as unknown as PcReport;
  const reply = await receive(old, await ctx(1));
  assert.deepEqual(reply.jobs, []);
  assert.equal('watch' in reply, false);
  assert.equal('look' in reply, false);
  const state = await buildState(await ctx(2));
  assert.equal('whatsapp' in state, false);
  assert.deepEqual(state.devices[0]?.tools, ['browse'], 'the retired tool is dropped, the browser stays');
  assert.doesNotMatch(JSON.stringify(state.turns), /Llego en diez minutos/);
});

test('a WhatsApp job left waiting for a computer is dropped and he is told once', async () => {
  new World();
  const c = await ctx();
  const notices: string[] = [];
  c.notify = async (notice) => (notices.push(notice.title), true);
  await c.docs.update('pc', NO_PC, (doc) => ({
    ...doc,
    jobs: [{ id: 'viejo', createdAt: at(-60).toISOString(), kind: 'whatsapp', to: JAVI, text: 'Hola', errand: 'e1', tell: true } as never],
  }));
  const reply = await receive({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', tools: ['browse'] }, c);
  assert.deepEqual(reply.jobs, []);
  assert.deepEqual(notices, ['Tu WhatsApp no ha salido']);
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
