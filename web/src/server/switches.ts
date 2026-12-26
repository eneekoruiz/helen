/** Whole features he can turn off. Off means not offered and not run; nothing of his is deleted. */
import { ToolError, type Docs } from './tool.ts';

/**
 * Everything starts on, shopping included, so nothing he uses today breaks: he turns it off in Control if he wants.
 * Safety tools (contrasena, cerrar_todo, parar_todo, reanudar_todo, permisos, equipo, fallo, deshacer) are in no feature, so they can never be turned off.
 */
export const FEATURES = [
  { id: 'compra', name: 'Compra', does: 'La lista de la compra y llenar el carro', tools: ['compra', 'llenar_carro', 'llenar_carro_ok', 'especialista_compra'], whenOff: 'La compra está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'tareas', name: 'Tareas y citas', does: 'Apuntar, ver y cambiar tus tareas y tus citas', tools: ['apuntar', 'ver_tareas', 'cambiar_tareas', 'completar_tareas', 'borrar_tareas', 'borrar_tareas_ok', 'crear_evento'], whenOff: 'Las tareas y citas están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'memoria', name: 'Memoria', does: 'Lo que recuerda de ti y buscar en todo', tools: ['memoria', 'buscar_en_todo'], whenOff: 'La memoria está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'rutinas', name: 'Rutinas', does: 'Lo que hace sola a su hora: buenos días, cierre y demás', tools: ['rutinas'], whenOff: 'Las rutinas están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'sugerencias', name: 'Sugerencias', does: 'Las ideas que te propone sin que se lo pidas', tools: ['sugerencia'], whenOff: 'Las sugerencias están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'avisos', name: 'Avisos', does: 'Los avisos que no son urgentes. Los temporizadores siguen sonando', tools: [], whenOff: 'Los avisos están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'copias', name: 'Copias de seguridad', does: 'Las copias de seguridad de tus datos', tools: [], whenOff: 'Las copias de seguridad están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'noche', name: 'Turno de noche', does: 'De noche prepara el diagnóstico y el encargo de arreglo para Helen; nunca aplica código sola', tools: [], whenOff: 'El turno de noche está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'equipo', name: 'Equipo de especialistas', does: 'Las personas del equipo, su reunión semanal, sus debates, objetivos y propuestas', tools: [], whenOff: 'El equipo de especialistas está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'modos', name: 'Modos de vida', does: 'Día malo, viaje, exámenes y enfermo: bajan el ritmo y pausan rachas y objetivos', tools: [], whenOff: 'Los modos de vida están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'nutricion', name: 'Nutricionista y coach', does: 'Nerea y Unai: dieta, comidas, recetas, entreno guiado, alérgenos y propuestas. El plan de la persona real manda', tools: ['comidas', 'dieta', 'dieta_ok', 'recetas', 'entreno', 'cuerpo', 'plato', 'plato_ok'], whenOff: 'La nutricionista y el coach están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'profesora', name: 'Leire, la profesora', does: 'Lagunas, cultura general, misiones, lecciones de 2 minutos, práctica de idiomas y conversaciones difíciles', tools: ['apuntes', 'profesora'], whenOff: 'Leire, tu profesora, está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'iniciativa', name: 'Iniciativa', does: 'Escribe cuando toca: vigilancias de fuentes, patrones (máx. 1 al día), revisión de hechos, recordatorio de deudas, llamada a ti y tareas periódicas a otra IA', tools: ['iniciativa', 'iniciativa_ok', 'tarea_periodica', 'tarea_periodica_ok'], whenOff: 'La iniciativa está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'informacion', name: 'Información y compañía', does: 'Preguntar a tus documentos con fuentes y noticias a tu medida con modo radio', tools: ['documentos', 'noticias'], whenOff: 'La información y la compañía están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'despensa', name: 'Despensa y cocina', does: 'Qué hay en casa, caducidades al abrir o congelar, códigos de barras y modo cocina manos libres', tools: ['despensa', 'cocina'], whenOff: 'La despensa y el modo cocina están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'casa_conectada', name: 'Casa conectada y familia', does: 'Home Assistant con tu instancia y el acceso limitado de la familia (menú y compra)', tools: ['casa_conectada', 'familia'], whenOff: 'La casa conectada y el acceso de la familia están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'altavoz', name: 'Altavoz y música', does: 'Música, radio, pódcast, alarmas, rutinas por voz, intercomunicador, tablet, sonidos para dormir y quién habla', tools: ['altavoz'], whenOff: 'El altavoz y la música están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'reservas', name: 'Reservas y compras con confirmación', does: 'Preparar reservas y compras; confirmar es tuyo y pagar nunca lo hace sola', tools: ['reserva', 'reserva_ok'], whenOff: 'Las reservas están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'llamadas_contacto', name: 'Llamar o escribir a contactos', does: 'Borrador entero y tu sí antes de enviar o llamar', tools: ['contacto_voz', 'contacto_voz_ok'], whenOff: 'Llamar o escribir a contactos está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'suscripciones', name: 'Suscripciones olvidadas', does: 'Detectarlas en el correo y en tus cuentas, con su coste al año; cancelar solo con tu sí', tools: ['suscripciones', 'suscripciones_ok'], whenOff: 'Las suscripciones están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'triaje', name: 'Triaje y plan del día', does: 'Solo el correo importante y el día ordenado desde correo, calendario y tareas', tools: ['triaje_dia'], whenOff: 'El triaje y el plan del día están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'comparador', name: 'Comparador con reseñas', does: 'Mejor versión al mejor precio con reseñas y su fuente; comprar solo con tu sí', tools: ['comparador', 'comparador_ok'], whenOff: 'El comparador está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'estilo', name: 'Estilo y look book', does: 'Tu perfil de estilo, tus prendas y conjuntos propuestos', tools: ['estilo'], whenOff: 'El estilo y el look book están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'vigilancia_precios', name: 'Vigilancia de bajadas de precio', does: 'Vigilar compras hechas y proponerte reclamar la diferencia; reclamar solo con tu sí', tools: ['vigilancia_precios', 'vigilancia_precios_ok'], whenOff: 'La vigilancia de precios está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'importar_memoria', name: 'Importar memoria de otra IA', does: 'Pegar su respuesta y elegir qué recordar, con autor, fecha y deshacer', tools: ['importar_memoria', 'importar_memoria_ok'], whenOff: 'Importar memoria está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'panel', name: 'Panel y periódico matutino', does: 'Todo lo que Helen hace en un panel refrescado cada mañana y el periódico imprimible', tools: ['panel_dia'], whenOff: 'El panel y el periódico están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'viajes_buscar', name: 'Viajes: hoteles, vuelos y coche', does: 'Buscar y comparar ofertas con el total con tasas y la cancelación; reservar solo con tu sí, parando antes de pagar', tools: ['viajes_buscar', 'viajes_buscar_ok', 'itinerario'], whenOff: 'La búsqueda de viajes está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'seguimiento_vuelos', name: 'Seguimiento de vuelos', does: 'Vigilar tus vuelos y avisarte si cambia la hora, la puerta o se cancela', tools: ['vuelo_seguimiento'], whenOff: 'El seguimiento de vuelos está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'ahorro', name: 'Objetivo de ahorro', does: 'Objetivo con recortes sugeridos desde tu gasto real; propuestas, nunca aplicarlas sola', tools: ['ahorro'], whenOff: 'El objetivo de ahorro está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'factura_internet', name: 'Factura de internet', does: 'Leer tu factura, comparar tarifas igual o mejores y proponerte el cambio; contratar solo con tu sí', tools: ['factura_internet', 'factura_internet_ok'], whenOff: 'La factura de internet está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'seguro_coche', name: 'Seguro de coche', does: 'La misma cobertura por menos, comparada campo a campo; cambiar solo con tu sí', tools: ['seguro_coche', 'seguro_coche_ok'], whenOff: 'El seguro de coche está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'habitos', name: 'Romper un hábito', does: 'Avisos antes del desencadenante, plan si-entonces y racha sin juicio; recaída sin castigo', tools: ['romper_habito'], whenOff: 'Romper un hábito está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'crucigramas', name: 'Crucigrama diario', does: 'Crucigrama temático de cada día, generado por Helen con su banco de palabras, jugable en pantalla y con racha', tools: ['crucigrama_diario'], whenOff: 'El crucigrama diario está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'quiz_personalidad', name: 'Quiz de personalidad diario', does: 'Cinco preguntas al día y un resultado con historial; un juego de gustos, nunca un diagnóstico', tools: ['quiz_personalidad'], whenOff: 'El quiz diario está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'podcast_tema', name: 'Pódcast de un tema', does: 'Pódcast recurrente con guion desde noticias con fuente, leído con su voz y RSS propio; sin fuente no hay episodio', tools: ['podcast_tema'], whenOff: 'El pódcast de un tema está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'juegos_selfie', name: 'Juegos con selfie y navideños', does: 'Juegos con tu foto solo con tu sí, generados por Helen; tu foto no se sube a terceros', tools: ['juego_selfie', 'juego_selfie_ok'], whenOff: 'Los juegos con selfie están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'videos_generados', name: 'Vídeos generados', does: 'Baile, ventisca, película casera años 90, tomas falsas, ballet, regalo, rave y rehacer un vídeo, por encargo a Helen con tu sí', tools: ['video_generado', 'video_generado_ok'], whenOff: 'Los vídeos generados están apagados. Puedes encenderlos en Control, en Funciones.' },
  { id: 'resumen_instagram', name: 'Resumen del año en Instagram', does: 'Datos que traes tú o reúne Helen, propuesta de publicación y publicar solo con tu sí; nunca sola', tools: ['resumen_instagram', 'resumen_instagram_ok'], whenOff: 'El resumen de Instagram está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'habitacion_3d', name: 'Habitación reordenable', does: 'Plano 2D y vista 3D simple con muebles movibles; la foto del nuevo diseño se encarga a Helen de Muse con tu sí', tools: ['habitacion_3d', 'habitacion_3d_ok'], whenOff: 'La habitación reordenable está apagada. Puedes encenderla en Control, en Funciones.' },
  { id: 'clonar_web', name: 'Clonar una web que te gusta', does: 'Análisis de estructura y estilo y versión propia sin copiar código, textos ni marcas; construir solo con tu sí', tools: ['clonar_web', 'clonar_web_ok'], whenOff: 'Clonar una web está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'novedades_locales', name: 'Novedades cerca de ti', does: 'Restaurantes, planes gratis, cortes y alertas con su fuente y su fecha, de fuentes que configures o vía Helen', tools: ['novedades_locales'], whenOff: 'Las novedades locales están apagadas. Puedes encenderlas en Control, en Funciones.' },
  { id: 'tour_capacidades', name: 'Tour de capacidades', does: 'Recorrido animado por lo que Helen sabe hacer, con su cara y su voz', tools: ['tour_capacidades'], whenOff: 'El tour de capacidades está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'supervisor_ia', name: 'Supervisor de seguridad (capa IA)', does: 'La revisión con IA de lo que las reglas fijas del supervisor dejan dudoso. Apagarla no apaga las reglas: lo dudoso se te pregunta a ti', tools: [], whenOff: 'La capa de IA del supervisor está apagada. Las reglas fijas siguen igual.' },
  { id: 'apple_espejo', name: 'Espejo en Apple Reminders', does: 'Lo urgente o con hora también suena en Apple (notificaciones, calendario, Siri) y lo que captures allí entra en Helen. Helen manda, Apple avisa; lo ejecuta Helen de Muse desde tu iPhone', tools: [], whenOff: 'El espejo de Apple está apagado. Puedes encenderlo en Control, en Funciones.' },
  { id: 'aprendizaje', name: 'Aprender de ti', does: 'Procedimientos que salieron bien y correcciones con deshacer', tools: [], whenOff: 'Aprender de ti está apagado. Puedes encenderlo en Control, en Funciones.' },
] as const;

export type FeatureId = (typeof FEATURES)[number]['id'];
export type Feature = (typeof FEATURES)[number];

export interface SwitchesDoc {
  /** The ones he has turned off. The rest are on. */
  off: string[];
}
export const NO_SWITCHES: SwitchesDoc = { off: [] };

type WithDocs = { docs?: Docs };

/** The feature a tool belongs to, if any. Safety tools belong to none. */
export const featureOf = (tool: string): Feature | undefined => FEATURES.find(({ tools }) => (tools as readonly string[]).includes(tool));

export const isOff = (ctx: WithDocs, id: FeatureId): boolean => Boolean(ctx.docs?.read('switches', NO_SWITCHES).off?.includes(id));

/** For Control: every feature and whether he has it off. */
export function readFeatures(ctx: WithDocs): Array<{ id: FeatureId; name: string; does: string; off: boolean }> {
  const off = new Set(ctx.docs?.read('switches', NO_SWITCHES).off ?? []);
  return FEATURES.map(({ id, name, does }) => ({ id, name, does, off: off.has(id) }));
}

export async function setFeature(ctx: { docs: Docs }, id: string, on: boolean): Promise<void> {
  if (!FEATURES.some((feature) => feature.id === id)) throw new ToolError('Esa función no existe.');
  await ctx.docs.update('switches', NO_SWITCHES, (doc) => ({ off: on ? (doc.off ?? []).filter((one) => one !== id) : [...new Set([...(doc.off ?? []), id])] }));
}
