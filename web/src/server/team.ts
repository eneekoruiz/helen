/**
 * Who works for Helen. She is the only one who talks to him and asks for his yes; behind her each specialist has its
 * own tools and its own beats of the clock, so when one of them breaks it rests for a while and the others go on.
 *
 * A new tool goes in the list of whoever it belongs to, here, or in `HERS`; a new beat, in `BEATS` of `tick.ts`.
 */
import type { Specialist, Teammate } from '../lib/contract.ts';
import { redact } from './env.ts';
import { GoogleError } from './google/auth.ts';
import { ApiError } from './http.ts';
import { asleep } from './notices.ts';
import { clock, HOUR, MINUTE } from './time.ts';
import { ToolError, type ToolContext } from './tool.ts';

export const TEAM: ReadonlyArray<{ id: Specialist; name: string; /** Short: the model reads it when it is missing. */ does: string; tools: readonly string[] }> = [
  { id: 'correo', name: 'Correo', does: 'Tu correo y tu Drive', tools: ['bandeja', 'bandeja_siempre', 'gmail', 'gmail_ok', 'cuentas', 'buscar_correo', 'leer_correo', 'redactar_correo', 'drive', 'drive_ok', 'cabos', 'documentos', 'triaje_dia'] },
  { id: 'gente', name: 'Gente', does: 'Contactos, cumpleaños y citas con otros; WhatsApp lo lleva Helen de Muse', tools: ['whatsapps', 'redactar_whatsapp', 'guardar_contacto', 'contacto_voz', 'contacto_voz_ok', 'reserva', 'reserva_ok', 'cumpleanos', 'pedir_cita', 'pedir_cita_ok', 'responder_gestion', 'responder_gestion_ok', 'ver_gestiones', 'buscar_huecos', 'de_otros'] },
  { id: 'casa', name: 'Casa', does: 'La limpieza, los papeles y el carro del súper', tools: ['limpieza', 'papel', 'llenar_carro', 'llenar_carro_ok', 'casa', 'despensa', 'especialista_compra', 'casa_conectada', 'familia', 'cocina', 'altavoz', 'comparador', 'comparador_ok', 'estilo', 'vigilancia_precios', 'vigilancia_precios_ok', 'habitacion_3d', 'habitacion_3d_ok'] },
  { id: 'cuerpo', name: 'Cuerpo', does: 'Lo que comes, la dieta, el gimnasio y cómo estás', tools: ['comidas', 'dieta', 'dieta_ok', 'recetas', 'entreno', 'cuerpo', 'plato', 'plato_ok', 'romper_habito'] },
  { id: 'dinero', name: 'Dinero', does: 'Tus cuentas: ventas, deudas, gastos y ahorros', tools: ['finanzas', 'suscripciones', 'suscripciones_ok', 'ahorro', 'factura_internet', 'factura_internet_ok', 'seguro_coche', 'seguro_coche_ok'] },
  { id: 'estudio', name: 'Estudio', does: 'El plan de estudio, los cuadernos y la biblioteca', tools: ['plan_estudio', 'plan_estudio_ok', 'cuadernos', 'cuadernos_borrar_ok', 'biblioteca', 'notas', 'apuntes', 'profesora', 'crucigrama_diario', 'quiz_personalidad'] },
  { id: 'calle', name: 'Calle', does: 'El tiempo, los sitios y los viajes', tools: ['el_tiempo', 'al_llegar', 'viaje', 'sitios', 'salir', 'viajes_buscar', 'viajes_buscar_ok', 'itinerario', 'vuelo_seguimiento', 'novedades_locales'] },
  { id: 'ordenadores', name: 'Ordenadores', does: 'Tus ordenadores, tus IA, tus repositorios y las webs que vigila', tools: ['estado_ia', 'sesion_ia', 'sesion_ia_ok', 'encargar_ia', 'encargar_ia_ok', 'cancelar_ia', 'preferencias_ia', 'preferencias_ia_ok', 'revisar_repos', 'revisar_repos_ok', 'hacer_en_web', 'hacer_en_web_ok', 'vigilar_web', 'tarea_periodica', 'tarea_periodica_ok', 'clonar_web', 'clonar_web_ok', 'navegador', 'terminal_sandbox'] },
];

