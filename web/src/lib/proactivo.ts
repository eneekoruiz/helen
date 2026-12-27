/**
 * Motor proactivo con contexto y herramientas reutilizables.
 * Idea de partida (asistentes proactivos tipo Xiaoda y conversores de tareas
 * recurrentes en herramientas, tipo Dazi/Miaoda): rehacerla desde cero con
 * las reglas de Eneko. Nada de gastar, enviar, borrar ni publicar sin su sí;
 * cada actuación queda auditada y se cuenta en una línea.
 */
import { hashText, normalizeText, topicWords } from './iniciativa.ts';
import { decideRoute, type CapabilityStatus } from './routing.ts';

// ------------------------------------------------------------ tareas en curso

export type ProactiveRisk = 'leer' | 'preparar' | 'gastar' | 'enviar' | 'borrar' | 'publicar';
export type ProactiveState = 'en_curso' | 'esperando_contexto' | 'esperando_si' | 'delegada_claude' | 'hecha' | 'parada';
export type Presence = 'casa' | 'fuera' | 'desconocida';

export interface ProactiveTask {
  id: string;
  title: string;
  /** Qué haría al actuar, en una frase. */
  action: string;
  risk: ProactiveRisk;
  state: ProactiveState;
  /** conectado = lo hace Helen de Muse; local = su Helen; respaldo = gratis local si Muse no puede. */
  status: CapabilityStatus;
  /** Solo actuar en casa / fuera, si importa. */
  onlyWhen?: 'casa' | 'fuera';
  /** Franja local "HH:MM-HH:MM" en la que puede actuar. */
  window?: string;
  /** No actuar si hay algo en el calendario ahora. */
  notWhenBusy?: boolean;
  /** Cuota estimada de la actuación, % de la ventana. */
  quota?: number;
  /** Cambia el plan: exige contraste entre las dos Helen antes de actuar. */
  changesPlan?: boolean;
  createdAt: string;
  updatedAt: string;
  last?: string;
}

export interface ContextSnapshot {
  now: Date;
  /** Hora local 0-23. */
  hour: number;
  presence: Presence;
  busy: boolean;
  /** Cuota libre estimada, %; null si no se sabe. */
  quotaFree: number | null;
  claudeAvailable: boolean;
  claudeQuotaLow: boolean;
  localAvailable: boolean;
  /** Interruptor de iniciativa encendido. */
  iniciativaOn: boolean;
  /** Modo tranquilo / no molestar activo. */
  quiet: boolean;
}

export type ProactiveDecision =
  | { do: 'actuar'; why: string }
  | { do: 'esperar'; why: string }
  | { do: 'pedir_si'; why: string }
  | { do: 'delegar_claude'; why: string }
  | { do: 'contrastar'; why: string };

const NEEDS_YES: ProactiveRisk[] = ['gastar', 'enviar', 'borrar', 'publicar'];

const inWindow = (window: string, hour: number): boolean => {
  const m = window.match(/^(\d{1,2}):\d{2}-(\d{1,2}):\d{2}$/);
  if (!m) return true;
  const [from, to] = [Number(m[1]), Number(m[2])];
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
};

/** Decide qué toca con una tarea según el contexto. Determinista, sin gastar modelo. */
export function decideProactive(task: ProactiveTask, ctx: ContextSnapshot): ProactiveDecision {
  if (!ctx.iniciativaOn) return { do: 'esperar', why: 'la iniciativa está apagada en Control' };
  if (task.state === 'parada' || task.state === 'hecha') return { do: 'esperar', why: 'ya no está en curso' };
  if (NEEDS_YES.includes(task.risk))
    return { do: 'pedir_si', why: `${task.risk} nunca se hace por iniciativa propia: hace falta tu sí de ese momento` };
  if (task.changesPlan) return { do: 'contrastar', why: 'cambia el plan: contraste entre las dos Helen antes de actuar' };
  const route = decideRoute({ status: task.status, claudeAvailable: ctx.claudeAvailable, claudeQuotaLow: ctx.claudeQuotaLow, localAvailable: ctx.localAvailable });
  if (route.route === 'claude') return { do: 'delegar_claude', why: route.why };
  if (route.route !== 'local') return { do: 'esperar', why: route.why };
  if (ctx.quiet) return { do: 'esperar', why: 'modo tranquilo activo: espera a que pase' };
  if (task.onlyWhen && ctx.presence !== 'desconocida' && ctx.presence !== task.onlyWhen)
    return { do: 'esperar', why: task.onlyWhen === 'casa' ? 'esto se hace en casa y ahora estás fuera' : 'esto se hace fuera y ahora estás en casa' };
  if (task.window && !inWindow(task.window, ctx.hour)) return { do: 'esperar', why: `fuera de su franja (${task.window})` };
  if (task.notWhenBusy && ctx.busy) return { do: 'esperar', why: 'tienes algo en el calendario ahora' };
  if (task.quota && ctx.quotaFree !== null && ctx.quotaFree < task.quota)
    return { do: 'esperar', why: `cuota justa: quedan un ${ctx.quotaFree} % y esto pide un ${task.quota} %` };
  return { do: 'actuar', why: 'contexto favorable y dentro de permisos' };
}

