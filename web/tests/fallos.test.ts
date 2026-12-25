import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatEvent } from '../src/lib/contract.ts';
import { report, type Failure } from '../src/lib/failures.ts';
import { act, actionSchema } from '../src/server/actions.ts';
import { talk } from '../src/server/chat.ts';
import { createContext, type Context } from '../src/server/context.ts';
import { docId } from '../src/server/docs.ts';
import { crashed, failuresMorning, NO_FAILURES, note, patience, warnings, worked } from '../src/server/failures.ts';
import { failuresRoute } from '../src/server/failuresRoute.ts';
import { RemoteStore } from '../src/server/recordatorios.ts';
import { sessionCookie } from '../src/server/session.ts';
import { ToolError } from '../src/server/tool.ts';
import { review, verify } from '../src/server/verify.ts';
import { all, call, NOW, say, token, World, type Reply } from './fakes.ts';

const DAYS = 86_400_000;
async function open(now = NOW, said = ''): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  return createContext(store, { now, said, timeZone: 'Europe/Madrid' });
}
async function talks(world: World, minutes: number, said: string, ...replies: Reply[]): Promise<string> {
  const store = new RemoteStore(token());
  await store.load();
  const jobs: Array<() => Promise<void>> = [];
  world.replies = replies;
  const events = await all<ChatEvent>(talk({ request: { text: said }, store, channel: 'web', timeZone: 'Europe/Madrid', now: new Date(NOW.getTime() + minutes * 60_000), later: (job) => void jobs.push(job) }));
  for (const job of jobs) await job();
  return events.map((event) => (event.type === 'text' ? event.delta : '')).join('');
}
const list = (world: World): Failure[] => world.doc('failures')?.list ?? [];
const jot = (titulo: string) => [call('apuntar', { cosas: [{ titulo }] })];
const press = async (request: object, ctx?: Context) => act(actionSchema.parse(request), ctx ?? (await open()));

test('a crash is written down once, counted again, and an answer of a tool is not one', async () => {
  const world = new World();
  const ctx = await open(NOW, 'apunta leche');
  await crashed(ctx, { tool: 'compra', args: { poner: ['leche'] } }, new ToolError('No está'));
  assert.equal(list(world).length, 0);
  await crashed(ctx, { tool: 'compra', args: { poner: ['leche'] } }, new TypeError('x is undefined at 12'));
  await crashed(await open(), { tool: 'compra' }, new TypeError('x is undefined at 40'));
  await crashed(await open(), { tool: 'timers', beat: true }, new Error('fetch failed'));
  const [one, beat] = list(world);
  assert.deepEqual([one!.kind, one!.count, one!.n, one!.status, one!.said], ['herramienta', 2, 1, 'abierto', 'apunta leche']);
  assert.deepEqual([beat!.kind, beat!.why], ['latido', 'No había conexión o tardaba demasiado.']);
});

test('no password, said or written, is ever in the record', async () => {
  const world = new World();
  const ctx = await open(NOW, 'mi contraseña de netflix es Girasol77!');
  await note(ctx, { kind: 'dicho', what: 'x', key: 'x', said: ctx.said, wanted: 'guarda la clave Girasol77!', error: { message: 'password=Girasol77! secreto-de-prueba' }, test: { said: ctx.said, want: [] } });
  await crashed(ctx, { tool: 'compra', args: { poner: ['la contraseña es Girasol77!'] } }, new Error('boom'));
  await note(await open(), { kind: 'dicho', what: 'y', key: 'mi contraseña de netflix es Girasol77!' });
  assert.doesNotMatch(JSON.stringify(world.doc('failures')), /Girasol|girasol|secreto-de-prueba/);
});

test('he says it, with a short sentence, with the button or through the model, and it keeps what she did', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame regar', jot('Regar'), say('Hecho.'));
  assert.match(await talks(world, 1, 'eso ha estado mal, guárdalo para Claude'), /Apuntado como F-1/);
  const [first] = list(world);
  assert.deepEqual([first!.kind, first!.said, first!.did[0]!.tool], ['dicho', 'recuérdame regar', 'apuntar']);
  assert.equal(first!.convo.at(-1)!.role, 'helen');

  const turn = world.doc('chat').turns[1].id;
  const done = await press({ action: 'failure', do: 'apuntar', turn, note: 'quería una cita' });
  assert.equal(done!.failures![0]!.wanted, 'quería una cita');
  assert.equal(list(world)[0]!.count, 2, 'the same mistake');

  await talks(world, 3, 'esto no ha ido bien, apúntalo como fallo', [call('fallo', { hacer: 'apuntar', esperaba: 'otra cosa' })]);
  assert.equal(list(world)[0]!.count, 3);
});

