import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextMorning, waits } from '../src/lib/ahora.ts';
import type { AgentSession, HelenState, PcReport } from '../src/lib/contract.ts';
import { needsHim } from '../src/lib/greeting.ts';
import { how, inTurn, moves, turnOf } from '../src/lib/sessions.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { createContext } from '../src/server/context.ts';
import { receive } from '../src/server/pcRoute.ts';
import { RemoteStore, resetCopies } from '../src/server/recordatorios.ts';
import { answerSession, nextSession, tickSessions } from '../src/server/sessions.ts';
import { buildState } from '../src/server/state.ts';
import { tick } from '../src/server/tick.ts';
import { runApproved, runTool } from '../src/server/tools/index.ts';
import { answer as telegram } from '../src/server/telegram.ts';
import { EMAIL, NOW, token, World } from './fakes.ts';

const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
const ctx = async (minutes = 0, said = '') => {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now: at(minutes), timeZone: 'Europe/Madrid', said });
};
const session = (extra: Partial<AgentSession> = {}): AgentSession => ({ id: 's1', agent: 'claude', project: 'helen', goal: 'Arregla la portada', state: 'waiting', last: 'Hecho.', updatedAt: at(0).toISOString(), ...extra });
const report = (...sessions: AgentSession[]): PcReport => ({ device: { id: 'torre', name: 'Torre', kind: 'sobremesa' }, version: '1', projects: ['helen'], sessions });
/** What the computer tells at that minute, with the heartbeat after it. */
async function tells(minutes: number, ...sessions: AgentSession[]) {
  const c = await ctx(minutes);
  const reply = await receive(report(...sessions), c);
  await tickSessions(c);
  return reply;
}
const shown = async (minutes: number) => (await ctx(minutes)).pc.state().flatMap(({ sessions }) => sessions);
/** He answers what he has in front of him now. */
const does = async (minutes: number, request: object) => {
  const now = (await shown(minutes)).find(({ id }) => id === 's1');
  return act(actionSchema.parse({ action: 'session', id: 's1', ...(now ? { turn: turnOf(now) } : {}), ...request }), await ctx(minutes));
};
function phone(world: World) {
  process.env.TELEGRAM_BOT_TOKEN = '1:prueba';
  process.env.TELEGRAM_OWNER_ID = '7';
  return () => world.messages.map(({ text, buttons }) => [text, ...buttons.map((button: any) => button.text)].join(' | '));
}

test('each conversation says what it waits for, and only the ones that wait for him call him', () => {
  const all = [session({ id: 'a', why: 'done' }), session({ id: 'b', state: 'stopped', why: 'half' }), session({ id: 'c', state: 'working' }), session({ id: 'd', why: 'question' }), session({ id: 'e', why: 'permission', permission: 'p' })];
  assert.deepEqual(inTurn(all).map(({ id }) => id), ['d', 'e', 'c', 'b', 'a']);
  assert.deepEqual(all.map(how), ['ha terminado', 'se quedó a medias', 'está trabajando', 'te pregunta', 'te pide permiso']);
  assert.equal(needsHim({ errands: [], devices: [{ tasks: [], sessions: all }] } as never), 2);
  // An older program on the computer does not say why.
  assert.equal(how(session()), 'te toca a ti');
  assert.deepEqual(moves(session({ why: 'question', options: ['Sí', 'No'] })).map(({ label }) => label), ['Sí', 'No', 'Cerrar']);
  assert.deepEqual(moves(session({ why: 'permission' })).map(({ label }) => label), ['Cerrar'], 'without its hook, only at the computer');
  assert.deepEqual(moves(session({ agent: 'antigravity', state: 'stopped', why: 'half' })).map(({ label }) => label), ['Cerrar']);
});

