import { expect, test, type Page } from '@playwright/test';

import type { House } from '../../src/lib/casa';
import type { HelenQueueItem, IniciativaView } from '../../src/lib/iniciativa';
import { RULES, type ReglasView } from '../../src/lib/reglas';
import type { Failure } from '../../src/lib/failures';
import type { AccessInfo, AgentSession, Approval, Card, ChatEvent, Draft, Found, HelenState, Lesson, LockedWhy, LogBook, MailRule, Matter, Meal, Moment, Movement, Order, PcState, Recap, TaskItem, TerminalRun, VaultKey } from '../../src/lib/contract';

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
  money: { movements: [], fixed: [], goals: [], usual: 'Efectivo', accounts: ['Efectivo', 'Banco', 'Ahorros'], supplier: 'Proveedor', prices: [] },
  diets: [],
  logs: [],
  history: [], whens: [], lists: [], emergency: null,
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
  /** The one the server says it is. */
  version?: string;
  /** What keeps her closed, and what he sees of it in the settings. */
  locked?: LockedWhy;
  access: AccessInfo;
  accessed: Array<Record<string, unknown>>;
  lessons: Lesson[];
  /** What is connected besides the usual. */
  features?: object;
}

const PEOPLE: Found[] = [
  { name: 'Nerea Etxebarria', to: 'nerea.e@example.com', note: 'universidad' },
  { name: 'Nerea Lasa', to: 'alasa@example.com' },
  { name: 'Javi', to: 'javi@example.com', note: 'peluquero' },
];

const RECAP: Recap = {
  id: '2026',
  title: 'Tu 2026',
  when: 'De enero a diciembre',
  pages: [{ big: '146', is: 'cosas hechas', bars: [{ name: 'E', value: 2, says: 'enero, 2 cosas' }, { name: 'F', value: 0, says: 'febrero, 0 cosas' }] }, { big: '84 €', is: 'ganados vendiendo', items: ['Una', 'Otra'] }],
  others: [{ id: '2026-12-14', title: 'Tu semana' }],
};

const MISTAKE: Failure = { id: 'f1', n: 1, at: day(0), last: day(0), count: 1, kind: 'dicho', key: 'dicho:x', what: 'Me has dicho que fallé con «apunta leche».', status: 'abierto', since: day(0), convo: [{ role: 'user', text: 'apunta leche' }], did: [] };

/** Into a part of Control, going back to its list first if there is one open. */
async function section(page: Page, name: string): Promise<void> {
  const back = page.getByRole('link', { name: 'Volver a Control' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('navigation', { name: 'Apartados de Control' }).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function open(page: Page, change: Partial<Server> = {}, path = '/'): Promise<Server> {
  const server: Server = { state: base(), signedIn: true, lessons: [], answers: [], asked: [], actions: [], actionFails: false, access: { places: [{ id: 'aqui', name: 'Android con Chrome', at: day(-3), seen: day(0).slice(0, 10), here: true }], faces: [], after: 5 }, accessed: [], ...change };
  const session = () => ({
    signedIn: server.signedIn,
    name: 'Eneko',
    email: 'eneko@example.com',
    demo: false,
    ...(server.locked ? { locked: server.locked } : {}),
    ...(server.access.faces.length ? { lock: server.access.after } : {}),
    features: { model: 'gemini', recordatorios: true, channels: true, telegram: false, alexa: false, google: 'off', calls: false, live: false, meross: false, homeAssistant: false, ...server.features },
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
    if (url.pathname === '/api/access') {
      if (method === 'GET') return route.fulfill({ json: server.access });
      server.accessed.push(body);
      if (body.do === 'reto') return route.fulfill({ json: { ok: true, challenge: 'cmV0by1kZS1wcnVlYmE', rp: 'localhost', user: { id: 'Y3VlbnRh', name: 'Eneko' }, ids: server.access.faces.map(({ id }) => id) } });
      if (body.do === 'poner') server.access.faces = [{ id: String(body.id), name: 'Android con Chrome', at: new Date().toISOString() }];
      if (body.do === 'abrir' || body.do === 'reabrir' || body.do === 'recuperar') delete server.locked;
      if (body.do === 'cifrar') server.access.sealed = new Date().toISOString();
      if (body.do === 'cerrar_todo') server.signedIn = false;
      return route.fulfill({ json: { ok: true, ...(body.do === 'cerrar_todo' ? { out: true } : server.access), ...(body.do === 'cifrar' ? { code: 'ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2' } : {}) } });
    }
    if (server.locked) return route.fulfill({ status: 423, json: { message: 'Está cerrada.', why: server.locked } });
    if (url.pathname === '/api/state') return route.fulfill({ json: server.state, ...(server.version ? { headers: { 'x-helen-version': server.version } } : {}) });
    if (url.pathname === '/api/actions') {
      server.actions.push(body);
      if (body.action === 'failures' || body.action === 'failure') return route.fulfill({ json: { ok: true, failures: [MISTAKE] } });
      if (body.action === 'facts') return route.fulfill({ json: { ok: true, facts: [], lessons: server.lessons } });
      if (body.action === 'known') return route.fulfill({ json: { ok: true, known: { facts: [], lessons: server.lessons, corrections: [], contacts: [], accounts: [], notebooks: [] } } });
      if (body.action === 'forgetLesson') server.lessons = server.lessons.filter(({ id }) => id !== body.id);
      if (body.action === 'pairDevice') return route.fulfill({ json: { ok: true, code: 'ABCD-2345' } });
      if (body.action === 'people') return route.fulfill({ json: { ok: true, people: PEOPLE.filter(({ name }) => name.toLowerCase().includes(String(body.q).toLowerCase())) } });
      if (body.action === 'address') {
        const { draft, action: _, ...change } = body as { draft: Draft; action: string; to?: string; name?: string; from?: string };
        const { options: __, ...rest } = draft;
        return route.fulfill({ json: { ok: true, draft: { ...rest, to: change.to ?? draft.to, toName: change.name ?? draft.toName, from: change.from ?? draft.from, direct: true } } });
      }
      if (body.action === 'recap') {
        delete server.state.recap;
        return route.fulfill({ json: { ok: true, recap: RECAP } });
      }
      if (body.action === 'cleanup' && server.state.cleanup) {
        const view = server.state.cleanup;
        const [lot] = view.lots;
        if (body.do === 'pile') {
          view.piles = view.piles.filter((pile) => pile.id !== body.id);
          view.lots = [{ id: 'l1', account: 'yo@example.com', at: day(0), state: 'doing', done: 500, total: 1200, did: { trash: 500, archive: 0, read: 0 }, parts: [{ key: 'promos', title: 'Promociones de hace más de un mes' }] }];
        }
        if (body.do === 'more' && lot?.state === 'doing') Object.assign(lot, { done: 1200, state: 'done', did: { trash: 1200, archive: 0, read: 0 } });
        if (body.do === 'undo' && lot) Object.assign(lot, { done: 0, state: 'undone' });
        return route.fulfill({ json: { ok: true } });
      }
      if (!server.actionFails) {
        for (const item of [...server.state.overdue, ...server.state.today]) if (item.id === body.id) item.done = body.action === 'complete';
        if (body.action === 'saveAutomation') Object.assign(server.state.automations[0]!, body.automation);
        if (body.action === 'approval') for (const one of server.state.approvals ?? []) if (one.id === body.id) one.status = body.ok ? 'done' : 'denied';
        if (body.action === 'matter') for (const matter of server.state.inbox!.matters) if (matter.id === body.id) Object.assign(matter, body.do === 'reabrir' ? { outcome: undefined, doneAt: undefined } : { outcome: 'Se queda como está', doneAt: new Date().toISOString() });
        if (body.action === 'mailRule') server.state.inbox!.rules = [{ id: 'r1', ...(body.rule as Omit<MailRule, 'id'>), who: 'Netflix' }];
        if (body.action === 'forgetMailRule') server.state.inbox!.rules = [];
        if (body.action === 'saveMeal') server.state.meals = [...server.state.meals, body.meal as Meal];
        if (body.action === 'team') for (const mate of server.state.team!) if (mate.id === body.id) Object.assign(mate, { off: body.do === 'apagar' || undefined, until: undefined });
        if (body.action === 'deleteMeal') server.state.meals = server.state.meals.filter(({ id }) => id !== body.id);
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

/** What waits in the phone, as it is written there. */
const outbox = (page: Page): Promise<unknown[]> =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => (indexedDB.open('helen').onsuccess = (event) => done((event.target as IDBOpenDBRequest).result)));
    const all = await new Promise<unknown[]>((done) => (db.transaction('outbox').objectStore('outbox').getAll().onsuccess = (event) => done((event.target as IDBRequest<unknown[]>).result)));
    db.close();
    return all;
  });

/** The keys of a manager, and what it would read in what is left for it. */
async function generateKeyPair() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const { n, e } = await crypto.subtle.exportKey('jwk', publicKey);
  const bytes = (text: string) => Uint8Array.from(atob(text), (one) => one.charCodeAt(0));
  return {
    key: { kty: 'RSA', n, e } as VaultKey,
    async open({ key, iv, data }: Record<string, string>): Promise<Record<string, unknown>> {
      const once = bytes(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, bytes(key!))));
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv!) }, await crypto.subtle.importKey('raw', once, 'AES-GCM', false, ['decrypt']), bytes(data!));
      return JSON.parse(new TextDecoder().decode(plain)) as Record<string, unknown>;
    },
  };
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

test('without connection what he says and ticks waits, and it leaves in order when there is one', async ({ page, context }) => {
  const before = await open(page);
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();
  await context.setOffline(true);
  const write = async (text: string) => {
    await page.getByRole('textbox', { name: 'Escribe a Helen' }).fill(text);
    await page.getByRole('button', { name: 'Enviar' }).click();
  };
  await write('mañana dentista');
  await write('esto no');
  await page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first().click();
  const waits = page.getByRole('list', { name: 'Por enviar' });
  await expect(waits).toContainText('mañana dentista');
  await expect(waits).toContainText('Sin enviar y un cambio por guardar. Sale solo en cuanto haya conexión.', { ignoreCase: true });
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeChecked();
  await waits.getByRole('listitem').filter({ hasText: 'esto no' }).getByRole('button', { name: 'Quitar' }).click();
  expect(before.asked).toHaveLength(0);
  await expect.poll(() => outbox(page).then(({ length }) => length)).toBe(2);

  // Closing the app does not lose them.
  await page.close();
  await context.setOffline(false);
  const again = await context.newPage();
  const server = await open(again, { answers: [says('Apuntado para mañana.')] });
  await expect(again.getByText('Apuntado para mañana.')).toBeVisible();
  await expect.poll(() => server.actions.length).toBe(1);
  expect(server.asked.map(({ text }) => text)).toEqual(['mañana dentista']);
  expect(server.asked[0]).toMatchObject({ id: expect.stringMatching(/^[\w-]{36}$/), at: expect.stringMatching(/^20\d\d-/) });
  expect(server.actions[0]).toMatchObject({ action: 'complete', id: 'rent', at: expect.any(String) });
  await expect(again.getByRole('list', { name: 'Por enviar' })).toHaveCount(0);
});