/** What belongs to nobody is hers: it goes straight to her and cannot be turned off. */
export const HERS = [
  'apuntar', 'ver_tareas', 'cambiar_tareas', 'completar_tareas', 'borrar_tareas', 'borrar_tareas_ok', 'crear_evento', 'compra', 'temporizador', 'rutinas', 'modo', 'cuando_pase',
  'memoria', 'sugerencia', 'buscar_en_todo', 'buscar_en_internet', 'leer_enlace', 'repaso', 'noticias', 'deshacer', 'historial', 'contrasena', 'cerrar_todo', 'fallo', 'equipo', 'que_hago', 'como_va_el_dia', 'iniciativa', 'iniciativa_ok', 'parar_todo', 'reanudar_todo', 'permisos', 'permisos_ok', 'importar_memoria', 'importar_memoria_ok', 'panel_dia', 'podcast_tema', 'juego_selfie', 'juego_selfie_ok', 'video_generado', 'video_generado_ok', 'resumen_instagram', 'resumen_instagram_ok', 'tour_capacidades', 'supervisor',
];

const owners = new Map<string, Specialist>(TEAM.flatMap(({ id, tools }) => tools.map((tool) => [tool, id] as const)));
export const ownerOf = (tool: string): Specialist | undefined => owners.get(tool);
export const nameOf = (id: Specialist): string => TEAM.find((one) => one.id === id)!.name;

// ---------------------------------------------------------------- how each one is

interface Health {
  /** He has turned it off. */
  off?: true;
  /** When it has broken, the last ones. */
  fails: string[];
  why?: string;
  /** It rests until then. After that it is on trial: the first thing it does says whether it stays or rests twice as long. */
  until?: string;
  /** Minutes of that rest. */
  rest?: number;
  /** He knows that it is resting: he is not told again until it is well. */
  told?: true;
}
/** Only the ones with something to say. It is written when one breaks or changes, and not with every message. */
export type TeamDoc = Partial<Record<Specialist, Health>>;
export const NO_TEAM: TeamDoc = {};

const WINDOW = 30 * MINUTE;
/** In minutes: the first rest and the longest one. */
const [REST, LONGEST] = [30, 6 * 60];
/** After this long without breaking again nobody remembers it. */
const FORGOTTEN = 12 * HOUR;

type Around = Pick<ToolContext, 'docs' | 'now' | 'timeZone'>;
const read = ({ docs }: Pick<ToolContext, 'docs'>, who: Specialist): Health | undefined => docs.read('team', NO_TEAM)[who];
const rests = ({ until }: Health, now: Date): boolean => Boolean(until && Date.parse(until) > now.getTime());

/** Why it is not there now, as it goes after its name, or null when it is. */
export function away(ctx: Around, who: Specialist | null | undefined): string | null {
  const health = who && read(ctx, who);
  if (health?.off) return 'apagado';
  return health && rests(health, ctx.now) ? `apartado hasta las ${clock(new Date(health.until!), ctx.timeZone)} (${health.why})` : null;
}

/** It has come back and has not done anything yet. */
export const onTrial = (ctx: Around, who: Specialist): boolean => {
  const health = read(ctx, who);
  return Boolean(health?.until) && !rests(health!, ctx.now);
};

/** When the ones that rest have to be tried again. */
export const comebacks = ({ docs }: Pick<ToolContext, 'docs'>): number[] => Object.values(docs.read('team', NO_TEAM)).flatMap(({ until }) => (until ? [Date.parse(until)] : []));

export const readTeam = (ctx: Around): Teammate[] =>
  TEAM.map(({ id, name, does }) => {
    const { off, fails = [], why, until } = read(ctx, id) ?? {};
    const last = fails.at(-1);
    return { id, name, does, ...(off ? { off } : {}), ...(until && Date.parse(until) > ctx.now.getTime() ? { until } : {}), ...(last && why && ctx.now.getTime() - Date.parse(last) < FORGOTTEN ? { fail: { at: last, why } } : {}) };
  });

// ---------------------------------------------------------------- one that breaks

/** The longest she waits for one of them. Tests make it shorter. */
export const patience = { most: 25_000 };

