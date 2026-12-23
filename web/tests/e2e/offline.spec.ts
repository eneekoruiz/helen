import { createServer, request, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test } from '@playwright/test';

/** Here the service worker is the real one, so the network is too: the published page, with an invented API in front that can be unplugged. */
test.use({ locale: 'es-ES', timezoneId: 'Europe/Madrid', serviceWorkers: 'allow' });

const STATE = {
  turns: [], overdue: [], today: [{ id: 'milk', title: 'Comprar leche', list: 'Personal', listId: 'p', due: new Date().toISOString(), allDay: true, done: false, priority: 'normal' }], upcoming: [], undated: [], shopping: [], doneToday: 0,
  events: [], meals: [], money: { movements: [], fixed: [], goals: [], usual: 'Efectivo', accounts: ['Efectivo'], supplier: 'Proveedor', prices: [] }, diets: [], logs: [], emergency: null, errands: [], contacts: [], watches: [], automations: [],
  timers: [], policy: { maintenance: 'auto', reserve: 20, repos: 'preguntar' }, devices: [], mode: { mode: 'normal' },
};
const SESSION = { signedIn: true, name: 'Eneko', email: 'eneko@example.com', demo: false, features: { model: 'gemini', recordatorios: true, channels: false, telegram: false, alexa: false, google: 'off', calls: false, live: false } };

class Wire {
  plugged = true;
  asked: Array<Record<string, unknown>> = [];
  private server!: Server;
  async open(target: string): Promise<string> {
    const body = async (req: IncomingMessage) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      return text;
    };
    this.server = createServer((req, res) => {
      if (!this.plugged) return void req.socket.destroy();
      const json = (value: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      if (req.url === '/api/session') return void json(SESSION);
      if (req.url === '/api/state') return void json(STATE);
      if (req.url === '/api/chat')
        return void body(req).then((text) => {
          this.asked.push(JSON.parse(text));
          const answer = [{ type: 'text', delta: 'Te he oído.' }, { type: 'done', turn: { id: `h${this.asked.length}`, at: new Date().toISOString(), channel: 'web', role: 'helen', text: 'Te he oído.' } }];
          res.writeHead(200, { 'content-type': 'text/event-stream' }).end(answer.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''));
        });
      req.pipe(request(target + req.url, { method: req.method, headers: req.headers }, (answer) => (res.writeHead(answer.statusCode!, answer.headers), answer.pipe(res))));
    });
    await new Promise<void>((resolve) => this.server.listen(0, resolve));
    return `http://localhost:${(this.server.address() as AddressInfo).port}`;
  }
  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }
}

test('she opens without connection with what there was, and what he shares waits for him to say what it is for', async ({ page, baseURL }) => {
  test.slow();
  const wire = new Wire();
  const site = await wire.open(baseURL!);
  try {
    await page.goto(site);
    await expect(page.getByText('Comprar leche').first()).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });

    // Without a single wire: the page, her drawing and his things are there.
    wire.plugged = false;
    await page.goto(site);
    await expect(page.getByText('Comprar leche').first()).toBeVisible();
    await expect(page.getByText(/Sin conexión: ves lo de la última vez/)).toBeVisible();
    await page.goto(`${site}/finanzas`);
    await expect(page.getByRole('heading', { name: 'Finanzas' })).toBeVisible();
    await page.goto(`${site}/repaso/2026`);
    await expect(page.getByText('Comprar leche').first()).toBeVisible();
    await page.getByRole('textbox', { name: 'Escribe a Helen' }).fill('apunta pan');
    await page.getByRole('button', { name: 'Enviar' }).click();
    await expect(page.getByRole('list', { name: 'Por enviar' })).toContainText('apunta pan');

    // Android opens the page like this when he shares something with her.
    await page.evaluate(() => {
      const form = Object.assign(document.createElement('form'), { method: 'post', action: '/compartir', enctype: 'multipart/form-data' });
      form.append(Object.assign(document.createElement('input'), { name: 'title', value: 'Suben las becas' }), Object.assign(document.createElement('textarea'), { name: 'text', value: 'Suben las becas https://diario.example/becas' }));
      document.body.append(form);
      form.submit();
    });
    await expect(page.getByRole('textbox', { name: 'Escribe a Helen' })).toHaveValue('Suben las becas https://diario.example/becas');
    await page.getByRole('group', { name: 'Qué hago con esto' }).getByRole('button', { name: 'Resúmemelo' }).click();
    await expect(page.getByRole('list', { name: 'Por enviar' })).toContainText('Resúmemelo: Suben las becas');

    wire.plugged = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => wire.asked.map(({ text }) => text)).toEqual(['apunta pan', 'Resúmemelo: Suben las becas https://diario.example/becas']);
    await expect(page.getByRole('list', { name: 'Por enviar' })).toHaveCount(0);
  } finally {
    wire.close();
  }
});