test('an answer that is cut in the middle is asked for again, with the same id', async ({ page }) => {
  const server = await open(page, { answers: [says('Aquí tienes.')] });
  let cut = 0;
  await page.route('**/api/chat', (route) => ((cut += 1) === 1 ? route.abort('connectionreset') : route.fallback()));
  await page.getByRole('textbox', { name: 'Escribe a Helen' }).fill('hola');
  const first = page.waitForRequest('**/api/chat');
  await page.getByRole('button', { name: 'Enviar' }).click();
  const { id } = (await first).postDataJSON() as { id: string };
  await expect(page.getByRole('list', { name: 'Por enviar' })).toContainText('hola');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Aquí tienes.')).toBeVisible();
  expect(server.asked.map((body) => body.id)).toEqual([id]);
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

test('chooses on the card who a message goes to and from which account', async ({ page }) => {
  const card = { id: 'd', via: 'gmail' as const, to: '', toName: 'Nerea', options: PEOPLE.slice(0, 2), from: 'yo@example.com', subject: 'Tutoría', body: 'Mañana no puedo ir.', direct: false, link: '', status: 'draft' as const };
  const server = await open(page, {
    state: { ...base(), mail: [{ email: 'yo@example.com', name: 'personal', main: true }, { email: 'yo@uni.example.com', name: 'universidad', main: false }] },
    answers: [says('Escrito. ¿Para cuál de estas personas es?', [{ type: 'card', card: { kind: 'draft', draft: card } }])],
  });
  await page.getByLabel('Escribe a Helen').fill('correo a nerea');
  await page.getByRole('button', { name: 'Enviar' }).click();
  const letter = page.getByRole('form', { name: 'Correo por enviar' });
  await expect(letter.getByRole('list', { name: 'Personas' }).getByRole('button')).toHaveCount(2);
  await letter.getByLabel('A quién va el correo').fill('jav');
  await expect(letter.getByRole('button', { name: /^Javi/ })).toBeVisible();
  await expect(letter.getByRole('button', { name: /Nerea/ })).toHaveCount(0);
  await letter.getByLabel('A quién va el correo').fill('otra@example.com');
  await expect(letter.getByRole('button', { name: 'otra@example.com Guardarlo como Nerea' })).toBeVisible();
  await letter.getByLabel('A quién va el correo').fill('');
  await letter.getByRole('button', { name: /Lasa/ }).click();
  await expect(letter.getByText('alasa@example.com')).toBeVisible();
  await expect(letter.getByLabel('A quién va el correo')).toBeHidden();
  await letter.getByLabel('Desde').selectOption('yo@uni.example.com');
  await letter.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Enviado a Nerea Lasa.')).toBeVisible();
  expect(server.actions.at(-1)).toMatchObject({ action: 'send', draft: { to: 'alasa@example.com', from: 'yo@uni.example.com', body: 'Mañana no puedo ir.' } });
});

test('a password he writes goes to its card, and leaves the browser locked for his manager', async ({ page, context }) => {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const { n, e } = await crypto.subtle.exportKey('jwk', publicKey);
  const card: Card = { kind: 'secret', id: 'tarjeta', what: 'contraseña', service: 'Netflix' };
  const server = await open(page, { state: { ...base(), vault: { key: { kty: 'RSA', n: n!, e: e! }, since: '2026-12-22T10:00:00.000Z', waiting: 0 } }, answers: [says('Te la he puesto en la tarjeta.', [{ type: 'card', card }])] });
  const left: string[] = [];
  page.on('request', (request) => left.push(`${request.url()} ${request.postData() ?? ''}`));

  // Without connection it waits in the phone, and there it is covered too.
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('textbox', { name: 'Escribe a Helen' }).fill('apunta que la contraseña de Netflix es Perro-123');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByRole('list', { name: 'Por enviar' })).toContainText('••••••••');
  await expect.poll(() => outbox(page).then(({ length }) => length)).toBe(1);
  const kept = JSON.stringify([await outbox(page), await page.evaluate(() => ({ ...localStorage }))]);
  expect(kept).toContain('Netflix');
  expect(kept).not.toContain('Perro-123');
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  const form = page.getByRole('form', { name: 'Contraseña nueva de Netflix' });
  await expect(form.getByLabel('Contraseña', { exact: true })).toHaveValue('Perro-123');
  expect(server.asked[0]!.text).toBe('apunta que la contraseña de Netflix es ••••••••');
  await form.getByRole('button', { name: 'Guardar en mi gestor' }).click();
  await expect(page.getByText('va cifrada camino de tu gestor')).toBeVisible();
  expect(left.join('\n')).not.toContain('Perro-123');

  const sealed = JSON.parse(left.find((line) => line.includes('/api/vault'))!.replace(/^\S+ /, '')) as { key: string; iv: string; data: string; card: string };
  const bytes = (text: string) => Buffer.from(text, 'base64');
  const once = Buffer.from(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, bytes(sealed.key))).toString();
  const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(sealed.iv) }, await crypto.subtle.importKey('raw', bytes(once), 'AES-GCM', false, ['decrypt']), bytes(sealed.data));
  expect(JSON.parse(Buffer.from(opened).toString())).toEqual({ what: 'contraseña', service: 'Netflix', user: '', password: 'Perro-123', note: '' });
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

test('Control says how each thing is before opening it, and going back returns to the list', async ({ page }) => {
  const matters: Matter[] = [{ id: 'a1', account: 'yo@example.com', kind: 'respuesta', who: 'Nerea', address: 'nerea@example.com', what: 'Te pregunta si vienes el jueves', at: day(-1) }];
  await open(page, { state: { ...base(), inbox: { matters, rules: [], at: day(0) }, failures: 2 } }, '/control');
  const list = page.getByRole('navigation', { name: 'Apartados de Control' });
  await expect(list.getByRole('link', { name: 'Correo' })).toContainText('1 por decidir');
  await expect(list.getByRole('link', { name: 'Fallos' })).toContainText('2 abiertos');
  await list.getByRole('link', { name: 'Correo' }).click();
  await expect(page.getByText('Te pregunta si vienes el jueves')).toBeVisible();
  await expect(list).toBeHidden();
  await page.goBack();
  await expect(list).toBeVisible();
  await list.getByRole('link', { name: 'Correo' }).click();
  // Its own place in the bar below also takes him back.
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: /Control/ }).click();
  await expect(list).toBeVisible();
  // On a wide screen both are seen.
  await list.getByRole('link', { name: 'Correo' }).click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(list).toBeVisible();
  await expect(page.getByText('Te pregunta si vienes el jueves')).toBeVisible();
});

test('turns a routine off from Control', async ({ page }) => {
  const server = await open(page, {}, '/control');
  await section(page, 'Rutinas');
  await page.getByRole('switch', { name: /Buenos días/ }).click();
  await expect(page.getByRole('switch', { name: /Buenos días/ })).not.toBeChecked();
  expect(server.actions[0]).toMatchObject({ action: 'saveAutomation', automation: { id: 'am', on: false, at: '08:30' } });
});

test('decides about his mail from Control, and what he marks is done alone from then on', async ({ page }) => {
  const matters: Matter[] = [
    { id: 'a1', account: 'yo@example.com', kind: 'suscripcion', who: 'Netflix', address: 'info@account.netflix.com', what: 'Se renueva tu plan', amount: 1399, due: day(1, 12).slice(0, 10), link: 'https://www.netflix.com/account', at: day(0) },
    { id: 'b2', account: 'yo@example.com', kind: 'respuesta', who: 'Nerea', address: 'nerea@example.com', what: 'Te pregunta si vienes el jueves', at: day(-1) },
  ];
  const server = await open(page, { state: { ...base(), inbox: { matters, rules: [], at: day(0) } }, answers: [says('¿Qué le digo?')] }, '/control#correo');
  await expect(page.getByRole('link', { name: 'Control (1 por atender)' })).toBeVisible();

  const netflix = page.getByRole('region', { name: 'Netflix: Se renueva tu plan' });
  await expect(netflix).toContainText('Mañana');
  await expect(netflix.getByRole('link', { name: 'Gestionarla en netflix.com' })).toHaveAttribute('href', 'https://www.netflix.com/account');
  await netflix.getByRole('button', { name: 'Que siga' }).click();
  await page.getByText('Ya decidido (1)').click();
  await expect(netflix).toContainText('Se queda como está');
  expect(server.actions.at(-1)).toEqual({ action: 'matter', id: 'a1', do: 'archivar' });

  await netflix.getByRole('button', { name: 'Siempre así con Netflix' }).click();
  await expect(page.getByRole('combobox', { name: 'Qué hago con lo de Netflix' })).toHaveValue('archivar');
  expect(server.actions.at(-1)).toEqual({ action: 'mailRule', rule: { from: 'info@account.netflix.com', who: 'Netflix', kind: 'suscripcion', do: 'archivar' } });
  await page.getByRole('button', { name: 'Volver a preguntarme por lo de Netflix' }).click();
  await expect(page.getByText('Nada: te pregunto siempre.')).toBeVisible();

  await netflix.getByRole('button', { name: 'Deshacer' }).click();
  await expect(netflix.getByRole('button', { name: 'Que siga' })).toBeVisible();
  await page.getByRole('region', { name: /^Nerea/ }).getByRole('button', { name: 'Contestar' }).click();
  await expect(page.getByText('¿Qué le digo?')).toBeVisible();
  expect(server.asked[0]!.text).toBe('Contesta al correo de Nerea: Te pregunta si vienes el jueves');
});

test('WhatsApp is Muse\'s: it is told in what comes later, and a draft only opens', async ({ page }) => {
  const draft: Draft = { id: 'd1', via: 'whatsapp', to: '+34600000102', toName: 'Leire', body: 'Perdona, te escucho ahora', link: 'https://wa.me/34600000102?text=Perdona', direct: false, status: 'draft' };
  const server = await open(page, { state: { ...base(), turns: [{ id: 't1', at: day(0), role: 'helen', channel: 'web', text: 'Te lo dejo preparado.', cards: [{ kind: 'draft', draft }] }] } }, '/');
  const card = page.getByRole('form', { name: 'WhatsApp preparado, sin enviar' });
  await expect(card).toContainText('Sin enviar: ábrelo y lo mandas tú.');
  await expect(card.getByRole('link', { name: 'Abrir en WhatsApp' })).toHaveAttribute('href', /wa\.me\/34600000102/);
  await expect(card.getByRole('button', { name: 'Enviar' })).toHaveCount(0);
  expect(server.actions).toEqual([]);

  await page.goto('/control#gestiones');
  await expect(page.getByRole('heading', { name: 'Próximamente' })).toBeVisible();
  await expect(page.getByText('Leer y mandar WhatsApp')).toBeVisible();
  await page.goto('/settings#conexiones');
  await expect(page.getByText(/assistant whatsapp start|vincula.*WhatsApp/i)).toHaveCount(0);
});

test('answers his AIs from the phone: a permission, a question with his words, and puts one away', async ({ page }) => {
  const talk = (id: string, extra: Partial<AgentSession>): AgentSession => ({ id, agent: 'claude', project: 'helen', goal: `Encargo ${id}`, state: 'waiting', last: 'Listo.', updatedAt: day(0), ...extra });
  const sessions = [talk('a', { why: 'done' }), talk('b', { why: 'question', ask: '¿Postgres o SQLite?', options: ['Postgres', 'SQLite'] }), talk('c', { why: 'permission', ask: 'Ejecutar: npm install', permission: 'p' })];
  const device: PcState = { id: 'torre', name: 'Torre', kind: 'sobremesa', at: day(0), online: true, repos: [], tasks: [], sessions, quotas: [], projects: ['helen'], can: [] };
  const server = await open(page, { state: { ...base(), devices: [device] } }, '/control#ia');
  await expect(page.getByRole('link', { name: 'Control (2 por atender)' })).toBeVisible();
  const line = (id: string) => page.getByRole('listitem').filter({ hasText: `Encargo ${id}` });

  await expect(line('c')).toContainText('Claude en helen te pide permiso');
  await expect(line('c')).toContainText('Ejecutar: npm install');
  await line('c').getByRole('button', { name: 'Permitir' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'session', id: 'c', do: 'permitir', turn: 'p' });

  await line('b').getByRole('button', { name: 'Contestar' }).click();
  await line('b').getByRole('textbox', { name: 'Qué le digo a Claude' }).fill('Postgres, pero en otra rama');
  await line('b').getByRole('button', { name: 'Enviar' }).click();
  expect(server.actions.at(-1)).toMatchObject({ action: 'session', id: 'b', do: 'contestar', text: 'Postgres, pero en otra rama' });

  await page.getByRole('button', { name: 'Cerrar: Encargo a' }).click();
  await expect.poll(() => server.actions.at(-1)).toMatchObject({ action: 'session', id: 'a', do: 'cerrar' });
});

