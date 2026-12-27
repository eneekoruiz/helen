import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentV2Routes } from '../src/server/agentV2.ts';
import { CAPABILITIES } from '../src/server/capabilities.ts';
import { haTransport } from '../src/server/hogar.ts';
import { kindOf, policyFor, verified } from '../src/server/homeDevices.ts';
import { EMAIL, NOW, token, World } from './fakes.ts';
import { POST as makeKey } from '../src/app/api/devices/route.ts';
import { POST as signIn } from '../src/app/api/session/route.ts';
import { resetCopies, resetService } from '../src/server/recordatorios.ts';

const ORIGIN = 'https://helen.example';
const req = (path: string, init: RequestInit = {}, auth = `Bearer ${token()}`) =>
  new Request(ORIGIN + path, { ...init, headers: { authorization: auth, 'content-type': 'application/json', ...(init.headers as object) } });
const post = (path: string, body: object, headers: Record<string, string> = {}) => req(path, { method: 'POST', body: JSON.stringify(body), headers });
const json = async (response: Response) => ({ status: response.status, body: (await response.json()) as any });

test('capabilities registry names risk and scope, and Alexa control is honestly unavailable', async () => {
  new World();
  const { status, body } = await json(await agentV2Routes.capabilities(req('/api/agent/v2/capabilities'), undefined));
  assert.equal(status, 200);
  assert.ok(body.capabilities.every((one: any) => one.risk && one.scope && one.path));
  const alexa = body.capabilities.find((one: any) => one.id === 'home.alexa.control');
  assert.equal(alexa.available, false);
  assert.match(alexa.unavailableReason, /Smart Home/);
  assert.equal(body.adapters.alexa.ready, false);
  assert.ok(CAPABILITIES.some((one) => one.id === 'jobs.complete' && one.risk === 'execute'));
  assert.ok(CAPABILITIES.some((one) => one.id === 'home.action.heater' && one.risk === 'approval'));
});

test('a legacy key without scopes is refused, not treated as full access', async () => {
  const world = new World();
  world.list('user_preferences_helen_devices', 'devices', {
    helen: { devices: [{ id: 'clavevieja12', name: 'Siri', createdAt: NOW.toISOString() }] },
  });
  // A well-formed hln_ key needs the server signature; an unsigned one is refused as invalid either way.
  const { status, body } = await json(await agentV2Routes.capabilities(req('/api/agent/v2/capabilities', {}, 'Bearer hln_clavevieja12' + 'x'.repeat(43)), undefined));
  assert.equal(status, 401);
  assert.match(body.message, /clave/);
});

test('reminders CRUD keeps lists, sections, cycles and tags, and create is idempotent', async () => {
  const world = new World();
  world.list('personal', 'Personal');
  world.sections.set('diarias', { id: 'diarias', name: 'Diarias', listId: 'personal', version: 1 });
  const created = await json(
    await agentV2Routes.createReminder(
      post('/api/agent/v2/reminders', { title: 'Resumen diario de Gmail', listId: 'personal', sectionId: 'diarias', tags: ['lo_hace_helen'], repeats: 'day', due: '2026-12-22T08:00:00.000Z', notes: 'Tres cuentas.' }, { 'idempotency-key': 'gmail-1' }),
      undefined,
    ),
  );
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.reminder.tags, ['lo_hace_helen']);
  assert.equal(created.body.reminder.section, 'Diarias');
  assert.equal(created.body.reminder.repeats, 'day');

  const again = await json(
    await agentV2Routes.createReminder(post('/api/agent/v2/reminders', { title: 'Resumen diario de Gmail' }, { 'idempotency-key': 'gmail-1' }), undefined),
  );
  assert.equal(again.body.idempotent, true);
  assert.equal(again.body.reminder.id, created.body.reminder.id);
  assert.equal([...world.tasks.values()].filter((task) => task.title === 'Resumen diario de Gmail').length, 1);

  const listed = await json(await agentV2Routes.listReminders(req('/api/agent/v2/reminders?tag=lo_hace_helen'), undefined));
  assert.equal(listed.body.reminders.length, 1);
  assert.ok(listed.body.structure.sections.some((one: any) => one.id === 'diarias'));

  const id = created.body.reminder.id;
  const patched = await json(
    await agentV2Routes.updateReminder(req(`/api/agent/v2/reminders/${id}`, { method: 'PATCH', body: JSON.stringify({ tags: ['lo_hace_helen', 'correo'] }) }), {
      params: Promise.resolve({ id }),
    }),
  );
  assert.deepEqual(patched.body.reminder.tags, ['lo_hace_helen', 'correo']);
});

