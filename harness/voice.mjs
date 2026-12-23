// the recorder path with a real (fake device) microphone, and the speaker with a fake synthesizer
import { createRequire } from 'node:module'; const require = createRequire('/opt/npm-tools/node_modules/'); const { chromium } = require('playwright'); import fs from 'node:fs';
const rate = 16000, secs = 8, buf = Buffer.alloc(44 + rate * secs * 2); buf.write('RIFF', 0); buf.writeUInt32LE(36 + rate * secs * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(rate * secs * 2, 40);
for (let i = 0; i < rate * secs; i++) { const t = i / rate; const on = t > 0.5 && t < 2.5; buf.writeInt16LE(Math.round((on ? 0.4 * Math.sin(2 * Math.PI * 180 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t)) : 0.001 * (Math.random() - 0.5)) * 32767), 44 + i * 2); }
fs.writeFileSync('/tmp/voz.wav', buf);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=/tmp/voz.wav%noloop'] });
const c = await b.newContext({ viewport: { width: 393, height: 852 }, locale: 'es-ES', timezoneId: 'Europe/Madrid', permissions: ['microphone'] }); const page = await c.newPage(); page.on('pageerror', (e) => console.log('E', e.message));
await page.addInitScript(() => {
  delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.spoken = [];
  const synth = { speaking: false, getVoices: () => [{ name: 'Mónica', lang: 'es-ES' }], addEventListener() {}, removeEventListener() {}, cancel() { this.q = []; }, q: [], speak(u) { window.spoken.push([u.text, u.voice?.name, u.lang]); this.q.push(u); if (!this.busy) this.next(); }, next() { const u = this.q.shift(); if (!u) return (this.busy = false); this.busy = true; setTimeout(() => { u.onstart?.(); setTimeout(() => { u.onend?.(); this.next(); }, 60 + u.text.length * 6); }, 10); } };
  Object.defineProperty(window, 'speechSynthesis', { value: synth }); window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
});
let sent = null; page.on('request', (r) => { if (r.url().endsWith('/api/chat')) sent = r.postDataJSON(); });
await page.goto('http://localhost:4310/test'); await page.goto('http://localhost:4310/'); await page.waitForTimeout(500);
await page.locator('.nav__mic').click(); const t0 = Date.now(); await page.waitForTimeout(1500);
console.log('escuchando', await page.locator('.nav__mic').getAttribute('data-phase'), 'nivel', await page.evaluate(() => getComputedStyle(document.querySelector('.mic__level')).getPropertyValue('--level')));
await page.waitForFunction(() => document.querySelector('.nav__mic').dataset.phase !== 'listening', null, { timeout: 9000 }); console.log('se envía solo a los', Date.now() - t0, 'ms');
await page.waitForTimeout(2500); console.log('audio', sent?.audio?.mime, sent?.audio?.data?.length, 'zona', sent?.timeZone); console.log('dicho', JSON.stringify(await page.evaluate(() => window.spoken)));
console.log('fase final', await page.locator('.nav__mic').getAttribute('data-phase')); await b.close();