test('adds and changes by hand, takes back what was done, and gives a code to a computer', async ({ page }) => {
  const history = [
    { id: 'h2', at: day(0, 9), by: 'boton' as const, what: 'Borrado: Llamar a Ane.', can: true as const },
    { id: 'h1', at: day(-1, 20), by: 'voz' as const, what: 'Apuntado: leche.', said: 'apunta leche', undone: true as const },
  ];
  const server = await open(page, { state: { ...base(), contacts: [{ id: 'c1', name: 'Javi', role: 'peluquero', phone: '+34600112233', birthday: '1999-03-14' }], history } }, '/control#gestiones');
  await page.getByRole('button', { name: /^Javi/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Javi' });
  await expect(sheet.getByLabel('Cumpleaños')).toHaveValue('14/3/1999');
  await sheet.getByLabel('Cumpleaños').fill('mañana');
  await sheet.getByRole('button', { name: 'Guardar' }).click();
  await expect(sheet.getByRole('alert')).toContainText('14/3');
  await sheet.getByLabel('Cumpleaños').fill('2/11');
  await sheet.getByRole('button', { name: 'Guardar' }).click();
  await expect(sheet).toBeHidden();
  expect(server.actions.at(-1)).toMatchObject({ action: 'saveContact', contact: { id: 'c1', name: 'Javi', birthday: '11-02', whatsapp: false } });

  await section(page, 'Rutinas');
  await page.getByRole('region').or(page.locator('section')).filter({ hasText: 'Cuando pase algo' }).getByRole('button', { name: 'Añadir' }).click();
  const when = page.getByRole('dialog', { name: 'Cuando pase algo' });
  await when.getByLabel('Dónde, de qué o quién').fill('casa');
  await when.getByLabel('Qué te digo').fill('Sacar la basura');
  await when.getByLabel('No solo la próxima vez').check();
  await when.getByRole('button', { name: 'Guardar' }).click();
  await expect(when).toBeHidden();
  expect(server.actions.at(-1)).toEqual({ action: 'saveWhen', when: { on: 'sitio', about: 'casa', what: 'Sacar la basura', always: true } });

  await section(page, 'Historial');
  await expect(page.getByRole('heading', { name: 'Ayer' })).toBeVisible();
  await expect(page.getByText('«apunta leche»')).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer: Borrado: Llamar a Ane.' }).click();
  await expect.poll(() => server.actions.at(-1)).toEqual({ action: 'undo', id: 'h2' });

  await section(page, 'Ordenadores');
  await page.getByRole('button', { name: 'Añadir un ordenador' }).click();
  await expect(page.getByText(/^helen conectar http\S+ --codigo ABCD-2345$/)).toBeVisible();
});

test('sees who works for her, tries again the one that rests and turns another off', async ({ page }) => {
  const until = new Date(Date.now() + 30 * 60_000).toISOString();
  const server = await open(
    page,
    {
      state: {
        ...base(),
        team: [
          { id: 'correo', name: 'Correo', does: 'Tu correo y tu Drive', until, fail: { at: new Date().toISOString(), why: 'no he podido hablar con Google' } },
          { id: 'dinero', name: 'Dinero', does: 'Tus cuentas' },
        ],
        history: [
          { id: 'h2', at: new Date().toISOString(), by: 'voz', what: 'Apuntado: pan, 5 €.', who: ['dinero'] },
          { id: 'h1', at: day(-1, 20), by: 'voz', what: 'Apuntado: leche.' },
        ],
      },
    },
    '/control#equipo',
  );
  const mate = (name: string) => page.getByRole('list', { name: 'Quién trabaja para Helen' }).locator('> li').filter({ has: page.getByRole('switch', { name: new RegExp(`^${name}`) }) });
  await expect(page.getByRole('heading', { name: 'Helen' })).toBeVisible();
  await expect(mate('Correo')).toContainText(/Apartado hasta las \d\d:\d\d: no he podido hablar con Google/);
  await expect(mate('Dinero')).toContainText('Apuntado: pan, 5 €.');
  await expect(page.getByText('Apuntado: leche.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Probar ya a Correo' }).click();
  await expect(mate('Correo')).toContainText('Bien');
  expect(server.actions.at(-1)).toEqual({ action: 'team', id: 'correo', do: 'probar' });
  await page.getByRole('switch', { name: /^Dinero/ }).click();
  await expect(mate('Dinero')).toContainText('Apagado');
  expect(server.actions.at(-1)).toEqual({ action: 'team', id: 'dinero', do: 'apagar' });
});

test('sees how she has learnt to understand him, and has one forgotten', async ({ page }) => {
  const server = await open(page, { lessons: [{ id: 'l1', text: 'Cuando dices que has quedado con alguien, es una cita', from: 'he quedado con jon el viernes', at: day(-1) }] }, '/settings#memoria');
  const learnt = page.getByRole('list', { name: 'Cómo te entiendo' });
  await expect(learnt.getByText('por «he quedado con jon el viernes»')).toBeVisible();
  await learnt.getByRole('button', { name: /^Olvidar: Cuando dices/ }).click();
  await expect(learnt.getByRole('listitem')).toHaveCount(0);
  expect(server.actions.filter(({ action }) => action === 'forgetLesson')).toEqual([{ action: 'forgetLesson', id: 'l1' }]);
});

test('changes to a new version by itself, once, and never while he is writing', async ({ page }) => {
  const server = await open(page);
  const field = page.getByRole('textbox', { name: 'Escribe a Helen' });
  await field.fill('Una cosa a medias');
  let loads = 0;
  page.on('load', () => (loads += 1));
  const back = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
  server.version = 'nueva';
  await back();
  await page.waitForTimeout(1200);
  expect(loads).toBe(0);
  await expect(field).toHaveValue('Una cosa a medias');

  await field.fill('');
  await field.blur();
  await back();
  await expect.poll(() => loads).toBe(1);
  // The server still says the same: going round and round would be worse than an old page.
  await expect(field).toBeVisible();
  await back();
  await page.waitForTimeout(1200);
  expect(loads).toBe(1);
});

const line = (id: string, kind: Movement['kind'], total: number, extra: Partial<Movement> = {}): Movement => ({ id, at: day(-3, 12), kind, total, ...extra });

test('sells a card in a few taps, and nothing is saved without knowing who owes it', async ({ page }) => {
  const server = await open(page, {}, '/finanzas');
  await page.getByRole('button', { name: '20 €', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Apuntar' });
  await form.getByRole('button', { name: 'Añadir una de 20 €' }).click();
  await expect(form.getByLabel('En total')).toHaveValue('40');
  await form.getByText('Una parte').click();
  await form.getByLabel('Cuánto se ha pagado ya').fill('30');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeVisible();
  expect(server.actions).toHaveLength(0);
  await form.getByLabel('A quién').fill('Javi');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
  expect(server.actions[0]).toMatchObject({ action: 'saveMovements', movements: [{ kind: 'venta', who: 'Javi', total: 4000, paid: 3000, cards: [{ value: 2000, count: 2 }], account: 'Efectivo' }] });
});

test('says that a debt is paid with one tap, and takes it back', async ({ page }) => {
  const state = base();
  state.money.movements = [line('a', 'venta', 2500, { who: 'Ane', paid: 0, cards: [{ value: 2500, count: 1 }] }), line('b', 'debo', 4000, { who: 'Proveedor' })];
  const server = await open(page, { state }, '/finanzas');
  await expect(page.getByText('Te deben 25 € y debes 40 €.')).toBeVisible();
  await page.locator('summary', { hasText: 'Ane' }).click();
  await page.getByRole('button', { name: 'Me lo ha pagado' }).click();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect.poll(() => server.actions.length).toBe(2);
  expect(server.actions[0]).toMatchObject({ action: 'saveMovements', movements: [{ kind: 'cobro', who: 'Ane', total: 2500 }] });
  const { id } = (server.actions[0] as { movements: Movement[] }).movements[0]!;
  expect(server.actions[1]).toEqual({ action: 'deleteMovements', ids: [id] });
});

test('finds something in the history, corrects it, and is told when it cannot be saved', async ({ page }) => {
  const state = base();
  state.money.movements = [line('a', 'gasto', 1250, { what: 'Menú del día', category: 'comida', account: 'Efectivo' }), line('b', 'gasto', 900, { what: 'Autobús', category: 'transporte', account: 'Banco' })];
  const server = await open(page, { state }, '/finanzas');
  await page.getByRole('tab', { name: 'Historial' }).click();
  await page.getByRole('searchbox').fill('autobus');
  await expect(page.getByText('Menú del día')).toHaveCount(0);
  await page.getByRole('button', { name: /Autobús/ }).click();
  const form = page.getByRole('dialog', { name: 'Cambiar' });
  await form.getByLabel('Cuánto').fill('9,5o');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form.getByRole('alert')).toContainText('12,50');
  await form.getByLabel('Cuánto').fill('9,50');
  server.actionFails = true;
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form.getByRole('alert')).toContainText('Recordatorios no contesta.');
  server.actionFails = false;
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
  expect(server.actions.at(-1)).toMatchObject({ action: 'saveMovements', movements: [{ id: 'b', at: day(-3, 12), total: 950, category: 'transporte', account: 'Banco', what: 'Autobús' }] });
});

test('brings his accounts from a file after showing what it has understood', async ({ page }) => {
  const server = await open(page, {}, '/finanzas');
  await page.getByRole('tab', { name: 'Ajustes' }).click();
  const csv = 'Fecha;Tipo Operación;Persona Asociada;Cuenta/Caja;Importe (€);Impacto Caja;Concepto\n04/11/2026;Venta;Javi;Caja;20,00;0,00;Tarjeta\n05/11/2026;Deuda;Ane;Caja;15,00;0,00;Cena\n';
  await page.getByLabel('Elegir archivo').setInputFiles({ name: 'cuentas.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const seen = page.getByRole('group', { name: 'Lo que he entendido' });
  await expect(seen).toContainText('Con ellos te deben 20 €');
  await seen.getByLabel(/¿Qué es «Deuda»\?/).selectOption('Me deben ese dinero');
  await expect(seen).toContainText('Con ellos te deben 35 €');
  expect(server.actions).toHaveLength(0);
  await seen.getByRole('button', { name: 'Traerlos' }).click();
  await expect(page.getByText('Traídos 2 movimientos')).toBeVisible();
  expect(server.actions[0]).toMatchObject({ action: 'saveMovements', movements: [{ kind: 'venta', who: 'Javi', total: 2000, paid: 0 }, { kind: 'me_deben', who: 'Ane', total: 1500 }] });
});

/** A diet with a lunch and two dinners to choose from, every day. */
const onDiet = (meals: Meal[] = []): HelenState => {
  const dish = (id: string, moment: Moment, text: string, kcal: number) => ({ id, days: [], moment, text, kcal, protein: 30 });
  return { ...base(), meals, diets: [{ id: 'd', name: 'Definición', from: '2020-01-01', meals: [dish('a', 'comida', 'Lentejas', 700), dish('b', 'cena', 'Tortilla', 500), dish('c', 'cena', 'Pavo', 700)] }] };
};

test('ticks what his diet had and the day adds up; the tick takes it back', async ({ page }) => {
  const server = await open(page, { state: onDiet() }, '/recipes');
  await expect(page.getByText('Hoy tocan 1.300 kcal')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Me lo he comido: Lentejas' }).click();
  await expect(page.getByText('Llevas 700 de 1.300 kcal')).toBeVisible();
  expect(server.actions[0]).toMatchObject({ action: 'saveMeal', meal: { moment: 'comida', text: 'Lentejas', kcal: 700, about: true, planned: 'a' } });
  await page.getByRole('checkbox', { name: 'Me lo he comido: Pavo' }).click();
  await expect(page.getByText('Llevas 1.400 de 1.400 kcal')).toBeVisible();
  await expect(page.getByText('Tortilla')).toBeHidden();
  await page.getByRole('checkbox', { name: 'Comido: Pavo' }).click();
  await expect(page.getByRole('checkbox', { name: 'Me lo he comido: Tortilla' })).toBeVisible();
  await expect(page.getByText('Llevas 700 de 1.300 kcal')).toBeVisible();
});

test('the photo of his diet goes to her with its words', async ({ page }) => {
  const server = await open(page, { answers: [says('Guardada tu dieta, desde hoy.')] }, '/recipes');
  await page.getByRole('tab', { name: 'Mi dieta' }).click();
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await page.getByLabel('Mandar una foto o un PDF').setInputFiles({ name: 'dieta.png', mimeType: 'image/png', buffer: Buffer.from(pixel, 'base64') });
  await expect(page.getByText('Guardada tu dieta, desde hoy.')).toBeVisible();
  expect(server.asked[0]).toMatchObject({ text: 'Esta es mi dieta nueva, guárdala', files: [{ name: 'dieta.png', mime: 'image/jpeg' }] });
});

test('another dish for one day only: the other days keep theirs', async ({ page }) => {
  const server = await open(page, { state: onDiet() }, '/recipes');
  await page.getByRole('tab', { name: 'Mi dieta' }).click();
  await page.getByRole('button', { name: 'Cambiar Lentejas' }).click();
  const form = page.getByRole('dialog', { name: 'Cambiar' });
  await form.getByLabel('Qué se come').fill('Paella');
  for (const name of ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']) await form.getByRole('button', { name }).click();
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
  const [{ diet }] = server.actions as [{ diet: { meals: Array<{ id: string; text: string; days: number[] }> } }];
  expect(diet.meals.slice(0, 2).map(({ text, days }) => [text, days])).toEqual([['Lentejas', [1, 2, 3, 4, 5, 6]], ['Paella', [7]]]);
  expect(diet.meals[1]!.id).not.toBe('a');
});

test('how the week goes: the figures of each bar, and the day behind it', async ({ page }) => {
  const at = new Date().toISOString();
  const state = onDiet([{ id: 'x', at, moment: 'comida', text: 'Lentejas', kcal: 700, planned: 'a' }, { id: 'y', at, moment: 'cena', text: 'Pizza', kcal: 1100 }]);
  await open(page, { state }, '/recipes');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('tab', { name: 'Cómo voy' }).click();
  const chart = page.getByRole('slider', { name: 'Día' });
  await expect(chart).toHaveAttribute('aria-valuetext', /: 1\.800 kcal, 500 más de lo previsto$/);
  await expect(page.getByText('+500 kcal')).toBeVisible();
  await chart.press('Enter');
  await expect(page.getByRole('dialog').getByRole('checkbox', { name: 'Comido: Pizza' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  for (const tab of ['Hoy', 'Cómo voy', 'Mi dieta']) {
    await page.getByRole('tab', { name: tab }).click();
    expect(await page.evaluate(() => document.querySelector('.view')!.scrollWidth <= document.querySelector('.view')!.clientWidth), tab).toBe(true);
  }
});

const notebook: LogBook = {
  id: 'estudio',
  name: 'Estudio',
  fields: [{ key: 'asignatura', name: 'Asignatura', type: 'texto' }, { key: 'tiempo', name: 'Tiempo', type: 'minutos' }],
  entries: [{ id: 'a', at: day(-1, 12), values: { asignatura: 'Redes', tiempo: 90 } }, { id: 'b', at: day(0, 0), values: { asignatura: 'TFG', tiempo: 60 } }],
};

test('a card takes him to its notebook, and going back closes it', async ({ page }) => {
  const { entries, ...book } = notebook;
  const card = { kind: 'log' as const, title: 'Apuntado en Estudio', book, entries: entries.slice(0, 1) };
  await open(page, { state: { ...base(), logs: [notebook] }, answers: [says('Apuntado en Estudio.', [{ type: 'card', card }])] });
  await page.getByLabel('Escribe a Helen').fill('he estudiado hora y media de redes');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await page.getByRole('link', { name: 'Ver el cuaderno' }).click();
  await expect(page.getByRole('heading', { name: 'Estudio' })).toBeVisible();
  await page.getByRole('button', { name: 'Cuadernos' }).click();
  await page.getByRole('button', { name: /Estudio/ }).click();
  await expect(page.getByRole('heading', { name: 'Estudio' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('list', { name: 'Tus cuadernos' })).toBeVisible();
});

test('corrects what is in a notebook, and what does not fit is not saved', async ({ page }) => {
  const server = await open(page, { state: { ...base(), logs: [notebook] } }, '/control');
  await section(page, 'Cuadernos');
  await page.getByRole('button', { name: /Estudio/ }).click();
  await expect(page.getByRole('button', { name: /: .*h.* en / }).last()).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^Redes/ }).click();
  const form = page.getByRole('dialog', { name: 'Cambiar' });
  await form.getByLabel('Tiempo').fill('mucho');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form.getByRole('alert')).toContainText('No entiendo «mucho» en Tiempo');
  expect(server.actions).toHaveLength(0);
  await form.getByLabel('Tiempo').fill('2 h 15');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
  expect(server.actions.at(-1)).toMatchObject({ action: 'saveEntry', book: 'estudio', entry: { id: 'a', at: day(-1, 12), values: { asignatura: 'Redes', tiempo: 135 } } });
  await page.getByRole('button', { name: /^TFG/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  expect(server.actions.slice(-2)).toMatchObject([{ action: 'deleteEntry', id: 'b' }, { action: 'saveEntry', entry: { id: 'b' } }]);
});

test('a goal of hours is kept in minutes, and tearing up a notebook asks first', async ({ page }) => {
  const server = await open(page, { state: { ...base(), logs: [notebook] } }, '/control#cuaderno=estudio');
  await page.getByRole('button', { name: 'Cambiar' }).click();
  const form = page.getByRole('dialog', { name: 'Estudio' });
  await form.getByLabel('Qué clase de meta').selectOption('Al menos');
  await form.getByLabel('De qué').selectOption('horas (tiempo)');
  await form.getByLabel('Cuántas horas').fill('10');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
  expect(server.actions.at(-1)).toMatchObject({ action: 'saveLogBook', book: { id: 'estudio', goal: { field: 'tiempo', amount: 600, per: 'week', way: 'al_menos' } } });
  await page.getByRole('button', { name: 'Cambiar' }).click();
  await form.getByRole('button', { name: 'Borrar el cuaderno' }).click();
  await expect(form.getByRole('alert')).toContainText('con sus 2 apuntes');
  expect(server.actions).toHaveLength(1);
  await form.getByRole('button', { name: 'Sí, bórralo' }).click();
  await expect(page.getByRole('list', { name: 'Tus cuadernos' })).toBeVisible();
  expect(server.actions.at(-1)).toEqual({ action: 'deleteLogBook', id: 'estudio' });
});

for (const path of ['/', '/finanzas', '/recipes', '/control', '/settings'])
  test(`nothing sticks out sideways on a small phone: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, {}, path);
    await expect(page.getByRole('navigation', { name: 'Secciones' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && document.body.scrollWidth <= document.body.clientWidth)).toBe(true);
  });

test('his Recordatorios opens over her, and closing it brings what has changed in there', async ({ page }) => {
  const server = await open(page, {}, '/control');
  const asked: unknown[] = [];
  const APP = 'https://recordatorios-delta.vercel.app/';
  await page.route('**/api/recordatorios', (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: { url: `${APP}?en=helen#pase=x&ir=hoy`, inside: true } });
  });
  await page.route(`${APP}**`, (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Sus listas</h1>' }));
  await page.getByRole('button', { name: 'Recordatorios' }).click();
  const app = page.getByRole('dialog', { name: 'Recordatorios' });
  await expect(app.frameLocator('iframe').getByText('Sus listas')).toBeVisible();
  await expect(app.getByRole('link', { name: 'Abrir fuera' })).toHaveAttribute('href', APP.slice(0, -1));
  expect(asked).toEqual([{ ir: 'hoy' }]);

  server.state.today = [task('there', 'Apuntada allí', day(0, 23))];
  await app.getByRole('button', { name: 'Cerrar' }).click();
  await expect(app).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Recordatorios' })).toBeFocused();
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Helen' }).click();
  await expect(page.getByRole('checkbox', { name: 'Apuntada allí' }).first()).toBeVisible();
});

test('when it cannot open inside it goes in a tab, and in the demo it is not offered', async ({ page }) => {
  await open(page);
  await page.context().route('https://recordatorios-delta.vercel.app/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Sus listas</h1>' }));
  await page.route('**/api/recordatorios', (route) => route.fulfill({ json: { url: 'https://recordatorios-delta.vercel.app', inside: false } }));
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('button', { name: 'Verlo en Recordatorios' }).first().click()]);
  await expect(tab.getByText('Sus listas')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.route('**/api/session', (route) => route.fulfill({ json: { signedIn: false, demo: true, name: 'Eneko', features: { google: 'off' } } }));
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tienes una cosa para hoy');
  await expect(page.getByRole('button', { name: 'Verlo en Recordatorios' })).toHaveCount(0);
});

test('his year, one thing per page: she says it is there until he looks at it', async ({ page }) => {
  await open(page, { state: { ...base(), recap: { id: '2026', title: 'Tu 2026' } } });
  await page.getByRole('link', { name: 'Tu 2026 ya está listo' }).click();
  const story = page.getByRole('dialog', { name: 'Tu 2026' });
  await expect(story.getByRole('heading', { name: 'Tu 2026' })).toBeInViewport();
  await page.keyboard.press('ArrowRight');
  await expect(story.getByRole('heading', { name: '146 cosas hechas' })).toBeInViewport({ ratio: 0.9 });
  // A tap on the right side turns the page, and on the left it goes back.
  const { width, height } = page.viewportSize()!;
  await page.waitForTimeout(400);
  await page.mouse.click(width * 0.8, height * 0.85);
  await expect(story.getByRole('heading', { name: '84 € ganados vendiendo' })).toBeInViewport({ ratio: 0.9 });
  await page.waitForTimeout(400);
  await page.mouse.click(width * 0.1, height * 0.85);
  await expect(story.getByRole('heading', { name: '146 cosas hechas' })).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press('Escape');
  await expect(story).toBeHidden();
  await expect(page.getByRole('link', { name: 'Tu 2026 ya está listo' })).toBeHidden();
});

test('with his face put, she closes and nothing of his is left until he shows it', async ({ page }) => {
  const chip = await page.context().newCDPSession(page);
  await chip.send('WebAuthn.enable');
  await chip.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const server = await open(page, {}, '/settings#seguridad');
  await page.getByText('Abrirla con tu cara').click();
  await page.getByRole('button', { name: 'Poner mi cara o mi huella' }).click();
  await expect(page.getByText('Se cierra a los 5 min')).toBeVisible();
  expect(server.accessed.map((asked) => asked.do)).toEqual(['reto', 'poner']);

  await page.goto('/');
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('helen:state'))).toBeNull();

  // He does not touch her for five minutes. What there was on screen goes, and the phone recognises him by itself.
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();
  server.locked = 'cara';
  await page.route('**/api/access', (route) => (route.request().postDataJSON()?.do === 'reto' ? new Promise(() => undefined) : route.fallback()));
  await page.clock.fastForward(5.5 * 60_000);
  await expect(page.getByRole('heading', { name: 'Está cerrada' })).toBeVisible();
  await expect(page.getByText('Pagar el alquiler')).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.unroute('**/api/access');
  await page.clock.resume();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();
  expect(server.accessed.at(-1)).toMatchObject({ do: 'abrir', id: server.access.faces[0]!.id, signature: expect.stringMatching(/^[\w-]{60,}$/) });
});

test('details: one is turned off and what he lent can be seen and removed', async ({ page }) => {
  const details = { off: [], trashAt: '21:00', sleepHours: 8, holidays: [], house: [{ id: 'h1', text: 'Prestado a Jon: el taladro, desde el 10/12/2026' }] };
  const server = await open(page, { state: { ...base(), details } }, '/settings#detalles');
  await page.getByRole('switch', { name: 'Qué basura toca' }).click();
  await expect(page.getByRole('switch', { name: 'Qué basura toca' })).not.toBeChecked();
  await expect(page.getByText('Prestado a Jon: el taladro')).toBeVisible();
  await page.getByRole('button', { name: /Borrar Prestado a Jon/ }).click();
  await expect.poll(() => server.actions).toEqual([{ action: 'setDetails', toggle: { id: 'trash', on: false } }, { action: 'forgetDetail', id: 'h1' }]);
});

test('his data are locked with a code he sees once, and everything closes with two taps', async ({ page }) => {
  const server = await open(page, {}, '/settings#seguridad');
  await page.getByText('Datos cifrados').click();
  await page.getByRole('button', { name: 'Cifrar mis datos' }).click();
  await expect(page.getByText('ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2')).toBeVisible();
  await page.getByRole('button', { name: 'Ya lo tengo' }).click();
  await expect(page.getByText('ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dejar de cifrar' })).toBeVisible();

  await page.getByRole('button', { name: 'Cerrarlo todo' }).click();
  expect(server.accessed.map((asked) => asked.do)).toEqual(['cifrar']);
  await page.getByRole('button', { name: 'Sí, ciérralo todo ya' }).click();
  await expect(page.getByRole('heading', { name: 'Despierta a Helen' })).toBeVisible();
});

test('after closing everything he comes in and opens it, and what he had just said is not lost', async ({ page }) => {
  const server = await open(page, { answers: [says('Apuntado.')] });
  await page.getByLabel('Escribe a Helen').fill('compra pan');
  await page.route('**/api/chat', (route) => ((server.locked = 'todo'), route.fallback()), { times: 1 });
  await page.getByRole('button', { name: 'Enviar' }).click();
  await page.getByRole('button', { name: 'Volver a abrirla' }).click();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Apuntado.')).toBeVisible();
  expect(server.asked.map(({ text }) => text)).toEqual(['compra pan']);
});

test('sees on the screen what he needs in the final, and puts his grade', async ({ page }) => {
  const parts = [{ name: 'Parcial', weight: 40, score: 6.5 }, { name: 'Prácticas', weight: 20, score: 7 }, { name: 'Final', weight: 40, min: 4 }];
  const uni = { max: 10, pass: 5, subjects: [{ id: 'r', name: 'Redes', parts }], exams: [], domains: [], classAsk: true };
  const server = await open(page, { state: { ...base(), uni } }, '/control#universidad');
  await expect(page.getByText('En Redes necesitas un 4 en Final para aprobar; para el 7, un 7,5')).toBeVisible();
  await page.locator('summary', { hasText: 'Redes' }).click();
  await page.getByRole('group', { name: 'Final' }).getByLabel('Nota').fill('6');
  await page.getByRole('button', { name: 'Guardar' }).first().click();
  await expect.poll(() => server.actions.at(-1)).toMatchObject({ action: 'saveSubject', subject: { id: 'r', parts: [{}, {}, { name: 'Final', score: 6, min: 4 }] } });
});

test('sees what he can spend a day, and what he promised on the contact', async ({ page }) => {
  const state = base();
  state.money = { ...state.money, movements: [{ id: 'paga', at: new Date().toISOString(), kind: 'ingreso', total: 30000, account: 'Banco' }], fixed: [], goals: [] };
  state.contacts = [{ id: 'c', name: 'Mikel' }];
  state.lives = [{ id: 'p', who: 'Mikel', kind: 'promesa', text: 'pasarle los apuntes', at: new Date().toISOString() }];
  const server = await open(page, { state }, '/finanzas');
  await expect(page.getByText(/Puedes gastar unos .* al día/)).toBeVisible();
  await page.goto('/control#gestiones');
  await page.getByRole('button', { name: 'Mikel', exact: false }).first().click();
  await expect(page.getByRole('dialog').getByText('pasarle los apuntes')).toBeVisible();
  await page.getByRole('button', { name: 'Hecho: pasarle los apuntes' }).click();
  await expect.poll(() => server.actions.at(-1)).toEqual({ action: 'life', id: 'p', do: 'hecho' });
});

test('«he dejado el coche aquí»: the card asks the phone where it is and keeps it', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 40.5, longitude: -3.5, accuracy: 10 });
  const card: Card = { kind: 'here', as: 'coche', at: new Date().toISOString(), name: 'planta 2' };
  const server = await open(page, { answers: [says('Apuntado el coche.', [{ type: 'card', card }])] });
  await page.getByRole('textbox', { name: 'Escribe a Helen' }).fill('he dejado el coche aquí, planta 2');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Guardado dónde está el coche.')).toBeVisible();
  expect(server.actions).toContainEqual({ action: 'here', as: 'coche', lat: 40.5, lon: -3.5, accuracy: 10, name: 'planta 2' });
});

