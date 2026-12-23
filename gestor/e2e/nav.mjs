import { createRequire } from 'node:module'; const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');
export const HELEN = 'https://mi-coach-nutricional.vercel.app', GESTOR = 'https://passwordmanager-alpha.vercel.app';
export async function launch({ width = 393, height = 852, scheme = 'light', mobile = width < 700 } = {}) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server', '--host-resolver-rules=MAP mi-coach-nutricional.vercel.app:443 127.0.0.1:4443, MAP passwordmanager-alpha.vercel.app:443 127.0.0.1:4444, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  const c = await b.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'es-ES', timezoneId: 'Europe/Madrid', hasTouch: mobile, isMobile: mobile, ignoreHTTPSErrors: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const watch = (page, name) => { page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|net::ERR_NAME_NOT_RESOLVED|service worker/i.test(m.text())) console.log(`[${name}]`, m.text().slice(0, 300)); }); page.on('pageerror', (e) => console.log(`[${name}] ERROR`, e.message.slice(0, 400))); return page; };
  return { b, c, open: async (name, url) => { const page = watch(await c.newPage(), name); await page.goto(url); return page; } };
}
export const shot = (page, name) => page.screenshot({ path: `/home/claude/plan/gestor/e2e/out-${name}.png` });
const MASTER = 'Clave-Maestra-De-Prueba-2026!';
/** Crea la bóveda la primera vez; después, la desbloquea. */
export async function vault(p) {
  await p.locator('input[type=password]').first().waitFor({ timeout: 20000 }); await p.waitForTimeout(600);
  const fields = p.locator('input[type=password]'); const first = (await fields.count()) > 1; await fields.nth(0).fill(MASTER);
  if (first) {
    await fields.nth(1).fill(MASTER); const words = (await p.locator('div.select-text').allInnerTexts()).map((w) => w.replace(/^\d+\.\s*/, '').trim());
    await p.getByRole('button', { name: 'Copiar' }).click(); await p.getByRole('button', { name: /He guardado la frase/ }).click();
    for (const label of await p.locator('label:has-text("Escribe la palabra número")').all()) { const n = +/número (\d+)/.exec(await label.innerText())[1]; await label.locator('input').fill(words[n - 1]); }
    for (const box of await p.locator('input[type=checkbox]').all()) await box.check();
  }
  await p.locator('button[type=submit]').click(); await p.locator('nav[aria-label="Navegación principal"], .app-workspace').first().waitFor({ timeout: 30000 }); await p.waitForTimeout(1200);
  const skip = p.getByRole('button', { name: /Ahora no|Más tarde|Omitir/ }); if (await skip.count()) await skip.first().click();
}
export const openSettings = async (p) => { const dock = p.locator('button[title="Ajustes"]'); if (await dock.count()) await dock.first().click(); else await p.evaluate(() => window.dispatchEvent(new CustomEvent('contras:open-settings'))); await p.waitForTimeout(500); };
