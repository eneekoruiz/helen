/**
 * Flujo spec-driven tipo Spec Kit para HELEN.
 *
 * Regla de Eneko (2026-12-31): antes de programar, plano/especificación y
 * preguntas. Flujo siempre:
 *
 *   especificación (qué y por qué) → preguntas que falten → plan técnico
 *   → tareas → código → auditoría contra la especificación
 *
 * Nada de tirar código a lo loco sin plano; en cambios pequeños, plano corto
 * en el mismo turno, sin ceremonia que bloquee.
 *
 * Este módulo es puro (sin E/S ni dependencias): modela el estado del flujo,
 * las puertas entre estados y las plantillas Markdown. No ejecuta código ni
 * escribe archivos; quien lo integre (bucle del agente, CLI, MCP) decide cómo
 * persistir el estado y cómo impedir de verdad la escritura de código cuando
 * `puedeCodificar` devuelve bloqueos. Hasta esa integración, la puerta es una
 * comprobación explícita, no una barrera física: ver docs/FLUJO-SPEC.md.
 */

export type SpecFlowState =
  | "especificacion"
  | "preguntas"
  | "plan"
  | "tareas"
  | "codigo"
  | "auditoria"
  | "cerrado";

export type SpecFlowSize = "pequeno" | "normal";

export const SPEC_FLOW_STATES: readonly SpecFlowState[] = [
  "especificacion",
  "preguntas",
  "plan",
  "tareas",
  "codigo",
  "auditoria",
  "cerrado",
];

export interface Spec {
  /** Qué se quiere conseguir, en una o dos frases. */
  que: string;
  /** Por qué hace falta; sin esto la especificación no está completa. */
  porque: string;
  /** Criterios de aceptación comprobables, al menos uno. */
  criterios: string[];
  /** Fuera de alcance explícito, para no crecer a escondidas. */
  fueraDeAlcance?: string[];
}

export interface PlanoCorto {
  que: string;
  porque: string;
  como: string;
}

export interface Pregunta {
  id: string;
  texto: string;
  /** Una pregunta bloqueante sin responder impide pasar a código. */
  bloqueante: boolean;
  respuesta?: string;
}

export interface Plan {
  enfoque: string;
  pasos: string[];
  riesgos?: string[];
}

export interface Tarea {
  id: string;
  titulo: string;
  hecha: boolean;
}

export interface Hallazgo {
  id: string;
  texto: string;
  bloqueante: boolean;
  resuelto: boolean;
}

export interface Auditoria {
  /** Contra qué especificación (o plano corto) se auditó. */
  contraSpec: string;
  hallazgos: Hallazgo[];
  veredicto: "aprobado" | "cambios";
}

export interface Transicion {
  de: SpecFlowState;
  a: SpecFlowState;
  at: string;
  motivo?: string;
}

export interface SpecFlow {
  id: string;
  titulo: string;
  tamano: SpecFlowSize;
  estado: SpecFlowState;
  spec?: Spec;
  planoCorto?: PlanoCorto;
  preguntas: Pregunta[];
  plan?: Plan;
  tareas: Tarea[];
  auditoria?: Auditoria;
  historial: Transicion[];
}

export type ResultadoTransicion =
  | { ok: true; flow: SpecFlow }
  | { ok: false; bloqueos: string[] };

function noVacio(valor: string | undefined): boolean {
  return typeof valor === "string" && valor.trim().length > 0;
}

function listaUtil(valores: string[] | undefined): boolean {
  return Array.isArray(valores) && valores.some((v) => noVacio(v));
}

export function specCompleta(spec: Spec | undefined): boolean {
  return (
    spec !== undefined &&
    noVacio(spec.que) &&
    noVacio(spec.porque) &&
    listaUtil(spec.criterios)
  );
}

export function planoCortoCompleto(plano: PlanoCorto | undefined): boolean {
  return (
    plano !== undefined &&
    noVacio(plano.que) &&
    noVacio(plano.porque) &&
    noVacio(plano.como)
  );
}

export function preguntasBloqueantesSinResponder(flow: SpecFlow): Pregunta[] {
  return flow.preguntas.filter((p) => p.bloqueante && !noVacio(p.respuesta));
}

export function crearSpecFlow(input: {
  id: string;
  titulo: string;
  tamano?: SpecFlowSize;
  spec?: Spec;
  planoCorto?: PlanoCorto;
}): SpecFlow {
  if (!noVacio(input.id)) throw new Error("specFlow: id vacío");
  if (!noVacio(input.titulo)) throw new Error("specFlow: título vacío");
  return {
    id: input.id.trim(),
    titulo: input.titulo.trim(),
    tamano: input.tamano ?? "normal",
    estado: "especificacion",
    spec: input.spec,
    planoCorto: input.planoCorto,
    preguntas: [],
    tareas: [],
    historial: [],
  };
}

