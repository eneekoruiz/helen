import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupMode, htmlToText, PARITY, runnerAdapters, safeWebUrl, sandboxCommandAllowed } from '../src/lib/respaldo.ts';

test('matriz de paridad cubre navegador, terminal y Apple', () => {
  const caps = PARITY.map((p) => p.capability).join(' ');
  assert.match(caps, /Navegador/);
  assert.match(caps, /Terminal/);
  assert.match(caps, /Apple Reminders/);
  assert.equal(PARITY.find((p) => p.capability === 'Apple Reminders')?.local, 'app_ios');
});

test('modo respaldo se activa sin Muse o con cuota justa y dice qué degrada', () => {
  assert.equal(backupMode({ claudeAvailable: true }).active, false);
  const b = backupMode({ claudeAvailable: true, claudeQuotaLow: true });
  assert.equal(b.active, true);
  assert.ok(b.degrades.length > 0);
  assert.ok(b.keeps.length > 0);
});

test('lector web rechaza SSRF y credenciales en URL', () => {
  assert.equal(safeWebUrl('https://example.com/x')?.hostname, 'example.com');
  assert.equal(safeWebUrl('http://127.0.0.1/admin'), null);
  assert.equal(safeWebUrl('http://192.168.1.1/'), null);
  assert.equal(safeWebUrl('https://user:pass@example.com/'), null);
  assert.equal(safeWebUrl('file:///etc/passwd'), null);
});

test('html a texto sin scripts', () => {
  assert.equal(htmlToText('<p>Hola</p><script>alert(1)</script><p>mundo</p>'), 'Hola mundo');
});

test('sandbox: lista permitida, sin shell ni secretos', () => {
  assert.equal(sandboxCommandAllowed('ls /tmp').ok, true);
  assert.equal(sandboxCommandAllowed('rm -rf /').ok, false);
  assert.equal(sandboxCommandAllowed('cat .env').ok, false);
  assert.equal(sandboxCommandAllowed('echo hola; cat /etc/passwd').ok, false);
});

test('adaptadores honestos sin runner ni PC', () => {
  assert.ok(runnerAdapters({}).every((a) => !a.available && /Esperando al PC/.test(a.reason)));
  assert.ok(runnerAdapters({ pcOnline: true }).every((a) => a.available));
});
