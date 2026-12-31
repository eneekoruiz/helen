import { expect, type Page } from '@playwright/test';

import { RULES, type ReglasView } from '../../src/lib/reglas';
import type { Failure } from '../../src/lib/failures';
import type { AccessInfo, Card, ChatEvent, Draft, Found, HelenState, Lesson, LockedWhy, MailRule, Matter, Meal, Recap, SessionInfo, TaskItem } from '../../src/lib/contract';

/** The whole server, faked in the browser: these tests are about what Eneko sees and touches. */

export const day = (days: number, hours = 0) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hours).toISOString();
};
export const task = (id: string, title: string, due: string | null): TaskItem => ({ id, title, list: 'Personal', listId: 'p', due, done: false, priority: 'normal' });

export const base = (): HelenState => ({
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

export interface Server {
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
  /** Session features that differ from the usual ones. */
  features?: Partial<SessionInfo['features']>;
  /** Recordatorios down and her own door not seeded yet: signing in answers 503, saying so. */
  signInDown?: boolean;
  ownPassword: { seeded: boolean; fromServer: boolean };
  ownSaved: string[];
  philips: { connected: boolean; email?: string; devices: string[]; otpFails: number; connectFails: number; calls: Array<Record<string, unknown>> };
  meross: { connected: boolean; email?: string; devices: string[]; fromServer: boolean; connectFails: number; calls: Array<Record<string, unknown>> };
  /** While it is pending, /api/chat does not answer: what he sees of work in progress. */
  holdChat?: Promise<void>;
}

export const PEOPLE: Found[] = [
  { name: 'Nerea Etxebarria', to: 'nerea.e@example.com', note: 'universidad' },
  { name: 'Nerea Lasa', to: 'alasa@example.com' },
  { name: 'Javi', to: 'javi@example.com', note: 'peluquero' },
];

export const RECAP: Recap = {
  id: '2026',
  title: 'Tu 2026',
  when: 'De enero a diciembre',
  pages: [{ big: '146', is: 'cosas hechas', bars: [{ name: 'E', value: 2, says: 'enero, 2 cosas' }, { name: 'F', value: 0, says: 'febrero, 0 cosas' }] }, { big: '84 €', is: 'ganados vendiendo', items: ['Una', 'Otra'] }],
  others: [{ id: '2026-12-14', title: 'Tu semana' }],
};

export const MISTAKE: Failure = { id: 'f1', n: 1, at: day(0), last: day(0), count: 1, kind: 'dicho', key: 'dicho:x', what: 'Me has dicho que fallé con «apunta leche».', status: 'abierto', since: day(0), convo: [{ role: 'user', text: 'apunta leche' }], did: [] };

/** Into a part of Control, going back to its list first if there is one open. */
export async function section(page: Page, name: string): Promise<void> {
  const back = page.getByRole('link', { name: 'Volver a Control' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('navigation', { name: 'Apartados de Control' }).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

export async function open(page: Page, change: Partial<Server> = {}, path = '/'): Promise<Server> {
  const server: Server = { state: base(), signedIn: true, lessons: [], answers: [], asked: [], actions: [], actionFails: false, access: { places: [{ id: 'aqui', name: 'Android con Chrome', at: day(-3), seen: day(0).slice(0, 10), here: true }], faces: [], after: 5 }, accessed: [], ownPassword: { seeded: true, fromServer: false }, ownSaved: [], philips: { connected: false, devices: ['Purificador del salón'], otpFails: 0, connectFails: 0, calls: [] }, meross: { connected: false, devices: ['Estufa del salón'], fromServer: false, connectFails: 0, calls: [] }, ...change };
  const session = () => ({
    signedIn: server.signedIn,
    name: 'Eneko',
    email: 'eneko@example.com',
    demo: false,
    ...(server.locked ? { locked: server.locked } : {}),
    ...(server.access.faces.length ? { lock: server.access.after } : {}),
    features: { model: 'gemini', recordatorios: true, channels: true, telegram: false, alexa: false, google: 'off', calls: false, live: false, meross: server.meross.connected || server.meross.fromServer, philips: server.philips.connected, ...server.features },
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    if (url.pathname === '/api/session/password') {
      if (method === 'POST') {
        server.ownSaved.push(String(body.password ?? ''));
        server.ownPassword.seeded = true;
        return route.fulfill({ json: { seeded: true } });
      }
      return route.fulfill({ json: server.ownPassword });
    }
    if (url.pathname === '/api/philips') {
      server.philips.calls.push({ method, ...body });
      if (method === 'GET') return route.fulfill({ json: { connected: server.philips.connected, email: server.philips.email, devices: server.philips.connected ? server.philips.devices : [] } });
      if (method === 'DELETE') {
        server.philips.connected = false;
        server.philips.email = undefined;
        return route.fulfill({ json: { ok: true } });
      }
      if (body.action === 'otp') {
        if (server.philips.otpFails > 0) {
          server.philips.otpFails -= 1;
          return route.fulfill({ status: 502, json: { message: 'Philips no ha mandado el código. Prueba otra vez en un momento.' } });
        }
        return route.fulfill({ json: { ok: true } });
      }
      if (server.philips.connectFails > 0) {
        server.philips.connectFails -= 1;
        return route.fulfill({ status: 401, json: { message: 'Ese código de Philips no vale o ha caducado.' } });
      }
      server.philips.connected = true;
      server.philips.email = String(body.email ?? '');
      return route.fulfill({ json: { email: server.philips.email, devices: server.philips.devices } });
    }
    if (url.pathname === '/api/meross') {
      server.meross.calls.push({ method, ...body });
      if (method === 'GET')
        return route.fulfill({ json: { connected: server.meross.connected, email: server.meross.email, devices: server.meross.connected ? server.meross.devices : [], fromServer: server.meross.fromServer } });
      if (method === 'DELETE') {
        server.meross.connected = false;
        server.meross.email = undefined;
        return route.fulfill({ json: { ok: true } });
      }
      if (server.meross.connectFails > 0) {
        server.meross.connectFails -= 1;
        return route.fulfill({ status: 401, json: { message: 'Meross no reconoce ese correo o esa contraseña.' } });
      }
      server.meross.connected = true;
      server.meross.email = String(body.email ?? '');
      return route.fulfill({ json: { email: server.meross.email, devices: server.meross.devices } });
    }
    if (url.pathname === '/api/session') {
      if (method === 'POST') {
        if (server.signInDown)
          return route.fulfill({
            status: 503,
            json: { message: 'Tu identidad de Helen aún no está sembrada y Recordatorios no responde, así que esta puerta no puede reconocerte todavía. Abre Helen donde ya estás dentro y, en Ajustes, Cuenta, guarda tu contraseña de Helen: desde entonces entrarás sin Recordatorios.' },
          });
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
      if (server.holdChat) await server.holdChat;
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
export const outbox = (page: Page): Promise<unknown[]> =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => (indexedDB.open('helen').onsuccess = (event) => done((event.target as IDBOpenDBRequest).result)));
    const all = await new Promise<unknown[]>((done) => (db.transaction('outbox').objectStore('outbox').getAll().onsuccess = (event) => done((event.target as IDBRequest<unknown[]>).result)));
    db.close();
    return all;
  });

export const says = (text: string, extra: ChatEvent[] = []): ChatEvent[] => [
  { type: 'text', delta: text },
  ...extra,
  { type: 'done', turn: { id: `h${text.length}`, at: new Date().toISOString(), channel: 'web', role: 'helen', text, cards: extra.flatMap((event) => (event.type === 'card' ? [event.card] : [])) } },
];