/** Helpers inmutables: devuelven un flujo nuevo, nunca mutan el recibido. */
export function conSpec(flow: SpecFlow, spec: Spec): SpecFlow {
  return { ...flow, spec };
}

export function conPlanoCorto(flow: SpecFlow, planoCorto: PlanoCorto): SpecFlow {
  return { ...flow, planoCorto };
}

export function conPlan(flow: SpecFlow, plan: Plan): SpecFlow {
  return { ...flow, plan };
}

export function conAuditoria(flow: SpecFlow, auditoria: Auditoria): SpecFlow {
  return { ...flow, auditoria };
}

export function anadirPregunta(flow: SpecFlow, pregunta: Pregunta): SpecFlow {
  if (!noVacio(pregunta.id) || !noVacio(pregunta.texto)) {
    throw new Error("specFlow: pregunta sin id o sin texto");
  }
  if (flow.preguntas.some((p) => p.id === pregunta.id)) {
    throw new Error(`specFlow: pregunta duplicada «${pregunta.id}»`);
  }
  return { ...flow, preguntas: [...flow.preguntas, pregunta] };
}

export function responderPregunta(
  flow: SpecFlow,
  id: string,
  respuesta: string,
): SpecFlow {
  if (!noVacio(respuesta)) throw new Error("specFlow: respuesta vacía");
  if (!flow.preguntas.some((p) => p.id === id)) {
    throw new Error(`specFlow: pregunta desconocida «${id}»`);
  }
  return {
    ...flow,
    preguntas: flow.preguntas.map((p) =>
      p.id === id ? { ...p, respuesta: respuesta.trim() } : p,
    ),
  };
}

export function anadirTarea(
  flow: SpecFlow,
  tarea: { id: string; titulo: string },
): SpecFlow {
  if (!noVacio(tarea.id) || !noVacio(tarea.titulo)) {
    throw new Error("specFlow: tarea sin id o sin título");
  }
  if (flow.tareas.some((t) => t.id === tarea.id)) {
    throw new Error(`specFlow: tarea duplicada «${tarea.id}»`);
  }
  return {
    ...flow,
    tareas: [...flow.tareas, { id: tarea.id, titulo: tarea.titulo, hecha: false }],
  };
}

export function completarTarea(flow: SpecFlow, id: string): SpecFlow {
  if (!flow.tareas.some((t) => t.id === id)) {
    throw new Error(`specFlow: tarea desconocida «${id}»`);
  }
  return {
    ...flow,
    tareas: flow.tareas.map((t) => (t.id === id ? { ...t, hecha: true } : t)),
  };
}

/**
 * La puerta principal: motivos por los que todavía no se puede programar.
 * Lista vacía = se puede pasar a código.
 *
 * - Cambio normal: especificación completa (qué, por qué y criterios),
 *   ninguna pregunta bloqueante sin responder, plan técnico y tareas.
 * - Cambio pequeño: basta el plano corto (qué, por qué y cómo) en el mismo
 *   turno. Pero si alguien declaró una pregunta bloqueante, sigue bloqueando
 *   hasta responderla: el atajo no tapa una duda ya detectada.
 */
export function bloqueosParaCodigo(flow: SpecFlow): string[] {
  const bloqueos: string[] = [];
  const sinResponder = preguntasBloqueantesSinResponder(flow);
  for (const p of sinResponder) {
    bloqueos.push(`pregunta bloqueante sin responder: ${p.id} «${p.texto}»`);
  }
  if (flow.tamano === "pequeno" && planoCortoCompleto(flow.planoCorto)) {
    return bloqueos;
  }
  if (!specCompleta(flow.spec)) {
    bloqueos.push(
      flow.tamano === "pequeno"
        ? "falta el plano corto completo (qué, por qué y cómo) o la especificación completa"
        : "falta la especificación completa (qué, por qué y al menos un criterio)",
    );
  }
  if (!flow.plan || !noVacio(flow.plan.enfoque) || !listaUtil(flow.plan.pasos)) {
    bloqueos.push("falta el plan técnico (enfoque y pasos)");
  }
  if (flow.tareas.length === 0) {
    bloqueos.push("faltan las tareas derivadas del plan");
  }
  return bloqueos;
}

export function puedeCodificar(flow: SpecFlow): boolean {
  return bloqueosParaCodigo(flow).length === 0;
}