test('she tells what she understood without the model', async () => {
  const world = new World();
  await talks(world, 0, 'pon leche en la compra', [call('compra', { poner: ['leche'] })]);
  const asked = world.asked.length;
  assert.match(await talks(world, 1, '¿Qué has entendido?'), /querías tocar la lista de la compra\. He usado .*leche/);
  assert.equal(world.asked.length, asked);
});

test('a correction, something claimed, a blank and a slow answer are mistakes of hers', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame quedar con jon el viernes', jot('Quedar con Jon'), say('Hecho.'));
  await talks(world, 1, 'no, eso es una cita', [call('crear_evento', { titulo: 'Jon', cuando: 'el viernes' })], say('Hecho.'), say('Creí que era una tarea.'));
  const [corrected] = list(world);
  assert.deepEqual([corrected!.kind, corrected!.wanted, corrected!.test!.want[0]!.tool], ['corregido', 'no, eso es una cita', 'crear_evento']);

  await talks(world, 20, 'lo del café para la lista', say('Hecho, apuntado.'), say('Hecho, apuntado.'), say('Lo di por hecho.'));
  assert.ok(list(world).some(({ kind }) => kind === 'presume'));
  await talks(world, 40, 'y lo otro', say(''), say('Contesté vacío.'));
  assert.ok(list(world).some(({ kind }) => kind === 'vacio'));
  patience.slow = -1;
  await talks(world, 60, 'cuéntame algo', say('Vale.'));
  patience.slow = 30_000;
  assert.ok(list(world).some(({ kind }) => kind === 'lento'));
});

test('taking it back at once, by voice or with the button, is a mistake too', async () => {
  const world = new World();
  await talks(world, 0, 'recuérdame regar', jot('Regar'), say('Hecho.'));
  await talks(world, 1, 'deshazlo', [call('deshacer')], say('Deshecho.'), say('Sobraba.'));
  assert.deepEqual([list(world)[0]!.kind, list(world)[0]!.said], ['deshecho', 'recuérdame regar']);

  const other = new World();
  await talks(other, 0, 'recuérdame regar', jot('Regar'), say('Hecho.'));
  await press({ action: 'undo', id: other.doc('history').entries[0].id }, await open(new Date(NOW.getTime() + 60_000)));
  assert.deepEqual([list(other)[0]!.kind, list(other)[0]!.did[0]!.tool], ['deshecho', 'apuntar']);
});

test('when the model does not answer it is written down with its cause', async () => {
  const world = new World();
  await assert.rejects(talks(world, 0, 'qué opinas', ...Array.from({ length: 8 }, () => ({ status: 503 }))));
  assert.deepEqual([list(world)[0]!.kind, list(world)[0]!.why], ['modelo', 'El modelo no contestaba.']);
});

const failure = (change: Partial<Failure>): Failure => ({ id: 'f1', n: 1, at: NOW.toISOString(), last: NOW.toISOString(), count: 1, kind: 'corregido', key: 'corregido:x', what: 'Me corregiste.', status: 'abierto', since: NOW.toISOString(), convo: [], did: [{ tool: 'apuntar', args: 'Jon', ok: true }], said: 'he quedado con jon el viernes', test: { said: 'he quedado con jon el viernes', want: [{ tool: 'crear_evento', main: [] }] }, ...change });
const holding = (world: World, ...failures: Failure[]) => world.list(docId('failures'), '', { helen: { ...NO_FAILURES, version: 'v1', list: failures, next: failures.length + 1 } });
const meet = () => [call('crear_evento', { titulo: 'Jon', cuando: 'el viernes' })];

test('with a new version the sentences are tried dry: mended, still there and back again', async () => {
  process.env.NEXT_PUBLIC_VERSION = 'v2';
  for (const [before, reply, after] of [['abierto', meet(), 'arreglado'], ['abierto', jot('Jon'), 'abierto'], ['arreglado', jot('Jon'), 'vuelto']] as const) {
    const world = new World();
    holding(world, failure({ status: before }));
    world.replies = [reply];
    await verify(await open());
    assert.equal(list(world)[0]!.status, after);
    assert.equal(world.titled('Jon'), undefined, 'dry: nothing runs');
  }
  // No more than ten calls, however many there are.
  const world = new World();
  holding(world, ...Array.from({ length: 15 }, (_, i) => failure({ id: `f${i}`, key: `k${i}` })));
  world.replies = Array.from({ length: 15 }, meet);
  await verify(await open());
  assert.equal(world.asked.length, 10);
  delete process.env.NEXT_PUBLIC_VERSION;
});

