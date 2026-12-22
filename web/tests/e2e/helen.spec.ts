import { expect, test, type Page } from '@playwright/test';

import type { ChatEvent, HelenState, TaskItem } from '../../src/lib/contract';

/** The whole server, faked in the browser: these tests are about what Eneko sees and touches. */

const day = (days: number, hours = 0) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hours).toISOString();
};
const task = (id: string, title: string, due: string | null): TaskItem => ({ id, title, list: 'Personal', listId: 'p', due, done: false, priority: 'normal' });

const base = (): HelenState => ({
  turns: [],
  overdue: [task('late', 'Llamar a la aseguradora', day(-1))],
  today: [task('rent', 'Pagar el alquiler', day(0, 20))],
  upcoming: [task('dentist', 'Dentista', day(1, 10))],
  undated: [],
  shopping: [task('milk', 'Leche', null)],
  doneToday: 0,
  events: [],
  meals: [],
  emergency: null,
  errands: [],
  contacts: [],
  watches: [],
  automations: [{ id: 'am', kind: 'manana', name: 'Buenos días', what: 'Te cuenta el día.', on: true, at: '08:30', days: [], nextAt: day(1, 8), lastAt: null }],
  timers: [],
  policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' },
  devices: [],
  mode: { mode: 'normal' },
});

interface Server {
  state: HelenState;
  signedIn: boolean;
  /** What /api/chat answers, one list of events per message. */
  answers: ChatEvent[][];
  asked: Array<Record<string, unknown>>;
  actions: Array<Record<string, unknown>>;
  actionFails: boolean;
}

async function open(page: Page, change: Partial<Server> = {}, path = '/'): Promise<Server> {
  const server: Server = { state: base(), signedIn: true, answers: [], asked: [], actions: [], actionFails: false, ...change };
  const session = () => ({
    signedIn: server.signedIn,
    name: 'Eneko',
    email: 'eneko@example.com',
    demo: false,
    features: { model: 'gemini', recordatorios: true, channels: true, telegram: false, alexa: false, google: 'off', calls: false, live: false },
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    if (url.pathname === '/api/session') {
      if (method === 'POST') {
        if (body.password === 'mala') return route.fulfill({ status: 401, json: { message: 'El correo o la contraseña no son correctos.' } });
        if (!body.code) return route.fulfill({ json: { needsCode: true } });
        server.signedIn = true;
      }
      if (method === 'DELETE') server.signedIn = false;
      return route.fulfill({ json: session() });
    }
    if (!server.signedIn) return route.fulfill({ status: 401, json: { message: 'Entra otra vez.' } });
    if (url.pathname === '/api/state') return route.fulfill({ json: server.state });
    if (url.pathname === '/api/actions') {
      server.actions.push(body);
      if (!server.actionFails) {
        for (const item of [...server.state.overdue, ...server.state.today]) if (item.id === body.id) item.done = body.action === 'complete';
        if (body.action === 'saveAutomation') Object.assign(server.state.automations[0]!, body.automation);
      }
      return route.fulfill({ json: server.actionFails ? { ok: false, message: 'Recordatorios no contesta.' } : { ok: true } });
    }
    if (url.pathname === '/api/chat') {
      server.asked.push(body);
      const events = server.answers.shift() ?? [];
      server.state.ask = events.flatMap((event) => (event.type === 'ask' ? [event.ask] : []))[0];
      for (const event of events) if (event.type === 'done') server.state.turns.push({ id: `u${server.asked.length}`, at: event.turn.at, channel: 'web', role: 'user', text: String(body.text ?? '') }, event.turn);
      return route.fulfill({ contentType: 'text/event-stream', body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') });
    }
    return route.fulfill({ json: { devices: [] } });
  });
  await page.goto(path);
  return server;
}

const says = (text: string, extra: ChatEvent[] = []): ChatEvent[] => [
  { type: 'text', delta: text },
  ...extra,
  { type: 'done', turn: { id: `h${text.length}`, at: new Date().toISOString(), channel: 'web', role: 'helen', text, cards: extra.flatMap((event) => (event.type === 'card' ? [event.card] : [])) } },
];

test.use({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });

test('opens telling him the day, without spending a message', async ({ page }) => {
  const server = await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tienes una cosa para hoy y una atrasada');
  await expect(page.getByRole('checkbox', { name: 'Llamar a la aseguradora' }).first()).toBeVisible();
  expect(server.asked).toHaveLength(0);
});

test('writes to her and sees the answer with what she did', async ({ page }) => {
  const server = await open(page, {
    answers: [says('Hecho. El jueves te aviso.', [{ type: 'card', card: { kind: 'tasks', title: '', action: 'created', items: [task('new', 'Llamar al dentista', day(2, 17))] } }])],
  });
  await page.getByLabel('Escribe a Helen').fill('pues el jueves lo del dentista');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Hecho. El jueves te aviso.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Llamar al dentista' })).toBeVisible();
  expect(server.asked[0]).toMatchObject({ text: 'pues el jueves lo del dentista', timeZone: 'Europe/Madrid' });
});

test('nothing goes out to other people until he says yes', async ({ page }) => {
  const server = await open(page, {
    answers: [says('¿Le escribo a Javi?', [{ type: 'ask', ask: { id: 'signed', question: '¿Le escribo esto?', detail: '«Hola, Javi»', confirm: 'Sí, escríbele', cancel: 'Mejor no' } }]), says('Escrito.')],
  });
  await page.getByLabel('Escribe a Helen').fill('pide cita');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await page.getByRole('button', { name: 'Sí, escríbele' }).click();
  await expect(page.getByText('Escrito.')).toBeVisible();
  expect(server.asked[1]).toMatchObject({ confirm: { id: 'signed', ok: true } });
  await expect(page.getByRole('button', { name: 'Sí, escríbele' })).toHaveCount(0);
});

test('when the model is busy she says so and he can try again', async ({ page }) => {
  const server = await open(page, { answers: [[{ type: 'error', code: 'busy', message: 'Ahora mismo no doy abasto.', retry: true }], says('Ya está.')] });
  await page.getByLabel('Escribe a Helen').fill('hola');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'no doy abasto' })).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Ya está.')).toBeVisible();
  expect(server.asked.map((body) => body.text)).toEqual(['hola', 'hola']);
});