function bloqueosParaDestino(flow: SpecFlow, destino: SpecFlowState): string[] {
  switch (destino) {
    case "preguntas":
      return specCompleta(flow.spec) || planoCortoCompleto(flow.planoCorto)
        ? []
        : ["antes de preguntar hace falta la especificación (o el plano corto)"];
    case "plan": {
      const bloqueos: string[] = [];
      if (!specCompleta(flow.spec)) {
        bloqueos.push("falta la especificación completa (qué, por qué y criterios)");
      }
      for (const p of preguntasBloqueantesSinResponder(flow)) {
        bloqueos.push(`pregunta bloqueante sin responder: ${p.id} «${p.texto}»`);
      }
      return bloqueos;
    }
    case "tareas":
      return flow.plan && noVacio(flow.plan.enfoque) && listaUtil(flow.plan.pasos)
        ? []
        : ["antes de las tareas hace falta el plan técnico (enfoque y pasos)"];
    case "codigo":
      return bloqueosParaCodigo(flow);
    case "auditoria": {
      if (flow.tamano === "pequeno" && planoCortoCompleto(flow.planoCorto)) {
        return [];
      }
      const pendientes = flow.tareas.filter((t) => !t.hecha);
      return pendientes.length === 0 && flow.tareas.length > 0
        ? []
        : [
            `quedan tareas sin hacer: ${pendientes.map((t) => t.id).join(", ") || "ninguna tarea definida"}`,
          ];
    }
    case "cerrado": {
      const bloqueos: string[] = [];
      if (!flow.auditoria) {
        bloqueos.push("falta la auditoría contra la especificación");
      } else {
        if (flow.auditoria.veredicto !== "aprobado") {
          bloqueos.push("la auditoría pide cambios, no está aprobada");
        }
        for (const h of flow.auditoria.hallazgos) {
          if (h.bloqueante && !h.resuelto) {
            bloqueos.push(`hallazgo bloqueante sin resolver: ${h.id} «${h.texto}»`);
          }
        }
      }
      return bloqueos;
    }
    case "especificacion":
      return [];
  }
}

/**
 * Avanza (o retrocede para rehacer) el flujo si la puerta del destino lo
 * permite. El orden normal es de uno en uno; las únicas excepciones:
 * - cambio pequeño con plano corto: especificación → código directamente;
 * - desde código/auditoría se puede volver a un estado anterior para rehacer
 *   (la auditoría que pide cambios no es un callejón sin salida);
 * - «cerrado» es terminal.
 */
export function transicionar(
  flow: SpecFlow,
  destino: SpecFlowState,
  opts?: { at?: string; motivo?: string },
): ResultadoTransicion {
  const de = SPEC_FLOW_STATES.indexOf(flow.estado);
  const a = SPEC_FLOW_STATES.indexOf(destino);
  if (flow.estado === "cerrado") {
    return { ok: false, bloqueos: ["el flujo está cerrado; crea uno nuevo"] };
  }
  if (destino === flow.estado) {
    return { ok: false, bloqueos: [`ya está en «${destino}»`] };
  }
  const atajoPequeno =
    flow.tamano === "pequeno" &&
    flow.estado === "especificacion" &&
    destino === "codigo" &&
    planoCortoCompleto(flow.planoCorto);
  const retroceso =
    a < de && (flow.estado === "codigo" || flow.estado === "auditoria");
  if (!atajoPequeno && !retroceso && a !== de + 1) {
    return {
      ok: false,
      bloqueos: [
        `no se puede saltar de «${flow.estado}» a «${destino}»: el flujo es ${SPEC_FLOW_STATES.join(" → ")}`,
      ],
    };
  }
  const bloqueos = retroceso ? [] : bloqueosParaDestino(flow, destino);
  if (bloqueos.length > 0) return { ok: false, bloqueos };
  return {
    ok: true,
    flow: {
      ...flow,
      estado: destino,
      historial: [
        ...flow.historial,
        {
          de: flow.estado,
          a: destino,
          at: opts?.at ?? new Date().toISOString(),
          motivo: opts?.motivo,
        },
      ],
    },
  };
}

/** Problemas estructurales del estado (ids duplicados, textos vacíos…). */
export function validarSpecFlow(flow: SpecFlow): string[] {
  const problemas: string[] = [];
  const ids = (valores: string[], que: string): void => {
    const vistos = new Set<string>();
    for (const id of valores) {
      if (!noVacio(id)) problemas.push(`${que} con id vacío`);
      if (vistos.has(id)) problemas.push(`${que} duplicado: «${id}»`);
      vistos.add(id);
    }
  };
  ids(flow.preguntas.map((p) => p.id), "pregunta");
  ids(flow.tareas.map((t) => t.id), "tarea");
  if (flow.auditoria) ids(flow.auditoria.hallazgos.map((h) => h.id), "hallazgo");
  for (const p of flow.preguntas) {
    if (!noVacio(p.texto)) problemas.push(`pregunta «${p.id}» sin texto`);
  }
  for (const t of flow.tareas) {
    if (!noVacio(t.titulo)) problemas.push(`tarea «${t.id}» sin título`);
  }
  return problemas;
}