test('he answers from the phone and it goes on where it was', async () => {
  new World();
  const asks = session({ why: 'question', ask: '¿Postgres o SQLite?', options: ['Postgres', 'SQLite'] });
  await tells(1, asks);
  await does(1, { do: 'contestar', text: 'Postgres' });
  const [job] = (await tells(2, asks)).jobs;
  assert.deepEqual({ ...job, id: '', runAt: '' }, { id: '', kind: 'queue', agent: 'claude', goal: 'A «¿Postgres o SQLite?» contesto: Postgres', project: 'helen', runAt: '', resume: 's1' });
  assert.ok((await shown(2))[0]!.sent);
  await assert.rejects(does(2, { do: 'contestar', text: 'otra vez' }), /Ya le has contestado/);
  await tells(4, session({ state: 'working', updatedAt: at(4).toISOString() }));
  assert.equal((await shown(4))[0]!.sent, undefined, 'it goes on');
  await assert.rejects(does(4, { do: 'seguir' }), /Está trabajando/);

  await tells(5, session({ state: 'stopped', why: 'quota', updatedAt: at(5).toISOString() }));
  await does(5, { do: 'seguir' });
  const all = (await tells(6, session({ state: 'stopped', why: 'quota', updatedAt: at(5).toISOString() }))).jobs;
  assert.equal((all.at(-1) as any).runAt, 'quota');
});

test('a permission is given on that computer, and only while it is there to take it', async () => {
  new World();
  const wants = session({ why: 'permission', ask: 'Ejecutar: npm install', permission: 'p1' });
  assert.equal((await tells(0, wants)).next, 6, 'it comes back soon: he may be about to answer');
  await does(0, { do: 'permitir' });
  assert.deepEqual((await tells(1, wants)).jobs.map(({ id: _, ...job }) => job), [{ kind: 'permission', request: 'p1', allow: true }]);
  await tells(20, session({ why: 'permission', ask: 'Ejecutar: rm x', permission: 'p2', updatedAt: at(20).toISOString() }));
  await assert.rejects(does(30, { do: 'denegar' }), /no contesta ahora mismo/);
  await tells(31, session({ why: 'permission', ask: 'Cambiar a.ts', updatedAt: at(31).toISOString() }));
  await assert.rejects(does(31, { do: 'permitir' }), /solo se puede dar en Torre/);
});

test('closed, it goes away until it moves again', async () => {
  new World();
  await tells(0, session({ why: 'done' }));
  await does(1, { do: 'cerrar' });
  await tells(2, session({ why: 'done' }));
  assert.equal((await shown(2)).length, 0);
  await tells(3, session({ state: 'working', updatedAt: at(3).toISOString() }));
  assert.equal((await shown(3)).length, 1);
});

test('he hears once, when it has waited for a while, and with what he can answer', async () => {
  const world = new World();
  const heard = phone(world);
  const asks = session({ why: 'question', ask: '¿La subo?', options: ['Sí', 'Todavía no'] });
  await tells(1, asks);
  assert.deepEqual(heard(), [], 'he may be in front of it');
  assert.equal(nextSession(await ctx(1)), at(2).getTime());
  await tells(3, asks);
  await tells(4, asks);
  assert.equal(heard().length, 1);
  assert.match(heard()[0]!, /Claude te pregunta[\s\S]+helen: ¿La subo\?[\s\S]*\| Sí \| Todavía no \| Cerrar/);

  // Something long that ends, yes; something short, no.
  await tells(10, session({ state: 'working', updatedAt: at(10).toISOString() }));
  await tells(12, session({ why: 'done', updatedAt: at(12).toISOString() }));
  assert.equal(heard().length, 1);
  await tells(20, session({ state: 'working', updatedAt: at(20).toISOString() }));
  await tells(40, session({ why: 'done', updatedAt: at(40).toISOString() }));
  assert.match(heard()[1]!, /Claude ha terminado/);

  // What ended hours ago is not news.
  await tells(300, session({ id: 'vieja', state: 'stopped', why: 'half', updatedAt: at(100).toISOString() }));
  assert.equal(heard().length, 2);

  const { policy } = await buildState(await ctx(300));
  await act(actionSchema.parse({ action: 'setPolicy', policy: { ...policy, tell: 'preguntas' } }), await ctx(300));
  await tells(302, session({ state: 'stopped', why: 'failed', ask: 'API Error', updatedAt: at(300).toISOString() }));
  assert.equal(heard().length, 2, 'only if they ask');
  await tells(306, session({ why: 'permission', ask: 'Ejecutar: npm i', permission: 'p', updatedAt: at(304).toISOString() }));
  assert.match(heard()[2]!, /te pide permiso[\s\S]+Ejecutar: npm i[\s\S]*\| Permitir \| No/);
});

