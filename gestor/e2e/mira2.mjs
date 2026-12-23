import { launch, GESTOR, shot, vault, openSettings } from './nav.mjs';
const { b, open } = await launch(); const p = await open('gestor', GESTOR); await vault(p); await shot(p, 'g1'); await openSettings(p); await shot(p, 'g2');
console.log((await p.locator('button').allInnerTexts()).filter(Boolean).slice(0, 60).join(' | ')); await b.close();
