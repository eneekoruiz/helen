/**
 * When Eneko is telling her she got it wrong, without a button on every answer.
 *
 * Three shapes: an explicit order to write it down («apúntalo, que no lo has
 * hecho bien»), an implicit correction («no, eso es una cita», «no lo estás
 * haciendo bien»), and everything else. Only the first two, with enough
 * confidence and a previous answer to be about, become a failure record.
 * A joke, his own mistake, a plain «no» answering her question, or something
 * ambiguous records nothing: a false failure is worse than a missed one,
 * because he can always say «apúntalo» and be believed at once.
 */
import { fold } from './when.ts';

export interface FailureSignal {
  kind: 'explicit' | 'implicit' | 'ambiguous' | 'none';
  /** 0..1. Records are written from 0.7 up. */
  confidence: number;
  reason: string;
}

const JOKE = /\b(?:es broma|era broma|de broma|jaja+|jeje+|jiji+)\b|[😂🤣]/u;
const HIS_OWN = /\b(?:perdon|perdona|me he equivocado yo|me equivoque yo|fallo mio|culpa mia|error mio|he sido yo|lo he dicho mal yo)\b/;
const ORDER = /\b(?:apunta(?:lo|te|melo)?|anota(?:lo|te)?|registra(?:lo)?|guarda(?:lo|te)?)\b/;
/** Hers, not the boiler's: «apunta que ha fallado la caldera» is something to write down. */
const HERS =
  /\b(?:has fallado|no lo (?:has hecho|estas haciendo) bien|(?:lo )?has (?:hecho|funcionado|contestado|entendido) mal|(?:eso|esto) (?:ha estado|esta|ha salido) mal|te has (?:equivocado|confundido)|no me (?:has entendido|entiendes|estas entendiendo))\b/;
const MISTAKE = /\bfallo(?: tuyo| de helen| que has \w+)?(?:[.,;!]|$)|\btu fallo\b|\bcomo (?:un )?fallo\b/;
const OPENING = String.raw`^(?:(?:pero|que|helen|elen|ellen|oye|jo|uf|ay|vale|bueno|a ver)[\s,]+)*`;
/** «No, eso es una cita», «no, he dicho el jueves», «así no», «no era eso»: it can only be about what she understood. */
const CORRECTS = new RegExp(
  `${OPENING}(?:(?:no[\\s,.;!]+)+(?:es[aeo]s? (?:es|era|son|eran|va|iba|no)\\b|(?:he dicho|te he dicho|dije|digo|decia|me refiero|me referia|queria decir|quiero decir|hablo de|hablaba de)\\b)|(?:no[\\s,.;!]+)*(?:no era es[aeo]|es[aeo] no(?: era| es)?(?:[\\s,.;!]+(?:es[aeo]|lo|el|la|era|es)\\b|[.!]*$)|asi no(?:[.,;!]|$))|(?:(?:no|si|ya|que|pero)[\\s,.;!]+)*te (?:he|habia) (?:dicho|pedido)\\b|(?:(?:no|si|que|pero)[\\s,.;!]+)*no te (?:he dicho|he pedido)\\b)`,
);
/** «No, el viernes», «no, a las cinco», «no, para Jon»: another one in its place. It counts if she had just done something and now does it again. */
const INSTEAD = new RegExp(`${OPENING}(?:no[\\s,.;!]+)+(?:el|la|los|las|a|al|en|con|para|por|de|del|es|son)\\b(?!.*\\bno\\b).{2,60}$`);
/** He changes his mind, or says no to something: nobody has understood anything wrong. */
const HIS_MIND = /\b(?:gracias|deja(?:lo|la|los|las)?|dejalo|mejor|prefiero|da igual|ya|hace falta|puedo|voy|vamos|tengo|quiero|apetece|gusta|sale|otro dia|todavia|aun|luego|ahora|hoy|paso|pasa nada|importa)\b/;
const AMBIGUOUS = /^(?:no|vale|bueno|mmm+|eh|no se|igual|quizas|puede ser|a ver)(?:[.!?…,\s]+(?:igual|quizas|puede ser))?[.!?…\s]*$/;

export function detectFailure(
  said: string,
  context: { hasPreviousAnswer?: boolean; previousAskedQuestion?: boolean; /** She changed or noted something then, and again now. */ redid?: boolean; minutesSincePrevious?: number } = {},
): FailureSignal {
  const text = fold(said).trim();
  if (!text) return { kind: 'none', confidence: 0, reason: 'Sin texto.' };
  if (ORDER.test(text) && (HERS.test(text) || MISTAKE.test(text))) return { kind: 'explicit', confidence: 0.98, reason: 'Orden explícita de apuntar el fallo.' };
  if (JOKE.test(text)) return { kind: 'none', confidence: 0.9, reason: 'Suena a broma: no se apunta como fallo.' };
  if (HIS_OWN.test(text) && !HERS.test(text.replace(HIS_OWN, '')))
    return { kind: 'none', confidence: 0.9, reason: 'Dice que el error es suyo, no de Helen.' };
  if (!context.hasPreviousAnswer) return { kind: 'none', confidence: 0.6, reason: 'No hay respuesta anterior a la que se refiera.' };
  if (AMBIGUOUS.test(text)) return { kind: 'ambiguous', confidence: 0.4, reason: 'Un «no» suelto puede ser respuesta a su pregunta.' };
  if (/\?/.test(said)) return { kind: 'none', confidence: 0.7, reason: 'Es una pregunta.' };
  if (HERS.test(text)) return { kind: 'implicit', confidence: 0.92, reason: 'Dice que lo ha hecho mal o que no le ha entendido.' };
  const corrects = CORRECTS.test(text);
  if (corrects || (context.redid && INSTEAD.test(text) && !HIS_MIND.test(text))) {
    if (context.previousAskedQuestion && !corrects)
      return { kind: 'ambiguous', confidence: 0.45, reason: 'Puede estar contestando a la pregunta anterior.' };
    const recent = context.minutesSincePrevious === undefined || context.minutesSincePrevious <= 10;
    return recent
      ? { kind: 'implicit', confidence: 0.78, reason: 'Corrige lo que acaba de hacer o decir.' }
      : { kind: 'ambiguous', confidence: 0.5, reason: 'Corrección, pero lejos de la respuesta anterior.' };
  }
  return { kind: 'none', confidence: 0.8, reason: 'Conversación normal, sin corrección.' };
}

export const shouldRecord = (signal: FailureSignal): boolean =>
  (signal.kind === 'explicit' || signal.kind === 'implicit') && signal.confidence >= 0.7;
