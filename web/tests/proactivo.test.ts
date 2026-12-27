import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { auditLine, decideProactive, fillTool, NO_TOOLS, registerTask, type ContextSnapshot, type ProactiveTask } from '../src/lib/proactivo.ts';

const ctx = (over: Partial<ContextSnapshot> = {}): ContextSnapshot => ({
  now: new Date('2026-12-27T10:00:00Z'), hour: 11, presence: 'casa', busy: false, quotaFree: 80,
  claudeAvailable: true, claudeQuotaLow: false, localAvailable: true, iniciativaOn: true, quiet: false, ...over,
});
const task = (over: Partial<ProactiveTask> = {}): ProactiveTask => ({
  id: 't1', title: 'Revisar despensa', action: 'mirar qué falta', risk: 'leer', state: 'en_curso',
  status: 'de_verdad', createdAt: '2026-12-27T09:00:00Z', updatedAt: '2026-12-27T09:00:00Z', ...over,
});

describe('motor proactivo', () => {
  it('actúa solo en leer/preparar con contexto favorable', () => {
    assert.equal(decideProactive(task(), ctx()).do, 'actuar');
    assert.equal(decideProactive(task({ risk: 'preparar' }), ctx()).do, 'actuar');
  });
  it('gastar, enviar, borrar y publicar piden su sí siempre', () => {
    for (const risk of ['gastar', 'enviar', 'borrar', 'publicar'] as const)
      assert.equal(decideProactive(task({ risk }), ctx()).do, 'pedir_si');
  });
  it('espera por contexto: presencia, franja, calendario, cuota y modo tranquilo', () => {
    assert.equal(decideProactive(task({ onlyWhen: 'fuera' }), ctx()).do, 'esperar');
    assert.equal(decideProactive(task({ window: '20:00-22:00' }), ctx()).do, 'esperar');
    assert.equal(decideProactive(task({ notWhenBusy: true }), ctx({ busy: true })).do, 'esperar');
    assert.equal(decideProactive(task({ quota: 50 }), ctx({ quotaFree: 10 })).do, 'esperar');
    assert.equal(decideProactive(task(), ctx({ quiet: true })).do, 'esperar');
    assert.equal(decideProactive(task(), ctx({ iniciativaOn: false })).do, 'esperar');
  });
  it('lo conectado delega en Muse y lo que cambia el plan contrasta', () => {
    assert.equal(decideProactive(task({ status: 'delega_claude' }), ctx()).do, 'delegar_claude');
    assert.equal(decideProactive(task({ changesPlan: true }), ctx()).do, 'contrastar');
  });
  it('auditoría en una línea', () => {
    const audit = auditLine(task(), { do: 'actuar', why: 'contexto favorable' }, '2026-12-27T10:00:00Z');
    assert.match(audit.line, /^Revisar despensa: hecho por iniciativa propia/);
  });
});

describe('herramientas reutilizables', () => {
  it('a la tercera repetición se convierte en herramienta probada y luego se reutiliza', () => {
    let registry = NO_TOOLS;
    let n = 0;
    const id = () => `tool-${++n}`;
    for (const text of ['Resumen de Gmail de 3 cuentas', 'Resumen de Gmail de 3 cuentas', 'Resumen de Gmail de 2 cuentas']) {
      const result = registerTask(registry, text, '2026-12-27T10:00:00Z', id);
      registry = result.registry;
      if (text.includes('2 cuentas')) {
        assert.equal(result.promoted, true);
        assert.equal(result.tool?.version, 1);
        assert.ok(result.tool?.testedAt);
        assert.equal(fillTool(result.tool!, { valor1: '5' }), 'Resumen de Gmail de 5 cuentas');
        assert.equal(fillTool(result.tool!, {}), null);
      }
    }
    const again = registerTask(registry, 'Resumen de Gmail de 3 cuentas', '2026-12-28T10:00:00Z', id);
    assert.equal(again.reused, true);
    assert.equal(again.tool?.reused, 1);
  });
});
