import { launch, GESTOR, shot, vault } from './nav.mjs';
const { b, open } = await launch({ width: 1280, height: 860, scheme: 'dark' }); const p = await open('gestor', GESTOR); await vault(p); await shot(p, 'g3');
console.log((await p.locator('button').evaluateAll((all) => all.map((e) => (e.innerText || e.title || e.getAttribute('aria-label') || '?').replace(/\s+/g, ' ').slice(0, 40)))).join(' | ')); await b.close();
