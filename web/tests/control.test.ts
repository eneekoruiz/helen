import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HelenState } from '../src/lib/contract.ts';
import { lines } from '../src/lib/control.ts';

const now = new Date('2026-12-22T14:20:00');
const empty = { errands: [], watches: [], automations: [], history: [], devices: [], logs: [] } as unknown as HelenState;

test('with nothing yet, each line says what it is for', () => {
  const how = lines(empty, now);
  assert.equal(how.gestiones.text, 'Citas, encargos y contactos');
  assert.equal(how.correo.text, 'Sin conectar');
  assert.equal(how.equipos.text, 'Conecta el primero');
  assert.ok(Object.values(how).every(({ text, n }) => text && !n));
});

test('says what waits for him, and only that is counted', () => {
  const how = lines(
    {
      ...empty,
      errands: [{ status: 'needs_you' }, { status: 'waiting' }, { status: 'done' }],
      inbox: { rules: [], matters: [{}, { outcome: 'Archivado' }] },
      cleanup: { unread: 11214 },
      whatsapp: { linked: true, waiting: [{ seldom: true }, {}] },
      uni: { subjects: [], exams: [{ day: '2026-12-01', subject: 'Pasada' }, { day: '2027-01-12', subject: 'Redes', ask: {} }, { day: '2027-01-08', subject: 'Otra', no: true }] },
      trips: [{ name: 'Lisboa', from: '2026-12-20', to: '2026-12-24' }],
      team: [{ name: 'Correo', until: '2026-12-22T15:00:00Z' }, { name: 'Casa' }],
      devices: [{ name: 'Sobremesa', online: true, tasks: [{ status: 'running' }], sessions: [{ state: 'waiting' }], repos: [{ url: 'a', ci: 'failing' }, { url: 'b', ci: 'ok' }] }],
      failures: 1,
    } as unknown as HelenState,
    now,
  );
  assert.deepEqual(how.gestiones, { text: '1 espera tu decisión, 1 en marcha', n: 1 });
  assert.deepEqual(how.correo, { text: '1 por decidir, 11.214 sin leer', n: 1 });
  assert.deepEqual(how.whatsapp, { text: '1 espera respuesta', n: 1 });
  assert.deepEqual(how.universidad, { text: 'Redes, 12 ene', n: 1 });
  assert.equal(how.viajes.text, 'Lisboa, hasta jueves');
  assert.equal(how.equipo.text, 'En pausa: Correo');
  assert.deepEqual(how.ia, { text: '1 te espera, 1 trabajando', n: 1 });
  assert.equal(how.repos.text, '1 falla');
  assert.equal(how.fallos.text, '1 abierto');
});
