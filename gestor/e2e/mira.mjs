import { launch, GESTOR, shot } from './nav.mjs';
const { b, open } = await launch(); const p = await open('gestor', GESTOR); await p.waitForTimeout(5000); await shot(p, 'g0');
console.log((await p.locator('button, input, h1, h2, a').evaluateAll((all) => all.map((e) => `${e.tagName} ${e.type ?? ''} «${(e.innerText || e.placeholder || e.getAttribute('aria-label') || '').slice(0, 60)}»`))).join('\n')); await b.close();