test('by voice he sees what is going to be said or done before it is', async () => {
  new World();
  const doing = session({ id: 's2', agent: 'codex', project: 'notas', goal: 'Documentar', state: 'stopped', why: 'half', left: { done: 1, total: 3 } });
  await tells(0, session({ why: 'permission', ask: 'Ejecutar: npm install', permission: 'p1' }), doing);
  const yes = await runTool('sesion_ia', { hacer: 'permitir' }, await ctx(0, 'dile a claude que sí'));
  assert.equal(yes.ask!.question, '¿Le das permiso a Claude, en helen?');
  assert.equal(yes.ask!.detail, 'Ejecutar: npm install');
  assert.equal((await tells(0, session({ why: 'permission', ask: 'Ejecutar: npm install', permission: 'p1' }), doing)).jobs.length, 0);
  assert.equal((await runApproved(yes.ask!.run, await ctx(0))).done, 'Claude ya tiene tu permiso.');

  const go = await runTool('sesion_ia', { hacer: 'seguir', cual: 'codex' }, await ctx(0, 'que siga codex'));
  assert.equal(go.ask!.detail, 'Documentar\nLleva 1 de 3.');
  assert.equal((await runTool('sesion_ia', { hacer: 'cerrar', cual: 'lo de documentar' }, await ctx(0, 'cierra lo de codex'))).done, 'Cerrada la conversación con Codex, en notas.');
  const state = await runTool('estado_ia', {}, await ctx(0, 'cómo van'));
  assert.match(JSON.stringify(state.result), /sale en un minuto con lo que le has dicho/);
});

test('a button pressed late never answers what it asks for now', async () => {
  const world = new World();
  phone(world);
  Object.assign(process.env, { RECORDATORIOS_EMAIL: EMAIL, RECORDATORIOS_PASSWORD: 'una-clave-de-prueba' });
  const tap = async (button: any) => {
    resetCopies();
    await telegram({ update_id: Math.random(), callback_query: { id: 'x', from: { id: 7 }, data: button.callback_data, message: { message_id: 1, chat: { id: 7 } } } } as never, () => undefined);
    resetCopies();
    return (await ctx(9)).docs.read('pc', { jobs: [] as Array<{ kind: string; request?: string; goal?: string }> }).jobs;
  };
  const button = (n: number, label: string) => world.messages[n]!.buttons.find((one: any) => one.text === label);

  // Answered at the computer: now it wants something much worse.
  const first = session({ why: 'permission', ask: 'Ejecutar: npm test', permission: 'p1' });
  await tells(0, first);
  await tells(2, first);
  await tells(5, session({ why: 'permission', ask: 'Ejecutar: git push --force', permission: 'p2', updatedAt: at(5).toISOString() }));
  assert.deepEqual(await tap(button(0, 'Permitir')), [], 'nothing is allowed');

  const other = { id: 's2', why: 'question' as const, options: ['Sí', 'No'] };
  await tells(6, session({ ...other, ask: '¿Uso Postgres?', updatedAt: at(6).toISOString() }));
  await tells(8, session({ ...other, ask: '¿Uso Postgres?', updatedAt: at(6).toISOString() }));
  const old = world.messages.find(({ text }) => /Postgres/.test(text))!.buttons.find((one: any) => one.text === 'Sí');
  await tells(9, session({ ...other, ask: '¿Borro la base de datos?', updatedAt: at(9).toISOString() }));
  assert.deepEqual(await tap(old), [], 'his «Sí» was about something else');

  // The screen of an older version does not say what it showed.
  await assert.rejects(does(9, { id: 's2', do: 'contestar', text: 'Sí', turn: undefined }), /Eso era de antes/);
  // The file of the conversation changes and the question is the same one: it is still good.
  const [asked] = (await shown(9)).filter(({ id }) => id === 's2');
  await tells(9, session({ ...other, ask: '¿Borro la base de datos?', updatedAt: at(9.5).toISOString() }));
  await does(9, { id: 's2', do: 'contestar', text: 'No', turn: turnOf(asked!) });
});