test('says that an answer was wrong, finds it in Control and copies the report', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const state = { ...base(), turns: [{ id: 'u', at: new Date().toISOString(), channel: 'web' as const, role: 'user' as const, text: 'apunta leche' }, { id: 'h', at: new Date().toISOString(), channel: 'web' as const, role: 'helen' as const, text: 'Apuntado.' }] };
  // No button in every message: he says it, and she writes her own failure down.
  await open(page, { state, answers: [says('Apuntado como F-1: lo he hecho mal.')] });
  await expect(page.getByRole('button', { name: 'Ha fallado' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Escribe a Helen' }).fill('apúntalo, que no lo has hecho bien: era en la compra');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Apuntado como F-1: lo he hecho mal.')).toBeVisible();

  await page.goto('/control#fallos');
  await page.getByText(MISTAKE.what, { exact: true }).click();
  await page.getByRole('button', { name: 'Copiar informe' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('## F-1 ·');
});

test('puts his mail up to date: takes a sender out, deletes the pile, sees it go and takes it back', async ({ page }) => {
  const cleanup: NonNullable<HelenState['cleanup']> = {
    accounts: [{ email: 'yo@example.com', name: 'personal', tidies: true }],
    at: day(0),
    unread: 11214,
    recent: 34,
    piles: [
      {
        id: 'yo@example.com|promos',
        account: 'yo@example.com',
        key: 'promos',
        title: 'Promociones de hace más de un mes',
        count: 1200,
        do: 'trash',
        examples: [{ from: 'Tienda Norte', subject: 'Solo hoy: 40 % en todo, también en lo que ya estaba rebajado la semana pasada' }],
        senders: [{ address: 'ofertas@tienda.example', name: 'Tienda Norte', count: 60 }, { address: 'hola@libreria.example', name: 'Librería', count: 12 }],
      },
    ],
    lots: [],
    rules: [],
  };
  const server = await open(page, { state: { ...base(), cleanup } }, '/control#correo');
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(page.getByRole('region', { name: 'Poner el correo al día' })).toContainText('11.214 sin leer');
  const pile = page.getByRole('listitem', { name: 'Promociones de hace más de un mes' });
  await pile.getByRole('button', { name: 'Otras opciones' }).click();
  await pile.getByRole('button', { name: 'Librería' }).click();
  await expect(pile).toContainText('Se quedan los de hola@libreria.example');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await pile.getByRole('button', { name: 'Borrar' }).click();
  expect(server.actions).toContainEqual({ action: 'cleanup', do: 'pile', id: 'yo@example.com|promos', how: 'trash', without: ['hola@libreria.example'] });
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '500');
  const lot = page.getByRole('listitem', { name: 'Lote: Promociones de hace más de un mes' });
  await expect(lot).toContainText('Hecho: 1.200 a la papelera');
  await lot.getByRole('button', { name: 'Deshacer' }).click();
  await expect(lot).toContainText('Deshecho');
});

test('a new account seen in his mail opens its card already filled in', async ({ page }) => {
  const signups: NonNullable<HelenState['signups']> = { items: [{ key: 'figma', site: 'Figma', user: 'ane@example.com', kind: 'new' }] };
  await page.setViewportSize({ width: 320, height: 700 });
  const server = await open(page, { state: { ...base(), signups } }, '/?cuenta=figma');
  const card = page.getByRole('form', { name: 'Contraseña nueva de Figma' });
  await expect(card.getByLabel('De qué es')).toHaveValue('Figma');
  await expect(card.getByLabel('Usuario o correo')).toHaveValue('ane@example.com');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'No me hace falta' }).click();
  expect(server.actions).toContainEqual({ action: 'signup', do: 'ignore', keys: ['figma'] });
});

