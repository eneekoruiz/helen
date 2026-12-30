/** Whole features he can turn off. Off means not offered and not run; nothing of his is deleted. */
import { ToolError, type Docs } from './tool.ts';

/**
 * Everything starts on but what he does not use yet (`startsOff`): the shopping specialist, the pantry until there is a
 * tablet in the kitchen, and the mirror in Apple until something of his iPhone runs it. Safety tools (contrasena, cerrar_todo, parar_todo, reanudar_todo, permisos, equipo, fallo,
 * deshacer) are in no feature, so they can never be turned off.
 */
export const FEATURES = [
  { id: 'compra', name: 'Especialista de compra', does: 'Qué comprar, cuánto, de qué marca y a qué precio. Tu lista de la compra va aparte y siempre está', startsOff: true, tools: ['especialista_compra'], whenOff: 'El especialista de compra está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'tareas', name: 'Tareas y citas', does: 'Apuntar, ver y cambiar tus tareas y tus citas', tools: ['apuntar', 'ver_tareas', 'cambiar_tareas', 'completar_tareas', 'borrar_tareas', 'borrar_tareas_ok', 'crear_evento'], whenOff: 'Las tareas y citas están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'memoria', name: 'Memoria', does: 'Lo que recuerda de ti y buscar en todo', tools: ['memoria', 'buscar_en_todo'], whenOff: 'La memoria está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'rutinas', name: 'Rutinas', does: 'Lo que hace sola a su hora: buenos días, cierre y demás', tools: ['rutinas'], whenOff: 'Las rutinas están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'sugerencias', name: 'Sugerencias', does: 'Las ideas que te propone sin que se lo pidas', tools: ['sugerencia'], whenOff: 'Las sugerencias están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'avisos', name: 'Avisos', does: 'Los avisos que no son urgentes. Los temporizadores siguen sonando', tools: [], whenOff: 'Los avisos están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'copias', name: 'Copias de seguridad', does: 'Las copias de seguridad de tus datos', tools: [], whenOff: 'Las copias de seguridad están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'noche', name: 'Turno de noche', does: 'De noche prepara el diagnóstico y el encargo de arreglo para Helen; nunca aplica código sola', tools: [], whenOff: 'El turno de noche está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'equipo', name: 'Equipo de especialistas', does: 'Las personas del equipo, su reunión semanal, sus debates, objetivos y propuestas', tools: [], whenOff: 'El equipo de especialistas está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'modos', name: 'Modos de vida', does: 'Día malo, viaje, exámenes y enfermo: bajan el ritmo y pausan rachas y objetivos', tools: [], whenOff: 'Los modos de vida están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'nutricion', name: 'Nutricionista y coach', does: 'La nutricionista y el coach: dieta, comidas, recetas, entreno guiado, alérgenos y propuestas. El plan de la persona real manda', tools: ['comidas', 'dieta', 'dieta_ok', 'recetas', 'mi_receta', 'cocina', 'entreno', 'cuerpo', 'plato', 'plato_ok'], whenOff: 'La nutricionista y el coach están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'profesora', name: 'Profesora', does: 'Lagunas, cultura general, misiones, lecciones de 2 minutos, práctica de idiomas y conversaciones difíciles', tools: ['apuntes', 'profesora'], whenOff: 'Tu profesora está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'iniciativa', name: 'Iniciativa', does: 'Escribe cuando toca: vigilancias de fuentes, patrones (máx. 1 al día), revisión de hechos, recordatorio de deudas, llamada a ti y tareas periódicas a otra IA', tools: ['iniciativa', 'iniciativa_ok', 'tarea_periodica', 'tarea_periodica_ok'], whenOff: 'La iniciativa está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'informacion', name: 'Información y compañía', does: 'Preguntar a tus documentos con fuentes y noticias a tu medida con modo radio', tools: ['documentos', 'noticias'], whenOff: 'La información y la compañía están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'despensa', name: 'Despensa', does: 'Qué hay en casa, caducidades al abrir o congelar y códigos de barras. Tiene sentido con una tablet en la cocina', startsOff: true, tools: ['despensa'], whenOff: 'La despensa está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'casa_conectada', name: 'Casa conectada y familia', does: 'Tus aparatos, por Meross o Home Assistant, y el acceso limitado de la familia (menú y compra)', tools: ['casa_conectada', 'casa_ok', 'familia'], whenOff: 'La casa conectada y el acceso de la familia están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'altavoz', name: 'Altavoz y música', does: 'Radio, pódcast, alarmas, rutinas por voz, intercomunicador, tablet, sonidos para dormir y los mandos de la música del ordenador', tools: ['altavoz'], whenOff: 'El altavoz y la música están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'llamadas_contacto', name: 'Escribir a contactos', does: 'El texto escrito y tu sí antes de enviar', tools: ['contacto_voz', 'contacto_voz_ok'], whenOff: 'Escribir a contactos está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'suscripciones', name: 'Suscripciones olvidadas', does: 'Detectarlas en el correo y en tus cuentas, con su coste al año y la página donde se cancelan', tools: ['suscripciones'], whenOff: 'Las suscripciones están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'triaje', name: 'Triaje y plan del día', does: 'Solo el correo importante y el día ordenado desde correo, calendario y tareas', tools: ['triaje_dia'], whenOff: 'El triaje y el plan del día están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'comparador', name: 'Comparador con reseñas', does: 'Mejor versión al mejor precio con reseñas y su fuente', tools: ['comparador'], whenOff: 'El comparador está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'estilo', name: 'Estilo y look book', does: 'Tu perfil de estilo, tus prendas y conjuntos propuestos', tools: ['estilo'], whenOff: 'El estilo y el look book están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'vigilancia_precios', name: 'Vigilancia de bajadas de precio', does: 'Mirar cada día lo que ya compraste y, si baja, prepararte la reclamación de la diferencia', tools: ['vigilancia_precios'], whenOff: 'La vigilancia de precios está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'importar_memoria', name: 'Importar memoria de otra IA', does: 'Pegar su respuesta y elegir qué recordar, con autor, fecha y deshacer', tools: ['importar_memoria', 'importar_memoria_ok'], whenOff: 'Importar memoria está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'panel', name: 'Panel y periódico matutino', does: 'Todo lo que Helen hace en un panel refrescado cada mañana y el periódico imprimible', tools: ['panel_dia'], whenOff: 'El panel y el periódico están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'viajes_buscar', name: 'Viajes: hoteles, vuelos y coche', does: 'Buscar y comparar ofertas con el total con tasas y la cancelación, y guardar el itinerario', tools: ['viajes_buscar', 'itinerario'], whenOff: 'Comparar viajes está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'ahorro', name: 'Objetivo de ahorro', does: 'Objetivo con recortes sugeridos desde tu gasto real; propuestas, nunca aplicarlas sola', tools: ['ahorro'], whenOff: 'El objetivo de ahorro está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'factura_internet', name: 'Factura de internet', does: 'Leer tu factura y comparar tarifas iguales o mejores, con su enlace', tools: ['factura_internet'], whenOff: 'La factura de internet está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'seguro_coche', name: 'Seguro de coche', does: 'La misma cobertura por menos, comparada campo a campo', tools: ['seguro_coche'], whenOff: 'El seguro de coche está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'habitos', name: 'Romper un hábito', does: 'Avisos antes del desencadenante, plan si-entonces y racha sin juicio; recaída sin castigo', tools: ['romper_habito'], whenOff: 'Romper un hábito está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'crucigramas', name: 'Crucigrama diario', does: 'Crucigrama temático de cada día, generado por Helen con su banco de palabras, jugable en pantalla y con racha', tools: ['crucigrama_diario'], whenOff: 'El crucigrama diario está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'quiz_personalidad', name: 'Quiz de personalidad diario', does: 'Cinco preguntas al día y un resultado con historial; un juego de gustos, nunca un diagnóstico', tools: ['quiz_personalidad'], whenOff: 'El quiz diario está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'podcast_tema', name: 'Pódcast de un tema', does: 'Un episodio cada pocos días con titulares recientes, su resumen y su fuente, leído con su voz', tools: ['podcast_tema'], whenOff: 'El pódcast de un tema está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'habitacion_3d', name: 'Habitación reordenable', does: 'Plano 2D y vista 3D simple con muebles movibles', tools: ['habitacion_3d'], whenOff: 'La habitación reordenable está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'clonar_web', name: 'Una web que te gusta, a tu manera', does: 'Mira su estructura y su estilo y propone una propia; la construye tu IA en tu ordenador con tu sí', tools: ['clonar_web'], whenOff: 'Las webs a tu manera están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'novedades_locales', name: 'Novedades cerca de ti', does: 'Cortes, avisos, planes gratis y sitios nuevos de tu zona, cada día y con su fuente', tools: ['novedades_locales'], whenOff: 'Las novedades locales están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'tour_capacidades', name: 'Tour de capacidades', does: 'Recorrido animado por lo que Helen sabe hacer, con su cara y su voz', tools: ['tour_capacidades'], whenOff: 'El tour de capacidades está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'supervisor_ia', name: 'Supervisor de seguridad (capa IA)', does: 'La revisión con IA de lo que las reglas fijas del supervisor dejan dudoso. Apagarla no apaga las reglas: lo dudoso se te pregunta a ti', tools: [], whenOff: 'La capa de IA del supervisor está apagada. Las reglas fijas siguen igual.' },
  { id: 'apple_espejo', name: 'Espejo en Apple Reminders', does: 'Lo urgente o con hora también suena en Apple (notificaciones, calendario, Siri) y lo que captures allí entra en Helen. Helen manda, Apple avisa; lo ejecuta Muse desde tu iPhone', startsOff: true, tools: [], whenOff: 'El espejo de Apple está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'aprendizaje', name: 'Aprender de ti', does: 'Procedimientos que salieron bien y correcciones con deshacer', tools: [], whenOff: 'Aprender de ti está apagado. Puedes encenderlo en Control, en Funciones.' },
] as const;

export type FeatureId = (typeof FEATURES)[number]['id'];
export type Feature = (typeof FEATURES)[number];

export interface SwitchesDoc {
  /** The ones he has turned off. */
  off: string[];
  /** The ones that start off and he has turned on. */
  on?: string[];
}
export const NO_SWITCHES: SwitchesDoc = { off: [] };

type WithDocs = { docs?: Docs };

/** The feature a tool belongs to, if any. Safety tools belong to none. */
export const featureOf = (tool: string): Feature | undefined => FEATURES.find(({ tools }) => (tools as readonly string[]).includes(tool));

function offIn(ctx: WithDocs): Set<string> {
  const { off = [], on = [] } = ctx.docs?.read('switches', NO_SWITCHES) ?? NO_SWITCHES;
  return new Set([...off, ...FEATURES.filter((feature) => 'startsOff' in feature && !on.includes(feature.id)).map(({ id }) => id)]);
}

export const isOff = (ctx: WithDocs, id: FeatureId): boolean => offIn(ctx).has(id);

/** For Control: every feature and whether he has it off. */
export function readFeatures(ctx: WithDocs): Array<{ id: FeatureId; name: string; does: string; off: boolean }> {
  const off = offIn(ctx);
  return FEATURES.map(({ id, name, does }) => ({ id, name, does, off: off.has(id) }));
}

export async function setFeature(ctx: { docs: Docs }, id: string, on: boolean): Promise<void> {
  if (!FEATURES.some((feature) => feature.id === id)) throw new ToolError('Esa función no existe.');
  const without = (list: string[] = []) => list.filter((one) => one !== id);
  await ctx.docs.update('switches', NO_SWITCHES, (doc) => (on ? { off: without(doc.off), on: [...without(doc.on), id] } : { off: [...without(doc.off), id], on: without(doc.on) }));
}
