/**
 * What he asks every day with words that leave no doubt. It needs no model, so the answer is there as soon as his data
 * is, and it costs nothing. Anything said in another way goes to the model as always.
 */
import type { Card, TaskItem } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { stepOf } from './failures.ts';
import type { Step } from '../lib/failures.ts';
import { runTool } from './tools/index.ts';
import { digits, fold, understandWhen } from './when.ts';
import { inline, join, nameEvent, nameTask, some } from './words.ts';

interface Quick {
  text: string;
  cards: Card[];
  step: Step;
}
interface Request {
  tool: string;
  args: Record<string, unknown>;
}

/** Without greetings, her name or the tails of speech: "a ver elen qué tengo hoy y eso". */
const bare = (said: string): string =>
  fold(said)
    .replace(/[¿?¡!.,;:…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:a ver|oye|venga|vale|bueno|pues|hola|buenas|helen|elen|ellen|jelen|helena|dime|eh|mira|y) )+/, '')
    .replace(/(?: (?:y eso|y tal|por favor|porfa|helen|elen|ellen|jelen|anda|eh))+$/, '');

const WHATS = (encargo: string) => ({ tool: 'pasar_a_muse', args: { encargo } });
const MONEY = (que: string, more = {}): Request => ({ tool: 'finanzas', args: { hacer: 'ver', que, ...more } });
const EAT = (hacer: 'ver' | 'comparar', when?: string, more = {}): Request => ({ tool: 'dieta', args: { hacer, ...(when ? { cuando: when.replace('manana', 'mañana') } : {}), ...more } });
const RECAP = (de: string, cual?: string): Request => ({ tool: 'repaso', args: { de: de.replace('ano', 'año'), ...(cual ? { cual: cual.replace('ano', 'año') } : {}) } });
const SEE = (what: string, estado: string): Request => ({ tool: 'biblioteca', args: { hacer: 'ver', estado, ...(/^s/.test(what) ? { tipo: 'serie' } : /^p/.test(what) ? { tipo: 'pelicula' } : /^l/.test(what) ? { tipo: 'libro' } : {}) } });
/** "el pan y la leche" → pan, leche. */
const things = (said: string): string[] => said.split(/ y | e /).map((one) => one.replace(/^(?:el|la|los|las|un|una|unos|unas) /, '').trim()).filter(Boolean);
/** More than what it was: when, with whom, how it was split. That is for the model. */
const MORE = /\b(?:ayer|anteayer|anoche|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|medias|entre|con|cada|mes|semana|que|pero|y|debe|debo)\b/;
/** "…y guárdalo para que lo vea Claude": where it goes is the same. */
const KEEP = '(?: (?:y )?(?:guardalo|apuntalo)(?: para (?:que lo (?:vea|revise|mire)(?: [a-z]+)?|claude|codex|luego))?)?';
const ASKS: Array<[RegExp, (words: string[], ctx: Context) => Request | null]> = [
  [new RegExp(`^(?:has (?:funcionado|contestado|fallado)(?: mal)?|(?:eso|esto) (?:ha estado|esta|ha salido) mal|(?:lo )?has hecho mal|(?:apunta|guarda|apuntate|guardate) (?:este|ese|el|este ultimo) fallo)${KEEP}$`), () => ({ tool: 'fallo', args: { hacer: 'apuntar' } })],
  // «Apúntalo, que no lo has hecho bien» and friends: an explicit order, no button needed.
  [/^(?:apunta(?:lo|te|melo)?|anota(?:lo|te)?|registra(?:lo)?|guarda(?:lo|te)?)\b.*\b(?:fallo|no lo has hecho bien|no lo estas haciendo bien|has fallado|lo has hecho mal|has hecho mal|te has equivocado)\b.*$/, () => ({ tool: 'fallo', args: { hacer: 'apuntar' } })],
  [/^(?:no lo has hecho bien|no lo estas haciendo bien|has fallado|lo has hecho mal)\b.*\b(?:apunta(?:lo|te)?|anota(?:lo)?|registra(?:lo)?|guarda(?:lo)?)\b.*$/, () => ({ tool: 'fallo', args: { hacer: 'apuntar' } })],
  [/^que (?:me )?has entendido$|^por que (?:has hecho|hiciste) (?:eso|esto)$/, () => ({ tool: 'fallo', args: { hacer: 'entendido' } })],
  // Before anything else, and without waiting for any model.
  [/^(?:bloquea(?:lo|la|te)?|cierra(?:lo|la|te)?) (?:todo|en todas partes|en todos los sitios)(?: ya| ahora)?$|^(?:bloquealo|cierralo) todo(?: ya| ahora)?$/, () => ({ tool: 'cerrar_todo', args: {} })],
  [/^(?:para|pausa|parar) todo$|^dejame en paz$/, () => ({ tool: 'parar_todo', args: {} })],
  [/^reanuda todo$|^vuelve a la normalidad$/, () => ({ tool: 'reanudar_todo', args: {} })],
  [/^que has hecho hoy(?: y cuanto ha costado)?$|^cuanto ha costado hoy$/, () => ({ tool: 'permisos', args: { hacer: 'hoy' } })],
  [/^(?:que|cuantas) suscripciones (?:olvidadas )?(?:tengo|pago)$|^suscripciones olvidadas$|^que estoy pagando cada mes$/, () => ({ tool: 'suscripciones', args: { hacer: 'ver' } })],
  [/^(?:dime |ensename |ver )?(?:el )?plan del dia$|^que tengo hoy en total$/, () => ({ tool: 'triaje_dia', args: { hacer: 'plan' } })],
  [/^(?:dime |ensename |ver )?(?:solo )?(?:el )?correo importante$/, () => ({ tool: 'triaje_dia', args: { hacer: 'importante' } })],
  [/^(?:dime |ensename |ver )?(?:el |mi )?periodico(?: de hoy| matutino)?$/, () => ({ tool: 'panel_dia', args: { hacer: 'periodico' } })],
  [/^(?:dime |ensename |ver )?(?:el |mi )?panel(?: de hoy| personal)?$/, () => ({ tool: 'panel_dia', args: { hacer: 'panel' } })],
  [/^(?:dime |ensename |ver )?(?:el )?itinerario(?: del viaje)?$/, () => ({ tool: 'itinerario', args: { hacer: 'ver' } })],
  [/^(?:como va|estado de) mi vuelo$|^mi vuelo$/, () => ({ tool: 'pasar_a_muse', args: { encargo: 'Mira cómo va mi vuelo' } })],
  [/^(?:como va|ver) mi (?:ahorro|objetivo de ahorro)$/, () => ({ tool: 'ahorro', args: { hacer: 'ver' } })],
  [/^(?:cuanto pago|que pago) de internet$|^mi factura de internet$/, () => ({ tool: 'factura_internet', args: { hacer: 'ver' } })],
  [/^(?:cuanto pago|que pago) de seguro(?: de coche)?$|^mi seguro de coche$/, () => ({ tool: 'seguro_coche', args: { hacer: 'ver' } })],
  [/^hoy he resistido$|^he resistido hoy$/, () => ({ tool: 'romper_habito', args: { hacer: 'resistio' } })],
  [/^hoy he recaido$|^he recaido hoy$/, () => ({ tool: 'romper_habito', args: { hacer: 'recaida' } })],
  [/^(?:dime |ensename |ver )?(?:el )?crucigrama(?: de hoy| diario)?$/, () => ({ tool: 'crucigrama_diario', args: { hacer: 'ver' } })],
  [/^(?:dime |ensename |ver )?(?:el )?quiz(?: de hoy| de personalidad)?$/, () => ({ tool: 'quiz_personalidad', args: { hacer: 'ver' } })],
  [/^(?:dime |ensename |ver )?(?:mi )?podcast$/, () => ({ tool: 'podcast_tema', args: { hacer: 'ver' } })],
  [/^(?:que hay|novedades) cerca(?: de mi| de casa)?$/, () => ({ tool: 'novedades_locales', args: { hacer: 'ver' } })],
  [/^(?:hazme |dime |ensename )?(?:el )?tour(?: de capacidades)?$/, () => ({ tool: 'tour_capacidades', args: { hacer: 'empezar' } })],
  [/^(?:cuanto es )?\d+(?:[.,]\d+)? (?:mas|menos|por|entre) \d+(?:[.,]\d+)?$|^(?:el )?\d+(?:[.,]\d+)? por ciento de \d+(?:[.,]\d+)?$/, (words, ctx) => ({ tool: 'altavoz', args: { hacer: 'respuesta_rapida', que: ctx.said } })],
  [/^que (?:tengo|hay|me toca)(?: que hacer| apuntado| pendiente)?(?: para)? (hoy|manana|pasado manana|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))$/, ([when]) => ({ tool: 'ver_tareas', args: { cuando: when!.replace('manana', 'mañana') } })],
  [/^que (?:tengo|hay) a medias$|^(?:que |cuales )?cabos sueltos(?: tengo| hay| me quedan)?$/, () => ({ tool: 'cabos', args: {} })],
  [/^que (?:me )?(?:falta|queda|tengo) (?:por|de|que) comprar$|^que hay en la (?:lista de la )?compra$/, () => ({ tool: 'compra', args: {} })],
  [/^(?:quien(?:es)?|cuanto(?: dinero)?|que) me (?:debe|deben)(?: dinero| pasta| algo)?$|^(?:cuanto(?: dinero)?|a quien(?: le)?|que) debo(?: dinero)?$/, () => MONEY('deudas')],
  [/^(?:cuanto(?: dinero)?|que) me debe ((?!dinero|pasta)[a-z]+(?: [a-z]+)?)$/, ([who]) => MONEY('deudas', { quien: who })],
  [/^cuantas (?:tarjetas )?me quedan$|^cuantas tarjetas (?:tengo|quedan)$/, () => MONEY('tarjetas')],
  [/^cuanto(?: dinero)? he (?:vendido|ganado)(?: (hoy|esta semana|este mes|este ano))?$|^como van las ventas$/, ([when]) => MONEY('ventas', when ? { cuando: when.replace('ano', 'año') } : {})],
  [/^(?:cuanto(?: dinero)?|en que) he gastado(?: (hoy|esta semana|este mes|este ano))?$/, ([when]) => MONEY('gastos', when ? { cuando: when.replace('ano', 'año') } : {})],
  [/^cuanto dinero tengo$/, () => MONEY('cuentas')],
  [/^que (?:pago|se me va) (?:cada mes|al mes|todos los meses)$|^(?:que|cuantas) suscripciones tengo$/, () => MONEY('fijos')],
  [/^(?:(?:hazme|ensename|quiero ver|dame|ver) )?(?:el |mi |un )?(?:repaso|resumen|wrapped) (?:de |del )?(?:la |el |mi )?(est[ae] )?(semana|mes|ano)(?: pasad[ao])?$/, (words) => RECAP(words.at(-1)!, words[1] && words.join(''))],
  [/^que (?:dia |entreno |ejercicios )?(?:me )?toca(?: hoy)?(?: (?:en|de|del|para) (?:el |la )?(?:gym|gimnasio|entreno|entrenamiento)| entrenar)(?: hoy)?$|^que entreno (?:me )?toca(?: hoy)?$/, () => ({ tool: 'entreno', args: { hacer: 'que_toca' } })],
  [/^cuanto peso(?: ahora| hoy)?$|^(?:cual es |dime )?mi peso$/, () => ({ tool: 'cuerpo', args: { hacer: 'ver' } })],
  [/^(?:hoy )?(?:peso|he pesado)(?: hoy)? (\d{2,3})(?: (?:(?:con|coma|y) )?(\d{1,2}|medio))?(?: ?(?:kg|kilos?))?(?: hoy)?$/, ([kilos, more = '0']) => ({ tool: 'cuerpo', args: { hacer: 'apuntar', peso: Number(`${kilos}.${more.replace('medio', '5')}`) } })],
  [/^que (series?|pelis?|peliculas?|libros?) (?:estoy (?:viendo|leyendo)|tengo (?:a medias|empezad[oa]s?))$/, ([what]) => SEE(what!, 'a_medias')],
  [/^que (series|pelis|peliculas|libros) (?:me quedan|tengo) (?:pendientes|por (?:ver|leer))$/, ([what]) => SEE(what!, 'pendiente')],
  [/^(?:que (?:hay|tengo) (?:pendiente )?en la bandeja|(?:ensename|abre|dime|ver|mira) la bandeja)(?: del correo)?$|^(?:hay |tengo )?algo (?:importante|que decidir|pendiente) en (?:el|mi) correo$|^que me pide el correo$/, () => ({ tool: 'bandeja', args: { hacer: 'ver' } })],
  [/^(?:ponme al dia|limpia(?:me)?|ordena(?:me)?) (?:el |mi )?(?:gmail|correo)$|^ponme (?:el |mi )?(?:gmail|correo) al dia$/, () => ({ tool: 'gmail', args: { hacer: 'poner_al_dia' } })],
  [/^(?:(?:que|cuales) cuentas (?:tengo|hay|me (?:quedan|faltan)) (?:sin|por) (?:guardar|apuntar)|(?:repasa|revisa|busca) (?:las |mis )?cuentas (?:sin|por) (?:guardar|apuntar))(?: en (?:el |mi )?gestor)?$/, () => ({ tool: 'cuentas', args: {} })],
  [/^(?:mira (?:a ver )?)?(?:si )?hay algo (?:bueno|importante) en (?:el )?spam$/, () => ({ tool: 'gmail', args: { hacer: 'spam' } })],
  [/^que (?:tengo|hay) sin leer que importe$/, () => ({ tool: 'gmail', args: { hacer: 'importa' } })],
  [/^(?:a quien(?:es)?|que (?:whatsapps?|wasaps?|guasaps?|mensajes|audios)|quien(?:es)?) (?:me faltan?(?: por)?|(?:le |les )?debo|tengo (?:sin|por|que|pendientes? de)|no he|he dejado sin|me queda(?:n)? por|esta(?:n)? esperando(?: a que les?)?|espera(?:n)? (?:una |mi )?) ?(?:contestar?|contestad[oa]s?|responder?|respondid[oa]s?|respuesta|conteste|responda)(?: (?:en|por) (?:el )?(?:whatsapp|wasap|guasap))?$/, () => WHATS('Mira a quién me falta por contestar en WhatsApp')],
  [/^(?:que )?me ha(?:n)? (?:contestado|respondido|escrito)(?: ya)?(?: algo)?(?: (?:alguien|algo))?(?: (?:en|por) (?:el )?(?:whatsapp|wasap|guasap))?$/, () => WHATS('Mira si me ha contestado alguien por WhatsApp')],
  [/^(?:que )?me ha (?:contestado|respondido|escrito)(?: ya)?(?: algo)? ((?:(?:el|la|mi) )?[a-z]+(?: [a-z]+)?)(?: (?:en|por) (?:el )?(?:whatsapp|wasap|guasap))?$|^(?:leeme|ensename|abre|dime|ver) (?:el |los )?(?:whatsapps?|wasaps?|guasaps?|conversacion) (?:de|con) ((?:(?:el|la|mi) )?[a-z]+(?: [a-z]+)?)$/, ([one, other]) => WHATS(`Léeme lo último de ${(one ?? other)!} en WhatsApp`)],
  [/^por donde (?:iba|voy|me quede)(?: en| con| de)? (.+)$/, ([titulo]) => ({ tool: 'biblioteca', args: { hacer: 'ver', titulo: titulo! } })],
  [/^(?:me )?he gastado (\d{1,5})(?: ?(?:euros?|e))?(?: ((?:con |y )?\d{1,2}))?(?: ?(?:euros?|centimos|e))? en (?:el |la |los |las |un |una |1 )?([a-z]+(?: [a-z]+){0,3})$/, (words) => {
    const [whole, cents, what] = words.length > 2 ? words : [words[0], '0', words[1]];
    // "47 con 5" are five cents; "47,5", written, are fifty.
    const part = /\D/.test(cents!) ? cents!.replace(/\D/g, '').padStart(2, '0') : cents!;
    return MORE.test(what!) ? null : { tool: 'finanzas', args: { hacer: 'apuntar', lineas: [{ tipo: 'gasto', importe: Number(`${whole}.${part}`), concepto: what }] } };
  }],
  [/^(?:quiero|me gustaria|tengo que|voy a) (?:ahorrar|juntar) (\d{2,6})(?: euros)?(?: para (.+))?$/, ([amount, what], ctx) => ({ tool: 'finanzas', args: { hacer: 'meta', tope: Number(amount), ...(what && understandWhen(what, ctx) ? { cuando: what } : what ? { nombre: what } : {}) } })],
  [/^(?:ya )?he comprado ((?:el|la|los|las) [a-z]+(?: de [a-z]+)?(?: (?:y|e) (?:(?:el|la|los|las) )?[a-z]+(?: de [a-z]+)?)*)$/, ([what]) => ({ tool: 'compra', args: { comprado: things(what!) } })],
  [/^(?:borra|quita|elimina|olvida) a (.+?) de (?:los |mis |la agenda de )?contactos$/, ([who]) => ({ tool: 'guardar_contacto', args: { nombre: who, olvidar: true } })],
  // Without a diet the tool says so, and the model looks in the recipes.
  [/^(?:que como|que (?:me )?toca(?: hoy)? (?:de )?comer|(?:que|cual) (?:me toca|tengo|es|hay|dice)(?: hoy)? (?:de |en )?(?:la |mi )?dieta)(?: (?:de |para )?(hoy|manana))?$/, ([when]) => EAT('ver', when)],
  [/^que (?:me toca(?: hoy)? |toca(?: hoy)? )?(?:de |para )?(desayun|merend|meriend|cen)\w+(?: (?:para )?(hoy|manana|esta noche))?$/, ([what, when]) => EAT('ver', when === 'esta noche' ? undefined : when, { momento: { desayun: 'desayuno', cen: 'cena' }[what!] ?? 'merienda' })],
  [/^cuantas (?:kcal|calorias) llevo(?: hoy)?$|^cuanto llevo comido(?: hoy)?$/, () => EAT('comparar', 'hoy')],
  [/^(?:como (?:voy|llevo|va)(?: con)?|que tal(?: voy con| llevo)?) (?:la|mi) dieta(?: (hoy|esta semana|este mes))?$/, ([when]) => EAT('comparar', when)],
];

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function sayDay(when: string, cards: Card[], ctx: Context): string {
  const tasks = cards.flatMap((card) => (card.kind === 'tasks' ? card.items : []));
  const events = cards.flatMap((card) => (card.kind === 'events' ? card.items : []));
  const late = tasks.filter(({ overdue }) => overdue);
  const names = [...events.map((event) => nameEvent(event, ctx)), ...tasks.filter(({ overdue }) => !overdue).map((task) => nameTask(task, ctx))];
  const past = late.length === 1 ? `Se te ha pasado ${inline(late[0]!.title)}.` : late.length ? `Se te han pasado ${late.length}; lo más antiguo, ${inline(late[0]!.title)}.` : '';
  return [names.length ? `${capital(when)} tienes ${some(names, 5)}.` : `${capital(when)} no tienes nada apuntado.`, past].filter(Boolean).join(' ');
}

