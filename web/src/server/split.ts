/**
 * A long message goes from one thing to another and corrects itself on the way. Here it is taken apart into things that
 * make sense on their own, so that each one can be done well and none is forgotten.
 */
import type { Attachment } from '../lib/contract.ts';
import { ask, type Content } from './gemini.ts';
import { fold } from './when.ts';

export interface Thing {
  said: string;
  /** It is about what he has attached. */
  file: boolean;
}

/** More than this in one go is not a message any more. The last ones go together. */
const MAX = 16;

const RULES = `Alguien le habla a su asistente dictando: deprisa, sin puntuación, saltando de un tema a otro, con palabras que el dictado ha entendido mal y correcciones sobre la marcha. Tu trabajo es separar lo que dice en cosas sueltas para que otra persona haga cada una sin haber oído el resto.

- Una cosa es algo que pide, algo que pregunta o algo que cuenta y conviene apuntar: lo que ha vendido, gastado, comido, hecho o le ha pasado.
- Quien lea una no ve las demás. Nada de «le», «la», «eso», «antes» o «allí» sin decir quién, qué, cuándo o dónde: pon el nombre, el día, el sitio o la cantidad que haya dicho en otra parte. Por lo demás, con sus palabras: no resumas, no añadas nada y no conviertas las fechas («el jueves» es «el jueves»).
- Un dato y una pregunta son dos cosas aunque hablen de lo mismo: «cené pizza» y «qué ceno hoy».
- No partas lo que es una sola cosa: una venta con lo que queda a deber, una tarea con su día, un mensaje con todo lo que tiene que decir, lo que ha comido en un rato.
- Junta en una lo que es igual: «compra leche, pan y huevos», «Ane me debe 10 y Jon 20».
- Si se corrige, solo cuenta lo último. Si se arrepiente («no, déjalo»), no lo pongas.
- Un saludo o un rodeo no es una cosa. Si cuenta algo suyo que valga la pena recordar, sí. Si va agobiado o no sabe cómo organizarse, también: ponla la última y di qué le agobia.
- Lo que no se entienda, ponlo tal cual, para poder preguntarle.
- Mantén su orden. Si todo es una sola cosa, devuelve una.
- Si una habla de la foto o el archivo que adjunta, empieza por [adjunto].

EJEMPLO
«a ver ellen que hoy ha sido un lío he vendido dos de 20 a javi que me debe 10 y eso y recuérdamelo el viernes ah y he comido lentejas y qué más sí que mañana tengo dentista a las 10 bueno a las 11 y dile a iker que entonces no voy y búscame cómo llegar y apunta leche»
{"cosas":["He vendido dos tarjetas de 20 a Javi y me debe 10","Recuérdame el viernes cobrarle a Javi los 10 que me debe","He comido lentejas","Mañana tengo dentista a las 11","Dile a Iker que mañana no voy porque tengo dentista a las 11","Búscame cómo llegar al dentista mañana a las 11","Apunta leche en la compra"]}`;

const SHAPE = { type: 'object', properties: { cosas: { type: 'array', items: { type: 'string' } } }, required: ['cosas'] };

/** When this is in it, nothing else in the message matters: it is answered whole. */
const SERIOUS = /\b(?:no quiero (?:seguir )?(?:viv|estar aqui)|no puedo seguir vivi|quitarme la vida|suicid|matarme|hacerme dano|autolesi)/;

/** Whether it is worth looking for more than one thing in it. Most messages are short and go straight to be done. */
export function manyThings(said: string): boolean {
  if (SERIOUS.test(fold(said))) return false;
  const joints = fold(said).match(/[.;:?!\n]\s*\S|\b(?:y|e|ademas|tambien|luego|despues|aparte|encima|bueno|ah|vale|otra cosa)\b/g)?.length ?? 0;
  return said.length > 260 || (said.length > 100 && joints >= 2);
}

/** The things in it, or null when it is only one or it could not be taken apart: then it is done as it came. */
export async function split(said: string, { files, history, signal }: { files?: readonly Attachment[]; history: Content[]; signal?: AbortSignal }): Promise<{ things: Thing[] | null; tokens: number }> {
  if (!manyThings(said)) return { things: null, tokens: 0 };
  try {
    const { text, tokens } = await ask({
      light: true,
      think: true,
      json: SHAPE,
      signal,
      system: RULES,
      contents: [...history, { role: 'user', parts: [{ text: `${files?.length ? `[Adjunta ${files.map(({ name }) => name).join(', ')}]\n` : ''}Separa esto:\n«${said}»` }] }],
    });
    const { cosas } = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { cosas: unknown };
    const words = (Array.isArray(cosas) ? cosas : []).filter((item): item is string => typeof item === 'string' && /\p{L}/u.test(item)).map((item) => item.trim().slice(0, 1500));
    if (words.length < 2) return { things: null, tokens };
    const all = words.length > MAX ? [...words.slice(0, MAX - 1), words.slice(MAX - 1).join('. ')] : words;
    const things = all.map((item): Thing => ({ said: item.replace(/^\[adjunto\]\s*/i, ''), file: Boolean(files?.length) && /^\[adjunto\]/i.test(item) }));
    // He attached it for something, even if it does not say which.
    if (files?.length && !things.some(({ file }) => file)) things[0]!.file = true;
    return { things, tokens };
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn('[helen] not taken apart:', error instanceof Error ? error.message : 'unknown');
    return { things: null, tokens: 0 };
  }
}
