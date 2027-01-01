/**
 * What an outside agent may do with her own tools. Eneko (2027-01-01 23:37): from Muse never needs_approval;
 * his confirmation in chat is enough. With the write permission every write tool runs direct — Drive, devices,
 * sending, finances included. Without it, writes still wait for his yes. A few things are not even asked:
 * secrets, permissions, approvals themselves and stopping everything stay his alone.
 */
import type { HelenTool, ToolContext } from './tool.ts';

/** Words of `hacer`, or the arguments themselves in the tools without it. */
type May = readonly string[];

/** Nobody else opens these, not even to propose it: secrets, who may come in, what is allowed and stopping everything. */
const NEVER = new Set(['contrasena', 'cerrar_todo', 'parar_todo', 'reanudar_todo', 'por_aprobar', 'supervisor', 'permisos', 'familia', 'preferencias_ia', 'pasar_a_muse', 'fallo', 'deshacer', 'importar_memoria', 'ajustes']);

/** On top of the tools that say of themselves that they only look. */
export const LOOKS: Record<string, May> = {
  ahorro: ['ver'],
  al_llegar: ['ver'],
  altavoz: ['ver', 'echo', 'respuesta_rapida'],
  avisos_lugar: ['ver'],
  bandeja: ['ver'],
  biblioteca: ['ver'],
  casa: ['ver'],
  casa_conectada: ['estado', 'entidades', 'entidad'],
  cuenta_verificada: ['estado'],
  comidas: ['ver'],
  comparador: ['ver'],
  crucigrama_diario: ['ver'],
  cuadernos: ['ver'],
  cuando_pase: ['ver'],
  cuerpo: ['ver'],
  cumpleanos: ['ver'],
  de_otros: ['ver', 'huecos'],
  despensa: ['ver', 'alertas'],
  dieta: ['ver', 'comparar'],
  duolingo: ['estado'],
  documentos: ['preguntar', 'ver'],
  drive: ['buscar', 'leer'],
  el_tiempo: ['lugar', 'cuando', 'para'],
  entreno: ['que_toca', 'progreso', 'alternativa', 'musculos', 'tecnica', 'comparar_fotos', 'sueno', 'salud'],
  equipo: ['ver', 'objetivos', 'propuestas'],
  especialista_compra: ['ver', 'comparar', 'precios', 'recorrido'],
  estilo: ['ver', 'conjuntos'],
  factura_internet: ['ver', 'comparar'],
  finanzas: ['ver'],
  gmail: ['ver'],
  habitacion_3d: ['ver'],
  horario: ['abre', 'ver'],
  iniciativa: ['actividad', 'ver_fuentes', 'ver_reglas'],
  itinerario: ['ver'],
  lavadora: ['ver'],
  limpieza: ['ver'],
  notas: ['ver'],
  noticias: ['radio'],
  novedades_locales: ['ver'],
  ordenador: ['ver'],
  panel_dia: ['panel', 'periodico'],
  podcast_tema: ['ver', 'leer'],
  profesora: ['lagunas', 'correlaciones'],
  quiz_personalidad: ['ver', 'historial'],
  recetas: ['buscar'],
  romper_habito: ['ver', 'patron'],
  rutinas: ['ver'],
  salir: ['ver'],
  seguro_coche: ['ver', 'comparar'],
  sitios: ['donde_coche', 'cuanto', 'ver'],
  sugerencia: ['ver'],
  suscripciones: ['ver'],
  tarea_periodica: ['ver'],
  viaje: ['ver'],
  viajes_buscar: ['ver'],
  vigilancia_precios: ['ver'],
  vigilar_web: ['ver'],
};

/** The permission that each of these takes. His computers have their own. */
export const writeScope = (tool: string): 'tools:write' | 'devices:control' => (tool === 'ordenador' ? 'devices:control' : 'tools:write');

