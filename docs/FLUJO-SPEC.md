# Flujo spec-driven (tipo Spec Kit)

Regla de Eneko (2026-12-31): antes de programar, plano/especificación y
preguntas. Nada de tirar código a lo loco sin plano; en cambios pequeños,
plano corto en el mismo turno, sin ceremonia que bloquee.

## El flujo

```
especificación (qué y por qué) → preguntas que falten → plan técnico
→ tareas → código → auditoría contra la especificación → cerrado
```

Implementación: `src/assistant/specFlow.ts` (módulo puro, sin E/S ni
dependencias) y `tests/specFlow.test.ts`. Plantillas Markdown en
`templates/spec/` y también exportadas desde el módulo
(`PLANTILLA_ESPECIFICACION`, `PLANTILLA_PREGUNTAS`, `PLANTILLA_PLAN`,
`PLANTILLA_TAREAS`, `PLANTILLA_PLANO_CORTO`, `PLANTILLA_AUDITORIA`).

## Las puertas

- **A preguntas**: hace falta la especificación (o el plano corto). Preguntar
  sin haber escrito qué y por qué es preguntar a ciegas.
- **A plan**: especificación completa (qué, por qué y al menos un criterio de
  aceptación) y ninguna pregunta bloqueante sin responder.
- **A tareas**: plan técnico con enfoque y pasos.
- **A código** (`bloqueosParaCodigo` / `puedeCodificar`): en un cambio normal,
  especificación completa + preguntas bloqueantes respondidas + plan +
  tareas. En un cambio pequeño basta el **plano corto** (qué, por qué y cómo)
  y se salta de especificación a código directamente. Pero si alguien ya
  declaró una pregunta bloqueante, sigue bloqueando hasta responderla: el
  atajo no tapa una duda ya detectada.
- **A auditoría**: todas las tareas hechas (en el atajo pequeño, el plano
  corto basta).
- **A cerrado**: auditoría contra la especificación con veredicto
  «aprobado» y ningún hallazgo bloqueante sin resolver. Desde código o
  auditoría se puede volver a un estado anterior para rehacer; «cerrado» es
  terminal.

No se pueden saltar estados en un cambio normal. Cada transición deja
historial (`de`, `a`, `at`, `motivo` opcional). Los helpers
(`conSpec`, `anadirPregunta`, `responderPregunta`, `conPlan`, `anadirTarea`,
`completarTarea`, `conAuditoria`…) son inmutables: devuelven un flujo nuevo.
`renderResumen` genera el estado del flujo en Markdown, incluida la puerta de
código con sus bloqueos.

## Uso mínimo

```ts
import {
  crearSpecFlow, anadirPregunta, responderPregunta, conPlan,
  anadirTarea, puedeCodificar, transicionar,
} from "../src/assistant/specFlow.js";

let flow = crearSpecFlow({
  id: "renovaciones",
  titulo: "Aviso de renovaciones",
  spec: {
    que: "Avisar antes de que caduque una renovación",
    porque: "Sin aviso se paga lo que ya no se usa",
    criterios: ["Avisa 7 días antes", "No avisa dos veces"],
  },
});
flow = anadirPregunta(flow, { id: "P1", texto: "¿A qué hora?", bloqueante: true });
// puedeCodificar(flow) === false hasta responder P1, plan y tareas.
flow = responderPregunta(flow, "P1", "En la tanda de la mañana");
flow = conPlan(flow, { enfoque: "Cron diario", pasos: ["Leer cargos", "Avisar"] });
flow = anadirTarea(flow, { id: "T1", titulo: "Leer cargos con fecha" });
if (!puedeCodificar(flow)) throw new Error("puerta de código cerrada");
```

Cambio pequeño:

```ts
let flow = crearSpecFlow({ id: "mini", titulo: "Mini", tamano: "pequeno" });
flow = conPlanoCorto(flow, { que: "…", porque: "…", como: "…" });
transicionar(flow, "codigo"); // ok: atajo con plano corto
```

## Qué falta para que sea barrera de verdad

Hoy el módulo es la regla escrita en código y comprobable, pero **nadie lo
impone todavía** en el bucle del agente: no hay persistencia del estado por
tarea, ni superficie MCP/CLI, ni un gancho que rechace escribir código
cuando `puedeCodificar` devuelve bloqueos. Esa integración es el paso
siguiente y conviene auditarla antes (ver `docs/auditoria-flujo-spec.md`):
dónde vive el estado, quién declara el tamaño del cambio (si lo declara
quien programa, todo será «pequeño») y cómo se evita que la puerta se vuelva
ceremonia que se rellena a posteriori.