function sayShopping(items: TaskItem[], ctx: Context): string | null {
  if (!items.length) return 'No tienes nada en la lista de la compra.';
  const names = items.map(({ title }) => title.toLowerCase());
  if (names.length <= 8) return `Te ${names.length === 1 ? 'falta' : 'faltan'} ${join(names)}.`;
  // Where he cannot see the list, the model writes it for him.
  return ctx.channel === 'web' ? `Tienes ${names.length} cosas en la lista. Lo último que pusiste: ${join(names.slice(0, 3))}.` : null;
}

/** Null when it has to be thought about. */
export async function shortcut(said: string, ctx: Context): Promise<Quick | null> {
  if (!said || said.length > 80) return null;
  const words = bare(said);
  const counted = digits(words);
  for (const [pattern, request] of ASKS) {
    const found = pattern.exec(words) ?? pattern.exec(counted);
    const wanted = found && request(found.slice(1).filter((word) => word !== undefined), ctx);
    if (!wanted) continue;
    const { tool, args } = wanted;
    const outcome = await runTool(tool, args, ctx);
    const cards = outcome.cards ?? [];
    // Something went wrong: the model knows what to do with it.
    if (outcome.result && typeof outcome.result === 'object' && 'error' in outcome.result) return null;
    const told = tool === 'ver_tareas' ? sayDay(String(args.cuando), cards, ctx) : tool === 'compra' && !args.comprado ? sayShopping(cards.flatMap((card) => (card.kind === 'tasks' ? card.items : [])), ctx) : (outcome.done ?? null);
    const note = ctx.store.away && (outcome.result as { recordatorios?: string } | null)?.recordatorios;
    // What she cannot see is not nothing.
    const text = !told || !note || told.includes(note) ? told : ctx.store.away?.seen || cards.length ? `${told} ${note}` : note;
    return text ? { text, cards, step: stepOf(tool, args, outcome.result) } : null;
  }
  return null;
}
