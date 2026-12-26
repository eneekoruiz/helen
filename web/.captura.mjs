import { chromium } from '@playwright/test';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const text = 'Tienes libre el lunes por la tarde y el martes a partir de las cinco. ¿Le escribo a Javi?';
const events = [
  { type: 'text', delta: text },
  { type: 'ask', ask: { id: 'a', question: '¿Te dejo preparado esto para Javi por WhatsApp?', detail: '«Hola, Javi. Soy Helen, la asistente virtual de Eneko. ¿Tenéis hueco para cortarle el pelo el lunes por la tarde o el martes a partir de las cinco?»\n\nSi le va bien uno de esos huecos, lo cierro yo.', confirm: 'Sí, escríbele', cancel: 'Mejor no' } },
  { type: 'done', turn: { id: 'h', at: new Date().toISOString(), channel: 'web', role: 'helen', text, cards: [] } },
];
for (const [name, o] of Object.entries({
  m: { viewport: { width: 390, height: 797 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true },
  d: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
})) {
  const context = await browser.newContext({ ...o, locale: 'es-ES', timezoneId: 'Asia/Bangkok', serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.route('**/api/session', async (route) => { const r = await route.fetch(); const j = await r.json(); await route.fulfill({ response: r, json: { ...j, signedIn: true, demo: false, name: 'Eneko', email: 'eneko@example.com' } }); });
  let asked = false;
  await page.route('**/api/state*', async (route) => {
    const r = await route.fetch(); const j = await r.json();
    if (asked) { j.turns = [...j.turns, { id: 'u', at: new Date().toISOString(), channel: 'web', role: 'user', text: 'pídeme cita con el peluquero' }, events[2].turn]; j.ask = events[1].ask; }
    await route.fulfill({ response: r, json: j });
  });
  await page.route('**/api/chat', (route) => (asked = true) && route.fulfill({ contentType: 'text/event-stream', body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') }));
  await page.goto('http://localhost:3100/', { waitUntil: 'load' });
  await page.waitForTimeout(5000);
  await page.getByLabel('Escribe a Helen').fill('pídeme cita con el peluquero');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await page.waitForTimeout(3500);
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `/home/claude/linkedin/helen-${name}.png` });
  await context.close();
}
await browser.close();