test('an account that Muse has tried waits for its password, and takes its address and its date to his manager', async ({ page }) => {
  const keys = await generateKeyPair();
  const verifiedAt = day(-1);
  const signups: NonNullable<HelenState['signups']> = { items: [{ key: 'verificada-netflix-0123456789', site: 'Netflix', user: 'ane@example.com', kind: 'verified', url: 'https://www.netflix.com/login', verifiedAt }] };
  const left: Array<Record<string, string>> = [];
  await open(page, { state: { ...base(), signups, vault: { key: keys.key, since: day(-3), waiting: 0 } } }, '/control#correo');
  await page.route('**/api/vault', (route) => {
    left.push(route.request().postDataJSON() as Record<string, string>);
    return route.fulfill({ json: { ok: true } });
  });
  const line = page.getByRole('listitem', { name: 'Netflix' });
  await expect(line).toContainText('Probada en su web, falta su contraseña, ane@example.com');
  await expect(page.getByRole('button', { name: 'Repasar mi correo' })).toHaveCount(0);
  await line.getByRole('button', { name: 'Guardar', exact: true }).click();
  const word = line.getByLabel('Contraseña', { exact: true });
  await word.fill('la suya ');
  await expect(line.getByText('Empieza o acaba con un espacio.')).toBeVisible();
  await line.getByRole('button', { name: 'Quitarlo' }).click();
  await expect(word).toHaveValue('la suya');
  await line.getByRole('button', { name: 'Guardar en mi gestor' }).click();
  await expect(page.getByText('va cifrada camino de tu gestor')).toBeVisible();
  expect(left[0]!.card).toBe('verificada-netflix-0123456789');
  expect(await keys.open(left[0]!)).toMatchObject({ service: 'Netflix', password: 'la suya', url: 'https://www.netflix.com/login', verifiedAt });

  // A new one has not been tried anywhere: it goes without that date.
  await page.reload();
  await line.getByRole('button', { name: 'Guardar', exact: true }).click();
  await line.getByRole('button', { name: 'Generar una' }).click();
  await line.getByRole('button', { name: 'Guardar en mi gestor' }).click();
  await expect.poll(() => left.length).toBe(2);
  const made = await keys.open(left[1]!);
  expect([made.url, made.verifiedAt]).toEqual(['https://www.netflix.com/login', undefined]);
});

