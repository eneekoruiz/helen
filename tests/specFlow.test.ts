import { describe, expect, it } from "vitest";
import {
  anadirPregunta,
  anadirTarea,
  bloqueosParaCodigo,
  completarTarea,
  conAuditoria,
  conPlan,
  conPlanoCorto,
  conSpec,
  crearSpecFlow,
  PLANTILLA_AUDITORIA,
  PLANTILLA_ESPECIFICACION,
  PLANTILLA_PLANO_CORTO,
  puedeCodificar,
  renderResumen,
  responderPregunta,
  transicionar,
  validarSpecFlow,
  type SpecFlow,
} from "../src/assistant/specFlow.js";

const spec = {
  que: "Avisar antes de que caduque una renovación",
  porque: "Sin aviso se paga lo que ya no se usa",
  criterios: ["Avisa 7 días antes", "No avisa dos veces"],
};

function flujoListoParaCodigo(): SpecFlow {
  let flow = crearSpecFlow({ id: "renovaciones", titulo: "Aviso de renovaciones", spec });
  flow = anadirPregunta(flow, {
    id: "P1",
    texto: "¿A qué hora se avisa?",
    bloqueante: true,
  });
  flow = responderPregunta(flow, "P1", "En la tanda de la mañana");
  flow = conPlan(flow, { enfoque: "Cron diario", pasos: ["Leer cargos", "Avisar"] });
  flow = anadirTarea(flow, { id: "T1", titulo: "Leer cargos con fecha" });
  flow = anadirTarea(flow, { id: "T2", titulo: "Enviar el aviso una vez" });
  return flow;
}

describe("specFlow: puerta de código", () => {
  it("sin especificación no se puede programar", () => {
    const flow = crearSpecFlow({ id: "x", titulo: "X" });
    expect(puedeCodificar(flow)).toBe(false);
    expect(bloqueosParaCodigo(flow).join(" ")).toContain("especificación");
  });

  it("una pregunta bloqueante sin responder impide programar", () => {
    let flow = flujoListoParaCodigo();
    flow = anadirPregunta(flow, {
      id: "P2",
      texto: "¿Qué pasa si ya se canceló?",
      bloqueante: true,
    });
    expect(puedeCodificar(flow)).toBe(false);
    expect(bloqueosParaCodigo(flow).join(" ")).toContain("P2");
    flow = responderPregunta(flow, "P2", "No se avisa");
    expect(puedeCodificar(flow)).toBe(true);
  });

  it("una pregunta no bloqueante sin responder no bloquea", () => {
    const flow = anadirPregunta(flujoListoParaCodigo(), {
      id: "P9",
      texto: "¿Emoji en el aviso?",
      bloqueante: false,
    });
    expect(puedeCodificar(flow)).toBe(true);
  });

  it("sin plan o sin tareas tampoco se programa", () => {
    const soloSpec = crearSpecFlow({ id: "x", titulo: "X", spec });
    const bloqueos = bloqueosParaCodigo(soloSpec).join(" ");
    expect(bloqueos).toContain("plan técnico");
    expect(bloqueos).toContain("tareas");
  });

  it("cambio pequeño: el plano corto basta, sin ceremonia", () => {
    const flow = conPlanoCorto(
      crearSpecFlow({ id: "mini", titulo: "Mini", tamano: "pequeno" }),
      { que: "Corregir una tilde", porque: "Se ve mal", como: "Editar el texto" },
    );
    expect(puedeCodificar(flow)).toBe(true);
  });

  it("cambio pequeño sin plano corto completo no pasa", () => {
    const flow = conPlanoCorto(
      crearSpecFlow({ id: "mini", titulo: "Mini", tamano: "pequeno" }),
      { que: "Corregir una tilde", porque: "", como: "Editar" },
    );
    expect(puedeCodificar(flow)).toBe(false);
  });

  it("el atajo pequeño no tapa una pregunta bloqueante ya declarada", () => {
    let flow = conPlanoCorto(
      crearSpecFlow({ id: "mini", titulo: "Mini", tamano: "pequeno" }),
      { que: "Cambiar la hora", porque: "Molesta", como: "Editar la constante" },
    );
    flow = anadirPregunta(flow, {
      id: "P1",
      texto: "¿La hora nueva la confirmó Eneko?",
      bloqueante: true,
    });
    expect(puedeCodificar(flow)).toBe(false);
  });
});

