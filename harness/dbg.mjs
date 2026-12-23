import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const c = await b.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: 'es-ES', timezoneId: 'Europe/Madrid' }); const page = await c.newPage(); page.on('console', (m) => console.log('c:', m.text().slice(0, 200))); page.on('pageerror', (e) => console.log('E', e.message));
await page.goto('http://localhost:4310/test'); await page.goto('http://localhost:4310/'); await page.waitForTimeout(600);
await page.evaluate(() => { window.webkitSpeechRecognition = class { start() { console.log('start'); setTimeout(() => this.onresult?.({ results: [[{ transcript: 'oye pues mira que el jueves' }]] }), 100); } stop() { console.log('stop'); } }; });
console.log(await page.evaluate(() => [document.scrollingElement.scrollTop, document.body.scrollTop, document.body.scrollHeight, innerHeight, document.documentElement.style.cssText]));
await page.locator('.nav__mic').click(); await page.waitForTimeout(500);
console.log(await page.evaluate(() => [document.querySelector('.nav__mic').dataset.phase, document.querySelector('.hearing')?.textContent, document.scrollingElement.scrollTop, document.body.scrollTop, document.body.scrollHeight]));
await b.close();
