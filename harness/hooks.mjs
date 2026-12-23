import { registerHooks } from 'node:module';
registerHooks({ resolve(spec, ctx, next) { if (spec === 'next/server') return { url: new URL('./shims/next-server.mjs', import.meta.url).href, shortCircuit: true }; if (spec.startsWith('@/')) return next(new URL(`file://${process.env.WEB}/src/${spec.slice(2)}${/\.\w+$/.test(spec) ? '' : '.ts'}`).href, ctx); return next(spec, ctx); } });
