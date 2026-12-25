// Draws everything that has to look like Helen with her own stage: picture for browsers without WebGL2, app icons, favicon and social image.
//   node web/scripts/avatar/render.mjs [poster|icons|app|social ...]
// Needs esbuild, playwright and a Chrome (CHROME=/path); NODE_PATH works when they live outside the project.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const esbuild = require('esbuild');

const web = path.resolve(import.meta.dirname, '../..');
const out = (name) => path.join(web, 'public', name);
const wanted = process.argv.slice(2);
const doing = (name) => !wanted.length || wanted.includes(name);
const font = process.env.FONT ?? path.join(web, 'src/fonts/NationalPark.woff2');

const HAPPY = { mood: 'happy', time: 1.75, target: [0, 0.1] };
const script = `
import { FRAME, POSTER, Stage } from './stage';
import { Performer } from './performer';
const canvas = document.createElement('canvas');
let stage;
/** Transparent picture of her, "unit" pixels per world unit, covering what the live canvas would. */
window.pose = async ({ mood = 'idle', time = 0.5, target = null, hour = 10, calm = false, unit = 400, height = FRAME.height }) => {
  stage ??= new Stage(canvas, await (await fetch('/helen.mesh')).arrayBuffer());
  const performer = new Performer(() => 0.4);
  let pose;
  for (let t = 0; t < time; t += 1 / 60) pose = performer.step(1 / 60, { mood, level: 0, viseme: undefined, target, calm });
  stage.resize(FRAME.width * unit, height * unit, 1);
  stage.draw(pose, hour);
  const copy = document.createElement('canvas');
  copy.width = canvas.width; copy.height = canvas.height;
  copy.getContext('2d').drawImage(canvas, 0, 0);
  return copy;
};
window.poster = async (quality) => (await window.pose({ calm: true, unit: 230, height: POSTER.height })).toDataURL('image/webp', quality);
/** A square with the studio behind her. "view" is the side in world units, "at" its centre height. */
window.icon = async ({ size, view, at, bare, round, ...shot }) => {
  const unit = Math.max(size / view, 260), her = await window.pose({ ...shot, unit });
  const o = document.createElement('canvas'); o.width = o.height = size;
  const g = o.getContext('2d'); g.imageSmoothingQuality = 'high';
  const light = g.createRadialGradient(size * 0.42, size * 0.34, 0, size * 0.5, size * 0.5, size * 0.8);
  for (const [stop, colour] of [[0, '#9db6ff'], [0.45, '#5b7cf0'], [1, '#2340c7']]) light.addColorStop(stop, colour);
  if (round) { g.arc(size / 2, size / 2, size / 2, 0, 7); g.clip(); }
  if (!bare) { g.fillStyle = light; g.fillRect(0, 0, size, size); }
  // halve until close: one big jump would leave jagged hair
  let from = her, k = size / view / unit;
  while (k < 0.5) { const half = document.createElement('canvas'); half.width = from.width / 2; half.height = from.height / 2; const h = half.getContext('2d'); h.imageSmoothingQuality = 'high'; h.drawImage(from, 0, 0, half.width, half.height); from = half; k *= 2; }
  const s = size / view;
  g.drawImage(from, size / 2 - (FRAME.width / 2) * s, size / 2 - (FRAME.top - at) * s, FRAME.width * s, FRAME.height * s);
  return o.toDataURL('image/png');
};
/** At tab size a face is a smudge, so only the signature is left: the bun and the pencil through it. */
window.glyph = (size) => {
  const o = document.createElement('canvas'); o.width = o.height = size;
  const g = o.getContext('2d'); g.scale(size / 32, size / 32);
  const shape = (colour, draw) => { g.fillStyle = colour; g.beginPath(); draw(); g.fill(); };
  shape('#3e63ee', () => g.roundRect(0, 0, 32, 32, 7)); g.clip();
  shape('#2e1c1a', () => g.ellipse(16, 34, 14, 13.6, 0, 0, 7));
  g.save(); g.translate(16, 13); g.rotate(-0.4);
  shape('#ff9c94', () => g.roundRect(-17, -2.9, 5.2, 5.8, 1.7));
  shape('#eef2fb', () => g.rect(-13.2, -2.9, 2.4, 5.8));
  shape('#ffc83d', () => g.rect(-10.8, -2.9, 21.2, 5.8));
  shape('#f3cfa4', () => { g.moveTo(10.4, -2.9); g.lineTo(17, 0); g.lineTo(10.4, 2.9); });
  shape('#1d2230', () => { g.moveTo(14.2, -1.23); g.lineTo(17, 0); g.lineTo(14.2, 1.23); });
  g.restore();
  shape('#2e1c1a', () => g.arc(15.8, 13.4, 6.9, 0, 7));
  g.strokeStyle = '#94736a'; g.lineWidth = 1.6; g.lineCap = 'round'; g.beginPath(); g.arc(15.8, 13.4, 4.2, 3.4, 4.9); g.stroke();
  return o.toDataURL('image/png');
};`;