test('what looks done waits under its task and among the loose ends', async ({ page }) => {
  const threads: NonNullable<HelenState['threads']> = { done: [{ id: 'c1', task: 'late', title: 'Llamar a la aseguradora', said: 'Parece hecho: llamada recibida de Seguros del Norte' }], asks: [], decide: [], others: ['Que conteste Ane, desde hoy'], late: [], loans: [], rules: [] };
  await page.setViewportSize({ width: 320, height: 700 });
  const server = await open(page, { state: { ...base(), threads } });
  await expect(page.getByText('Parece hecho: llamada recibida de Seguros del Norte').first()).toBeVisible();
  await page.getByRole('button', { name: 'Tacharla' }).first().click();
  expect(server.actions).toContainEqual({ action: 'thread', id: 'c1', do: 'tachar' });
  await page.goto('/control#gestiones');
  const loose = page.getByRole('region', { name: 'Cabos sueltos' });
  await expect(loose).toContainText('Que conteste Ane');
  await loose.getByRole('button', { name: 'No tiene que ver' }).click();
  expect(server.actions).toContainEqual({ action: 'thread', id: 'c1', do: 'no' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('in the app of the phone, a switch makes its key, looks out for his places and says what permission is missing', async ({ page }) => {
  await page.addInitScript(() => {
    const status: HelenAppStatus = { key: '', waiting: 2, places: { on: false, allowed: 'ask' }, steps: { on: false, allowed: 'ask' } };
    const calls: unknown[] = [];
    const app: Partial<HelenApp> = {
      phone: 'ios',
      status: async () => structuredClone(status),
      turn: async (what, on) => {
        calls.push([what, on]);
        Object.assign(status[what]!, { on, allowed: what === 'places' ? 'part' : 'yes' });
        return structuredClone(status);
      },
      setKey: async (key) => {
        calls.push(['key', key]);
        status.key = 'abcdefghijkl';
      },
      watch: async (places) => void calls.push(['watch', places.map(({ name }) => name)]),
      ring: async () => undefined,
      bars: async () => undefined,
      openSettings: async () => void calls.push(['settings']),
    };
    Object.assign(window, { calls, HelenApp: app });
  });
  const spot = { type: 'estudio' as const, radius: 150 };
  await open(page, { state: { ...base(), places: { spots: [{ ...spot, id: 'b', name: 'la biblioteca', lat: 43.3, lon: -2 }, { ...spot, id: 'c', name: 'la academia' }] } } }, '/settings#app');
  await page.route('**/api/devices', (route) => route.fulfill({ json: { token: 'hln_abcdefghijkl-firma', devices: [] } }));
  const section = page.locator('#app');
  await expect(section.getByText('Hay 2 cosas por contarle')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Abrir los ajustes del móvil' })).toHaveCount(0);
  await section.getByRole('switch', { name: 'Mis pasos' }).check();
  await section.getByRole('switch', { name: 'Mis sitios' }).check();
  await expect(section.getByText('Permiso a medias')).toBeVisible();
  await section.getByRole('button', { name: 'Abrir los ajustes del móvil' }).click();
  expect(await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls)).toEqual([['watch', ['la biblioteca']], ['key', 'hln_abcdefghijkl-firma'], ['steps', true], ['places', true], ['settings']]);
  await expect(page.getByRole('link', { name: 'Conectar Google' })).toHaveCount(0);
});

const approval = (id: string, extra: Partial<Approval> = {}): Approval => ({ id, at: day(0), by: 'Muse', question: '¿Enciendo la estufa?', detail: 'Se apaga a los 45 minutos.', confirm: 'Sí', cancel: 'No', status: 'pending', until: new Date(Date.now() + 3_600_000).toISOString(), ...extra });

test('what Muse asks for waits for his tap: in the conversation, and behind her face with everything else', async ({ page }) => {
  const server = await open(page, { state: { ...base(), approvals: [approval('a'), approval('b', { question: '¿Le contesto esto a Claude?', detail: '«Postgres»', confirm: 'Díselo' }), approval('c', { question: '¿Borro la tarea?', status: 'done', result: 'Borrada.' }), approval('d', { question: 'Demasiado tarde', until: day(-1) })] } });
  await expect(page.getByRole('status').filter({ hasText: '2 cosas esperan tu sí' })).toBeVisible();
  const card = page.getByRole('region', { name: '¿Enciendo la estufa?' });
  await expect(card).toContainText('Se apaga a los 45 minutos.');
  await card.getByRole('button', { name: 'Sí' }).click();
  await expect(card).toHaveCount(0);
  expect(server.actions.at(-1)).toEqual({ action: 'approval', id: 'a', ok: true });

  await page.getByRole('button', { name: /^Helen\. / }).click();
  const behind = page.getByRole('dialog', { name: 'Helen' });
  await expect(behind.getByRole('tab', { name: /Por decidir/ })).toHaveAttribute('aria-selected', 'true');
  await expect(behind.getByText('Borrada.')).toBeVisible();
  await expect(behind.getByRole('button', { name: 'Demasiado tarde' })).toHaveCount(0);
  await behind.getByRole('region', { name: '¿Le contesto esto a Claude?' }).getByRole('button', { name: 'No' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'approval', id: 'b', ok: false });
  await behind.getByRole('tab', { name: /Por decidir/ }).press('ArrowRight');
  await expect(behind.getByRole('tab', { name: 'Tus IA' })).toBeFocused();
  await behind.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(behind).toBeHidden();
});

test('how everything Muse has asked for is, and how far she has got with what was left for her', async ({ page }) => {
  const order = (id: string, extra: Partial<Order> = {}): Order => ({ id, by: 'Muse', at: day(0), changedAt: new Date(Date.now() - 5 * 60_000).toISOString(), what: `Cosa ${id}`, status: 'done', says: 'Hecho.', ...extra });
  const orders = [order('1', { what: 'Encender Lámpara', status: 'running', says: 'Se está haciendo.' }), order('2', { what: '¿Borro la tarea?', status: 'needs_approval', says: 'No está hecho: espera el sí de Eneko en Helen.' }), order('3', { what: 'Apuntar. Regar', result: 'Apuntado: Regar.' }), order('4'), order('5'), order('6', { what: 'La que no cabe' })];
  const errand = { what: 'Reservar mesa', at: day(-1), permissions: {}, status: 'pendiente' } as HelenQueueItem;
  const helenQueue = [{ ...errand, id: 'a' }, { ...errand, id: 'b', what: 'Buscar vuelos', seenAt: day(0), takenAt: new Date(Date.now() - 60_000).toISOString() }, { ...errand, id: 'c', what: 'Escribir al banco', status: 'pregunta' as const, question: '¿Desde qué cuenta?' }];
  const iniciativa = { activity: [], watches: [], neverAsk: [], proposals: [], recurring: [], runs: [], helenQueue, calls: [], callReady: { ready: false } } as IniciativaView;
  await open(page, { state: { ...base(), orders, iniciativa, muse: { on: true, seen: new Date(Date.now() - 3 * 60_000).toISOString() } } });
  await page.getByRole('button', { name: /^Helen/ }).first().click();
  const behind = page.getByRole('dialog', { name: 'Helen' });
  await behind.getByRole('tab', { name: 'Tus IA' }).click();
  const line = (what: string) => behind.getByRole('listitem').filter({ hasText: what });
  await expect(line('Encender Lámpara')).toContainText('Muse, hace 5 minutos. Se está haciendo.');
  await expect(line('¿Borro la tarea?')).toContainText('espera el sí');
  await expect(line('Apuntar. Regar')).toContainText('Apuntado: Regar.');
  await expect(line('La que no cabe')).toHaveCount(0);
  await behind.getByRole('button', { name: 'Ver 1 más' }).click();
  await expect(line('La que no cabe')).toBeVisible();
  await expect(behind.getByText('Vino por última vez hace 3 minutos.')).toBeVisible();
  await expect(line('Reservar mesa')).toContainText('Todavía no lo ha visto');
  await expect(line('Buscar vuelos')).toContainText('Se puso con ello hace 1 minuto');
  await expect(line('Escribir al banco')).toContainText('¿Desde qué cuenta?');
});

test('his day is one tap away from the conversation, with its ticks', async ({ page }) => {
  const server = await open(page);
  await page.getByRole('button', { name: 'Tu día: 2 por hacer' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tu día' });
  await sheet.getByRole('checkbox', { name: 'Pagar el alquiler' }).click();
  await expect.poll(() => server.actions.at(-1)).toMatchObject({ action: 'complete', id: 'rent' });
});

test('a conversation without quota goes on with another of his AIs, and what cannot be looked into says why', async ({ page }) => {
  const stuck: AgentSession = { id: 's', agent: 'claude', project: 'helen', goal: 'Documentar la API', state: 'stopped', why: 'quota', last: 'Llevo la mitad.', updatedAt: day(0) };
  const pc = (id: string, name: string, sessions: AgentSession[], extra: Partial<PcState> = {}): PcState => ({ id, name, kind: 'sobremesa', at: day(0), online: true, repos: [], tasks: [], sessions, quotas: [], projects: ['helen'], can: ['power'], ...extra });
  const server = await open(
    page,
    {
      state: {
        ...base(),
        devices: [pc('torre', 'Torre', [stuck, { ...stuck, id: 'w', goal: 'Pasar las pruebas', state: 'working', why: undefined, doing: 'Ejecutar: npm test' }], { asks: false }), pc('portatil', 'Portátil', [], { projects: ['Helen'], can: [] })],
        blind: [{ id: 'movil', name: 'Tu móvil', why: 'En el móvil no se puede mirar dentro de otras aplicaciones.' }],
        bunker: { at: day(0), sessions: 2, brief: 'Así estaban' },
        interventions: [{ id: 'i', at: day(0), by: 'Muse', device: 'Torre', agent: 'claude', project: 'helen', do: 'contestar', text: 'Contesto: sí' }],
        perf: { manual: 'auto', mode: 'equilibrado', why: 'estás en casa' },
      },
    },
    '/control#ia',
  );
  await expect(page.getByText('En el móvil no se puede mirar')).toBeVisible();
  await expect(page.getByText('Ejecutar: npm test')).toBeVisible();
  await expect(page.getByText('Si es que pide permiso, solo se ve en el ordenador')).toBeVisible();
  const line = page.getByRole('listitem').filter({ hasText: 'Documentar la API' });
  await line.getByRole('button', { name: 'Seguir en otro sitio' }).click();
  await expect(line.getByLabel('Dónde sigue').locator('option')).toHaveText(['Codex en Torre', 'Claude en Portátil', 'Codex en Portátil']);
  await line.getByLabel('Dónde sigue').selectOption('Claude en Portátil');
  await line.getByLabel('Qué le digo al que sigue').fill('Empieza por el README');
  await line.getByRole('button', { name: 'Pasarlo' }).click();
  expect(server.actions.at(-1)).toMatchObject({ action: 'session', id: 's', do: 'mover', text: 'Empieza por el README', to: { device: 'portatil', agent: 'claude' } });
  await page.getByText('Lo que se les ha dicho desde fuera').click();
  await expect(page.getByText('Idea de Muse, con tu sí')).toBeVisible();

  await section(page, 'Ordenadores');
  await expect(page.getByText('Portátil todavía no me deja cambiarlo')).toBeVisible();
  await page.getByRole('radio', { name: 'Silencioso' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'perf', mode: 'silencioso' });
  await expect(page.getByRole('radio', { name: 'Silencioso' })).toHaveAttribute('aria-checked', 'true');
});

test('the washing machine, who gives each notice, and what Muse has changed', async ({ page }) => {
  const reglas: ReglasView = {
    him: { where: 'casa', since: day(0) },
    face: { who: 'pulpo' },
    still: 42,
    laundry: { id: 'l', state: 'por_tender', endsAt: new Date(Date.now() - 40 * 60_000).toISOString() },
    rules: RULES.map((rule) => ({ ...rule, on: true, by: 'helen' as const })),
    hours: [{ id: 'g', name: 'Polideportivo', week: Array(7).fill(['06:30-22:00']), special: [], sources: ['https://pueblo.example'], problem: 'Su web no contesta. Es lo último que vi.' }],
    changes: [{ id: 'c', at: day(0), from: 'muse', what: 'Lavadora: insiste cada 20 min.', status: 'pendiente' }],
  };
  const server = await open(page, { state: { ...base(), reglas } }, '/control#lugar');
  await expect(page.getByText('Llevas 42 min sin moverte.')).toBeVisible();
  await expect(page.getByText(/^Acabó hace (39|40|41) min y está sin tender\.$/)).toBeVisible();
  await expect(page.getByText('Su web no contesta')).toBeVisible();
  await page.getByRole('button', { name: 'Ya está tendida' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'laundry', do: 'tendida' });
  await page.getByRole('switch', { name: /^Levantarte/ }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'rule', id: 'quieto', on: false });
  await page.getByText('La da Helen. Cambiar').first().click();
  await page.getByLabel('Quién avisa').first().selectOption('Muse');
  expect(server.actions.at(-1)).toEqual({ action: 'rule', id: 'lavadora', by: 'muse' });
  await page.getByRole('button', { name: 'Helen ya lo hace así' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'ruleChange', id: 'c', status: 'aplicado' });
});

/** A server with what is needed to connect Google and nothing else: no account for the channels. */
const bare = { model: 'gemini', recordatorios: true, channels: false, telegram: false, alexa: false, google: 'ready', calls: false, live: false };
const account = (page: Page, features: object) => page.route('**/api/session', (route) => route.fulfill({ json: { signedIn: true, name: 'Eneko', email: 'eneko@example.com', demo: false, features } }));

test('connects Muse without a key, or with one if she asks for it, and it never goes in the words for the chat', async ({ page }) => {
  await open(page, {}, '/settings#muse');
  await account(page, bare);
  const asked: Array<Record<string, any>> = [];
  await page.route('**/api/devices', (route) => {
    if (route.request().method() === 'POST') asked.push(route.request().postDataJSON());
    return route.fulfill({ json: route.request().method() === 'POST' ? { token: 'hln_secreta' } : { devices: [{ id: 'k', name: 'Muse', kind: 'agent', createdAt: day(-3), lastUsedAt: day(-1), scopes: ['local:read', 'tools:write'], expiresAt: day(80) }] } });
  });
  await page.reload();
  const muse = page.locator('#muse');
  await expect(muse.getByText('Mira tus cosas, apuntar y cambiar')).toBeVisible();
  await muse.getByText('Ver lo que se copia').click();
  await expect(muse.getByText('No hay ninguna clave')).toContainText('/api/mcp');
  await expect(muse.getByRole('button', { name: 'Copiar el mensaje para Muse' })).toBeVisible();
  expect(asked).toEqual([]);

  await muse.getByText('Me pide una clave').click();
  await muse.getByRole('switch', { name: 'Usar tus ordenadores' }).click();
  await muse.getByRole('button', { name: 'Crear la clave' }).click();
  await expect(muse.getByText('Bearer hln_secreta')).toBeVisible();
  const { name, agent } = asked[0]!;
  expect(agent.scopes).toEqual(expect.arrayContaining(['sessions:respond', 'keys:renew', 'tools:write']));
  for (const off of ['devices:control', 'home:control']) expect(agent.scopes).not.toContain(off);
  expect(name).toBe('Muse');
  await expect(muse.getByText('Añádela como conector MCP personalizado')).not.toContainText('hln_');
});

test('she leaves a card to connect Google in the conversation, and once it is made the same card says so', async ({ page }) => {
  const turns = [
    { id: 'u', at: day(0), channel: 'web', role: 'user', text: 'Conecta Google' },
    { id: 'h', at: day(0), channel: 'web', role: 'helen', text: 'Aquí lo tienes, se hace con un toque.', cards: [{ kind: 'connect', what: 'google' }] },
  ] as HelenState['turns'];
  await open(page, { state: { ...base(), turns } });
  await account(page, bare);
  await page.reload();
  const card = page.getByRole('region', { name: 'Conexión: Google' });
  await expect(card.getByText('Sin conectar')).toBeVisible();
  await expect(card.getByRole('link', { name: 'Conectar Google' })).toHaveAttribute('href', '/api/google/connect?vuelta=%2F');
  await expect(card.getByLabel('Secreto del cliente')).toHaveCount(0);
  await account(page, { ...bare, google: 'connected' });
  await page.reload();
  await expect(card.getByText('Conectado')).toBeVisible();
  await expect(card.getByRole('link', { name: 'Conectar Google' })).toHaveCount(0);

  // Nothing to understand for somebody who only uses her, and the steps for whoever set her up.
  await account(page, { ...bare, google: 'off' });
  await page.reload();
  await expect(card.getByText('falta prepararlo una vez en el servidor')).toBeVisible();
  await expect(card.getByLabel('Secreto del cliente')).toBeHidden();
  await card.getByText('Soy quien monta Helen').click();
  await expect(card.getByLabel('Secreto del cliente')).toBeVisible();
});

test('another assistant asks to be let in: he sees who it is, chooses, and only his tap lets it in', async ({ page }) => {
  await open(page);
  const answers: Array<Record<string, any>> = [];
  await page.route('**/api/oauth/authorize*', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { name: 'Muse', host: 'muse.example', here: false } });
    answers.push(route.request().postDataJSON());
    return route.fulfill({ json: { to: '/privacidad?hecho=1' } });
  });
  await page.goto('/permiso?client_id=c&state=s');
  await expect(page.getByRole('heading', { name: 'Muse quiere usar a Helen' })).toBeVisible();
  await expect(page.getByText('muse.example')).toBeVisible();
  await page.getByRole('switch', { name: 'Usar tus ordenadores' }).click();
  await page.getByRole('button', { name: 'Permitir' }).click();
  await page.waitForURL('**/privacidad?hecho=1');
  expect(answers).toEqual([{ ask: { client_id: 'c', state: 's' }, may: ['hacer', 'ia'] }]);

  await page.goto('/permiso?client_id=c&state=s');
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await page.waitForURL('**/privacidad?hecho=1');
  expect(answers[1]).toEqual({ ask: { client_id: 'c', state: 's' } });
  await page.route('**/api/oauth/authorize*', (route) => route.fulfill({ status: 400, json: { message: 'No reconozco a quien pide entrar.' } }));
  await page.goto('/permiso');
  await expect(page.getByText('No reconozco a quien pide entrar.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Permitir' })).toHaveCount(0);
});

test('the good morning can wait for him to wake up, or go at an hour', async ({ page }) => {
  const server = await open(page, {}, '/control#auto');
  await page.locator('.auto .fold summary').first().click();
  await page.getByRole('switch', { name: /Cuando me despierte/ }).click();
  await expect(page.getByLabel('Hora')).toHaveCount(0);
  await page.getByRole('button', { name: 'Guardar' }).first().click();
  expect(server.actions[0]).toMatchObject({ action: 'saveAutomation', automation: { id: 'am', wake: true, at: '08:30' } });
  await expect(page.getByText('Cuando te despiertas').first()).toBeVisible();
});

test('the tablet says aloud what is for its room, and what sounds in another one does not sound here', async ({ page }) => {
  await page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    window.speechSynthesis.speak = (utterance) => void said.push(utterance.text);
  });
  const at = day(0);
  const to = (toDeviceId: string, toRoom: string, text: string) => ({ id: text, from: 'Eneko', toDeviceId, toRoom, kind: 'texto' as const, text, at });
  const altavoz = {
    playback: { id: 'p', kind: 'radio', title: 'Radio Ejemplo', source: 'pc', room: 'Salón', state: 'sonando', positionSec: 0, url: 'https://radio.example/vivo', updatedAt: at },
    stations: [],
    alarms: [],
    devices: [{ id: 'c', name: 'Tablet cocina', room: 'cocina', kind: 'tablet' }],
    inbox: [to('c', 'cocina', 'Ven a comer'), to('s', 'salón', 'Baja la música')],
    sleepSounds: [],
    books: [],
    rainWatch: false,
    limits: [],
  };
  const server = await open(page, { state: { ...base(), altavoz: altavoz as never } }, '/tablet');
  await page.getByRole('button', { name: 'Cocina' }).click();
  await expect(page.getByText('Ven a comer')).toBeVisible();
  await expect(page.getByText('Baja la música')).toHaveCount(0);
  await expect(page.getByText('Radio Ejemplo suena en Salón.')).toBeVisible();
  await expect(page.locator('audio')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['Mensaje de Eneko: Ven a comer']);
  await page.getByRole('button', { name: 'Oído' }).click();
  await expect.poll(() => server.actions.at(-1)).toEqual({ action: 'intercomHeard', deviceId: 'c' });
  await page.reload();
  await expect(page.getByText('Está en cocina.')).toBeVisible();
});

