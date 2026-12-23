// Fotos de la tarjeta del correo con personas y cuentas: node carta.mjs <phone|small> <light|dark>
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [device = 'phone', scheme = 'light'] = process.argv.slice(2);
const b = await chromium.launch();
const c = await b.newContext({ viewport: device === 'small' ? { width: 320, height: 640 } : { width: 393, height: 852 }, deviceScaleFactor: 2, colorScheme: scheme, hasTouch: true, isMobile: true, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
const p = await c.newPage();
const people = [{ name: 'Nerea Etxebarria', to: 'nerea.etxebarria@ehu.example', note: 'universidad' }, { name: 'Nerea Lasa', to: 'alasa@ehu.example', note: 'universidad' }, { name: 'Nerea', to: 'nere@example.com', note: 'personal' }];
const draft = { id: 'd', via: 'gmail', to: '', toName: 'Nerea', options: people, from: 'yo@example.com', subject: 'Mañana no puedo ir a la tutoría', body: 'Hola Nerea,\n\nmañana no puedo ir a la tutoría. ¿Podemos verla la semana que viene?\n\nUn saludo,\nEneko', direct: false, link: '', status: 'draft' };
await p.route('**/api/state', async (r) => { const a = await r.fetch(); const s = await a.json(); s.mail = [{ email: 'yo@example.com', name: 'personal', main: true }, { email: 'yo001@ikasle.example', name: 'universidad', main: false }]; s.turns = [{ id: '1', at: new Date().toISOString(), channel: 'web', role: 'user', text: 'escríbele a nerea que mañana no puedo ir' }, { id: '2', at: new Date().toISOString(), channel: 'web', role: 'helen', text: 'Escrito. ¿Para cuál de estas personas es?', cards: [{ kind: 'draft', draft }] }]; await r.fulfill({ json: s }); });
await p.route('**/api/actions', async (r) => { const q = r.request().postDataJSON(); await r.fulfill({ json: q.action === 'people' ? { ok: true, people } : { ok: true, draft: { ...draft, options: undefined, to: q.to ?? draft.to, toName: q.name, direct: true, from: q.from ?? draft.from } } }); });
await p.goto('http://localhost:4310/'); await p.waitForTimeout(2500);
await p.screenshot({ path: `out-carta1.png` });
await p.getByRole('button', { name: /Lasa/ }).click(); await p.waitForTimeout(500);
await p.screenshot({ path: `out-carta2.png` });
await p.goto('http://localhost:4310/settings'); await p.waitForTimeout(1500);
await p.locator('#contactos').scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
await p.screenshot({ path: `out-carta3.png` });
console.log('desborda:', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth));
await b.close();