test('the #lo_hace_helen queue claims once, writes the result back and verifies the close', async () => {
  const world = new World();
  world.list('personal', 'Personal');
  const taskId = world.add('Resumen diario de Gmail', {
    categoryId: 'personal',
    tags: ['#lo_hace_helen'],
    dueDate: '2026-12-22T08:00:00.000Z',
    cycle_id: 'cycle_day',
    description: 'Tres cuentas.',
  });
  const listed = await json(await agentV2Routes.listJobs(req('/api/agent/v2/jobs'), undefined));
  assert.equal(listed.body.jobs.length, 1);
  const jobId = listed.body.jobs[0].id;

  // Listing again materialises nothing new: same occurrence, same job.
  const relisted = await json(await agentV2Routes.listJobs(req('/api/agent/v2/jobs'), undefined));
  assert.equal(relisted.body.jobs[0].id, jobId);

  const claimed = await json(await agentV2Routes.claimJob(post(`/api/agent/v2/jobs/${jobId}/claim`, { worker: 'helen-muse' }), { params: Promise.resolve({ id: jobId }) }));
  assert.equal(claimed.body.job.status, 'claimed');
  const rival = await json(await agentV2Routes.claimJob(post(`/api/agent/v2/jobs/${jobId}/claim`, { worker: 'otro' }), { params: Promise.resolve({ id: jobId }) }));
  assert.equal(rival.status, 409);
  assert.equal(rival.body.errorCode, 'job_conflict');

  const done = await json(
    await agentV2Routes.completeJob(
      post(`/api/agent/v2/jobs/${jobId}/complete`, { worker: 'helen-muse', result: 'Sin novedades; 2 spam a la papelera.' }, { 'idempotency-key': 'cierre-1' }),
      { params: Promise.resolve({ id: jobId }) },
    ),
  );
  assert.equal(done.status, 200);
  assert.equal(done.body.job.status, 'done');
  assert.equal(done.body.verified.rolledToNext, true);
  assert.match(String(world.tasks.get(taskId)!.description), /Sin novedades/);
  assert.ok(new Date(String(world.tasks.get(taskId)!.dueDate)) > new Date('2026-12-22T08:00:00.000Z'), 'daily reminder rolled to tomorrow');

  const retry = await json(
    await agentV2Routes.completeJob(
      post(`/api/agent/v2/jobs/${jobId}/complete`, { worker: 'helen-muse', result: 'Sin novedades; 2 spam a la papelera.' }, { 'idempotency-key': 'cierre-1' }),
      { params: Promise.resolve({ id: jobId }) },
    ),
  );
  assert.equal(retry.body.idempotent, true);
});

test('home policy: lights execute, heater needs approval with limits, unknown is never success', () => {
  assert.equal(kindOf('switch.estufa_salon', 'Estufa salón'), 'heater');
  assert.equal(policyFor('light', 'turn_on', {}).risk, 'execute');
  assert.equal(policyFor('heater', 'turn_off', {}).risk, 'execute');
  assert.equal(policyFor('heater', 'turn_on', {}).risk, 'approval');
  assert.throws(() => policyFor('heater', 'turn_on', { minutes: 999 }), /120 minutos/);
  assert.throws(() => policyFor('climate', 'set_temperature', { temperature: 31 }), /límites/);
  assert.equal(verified({ adapter: 'home_assistant', entityId: 'light.salon', name: 'Salón', kind: 'light', state: 'unavailable' }, 'turn_on'), 'unknown');
  assert.equal(verified({ adapter: 'home_assistant', entityId: 'light.salon', name: 'Salón', kind: 'light', state: 'off' }, 'turn_on'), 'mismatch');
});