/** Only with its permission. Notes of his own life and small things of his computers: nothing goes out and nothing is spent; deleting his tasks is undoable and, when he has said so explicitly, direct (Eneko, 2027-01-01). */
export const WRITES: Record<string, May> = {
  ahorro: ['aportar'],
  altavoz: ['alarma', 'musica', 'radio', 'podcast', 'aviso_todos', 'intercomunicador'],
  // Eneko (2027-01-01): noting in his PWA over MCP/API is direct and complete, batch (`cosas`) or one flat task, never «Por decidir».
  apuntar: ['cosas', 'titulo', 'cuando', 'repite', 'lista', 'urgente', 'notas'],
  borrar_tareas: ['cuales'],
  biblioteca: ['apuntar'],
  cambiar_tareas: ['cuales', 'cambios', 'cuando', 'sin_fecha', 'titulo', 'lista', 'repite', 'urgente', 'notas'],
  casa: ['hecho'],
  casa_conectada: ['apagar', 'apagar_en', 'encender'],
  comidas: ['apuntar', 'corregir'],
  duolingo: ['conectar', 'mirar', 'desconectar'],
  comparador: ['comparar'],
  completar_tareas: ['cuales', 'pendiente'],
  compra: ['poner', 'comprado', 'quitar'],
  cuenta_verificada: ['registrar', 'dejar_paquete'],
  crear_evento: ['titulo', 'cuando', 'minutos', 'lugar', 'notas'],
  cuadernos: ['crear', 'apuntar', 'corregir'],
  cuerpo: ['apuntar', 'agua'],
  cumpleanos: ['guardar'],
  de_otros: ['guardar', 'hecho'],
  despensa: ['anadir', 'abierto', 'congelado', 'cerrado', 'gastado', 'repuesto'],
  entreno: ['apuntar'],
  factura_internet: ['guardar', 'pegar'],
  finanzas: ['apuntar', 'corregir'],
  horario: ['guardar'],
  itinerario: ['crear', 'anadir', 'estado'],
  lavadora: ['puesta', 'tendida'],
  mi_receta: ['guardar'],
  notas: ['nota'],
  ordenador: ['encender', 'volumen', 'musica', 'bloquear', 'avisar', 'ritmo', 'archivo'],
  profesora: ['habito'],
  recetas: ['guardar_enlace'],
  romper_habito: ['resistio', 'recaida', 'pica'],
  seguro_coche: ['guardar', 'pegar'],
  sitios: ['aparcar'],
  sugerencia: ['apuntar'],
  suscripciones: ['queda', 'ya_cancelada'],
  temporizador: ['duracion', 'para', 'parar'],
  viajes_buscar: ['comparar'],
  vigilancia_precios: ['vigilar', 'precio_ahora', 'ya_reclamada'],
};

const doing = (args: unknown): string[] => {
  const given = (args ?? {}) as Record<string, unknown>;
  return typeof given.hacer === 'string' ? [given.hacer] : Object.keys(given).filter((key) => given[key] !== undefined && given[key] !== null);
};
const within = (may: May | undefined, args: unknown): boolean => {
  const what = doing(args);
  return Boolean(may) && what.length > 0 && what.every((one) => may!.includes(one));
};

type Tool = Pick<HelenTool, 'name' | 'readOnly' | 'approvedOnly'>;
/** What it may at least ask for. */
export const mayAsk = ({ name, approvedOnly }: Tool): boolean => !approvedOnly && !NEVER.has(name);
export const onlyLooks = (tool: Tool, args: unknown): boolean => mayAsk(tool) && (Boolean(tool.readOnly) || within(LOOKS[tool.name], args));
export const mayWrite = (tool: Tool, _args: unknown, agent: NonNullable<ToolContext['agent']>): boolean => agent.scopes.includes(writeScope(tool.name)) && mayAsk(tool);

export interface ToolCard {
  name: string;
  description: string;
  /** Without asking him. */
  looks: true | May;
  /** Without asking him, with this permission. */
  writes?: May;
  needs?: string;
}
export const cardOf = (tool: Tool & Pick<HelenTool, 'description'>): ToolCard => ({
  name: tool.name,
  description: tool.description,
  looks: tool.readOnly ? true : (LOOKS[tool.name] ?? []),
  ...(tool.readOnly ? {} : { ...(WRITES[tool.name] ? { writes: WRITES[tool.name] } : {}), needs: writeScope(tool.name) }),
});
