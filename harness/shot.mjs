import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
// shot.mjs name path [query for /test] [device] [scheme] [steps as js using page]
const [name, path = '/', test = '', device = 'phone', scheme = 'light', steps = ''] = process.argv.slice(2);
const size = { phone: [393, 852], small: [320, 568], desktop: [1440, 900], tablet: [1024, 768] }[device];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const c = await b.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: +(process.env.DPR ?? 1), colorScheme: scheme, locale: 'es-ES', timezoneId: process.env.TZID ?? 'Europe/Madrid', hasTouch: device !== 'desktop', isMobile: device === 'phone' || device === 'small' });
const page = await c.newPage(); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('console:', m.text().slice(0, 300)); }); page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 400)));
await page.goto(`${process.env.BASE ?? "http://localhost:4310"}/test?${test}`).catch(() => {}); await page.goto(`${process.env.BASE ?? "http://localhost:4310"}${path}`); await page.waitForTimeout(+(process.env.WAIT ?? 700));
if (steps) await eval(`(async () => { ${steps} })()`);
const wide = await page.evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > w + 1 || r.left < -1) && !e.closest('.chips--scroll,.stage,.sr'); }).slice(0, 5).map((e) => `${e.tagName}.${e.className}`); });
if (wide.length) console.log('desborda:', wide.join(' | '));
await page.screenshot({ path: `out-${name}.png`, fullPage: false }); await b.close();