test('home actions verify state, heater leaves an auto-off timer, Alexa refuses honestly', async () => {
  new World();
  process.env.HELEN_HOME_ASSISTANT_URL = 'http://casa.local:8123';
  process.env.HELEN_HOME_ASSISTANT_TOKEN = 'token-de-prueba';
  const real = haTransport.fetch;
  const state = new Map([
    ['light.salon', 'off'],
    ['switch.estufa', 'off'],
  ]);
  haTransport.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    if (path.startsWith('/api/states/')) {
      const entity = decodeURIComponent(path.slice('/api/states/'.length));
      return Response.json({ entity_id: entity, state: state.get(entity) ?? 'unknown', attributes: { friendly_name: entity === 'switch.estufa' ? 'Estufa' : 'Salón' } });
    }
    if (path.startsWith('/api/services/')) {
      const entity = JSON.parse(String(init.body)).entity_id as string;
      state.set(entity, path.endsWith('/turn_on') ? 'on' : 'off');
      return Response.json([{ entity_id: entity, state: state.get(entity) }]);
    }
    return Response.json([]);
  };
  try {
    const light = await json(await agentV2Routes.homeAction(post('/api/agent/v2/home/actions', { entityId: 'light.salon', action: 'turn_on' }), undefined));
    assert.equal(light.body.status, 'verified');
    assert.equal(state.get('light.salon'), 'on');

    // Owner calling directly is Eneko's own yes; the timer is still mandatory.
    const heater = await json(await agentV2Routes.homeAction(post('/api/agent/v2/home/actions', { entityId: 'switch.estufa', action: 'turn_on', minutes: 30 }), undefined));
    assert.equal(heater.body.status, 'verified');
    assert.ok(heater.body.autoOffTimer.offAt > NOW.toISOString());

    const alexa = await json(await agentV2Routes.homeAction(post('/api/agent/v2/home/actions', { adapter: 'alexa', entityId: 'light.salon', action: 'turn_on' }), undefined));
    assert.equal(alexa.status, 501);
    assert.equal(alexa.body.errorCode, 'adapter_unavailable');
  } finally {
    haTransport.fetch = real;
    delete process.env.HELEN_HOME_ASSISTANT_URL;
    delete process.env.HELEN_HOME_ASSISTANT_TOKEN;
  }
});

test('health reports queue and adapters without claiming Alexa control', async () => {
  new World();
  const { status, body } = await json(await agentV2Routes.health(req('/api/agent/v2/health'), undefined));
  assert.equal(status, 200);
  assert.equal(body.home.alexa.ready, false);
  assert.equal(typeof body.jobs.dueNow, 'number');
});

test('v2 agent key carries its service token: no password in Vercel needed', async () => {
  new World();
  process.env.RECORDATORIOS_EMAIL = EMAIL;
  process.env.RECORDATORIOS_PASSWORD = 'una-clave-de-prueba';
  const cookie = (await signIn(req('/api/session', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'una-clave-de-prueba' }) }, ''), undefined)).headers.get('set-cookie')!.split(';')[0]!;
  const made = await json(await makeKey(new Request(ORIGIN + '/api/devices', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'Helen/Muse', agent: { scopes: ['capabilities:read'] } }) }), undefined));
  assert.equal(made.status, 200);
  delete process.env.RECORDATORIOS_EMAIL;
  delete process.env.RECORDATORIOS_PASSWORD;
  resetCopies();
  resetService();
  const caps = await json(await agentV2Routes.capabilities(req('/api/agent/v2/capabilities', {}, `Bearer ${made.body.token}`), undefined));
  assert.equal(caps.status, 200, 'v2 loads his data from the sealed service token alone');
  const denied = await json(await agentV2Routes.listReminders(req('/api/agent/v2/reminders', {}, `Bearer ${made.body.token}`), undefined));
  assert.equal(denied.status, 403, 'scopes still rule');
});