/** Línea de auditoría y de aviso: una sola frase, sin datos sensibles. */
export const auditLine = (task: ProactiveTask, decision: ProactiveDecision, at: string): ProactiveAudit => ({
  id: `aud-${hashText(`${task.id}:${at}:${decision.do}`)}`,
  taskId: task.id,
  at,
  decision: decision.do,
  line: `${task.title}: ${decision.do === 'actuar' ? 'hecho por iniciativa propia' : decision.do.replace('_', ' ')} (${decision.why}).`,
});

export interface ProactiveAudit {
  id: string;
  taskId: string;
  at: string;
  decision: ProactiveDecision['do'];
  line: string;
}

// ------------------------------------------------- herramientas reutilizables

export interface ReusableTool {
  id: string;
  /** Firma de la tarea repetida, sin parámetros. */
  signature: string;
  name: string;
  /** Plantilla con {parametro} donde cambiaba cada vez. */
  template: string;
  params: string[];
  version: number;
  on: boolean;
  /** Veces vista antes de convertirse en herramienta y veces reutilizada después. */
  seen: number;
  reused: number;
  /** Prueba en seco superada al crearla o versionarla. */
  testedAt?: string;
  createdAt: string;
  updatedAt: string;
  last?: string;
}

/** Veces que una tarea debe repetirse para convertirse en herramienta. */
export const PROMOTE_AFTER = 3;

/** Firma estable: palabras del tema, sin números ni fechas, que son parámetros. */
export const taskSignature = (text: string): string =>
  topicWords(text.replace(/\d+/g, ' ')).slice(0, 6).join(' ') || normalizeText(text).slice(0, 60);

/** Plantilla parametrizada: números y textos entre comillas pasan a {valor1}, {valor2}… */
export function parametrize(text: string): { template: string; params: string[] } {
  const params: string[] = [];
  const template = text.replace(/«[^»]+»|"[^"]+"|\d+(?:[.,]\d+)?/g, () => {
    const name = `valor${params.length + 1}`;
    params.push(name);
    return `{${name}}`;
  });
  return { template, params };
}

/** Prueba en seco: la plantilla se rellena con valores de ejemplo y no queda ningún hueco. */
export function testTool(tool: Pick<ReusableTool, 'template' | 'params'>): boolean {
  const filled = tool.params.reduce((text, param) => text.replaceAll(`{${param}}`, 'ejemplo'), tool.template);
  return filled.trim().length > 0 && !/\{[^}]+\}/.test(filled);
}

/** Rellena la herramienta con valores reales; si falta alguno, no se inventa. */
export function fillTool(tool: ReusableTool, values: Record<string, string>): string | null {
  if (!tool.on) return null;
  let out = tool.template;
  for (const param of tool.params) {
    const value = values[param]?.trim();
    if (!value) return null;
    out = out.replaceAll(`{${param}}`, value);
  }
  return out;
}

export interface ToolRegistry {
  tools: ReusableTool[];
  /** Conteo de firmas vistas aún sin herramienta. */
  seen: Record<string, { count: number; example: string; lastAt: string }>;
}

export const NO_TOOLS: ToolRegistry = { tools: [], seen: {} };

/**
 * Registra una tarea hecha. Si ya hay herramienta para su firma, se reutiliza.
 * Si se repite PROMOTE_AFTER veces, se convierte en herramienta probada y versionada.
 */
export function registerTask(
  registry: ToolRegistry,
  text: string,
  now: string,
  makeId: () => string,
): { registry: ToolRegistry; tool?: ReusableTool; promoted: boolean; reused: boolean } {
  const signature = taskSignature(text);
  const existing = registry.tools.find((tool) => tool.signature === signature);
  if (existing) {
    const tools = registry.tools.map((tool) =>
      tool.id === existing.id ? { ...tool, seen: tool.seen + 1, reused: tool.on ? tool.reused + 1 : tool.reused, updatedAt: now, last: text.slice(0, 200) } : tool,
    );
    return { registry: { ...registry, tools }, tool: tools.find((t) => t.id === existing.id), promoted: false, reused: existing.on };
  }
  const seen = { ...registry.seen, [signature]: { count: (registry.seen[signature]?.count ?? 0) + 1, example: text.slice(0, 300), lastAt: now } };
  if (seen[signature]!.count < PROMOTE_AFTER) return { registry: { ...registry, seen }, promoted: false, reused: false };
  const { template, params } = parametrize(text);
  const tool: ReusableTool = {
    id: makeId(),
    signature,
    name: signature.slice(0, 60),
    template,
    params,
    version: 1,
    on: true,
    seen: seen[signature]!.count,
    reused: 0,
    createdAt: now,
    updatedAt: now,
    last: text.slice(0, 200),
  };
  if (!testTool(tool)) return { registry: { ...registry, seen }, promoted: false, reused: false };
  tool.testedAt = now;
  const { [signature]: _gone, ...restSeen } = seen;
  return { registry: { tools: [...registry.tools, tool], seen: restSeen }, tool, promoted: true, reused: false };
}

/** Nueva versión de una herramienta: misma firma, plantilla nueva probada antes de guardarla. */
export function versionTool(tool: ReusableTool, text: string, now: string): ReusableTool | null {
  const { template, params } = parametrize(text);
  const next = { ...tool, template, params, version: tool.version + 1, updatedAt: now };
  return testTool(next) ? { ...next, testedAt: now } : null;
}
