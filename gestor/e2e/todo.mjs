// De punta a punta, con las dos webs: conectar, decirlo, guardarlo, recogerlo. Y que nada de lo que recibe Helen lleve la contraseña.
import assert from 'node:assert/strict';
import { launch, HELEN, GESTOR, shot, vault, openSettings } from './nav.mjs';
const size = process.argv[2] === 'ancho' ? { width: 1280, height: 860 } : {}; const tag = process.argv[2] === 'ancho' ? 'a' : 'm';
const { b, open } = await launch({ ...size, scheme: process.argv[3] ?? 'light' });
const SECRET = 'Caballo-Verde_77';
const step = (t) => console.log('·', t);

// 1. Entrar en Helen y crear el código
const h = await open('helen', HELEN); await h.waitForTimeout(1200);
await h.locator('input[type=email]').fill('eneko@example.com'); await h.locator('input[type=password]').fill('una-clave-de-prueba'); await h.locator('form button[type=submit]').click(); await h.waitForTimeout(1500);
await h.goto(`${HELEN}/settings`); await h.getByText('Gestor de contraseñas', { exact: true }).click(); await h.waitForTimeout(300); await h.getByText('Gestor de contraseñas', { exact: true }).scrollIntoViewIfNeeded(); await shot(h, `${tag}1-ajustes`);
await h.getByRole('button', { name: 'Conectar mi gestor de contraseñas' }).click(); const code = await h.locator('.copyline code', { hasText: 'hlv_' }).innerText(); assert.match(code, /^hlv_[\w-]{75}$/); await h.waitForTimeout(300); await shot(h, `${tag}2-codigo`);
step('código creado');

// 2. Pegarlo en el gestor
const g = await open('gestor', GESTOR); await vault(g); await openSettings(g); await g.getByRole('button', { name: /^Conectar con Helen/ }).last().click(); await g.waitForTimeout(300); await shot(g, `${tag}3-gestor-pegar`);
await g.getByLabel('Código').last().fill(code); await g.getByRole('button', { name: 'Conectar', exact: true }).last().click(); await g.getByText(/^Conectado\. Lo que guardes/).last().waitFor({ timeout: 15000 }); await g.waitForTimeout(400); await shot(g, `${tag}4-gestor-conectado`);
step('conectados');

// 3. Decirlo en Helen, con otra cosa en medio
await h.bringToFront(); await h.goto(HELEN); await h.waitForTimeout(1500); await fetchReply(h);
const box = h.getByRole('textbox').last(); await box.fill(`apúntame que la contraseña de Netflix es ${SECRET} con el usuario ane@example.com, y apunta leche`); await h.getByRole('button', { name: 'Enviar' }).click();
const card = h.locator('form.letter[aria-label^="Contraseña nueva"]').last(); await card.waitFor({ timeout: 15000 }).catch(async (e) => { await shot(h, 'fallo'); console.log((await h.locator('body').innerText()).slice(0, 900)); throw e; }); await h.waitForTimeout(1200); await shot(h, `${tag}5-tarjeta`);
assert.equal(await card.locator('input[autocomplete=one-time-code]').inputValue(), SECRET); assert.equal(await card.getByLabel('De qué es').inputValue(), 'Netflix'); assert.equal(await card.getByLabel('Usuario o correo').inputValue(), 'ane@example.com');
assert.ok(!(await h.locator('body').innerText()).includes(SECRET)); step('la tarjeta la tiene y no se ve');
await card.getByRole('button', { name: 'Guardar en mi gestor' }).click(); await h.getByText(/va cifrada camino de tu gestor/).waitFor({ timeout: 15000 }); await h.waitForTimeout(800); await shot(h, `${tag}6-guardada`); step('guardada, cifrada');

// 4. El gestor la recoge al volver
await g.bringToFront(); await g.keyboard.press('Escape'); for (const x of (await g.locator('button[aria-label="Cerrar"]').all()).reverse()) await x.click({ timeout: 2000 }).catch(() => {}); await g.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const notice = g.locator('section[aria-label="De Helen"]'); await notice.waitFor({ timeout: 15000 }); await g.waitForTimeout(400); await shot(g, `${tag}7-aviso`); console.log('  aviso:', (await notice.innerText()).replace(/\s+/g, ' ').slice(0, 260));
await notice.getByRole('button', { name: 'Guardar', exact: true }).click(); await notice.waitFor({ state: 'detached', timeout: 15000 }); await g.waitForTimeout(800); await shot(g, `${tag}8-recogida`); step('recogida');

// 5. Está en la bóveda, y en ningún otro sitio
await g.getByText('Netflix').first().click(); await g.waitForTimeout(700); await shot(g, `${tag}9-boveda`);
const { log, world } = await h.evaluate(() => fetch('/__log').then((r) => r.json())); const all = JSON.stringify([log, world]);
assert.ok(!all.includes(SECRET), 'Helen ha recibido la contraseña'); assert.ok(!all.includes(code), 'el código está guardado o en un registro'); assert.equal(world[0].find((l) => l.id === 'user_preferences_helen_vault').helen.packets.length, 0);
assert.ok(world[1].some((t) => t.title === 'Leche')); step(`nada en claro en ${log.length} peticiones, ni en lo guardado, ni en lo que ha leído el modelo; el buzón, vacío, y la leche apuntada`);
assert.ok(!(await h.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).includes(SECRET)); step('ni en el navegador de Helen');
await h.bringToFront(); await h.goto(`${HELEN}/settings`); await h.getByText('Gestor de contraseñas', { exact: true }).click(); await h.waitForTimeout(400); await shot(h, `${tag}10-ajustes-conectado`);
await b.close();
async function fetchReply(page) { await page.evaluate(() => fetch('/__reply').then((r) => r.text())); }