/** It cannot be stopped, but nobody waits for it any more. */
export async function inTime<T>(job: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(504, 'internal', 'Tarda demasiado en contestar. Puede que se haya quedado a medias: míralo antes de repetirlo.')), patience.most);
  });
  try {
    return await Promise.race([job, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** It is really broken: not an answer of theirs, nor his Recordatorios or the model, which are everybody's. */
function isBroken(error: unknown): boolean {
  if (error instanceof GoogleError) return error.google === 0 || error.google >= 500;
  return error instanceof ApiError ? error.status >= 500 && error.code === 'internal' : !(error instanceof ToolError);
}

/** What went wrong, to go inside a sentence. */
const reason = (error: unknown): string => (error instanceof ApiError ? error.message.split(/[.:](?:\s|$)/)[0]!.replace(/^(?!Google)\p{Lu}/u, (letter) => letter.toLowerCase()).slice(0, 120) : 'un error que no esperaba');

/** Nothing of this is worth an error on his screen. */
async function save(ctx: ToolContext, change: (doc: TeamDoc) => TeamDoc): Promise<void> {
  try {
    await ctx.docs.update('team', NO_TEAM, change);
  } catch (error) {
    console.error('[helen] team:', redact(error instanceof Error ? error.message : 'unknown'));
  }
}

/** The third time in half an hour it is put aside; if it breaks again when it comes back, for twice as long. */
export async function fell(ctx: ToolContext, who: Specialist | null | undefined, error: unknown): Promise<void> {
  if (!who || !isBroken(error)) return;
  const now = ctx.now.getTime();
  let news: Required<Pick<Health, 'fails' | 'until' | 'why'>> | undefined;
  await save(ctx, (doc) => {
    news = undefined;
    const was: Health = doc[who] ?? { fails: [] };
    // Already out: this one was on its way.
    if (was.off || rests(was, ctx.now)) return doc;
    const trial = Boolean(was.until && now - Date.parse(was.until) < FORGOTTEN);
    const fails = [...was.fails, ctx.now.toISOString()].slice(-5);
    const why = reason(error);
    if (!trial && fails.filter((at) => now - Date.parse(at) < WINDOW).length < 3) return { ...doc, [who]: { fails, why } };
    const rest = trial ? Math.min((was.rest ?? REST) * 2, LONGEST) : REST;
    const until = new Date(now + rest * MINUTE).toISOString();
    // Once, and not in the middle of the night: by the morning it may be well again.
    const told = trial && was.told;
    if (!told && !asleep(ctx)) news = { fails, until, why };
    return { ...doc, [who]: { fails, why, until, rest, ...(told || news ? { told: true } : {}) } };
  });
  if (!news) return;
  await ctx.notify({
    id: `team-${who}-${news.until}`,
    title: `He apartado a ${nameOf(who)}`,
    text: `Ha fallado ${{ 3: 'tres', 4: 'cuatro' }[news.fails.length] ?? 'varias'} veces (${news.why}). Lo demás sigue igual. Lo pruebo otra vez a las ${clock(new Date(news.until), ctx.timeZone)}.`,
    buttons: [{ label: 'Probar ya', act: { action: 'team', id: who, do: 'probar' } }],
  });
}

/** It has worked. If it was on trial, what happened before is forgotten. */
export async function stood(ctx: ToolContext, who: Specialist | null | undefined): Promise<void> {
  if (!who || !onTrial(ctx, who)) return;
  await save(ctx, ({ [who]: was, ...doc }) => (was?.off ? { ...doc, [who]: was } : doc));
}

/** What he decides. `probar`: it does not wait for its hour. */
export async function setMate({ docs, now }: Pick<ToolContext, 'docs' | 'now'>, who: Specialist, what: 'apagar' | 'encender' | 'probar'): Promise<void> {
  await docs.update('team', NO_TEAM, ({ [who]: was, ...doc }) => {
    if (what === 'apagar') return { ...doc, [who]: { off: true, fails: [] } };
    if (what === 'encender' || !was?.until || was.off) return doc;
    const { told: _, ...rest } = was;
    return { ...doc, [who]: { ...rest, until: now.toISOString() } };
  });
}