test('she has the face he chooses, and the specialist who answers signs with its own', async ({ page }) => {
  const now = new Date().toISOString();
  const state: HelenState = {
    ...base(),
    turns: [{ id: 'u', at: now, channel: 'web', role: 'user', text: '¿Cuánto me deben?' }, { id: 'h', at: now, channel: 'web', role: 'helen', text: 'Te deben 30 €.', who: 'dinero' }],
    equipo: { personas: [{ id: 'dinero', name: 'Gerente', role: 'gerente', area: 'dinero', personality: 'Preciso.', voice: { description: '', rate: 1, pitch: 1 } }], own: [], goals: [], quarter: '2026-T4', mode: null, debates: [], proposals: [] },
  };
  const server = await open(page, { state });
  await expect(page.locator('.turn__who')).toHaveText('Gerente');
  await expect(page.locator('.face .stage__animal')).toBeVisible();
  await page.goto('/settings#cara');
  await page.getByText('Búho', { exact: true }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'setLook', look: { who: 'buho', faces: 'normal', off: [] } });
  await page.getByText('La que toque').click();
  await page.getByRole('switch', { name: /^En la calle/ }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'setLook', look: { who: 'momento', faces: 'normal', off: ['calle'] } });
  await page.getByRole('button', { name: 'Pocas' }).click();
  expect(server.actions.at(-1)).toMatchObject({ look: { faces: 'pocas' } });
});

test('a place he goes to again and again gets a name with one tap', async ({ page }) => {
  const server = await open(page, { state: { ...base(), balance: { things: [], steps: 8000, hours: 6 }, places: { spots: [], often: [{ id: '43.1000,-2.1000', lat: 43.1, lon: -2.1, days: 4, minutes: 75, last: new Date().toISOString(), type: 'otro' }] } } }, '/settings#sitios');
  await expect(page.getByText('4 días, 1 h cada vez. Verlo en el mapa')).toBeVisible();
  await page.getByRole('button', { name: 'Guardarlo' }).click();
  const form = page.getByRole('dialog', { name: 'Nuevo sitio' });
  await form.getByLabel('Cómo lo llamas').fill('gimnasio');
  await form.getByLabel('Qué es').selectOption('Deporte');
  await form.getByRole('button', { name: 'Guardar' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'saveSpot', spot: { name: 'gimnasio', type: 'deporte', radius: 150, lat: 43.1, lon: -2.1 } });
  await page.getByRole('button', { name: 'No me preguntes por este sitio' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'often', id: '43.1000,-2.1000' });
});

test('what waits for him can wait until the morning, and what would be lost by then cannot', async ({ page }) => {
  const at = new Date().toISOString();
  const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
  const wants = (id: string, question: string, until: string) => ({ id, by: 'Muse', question, confirm: 'Sí', cancel: 'No', at, until, status: 'pending' as const });
  const server = await open(page, { state: { ...base(), approvals: [wants('a', '¿Enciendo la estufa?', hours(1)), wants('b', '¿Borro la lista vieja?', hours(48))] } }, '/control#aprobar');
  const [soon, calm] = [page.locator('.wait').filter({ hasText: 'estufa' }), page.locator('.wait').filter({ hasText: 'lista vieja' })];
  await expect(calm.getByRole('button', { name: 'Luego' })).toBeVisible();
  await expect(soon.getByRole('button', { name: 'Luego' })).toHaveCount(0);
  await calm.getByRole('button', { name: 'Luego' }).click();
  expect(server.actions.at(-1)).toMatchObject({ action: 'later', id: 'b' });
  expect(new Date((server.actions.at(-1) as { until: string }).until).getHours()).toBe(8);
});

test('a habit he is leaving counts the days by itself, and a relapse asks only what set it off', async ({ page }) => {
  const plan = { id: 'h1', habit: 'mirar el móvil en la cama', triggerTimes: ['22:30'], triggerContexts: ['En la cama'], ifThen: 'Si pica, entonces lo dejo fuera.', leadMinutes: 15, startedDay: day(-9).slice(0, 10), days: {}, status: 'activo' as const, at: day(-9) };
  const habits = [{ plan, strength: 0, strengthWord: 'por empezar', clean: 9, best: 11, next: 14, resistedDays: 0, relapseDays: 0, text: '' }];
  const ideasB = { comparisons: [], itineraries: [], modeNote: '', savings: [], internet: { ranked: [] }, car: { ranked: [] }, habits, missing: [] };
  const today = day(0).slice(0, 10);
  const ideas = {
    subscriptions: [], subscriptionsYearCents: 0, comparisons: [], garments: [], outfits: [], priceWatches: [], drops: [], imports: [], missing: [],
    triage: { important: [], waitingCount: 0 }, plan: { day: today, blocks: [], text: '' }, style: { colors: [], styles: [], brands: [], avoid: [], at: '' },
    panel: { day: today, refreshedAt: day(0), lines: [], waitingTotal: 0, text: '' }, newspaper: { day: today, title: 'Hoy', sections: [], text: '', missing: [] },
  };
  const server = await open(page, { state: { ...base(), ideas, ideasB } }, '/control#ideas');
  await page.getByText('Dejar un hábito').click();
  await expect(page.getByRole('meter', { name: 'Hasta la siguiente marca' })).toHaveAttribute('aria-valuetext', '9 de 14 días');
  await page.getByRole('button', { name: 'Hoy he recaído' }).click();
  expect(server.actions).toHaveLength(0);
  await page.getByRole('group', { name: '¿Qué lo provocó?' }).getByRole('button', { name: 'Estrés' }).click();
  await expect(page.getByRole('group', { name: '¿Qué lo provocó?' })).toBeHidden();
  expect(server.actions.at(-1)).toEqual({ action: 'ideasBHabitDo', habit: 'h1', do: 'recaida', context: 'Estrés' });
});