/* ------------------------------------------------------------------ */
/* Plantillas Markdown (las mismas que viven en templates/spec/).      */
/* ------------------------------------------------------------------ */

export const PLANTILLA_ESPECIFICACION = `# Especificación: <título>

## Qué
<Qué se quiere conseguir, en una o dos frases.>

## Por qué
<Por qué hace falta. Sin esto no se programa.>

## Criterios de aceptación
- [ ] <Criterio comprobable 1>
- [ ] <Criterio comprobable 2>

## Fuera de alcance
- <Lo que explícitamente no entra>
`;

export const PLANTILLA_PREGUNTAS = `# Preguntas: <título>

Solo las que cambian la acción. Una bloqueante sin responder impide programar.

- [ ] **P1 (bloqueante)** <Pregunta>
  - Respuesta:
- [ ] **P2** <Pregunta no bloqueante>
  - Respuesta:
`;

export const PLANTILLA_PLAN = `# Plan técnico: <título>

## Enfoque
<Cómo se resuelve, en un párrafo.>

## Pasos
1. <Paso>
2. <Paso>

## Riesgos
- <Riesgo y cómo se comprueba>
`;

export const PLANTILLA_TAREAS = `# Tareas: <título>

- [ ] **T1** <Tarea pequeña y comprobable>
- [ ] **T2** <Tarea pequeña y comprobable>
`;

export const PLANTILLA_PLANO_CORTO = `# Plano corto: <título>

Cambio pequeño, mismo turno, sin ceremonia que bloquee.

- **Qué:** <qué cambia>
- **Por qué:** <por qué>
- **Cómo:** <cómo, en una frase>
`;

export const PLANTILLA_AUDITORIA = `# Auditoría contra la especificación: <título>

- **Contra:** <especificación o plano corto auditado>
- **Veredicto:** aprobado | cambios

## Hallazgos
- [ ] **H1 (bloqueante)** <Hallazgo y dónde se vio>
- [ ] **H2** <Hallazgo menor>

## Comprobado
- <Qué se ejecutó o se leyó, con resultado>
`;

export function renderResumen(flow: SpecFlow): string {
  const lineas: string[] = [
    `# Flujo spec: ${flow.titulo}`,
    "",
    `- Id: \`${flow.id}\` · Tamaño: ${flow.tamano} · Estado: **${flow.estado}**`,
    "",
    "## Estados",
    ...SPEC_FLOW_STATES.map(
      (s) => `- [${s === flow.estado ? "x" : " "}] ${s}`,
    ),
    "",
  ];
  if (flow.planoCorto) {
    lineas.push(
      "## Plano corto",
      `- Qué: ${flow.planoCorto.que}`,
      `- Por qué: ${flow.planoCorto.porque}`,
      `- Cómo: ${flow.planoCorto.como}`,
      "",
    );
  }
  if (flow.spec) {
    lineas.push(
      "## Especificación",
      `- Qué: ${flow.spec.que}`,
      `- Por qué: ${flow.spec.porque}`,
      ...flow.spec.criterios.map((c) => `- Criterio: ${c}`),
      "",
    );
  }
  if (flow.preguntas.length > 0) {
    lineas.push(
      "## Preguntas",
      ...flow.preguntas.map(
        (p) =>
          `- [${noVacio(p.respuesta) ? "x" : " "}] ${p.id}${p.bloqueante ? " (bloqueante)" : ""}: ${p.texto}` +
          (noVacio(p.respuesta) ? `\n  - Respuesta: ${p.respuesta}` : ""),
      ),
      "",
    );
  }
  if (flow.tareas.length > 0) {
    lineas.push(
      "## Tareas",
      ...flow.tareas.map((t) => `- [${t.hecha ? "x" : " "}] ${t.id}: ${t.titulo}`),
      "",
    );
  }
  const bloqueos = bloqueosParaCodigo(flow);
  lineas.push(
    "## Puerta de código",
    ...(bloqueos.length === 0
      ? ["- Sin bloqueos: se puede programar."]
      : bloqueos.map((b) => `- Bloqueo: ${b}`)),
    "",
  );
  return lineas.join("\n");
}