const bundle = esbuild.buildSync({
  stdin: { contents: script, resolveDir: path.join(web, 'src/components/helen'), loader: 'ts' },
  bundle: true,
  write: false,
  format: 'esm',
  target: 'es2022',
}).outputFiles[0].text;
const social = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Park; src: url(/font.woff2); font-weight: 400 700 }
* { margin: 0; box-sizing: border-box }
body { width: 1200px; height: 630px; overflow: hidden; font-family: Park, sans-serif; color: #fff; background: radial-gradient(90% 120% at 74% 38%, #8fabff 0%, #4a6bea 38%, #2340c7 72%, #1b33a6 100%) }
i { position: absolute; inset: 0; opacity: .16; background: linear-gradient(#fff 1px, transparent 1px) 0 -1px / 42px 42px, linear-gradient(90deg, #fff 1px, transparent 1px) -1px 0 / 42px 42px; mask: linear-gradient(90deg, #000 20%, transparent 62%) }
main { position: absolute; left: 84px; top: 192px }
h1 { font-size: 168px; line-height: 1; font-weight: 700; letter-spacing: -.035em; margin-left: -8px }
svg { display: block; margin: 2px 0 26px -4px }
p { font-size: 45px; line-height: 1.18; font-weight: 500; letter-spacing: -.01em }
#her { position: absolute; right: 8px; top: 0 }
</style><i></i><main><h1>Helen</h1><svg width="412" height="22" fill="none"><path d="M5 14C78 5 190 4 262 8s108 8 144 3" stroke="#ffc83d" stroke-width="9" stroke-linecap="round"/></svg><p>Mi asistente,<br>desde donde esté</p></main><script type="module" src="/js"></script>`;

const files = {
  '/helen.mesh': () => readFileSync(out('helen/helen.mesh')),
  '/font.woff2': () => readFileSync(font),
  '/social': () => social,
  '/js': () => bundle,
  '/': () => '<!doctype html><script type="module" src="/js"></script>',
};
const types = { '/js': 'text/javascript', '/social': 'text/html', '/': 'text/html' };
const server = createServer((request, response) => {
  const file = files[request.url];
  if (!file) return void response.writeHead(404).end();
  response.writeHead(200, { 'content-type': types[request.url] ?? 'application/octet-stream' }).end(file());
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
page.on('pageerror', (error) => console.error(error));
await page.goto(`${base}/`);
await page.waitForFunction('window.icon');

const bytes = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
const save = (name, data) => {
  // 256 colours are plenty for these and weigh a third; without ImageMagick they just stay heavier
  if (name.endsWith('.png')) {
    const small = spawnSync(
      'convert',
      ['png:-', '-dither', 'FloydSteinberg', '-colors', '256', '-define', 'png:compression-level=9', '-strip', 'PNG8:-'],
      { input: data, maxBuffer: 1 << 26 },
    );
    if (small.status === 0 && small.stdout.length && small.stdout.length < data.length) data = small.stdout;
  }
  writeFileSync(out(name), data);
  console.log(name, `${(data.length / 1024).toFixed(0)} KB`);
};
const icon = async (options) => bytes(await page.evaluate((o) => window.icon(o), { ...HAPPY, ...options }));

if (doing('poster')) save('helen/poster.webp', bytes(await page.evaluate((quality) => window.poster(quality), 0.86)));
if (doing('icons')) {
  for (const size of [192, 512]) {
    save(`icons/icon-${size}x${size}.png`, await icon({ size, view: 2.94, at: 0.42 }));
    // launchers cut maskable icons to a circle: all of her has to live in the middle 80%
    save(`icons/icon-${size}x${size}-maskable.png`, await icon({ size, view: 3.96, at: 0.42 }));
  }
  save('apple-touch-icon.png', await icon({ size: 180, view: 2.94, at: 0.42 }));
  const small = [];
  for (const size of [16, 32, 48]) small.push(bytes(await page.evaluate((s) => window.glyph(s), size)));
  const head = Buffer.alloc(6 + 16 * small.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(small.length, 4);
  small.reduce((offset, png, i) => {
    const entry = 6 + 16 * i,
      side = png.readUInt32BE(16);
    head.writeUInt8(side, entry);
    head.writeUInt8(side, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    return offset + png.length;
  }, head.length);
  save('favicon.ico', Buffer.concat([head, ...small]));
}
if (doing('app')) {
  const app = (name) => path.join('../../app', name);
  save(app('ios/App/App/Assets.xcassets/AppIcon.appiconset/icon.png'), await icon({ size: 1024, view: 2.94, at: 0.42 }));
  save(app('ios/App/App/Assets.xcassets/Splash.imageset/helen.png'), await icon({ size: 720, view: 3.96, at: 0.42, round: true }));
  // Android draws the two layers a third bigger than what is seen of them
  save(app('android/app/src/main/res/drawable-xxxhdpi/helen.png'), await icon({ size: 432, view: 3.96 * 1.5, at: 0.42, bare: true }));
}
if (doing('social')) {
  if (!existsSync(font)) throw new Error(`Font not found: ${font}`);
  await page.goto(`${base}/social`);
  await page.waitForFunction('window.pose');
  await page.evaluate(
    async (shot) => {
      const her = await window.pose({ ...shot, unit: 340 });
      // twice the size on the page, so the edges stay clean
      Object.assign(her.style, { width: `${her.width / 2}px`, height: `${her.height / 2}px` });
      her.id = 'her';
      document.body.append(her);
      await document.fonts.load('700 40px Park');
    },
    { ...HAPPY, target: [-0.26, 0.05] },
  );
  save('og-image.png', await page.screenshot({ type: 'png' }));
}
await browser.close();
server.close();
