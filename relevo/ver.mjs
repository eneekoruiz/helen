// Opens a page of the demo and takes pictures of it. ver.mjs <base> <path> <out> [clicks by role name…]
import { chromium } from '/home/claude/w/correo/web/node_modules/@playwright/test/index.mjs';
const [base, path, out, ...clicks] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--disable-3d-apis'] });
for (const [name, width, height, scheme] of [['movil-claro', 390, 1500, 'light'], ['movil-oscuro', 390, 1500, 'dark'], ['ordenador', 1280, 900, 'light']]) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: scheme, serviceWorkers: 'block' });
  await page.goto(`${base}${path}`);
  await page.waitForTimeout(2500);
  for (const click of clicks) await page.getByRole('button', { name: click }).first().click({ timeout: 3000 }).catch(() => console.log('no', click));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}-${name}.png` });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) console.log(name, 'overflows', wide);
  await page.close();
}
await browser.close();