test('edits a message and sends exactly what is on the screen', async ({ page }) => {
  const server = await open(page, {
    answers: [says('Aquí lo tienes.', [{ type: 'card', card: { kind: 'draft', draft: { id: 'd', via: 'gmail', to: 'tutor@example.com', subject: 'TFG', body: 'Hola', direct: true, link: '', status: 'draft' } } }])],
  });
  await page.getByLabel('Escribe a Helen').fill('correo al tutor');
  await page.getByRole('button', { name: 'Enviar' }).click();
  const letter = page.getByRole('form', { name: 'Correo por enviar' });
  await letter.getByLabel('Mensaje').fill('Hola, Mikel');
  // Coming back to the page brings the conversation again: what he has written stays.
  const again = page.waitForResponse('**/api/state');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await again;
  await expect(letter.getByLabel('Mensaje')).toHaveValue('Hola, Mikel');
  await letter.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Enviado a tutor@example.com.')).toBeVisible();
  expect(server.actions[0]).toMatchObject({ action: 'send', draft: { to: 'tutor@example.com', subject: 'TFG', body: 'Hola, Mikel' } });
});

test('ticks a task, and it goes back if the server says no', async ({ page }) => {
  const server = await open(page);
  const rent = page.getByRole('checkbox', { name: 'Pagar el alquiler' });
  await rent.click();
  await expect(rent).toBeChecked();
  expect(server.actions[0]).toEqual({ action: 'complete', id: 'rent' });
  server.actionFails = true;
  const late = page.getByRole('checkbox', { name: 'Llamar a la aseguradora' });
  await late.click();
  await expect(page.getByText('Recordatorios no contesta.')).toBeVisible();
  await expect(late).not.toBeChecked();
});

test('signs in with the second step', async ({ page }) => {
  await open(page, { signedIn: false });
  await page.getByLabel('Correo').fill('eneko@example.com');
  await page.getByLabel('Contraseña').fill('mala');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'no son correctos' })).toBeVisible();
  await page.getByLabel('Contraseña').fill('buena');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByLabel('Código de verificación').fill('123456');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Eneko');
});

test('turns a routine off from Control', async ({ page }) => {
  const server = await open(page, {}, '/control');
  await page.getByRole('switch', { name: /Buenos días/ }).click();
  await expect(page.getByRole('switch', { name: /Buenos días/ })).not.toBeChecked();
  expect(server.actions[0]).toMatchObject({ action: 'saveAutomation', automation: { id: 'am', on: false, at: '08:30' } });
});

for (const path of ['/', '/gestiones', '/recipes', '/control', '/settings'])
  test(`nothing sticks out sideways on a small phone: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, {}, path);
    await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.body.scrollWidth <= document.body.clientWidth)).toBe(true);
  });