test('from two devices at the same time only one answer goes out', async () => {
  new World();
  await tells(0, session({ why: 'question', ask: '¿Uso Postgres?', options: ['Sí', 'No'] }));
  const turn = turnOf((await shown(0))[0]!);
  resetCopies();
  const phoneOf = await ctx(1);
  resetCopies();
  const tablet = await ctx(1);
  const both = await Promise.allSettled([answerSession(phoneOf, 's1', 'contestar', 'Sí', turn), answerSession(tablet, 's1', 'contestar', 'No', turn)]);
  assert.deepEqual(both.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
  resetCopies();
  assert.equal((await ctx(1)).docs.read('pc', { jobs: [] }).jobs.length, 1);
});

test('it goes on with another computer or another AI, with what is known of it, and never in two places at once', async () => {
  const world = new World();
  const both = async (minutes: number, one: AgentSession, extra: Partial<PcReport> = {}) => {
    await receive(report(one), await ctx(minutes));
    return receive({ device: { id: 'portatil', name: 'Portátil', kind: 'portatil' }, version: '1', projects: ['Helen'], sessions: [], ...extra }, await ctx(minutes));
  };
  await both(1, session({ state: 'working', last: 'Voy por la mitad.' }));
  await assert.rejects(does(1, { do: 'mover', to: { device: 'portatil' } }), /Está en marcha en Torre/);
  // Half an hour later the tower has gone: how it was is still known, and it goes on in the other one.
  await receive({ device: { id: 'portatil', name: 'Portátil', kind: 'portatil' }, version: '1', projects: ['Helen'], sessions: [] }, await ctx(40));
  const state = await buildState(await ctx(40));
  assert.match(state.bunker!.brief, /Claude, Torre, helen/);
  await does(40, { do: 'mover', to: { device: 'Portátil' }, text: 'Hazlo con la A' });
  const { jobs, sessions } = world.doc('pc');
  assert.deepEqual([jobs.length, jobs[0].device, jobs[0].agent, jobs[0].project, jobs[0].resume], [1, 'portatil', 'claude', 'Helen', undefined]);
  assert.match(jobs[0].goal, /empezó Claude en Torre.*«Arregla la portada».*«Voy por la mitad\.».*La respuesta es: «Hazlo con la A»/);
  assert.ok(sessions.find(({ id }: any) => id === 's1').closed, 'the one it came from is put away');
  assert.equal(world.doc('interventions').list.at(-1).do, 'mover');
});

test('without quota there, another of his AIs takes it on the same computer', async () => {
  const world = new World();
  await tells(1, session({ state: 'stopped', why: 'quota' }));
  await assert.rejects(does(1, { do: 'mover' }), /Ningún otro ordenador encendido/);
  await assert.rejects(does(1, { do: 'mover', to: { agent: 'antigravity' } }), /Antigravity/);
  const asked = await runTool('sesion_ia', { hacer: 'mover', ia: 'codex' }, await ctx(1, 'que siga codex con eso'));
  assert.equal(asked.ask!.question, '¿Sigue Codex en Torre?');
  assert.equal((await runApproved(asked.ask!.run, await ctx(1))).done, 'Se lo paso a Codex con lo que se sabe. Empieza en un minuto.');
  assert.deepEqual([world.doc('pc').jobs[0].agent, world.doc('pc').jobs[0].device], ['codex', 'torre']);
});

test('if he has said so, the one without quota goes on by itself when it comes back: twice, and then it is told', async () => {
  const world = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_OWNER_ID: '7' });
  const out = (minutes: number) => session({ state: 'stopped', why: 'quota', updatedAt: at(minutes).toISOString() });
  const jobs = () => (world.doc('pc').jobs ?? []).filter(({ resume }: any) => resume === 's1');
  await tells(1, out(1));
  assert.equal(jobs().length, 0, 'without his yes it asks');
  assert.match(world.messages.at(-1)!.text, /se quedó sin cupo/);
  await runTool('preferencias_ia', { sin_cupo: 'sola' }, await ctx(1, 'si una IA se queda sin cuota, que siga sola'));
  await tells(2, out(1));
  assert.deepEqual([jobs().length, jobs()[0].runAt], [1, 'quota']);
  assert.match(world.messages.at(-1)!.text, /seguirá sola/);
  assert.equal(world.doc('interventions').list.at(-1).by, 'Helen, por tu ajuste', 'and it is written down');
  await tells(3, out(1));
  assert.equal(jobs().length, 1, 'once for each time');
  // It did not get in, and neither the second time.
  await tells(120, out(120));
  assert.equal(jobs().length, 2);
  await tells(240, out(240));
  assert.equal(jobs().length, 2);
  assert.match(world.messages.at(-1)!.text, /se quedó sin cupo/);
});