test('without a diet she offers where to start, and a recipe of his can be taken out', async ({ page }) => {
  const lentils = { id: 'r1', name: 'Lentejas de casa', category: 'Almuerzo', kcal: 0, protein: 0, carbs: 0, fats: 0, ingredients: [{ name: 'Lentejas', amount: 80, unit: 'g' }, { name: 'Sal', amount: 0, unit: '' }], instructions: 'Cocer.\nServir.', tags: [] };
  const cuerpo = { allergens: [], proposals: [], recipes: [lentils], photos: [], usual: [], water: [], health: [], prefs: {} };
  const server = await open(page, { state: { ...base(), cuerpo }, answers: [says('¿Cuánto mides?')] }, '/recipes#recetas');
  await page.getByText('Lentejas de casa').click();
  await expect(page.locator('.recipe[open] .recipe__steps li')).toHaveText(['Cocer.', 'Servir.']);
  await page.getByRole('button', { name: 'Quitar' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'deleteRecipe', id: 'r1' });
  await page.getByRole('tab', { name: 'Mi dieta' }).click();
  await page.getByRole('button', { name: 'Calcular por dónde empezar' }).click();
  await expect(page.getByText('¿Cuánto mides?')).toBeVisible();
  expect(server.asked.at(-1)!.text).toContain('cuántas kcal');
});

const HOUSE: House = {
  devices: [
    { adapter: 'meross', entityId: 'meross:e:0', name: 'Estufa del salón', kind: 'heater', state: 'on', can: ['turn_on', 'turn_off'], watts: 1480, offAt: day(0, 22) },
    { adapter: 'meross', entityId: 'meross:b:0', name: 'Bombilla del pasillo', kind: 'light', state: 'on', can: ['turn_on', 'turn_off', 'set_level', 'set_color'], level: 40 },
    { adapter: 'meross', entityId: 'meross:g:0', name: 'Garaje', kind: 'door', state: 'closed', can: ['open', 'close'] },
    { adapter: 'home_assistant', entityId: 'cover.cuarto', name: 'Persiana del cuarto de invitados', kind: 'cover', state: 'open', can: ['open', 'close', 'stop', 'set_level'], level: 60 },
    { adapter: 'home_assistant', entityId: 'climate.piso', name: 'Termostato', kind: 'climate', state: 'heat', can: ['turn_on', 'turn_off', 'set_temperature'], temperature: 19.5, target: 21 },
    { adapter: 'home_assistant', entityId: 'scene.cine', name: 'Cine', kind: 'scene', state: 'unknown', can: ['turn_on'] },
    { adapter: 'home_assistant', entityId: 'sensor.bano', name: 'Baño', kind: 'sensor', state: '21.4', can: [], temperature: 21.4, humidity: 62 },
    { adapter: 'meross', entityId: 'meross:t:0', name: 'Enchufe del trastero', kind: 'switch', state: 'unavailable', can: ['turn_on', 'turn_off'] },
  ],
  failures: ['Tu Home Assistant tarda en contestar.'],
};
const HOGAR = { documents: [], news: { profile: [], queue: [], script: [] }, pantry: [], alerts: [], products: [], prices: [], likes: [], routes: [], guests: [], savings: [] };

test('sees how his house is and moves it, and what opens it is asked twice', async ({ page }) => {
  const orders: Array<Record<string, unknown>> = [];
  const house = structuredClone(HOUSE);
  await open(page, { state: { ...base(), hogar: HOGAR }, features: { meross: true, homeAssistant: true } }, '/control');
  await page.route('**/api/casa', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: house });
    const order = route.request().postDataJSON() as Record<string, unknown>;
    orders.push(order);
    const device = house.devices.find(({ entityId }) => entityId === order.entityId)!;
    if (order.action === 'set_color') return route.fulfill({ status: 502, json: { message: 'Bombilla del pasillo no contesta: parece desenchufado o sin wifi. No le he podido decir nada.' } });
    Object.assign(device, { state: { turn_on: 'on', turn_off: 'off', open: 'opening' }[order.action as string] ?? device.state, level: order.level ?? device.level, target: order.temperature ?? device.target });
    if (order.action === 'turn_off') delete device.offAt;
    return route.fulfill({ json: { device, said: `${device.name}: hecho.` } });
  });
  await section(page, 'Casa');
  await page.getByText('Luces y aparatos').click();
  const things = page.getByRole('list', { name: 'Tus aparatos' });
  const one = (name: string) => things.getByRole('listitem').filter({ hasText: name });
  await expect(one('Estufa del salón')).toContainText('encendida, gasta 1480 W, se apaga sola a las 22:00');
  await expect(one('Baño')).toContainText('21,4 °C, 62 % de humedad');
  await expect(page.getByRole('alert').filter({ hasText: 'tarda en contestar' })).toBeVisible();
  await expect(one('Enchufe del trastero').getByRole('switch')).toBeDisabled();
  await expect(one('Enchufe del trastero')).toContainText('sin conexión');

  await one('Estufa del salón').getByRole('switch').click();
  await expect(one('Estufa del salón')).toContainText('apagada');
  await expect(one('Estufa del salón').getByRole('switch')).not.toBeChecked();
  expect(orders).toEqual([{ adapter: 'meross', entityId: 'meross:e:0', action: 'turn_off' }]);

  await one('Garaje').getByRole('button', { name: 'Abrir' }).click();
  await expect(one('Garaje').getByRole('button', { name: 'Abrir ahora' })).toBeVisible();
  expect(orders).toHaveLength(1);
  await one('Garaje').getByRole('button', { name: 'Abrir ahora' }).click();
  await expect(one('Garaje')).toContainText('abriéndose');

  await one('Bombilla del pasillo').getByText('Ajustar').click();
  await one('Bombilla del pasillo').getByLabel('Brillo').focus();
  await page.keyboard.press('ArrowRight');
  await expect(one('Bombilla del pasillo')).toContainText('encendida al 45 %');
  await one('Bombilla del pasillo').getByLabel('Color').selectOption('azul');
  await expect(page.getByText('parece desenchufado o sin wifi')).toBeVisible();
  await one('Termostato').getByText('Ajustar').click();
  await one('Termostato').getByLabel('Temperatura').selectOption('22');
  await expect(one('Termostato')).toContainText('puesto a 22 °C');
  expect(orders.slice(1).map(({ action, level, color, temperature }) => [action, level ?? color ?? temperature])).toEqual([['open', undefined], ['set_level', 45], ['set_color', 'azul'], ['set_temperature', 22]]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('the terminal of his computer: he writes a command, reads what it says and stops the one that does not end', async ({ page }) => {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const pc = (id: string, name: string, extra: Partial<PcState> = {}): PcState => ({ id, name, kind: 'sobremesa', at: day(0), online: true, repos: [], tasks: [], sessions: [], quotas: [], projects: [], can: ['terminal'], ...extra });
  const build: TerminalRun = { id: 'r1', at: ago(3), by: 'Muse', where: 'Torre', command: 'npm run build', status: 'running' };
  const status: TerminalRun = { id: 'r0', at: ago(50), by: 'Tú', where: 'Torre', command: 'git status', status: 'done', output: `En la rama main\n${'una-ruta-muy-larga/'.repeat(12)}`, endedAt: ago(49) };
  const server = await open(
    page,
    {
      state: { ...base(), devices: [pc('torre', 'Torre'), pc('portatil', 'Portátil', { online: false }), pc('viejo', 'El viejo', { can: [] })], terminal: [build, status] },
      answers: [says('Esto dice.', [{ type: 'card', card: { kind: 'terminal', run: status } }])],
    },
    '/control#terminal',
  );
  await expect(page.getByLabel('En qué ordenador').locator('option')).toHaveText(['Torre', 'Portátil, apagado']);
  const command = page.getByLabel('Comando para Torre');
  await command.fill('git pull');
  await command.press('Enter');
  await expect(command).toHaveValue('');
  expect(server.actions.at(-1)).toEqual({ action: 'terminal', id: 'torre', command: 'git pull' });
  // One that cannot be sent stays written.
  server.actionFails = true;
  await command.fill('npm test');
  await page.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(page.getByText('Recordatorios no contesta.')).toBeVisible();
  await expect(command).toHaveValue('npm test');
  server.actionFails = false;

  const going = page.getByRole('listitem').filter({ hasText: 'npm run build' });
  await expect(going).toContainText(/En marcha, hace [23] min, Torre\. Lo pidió Muse, con tu sí/);
  await going.getByRole('button', { name: 'Parar: npm run build' }).click();
  expect(server.actions.at(-1)).toEqual({ action: 'stopRun', id: 'r1' });
  // He does not have to touch anything to see how it ends.
  server.state.terminal = [{ ...build, status: 'failed', output: 'Compilando\nParado, como has pedido.', endedAt: ago(0) }, status];
  await expect(going.getByLabel('Lo que ha contestado', { exact: true })).toHaveText('Compilando\nParado, como has pedido.', { timeout: 15_000 });
  await expect(going.getByRole('button', { name: /^Parar/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.goto('/');
  await page.getByLabel('Escribe a Helen').fill('qué ha dicho git');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('En la rama main')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('connects his house by himself: with the code of the second step, and with what is wrong said', async ({ page }) => {
  const sent: Array<Record<string, unknown>> = [];
  const server = await open(page, {}, '/settings#meross');
  let meross: object = { connected: false, devices: [], fromServer: false };
  await page.route('**/api/meross', async (route) => {
    const body = route.request().method() === 'POST' ? (route.request().postDataJSON() as Record<string, unknown>) : undefined;
    if (!body) return route.fulfill({ json: meross });
    sent.push(body);
    if (!body.code) return route.fulfill({ json: { needsCode: true } });
    meross = { connected: true, email: body.email, devices: ['Estufa del salón', 'Garaje'], fromServer: false };
    server.features = { meross: true };
    return route.fulfill({ json: { email: body.email, devices: ['Estufa del salón', 'Garaje'] } });
  });
  await page.route('**/api/home-assistant', async (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { connected: false, fromServer: false } })
      : route.fulfill({ status: 409, json: { message: 'Home Assistant rechaza el token: crea uno nuevo de larga duración en tu perfil.' } }),
  );
  await page.getByLabel('Correo de Meross').fill('yo@example.com');
  await page.getByLabel('Contraseña de Meross').fill('una-clave');
  await page.getByRole('button', { name: 'Conectar Meross' }).click();
  await page.getByLabel('Código de dos pasos').fill('123456');
  await page.getByRole('button', { name: 'Conectar Meross' }).click();
  await expect(page.getByText('Conectado como yo@example.com. Tus aparatos: Estufa del salón, Garaje.')).toBeVisible();
  expect(sent).toEqual([{ email: 'yo@example.com', password: 'una-clave' }, { email: 'yo@example.com', password: 'una-clave', code: '123456' }]);

  await page.goto('/settings#home_assistant');
  await page.getByLabel('Dirección de Home Assistant').fill('casa.ejemplo.ui.nabu.casa');
  await page.getByLabel('Token de larga duración').fill('un-token-que-no-es');
  await page.getByRole('button', { name: 'Conectar Home Assistant' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'rechaza el token' })).toBeVisible();
});
