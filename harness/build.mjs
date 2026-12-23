import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const require = createRequire('/opt/npm-tools/node_modules/'); const esbuild = require('esbuild');
const here = path.dirname(new URL(import.meta.url).pathname); const web = process.env.WEB ?? '/home/claude/wt/ui/web';
const src = `${web}/src`; const names = new Set();
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const p = `${d}/${e.name}`; if (e.isDirectory()) return walk(p); if (!/\.tsx?$/.test(p)) return; for (const m of fs.readFileSync(p, 'utf8').matchAll(/import \{([^}]+)\} from 'lucide-react'/g)) m[1].split(',').map((s) => s.trim().split(' as ')[0]).filter(Boolean).forEach((n) => names.add(n)); });
walk(src);
fs.writeFileSync(`${here}/shims/lucide.js`, [...names].map((n) => `export { Lu${n} as ${n} } from 'react-icons/lu';`).join('\n'));
fs.writeFileSync(`${here}/shims/lucide.d.ts`, `import type { FC, SVGProps } from 'react';\n` + [...names].map((n) => `export const ${n}: FC<SVGProps<SVGSVGElement>>;`).join('\n'));
const avatar = [`${src}/components/helen/Helen3D.tsx`, process.env.AVATAR].find((p) => p && fs.existsSync(p)) ?? `${here}/shims/Helen3D.tsx`;
const alias = { 'next/link': 'link.tsx', 'next/navigation': 'navigation.ts', 'next/dynamic': 'dynamic.tsx', sonner: 'sonner.tsx', '@sentry/nextjs': 'sentry.ts', 'lucide-react': 'lucide.js' };
await esbuild.build({ entryPoints: [`${here}/entry.tsx`], bundle: true, outfile: `${here}/out/app.js`, jsx: 'automatic', format: 'iife', define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.woff2': 'file', '.webp': 'file' }, nodePaths: ['/opt/npm-tools/node_modules'], logLevel: 'warning', sourcemap: 'inline',
  plugins: [{ name: 'shim', setup(b) {
    b.onResolve({ filter: /^(next\/|sonner$|@sentry\/|lucide-react$)/ }, (a) => ({ path: `${here}/shims/${alias[a.path]}` }));
    b.onResolve({ filter: /helen\/Helen3D$/ }, () => ({ path: avatar }));
    b.onResolve({ filter: /^@\// }, (a) => { const base = `${src}/${a.path.slice(2)}`; return { path: ['', '.tsx', '.ts', '/index.ts'].map((x) => base + x).find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) }; });
  } }] });
fs.writeFileSync(`${here}/out/index.html`, `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"><title>Helen</title><link rel="stylesheet" href="/app.css"><style>@font-face{font-family:NP;src:url(/font.woff2);font-weight:400 700}:root{--font:NP}</style></head><body><div id="app" style="display:contents"></div><script src="/app.js"></script></body></html>`);
fs.copyFileSync(`${src}/fonts/NationalPark.woff2`, `${here}/out/font.woff2`);
console.log('built with', path.relative('/home/claude', avatar), names.size, 'icons');