describe("specFlow: transiciones", () => {
  it("recorre el flujo entero en orden y deja historial", () => {
    let flow = flujoListoParaCodigo();
    for (const destino of ["preguntas", "plan", "tareas", "codigo"] as const) {
      const r = transicionar(flow, destino, { at: "2026-12-31T15:00:00Z" });
      expect(r.ok).toBe(true);
      if (r.ok) flow = r.flow;
    }
    flow = completarTarea(completarTarea(flow, "T1"), "T2");
    const aAuditoria = transicionar(flow, "auditoria");
    expect(aAuditoria.ok).toBe(true);
    if (!aAuditoria.ok) return;
    flow = conAuditoria(aAuditoria.flow, {
      contraSpec: "spec renovaciones",
      hallazgos: [],
      veredicto: "aprobado",
    });
    const cierre = transicionar(flow, "cerrado");
    expect(cierre.ok).toBe(true);
    if (cierre.ok) {
      expect(cierre.flow.estado).toBe("cerrado");
      expect(cierre.flow.historial).toHaveLength(6);
    }
  });

  it("no deja saltar estados en un cambio normal", () => {
    const flow = flujoListoParaCodigo();
    const r = transicionar(flow, "codigo");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.bloqueos.join(" ")).toContain("saltar");
  });

  it("cambio pequeño con plano corto salta directo a código", () => {
    const flow = conPlanoCorto(
      crearSpecFlow({ id: "mini", titulo: "Mini", tamano: "pequeno" }),
      { que: "Q", porque: "P", como: "C" },
    );
    expect(transicionar(flow, "codigo").ok).toBe(true);
  });

  it("a plan no se pasa con preguntas bloqueantes abiertas", () => {
    let flow = crearSpecFlow({ id: "x", titulo: "X", spec });
    flow = anadirPregunta(flow, { id: "P1", texto: "¿?", bloqueante: true });
    const aPreguntas = transicionar(flow, "preguntas");
    expect(aPreguntas.ok).toBe(true);
    if (!aPreguntas.ok) return;
    const aPlan = transicionar(aPreguntas.flow, "plan");
    expect(aPlan.ok).toBe(false);
  });

  it("a auditoría no se pasa con tareas sin hacer", () => {
    let flow = flujoListoParaCodigo();
    for (const destino of ["preguntas", "plan", "tareas", "codigo"] as const) {
      const r = transicionar(flow, destino);
      if (r.ok) flow = r.flow;
    }
    const r = transicionar(flow, "auditoria");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.bloqueos.join(" ")).toContain("T1");
  });

  it("cerrar exige auditoría aprobada sin hallazgos bloqueantes", () => {
    let flow = flujoListoParaCodigo();
    for (const destino of ["preguntas", "plan", "tareas", "codigo"] as const) {
      const r = transicionar(flow, destino);
      if (r.ok) flow = r.flow;
    }
    flow = completarTarea(completarTarea(flow, "T1"), "T2");
    const aAuditoria = transicionar(flow, "auditoria");
    if (!aAuditoria.ok) throw new Error("debía pasar a auditoría");
    expect(transicionar(aAuditoria.flow, "cerrado").ok).toBe(false);
    const conCambios = conAuditoria(aAuditoria.flow, {
      contraSpec: "spec",
      hallazgos: [{ id: "H1", texto: "Avisa dos veces", bloqueante: true, resuelto: false }],
      veredicto: "cambios",
    });
    const r = transicionar(conCambios, "cerrado");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.bloqueos.join(" ")).toContain("H1");
    // Y desde auditoría se puede volver a código para rehacer.
    expect(transicionar(conCambios, "codigo").ok).toBe(true);
  });

  it("cerrado es terminal y no se transiciona al mismo estado", () => {
    const flow = crearSpecFlow({ id: "x", titulo: "X", spec });
    expect(transicionar(flow, "especificacion").ok).toBe(false);
  });
});

describe("specFlow: estructura y plantillas", () => {
  it("los helpers no mutan el flujo original", () => {
    const flow = crearSpecFlow({ id: "x", titulo: "X" });
    const conLaSpec = conSpec(flow, spec);
    expect(flow.spec).toBeUndefined();
    expect(conLaSpec.spec).toEqual(spec);
  });

  it("rechaza ids duplicados y desconocidos", () => {
    const flow = anadirTarea(crearSpecFlow({ id: "x", titulo: "X", spec }), {
      id: "T1",
      titulo: "Una",
    });
    expect(() => anadirTarea(flow, { id: "T1", titulo: "Otra" })).toThrow();
    expect(() => completarTarea(flow, "T9")).toThrow();
    expect(() => responderPregunta(flow, "P9", "sí")).toThrow();
  });

  it("validarSpecFlow caza duplicados en un estado cargado a mano", () => {
    const flow: SpecFlow = {
      ...crearSpecFlow({ id: "x", titulo: "X", spec }),
      tareas: [
        { id: "T1", titulo: "Una", hecha: false },
        { id: "T1", titulo: "", hecha: false },
      ],
    };
    const problemas = validarSpecFlow(flow).join(" ");
    expect(problemas).toContain("duplicado");
    expect(problemas).toContain("sin título");
  });

  it("las plantillas y el resumen son Markdown utilizable", () => {
    expect(PLANTILLA_ESPECIFICACION).toContain("## Por qué");
    expect(PLANTILLA_PLANO_CORTO).toContain("**Cómo:**");
    expect(PLANTILLA_AUDITORIA).toContain("Veredicto");
    const resumen = renderResumen(flujoListoParaCodigo());
    expect(resumen).toContain("Estado: **especificacion**");
    expect(resumen).toContain("Sin bloqueos: se puede programar.");
    expect(renderResumen(crearSpecFlow({ id: "x", titulo: "X" }))).toContain("Bloqueo:");
  });
});