test('his computers roar when he is out and are quiet while he sleeps, and each one is told once', async () => {
  const world = new World();
  const paces: string[] = [];
  const watch = async (minutes: number) => {
    await receive({ ...report(), can: ['power'] }, await ctx(minutes));
    await tick(await ctx(minutes));
    paces.push(world.doc('pc').power?.torre);
  };
  await watch(0);
  await watch(10 * 60);
  assert.deepEqual(paces, ['equilibrado', 'silencioso']);
  await act(actionSchema.parse({ action: 'perf', mode: 'pleno' }), await ctx(10 * 60));
  assert.equal(world.doc('pc').power.torre, 'pleno');
  const { perf } = await buildState(await ctx(10 * 60));
  assert.deepEqual(perf, { manual: 'pleno', mode: 'pleno', why: 'lo has puesto tú' });
  const sent = world.doc('pc').jobs.length;
  await watch(10 * 60 + 1);
  assert.equal(world.doc('pc').jobs.filter(({ action }: any) => action === 'power').length, sent, 'nothing new to say');
});

test('a computer that cannot change its pace is told once an hour, and he hears about it once', async () => {
  const world = new World();
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: '1:prueba', TELEGRAM_OWNER_ID: '7' });
  let told = 0;
  for (let minute = 0; minute < 120; minute += 1) {
    const [job] = (world.doc('pc')?.jobs ?? []).filter(({ action }: any) => action === 'power');
    if (job) told += 1;
    // It reads 100 whatever it is told, as Windows leaves it on some laptops.
    await receive({ ...report(), can: ['power'], power: { cpuMax: 100 }, results: job ? [{ job: job.id, ok: false, message: 'Windows no me deja cambiar el ritmo.' }] : [] }, await ctx(minute));
    await tick(await ctx(minute));
  }
  assert.equal(told, 2);
  assert.equal(world.messages.filter(({ text }) => /no me deja cambiar el ritmo/.test(text)).length, 1);
});

test('what he leaves for later does not count until the morning, and comes back if it asks for something new', async () => {
  const waiting = (id: string, until: string) => ({ id, by: 'Muse', question: `¿${id}?`, confirm: 'Sí', cancel: 'No', at: NOW.toISOString(), until, status: 'pending' as const });
  const asks = session({ state: 'waiting', why: 'question', ask: '¿Uso la rama nueva?' });
  const state = (now: Date, later = {}, ask = asks) => ({ approvals: [waiting('a', at(60).toISOString())], errands: [], devices: [{ sessions: [ask], tasks: [] }], later }) as unknown as HelenState;
  const all = waits(state(NOW), NOW);
  assert.deepEqual([all.now.length, all.later.length], [2, 0]);
  const id = all.now[1]!.id;
  const left = { [id]: nextMorning(NOW).toISOString() };
  assert.deepEqual([needsHim(state(NOW, left), NOW), waits(state(NOW, left), NOW).later.length], [1, 1]);
  assert.equal(needsHim(state(NOW, left, { ...asks, ask: '¿Y borro la vieja?' }), NOW), 2, 'another question is another thing');
  const tomorrow = new Date(nextMorning(NOW).getTime() + 1000);
  assert.equal(needsHim(state(tomorrow, left), tomorrow), 1, 'it is there again, and what expired is not');

  new World();
  const kept = async (minutes: number) => (await buildState(await ctx(minutes, ''))).later;
  await act(actionSchema.parse({ action: 'later', id: 'x 1', until: at(600).toISOString() }), await ctx(0, ''));
  assert.deepEqual(await kept(1), { 'x 1': at(600).toISOString() });
  assert.equal(await kept(601), undefined);
  await act(actionSchema.parse({ action: 'later', id: 'x 1' }), await ctx(2, ''));
  assert.equal(await kept(3), undefined);
  await assert.rejects(act(actionSchema.parse({ action: 'later', id: 'x 1', until: at(60 * 24 * 30).toISOString() }), await ctx(4, '')), /una semana/);
});