test('without a sentence it is mended after a week without it, once the tool has worked, and comes back', async () => {
  process.env.NEXT_PUBLIC_VERSION = 'v2';
  const world = new World();
  holding(world);
  await crashed(await open(), { tool: 'compra' }, new Error('boom'));
  await verify(await open());
  assert.equal(list(world)[0]!.status, 'por_comprobar');
  const later = new Date(NOW.getTime() + 8 * DAYS);
  await verify(await open(later));
  assert.equal(list(world)[0]!.status, 'por_comprobar', 'not used yet');
  await worked(await open(later), 'compra');
  await verify(await open(later));
  assert.equal(list(world)[0]!.status, 'arreglado');
  await crashed(await open(later), { tool: 'compra' }, new Error('boom'));
  assert.equal(list(world)[0]!.status, 'vuelto');
  assert.match(world.messages.at(-1)?.text ?? world.pushed.at(-1)?.title ?? '', /Ha vuelto un fallo/);
  delete process.env.NEXT_PUBLIC_VERSION;
});

test('she is warned about the open ones that look like what he says', async () => {
  const world = new World();
  holding(world, failure({}), failure({ id: 'f2', key: 'k2', status: 'arreglado' }));
  const lines = warnings(await open(), 'he quedado con jon el sábado');
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /Ojo: el 22\/12 con «he quedado con jon el viernes» usaste apuntar y él quería crear_evento\. Si dudas, pregunta\./);
  assert.equal(warnings(await open(), 'pon un temporizador').length, 0);
});

test('to Claude with the full report, on the project he chose, and only by his tap', async () => {
  const world = new World();
  holding(world, failure({ convo: [{ role: 'user', text: 'he quedado con jon el viernes' }] }));
  await assert.rejects(press({ action: 'failure', do: 'pasar', id: 'f1' }), /en qué proyecto/);
  await press({ action: 'failure', do: 'proyecto', project: 'helen' });
  world.list(docId('pc'), '', { helen: { jobs: [], devices: { a: { at: NOW.toISOString(), report: { device: { id: 'a', name: 'Sobremesa', kind: 'windows' }, tasks: [], sessions: [], quotas: [], can: ['queue'] } } } } });
  const done = await press({ action: 'failure', do: 'pasar', id: 'f1' });
  const [job] = world.doc('pc').jobs;
  assert.deepEqual([job.kind, job.agent, job.project], ['queue', 'claude', 'helen']);
  assert.match(job.goal, /datos inventados[\s\S]*## F-1 · Me corregiste\.[\s\S]*he quedado con jon/);
  assert.match(job.goal, /no la fusiones/);
  assert.ok(job.goal.length <= 2000);
  assert.equal(done!.failures![0]!.status, 'en_ello');
  assert.match(report(done!.failures![0]!), /### Frase para probar/);

  await press({ action: 'failure', do: 'borrar' });
  assert.equal(list(world).length, 0);
});

test('what breaks on the screen is written down, not twice, and only so many times', async () => {
  const world = new World();
  process.env.VERCEL_ENV = 'production';
  const cookie = sessionCookie(new Request('https://helen.test'), { token: token(), id: 's', at: Date.now() }).split(';')[0]!;
  const send = (message: string) => failuresRoute(new Request('https://helen.test/api/fallo', { method: 'POST', headers: { cookie, origin: 'https://helen.test' }, body: JSON.stringify({ kind: 'pantalla', message, where: '/control?1=algo' }) }), {});
  for (let i = 0; i < 2; i += 1) assert.equal((await send('TypeError x is null')).status, 200);
  assert.deepEqual([list(world)[0]!.count, list(world)[0]!.what], [2, 'Falló la pantalla /control.']);
  for (let i = 0; i < 8; i += 1) await send('otro');
  assert.equal((await send('uno más')).status, 429);
});

test('what stops working without anyone noticing is told once and closes by itself', async () => {
  const world = new World();
  const seen = (at: Date) => world.list(docId('pc'), '', { version: at.getTime(), helen: { jobs: [], devices: { a: { at: at.toISOString(), always: true, report: { device: { id: 'a', name: 'Sobremesa', kind: 'windows' }, tasks: [], sessions: [], quotas: [], can: [] } } } } });
  seen(new Date(NOW.getTime() - 5 * DAYS));
  await review(await open());
  await review(await open(new Date(NOW.getTime() + DAYS)));
  assert.deepEqual(list(world).map(({ what, status, count }) => [what, status, count]), [['Hace días que no sé nada de Sobremesa.', 'abierto', 1]]);
  seen(new Date(NOW.getTime() + 2 * DAYS));
  await review(await open(new Date(NOW.getTime() + 2 * DAYS)));
  assert.equal(list(world)[0]!.status, 'arreglado');
});

test('on Mondays, a sentence about last week', async () => {
  const world = new World();
  holding(world, failure({ status: 'arreglado' }), failure({ id: 'f2', key: 'k2' }));
  assert.equal(failuresMorning(await open()), '');
  assert.equal(failuresMorning(await open(new Date('2026-12-28T08:00:00Z'))), 'La semana pasada fallé 2 veces; 1 ya está arreglada.');
});
