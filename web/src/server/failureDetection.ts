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

const JOKE = /\b(?:es broma|era broma|de broma|jaja+|jeje+|jiji+|😂|🤣)\b/;
const HIS_OWN = /\b(?:perdon|perdona|me he equivocado yo|me equivoque yo|fallo mio|culpa mia|error mio|he sido yo|lo he dicho mal yo)\b/;
const ORDER = /\b(?:apunta(?:lo|te|melo)?|anota(?:lo|te)?|registra(?:lo)?|guarda(?:lo|te)?)\b/;
const BAD = /\b(?:ha(?:s)? fallado|fallo|no lo has hecho bien|no lo estas haciendo bien|lo has hecho mal|has hecho mal|has funcionado mal|has contestado mal|eso (?:ha estado|esta|ha salido) mal|esto (?:ha estado|esta|ha salido) mal|te has (?:equivocado|confundido)|no me has entendido)\b/;
const STRONG =
  /\b(?:no lo estas haciendo bien|no lo has hecho bien|lo has hecho mal|has hecho mal|has fallado|has funcionado mal|has contestado mal|eso (?:ha estado|esta|ha salido) mal|esto (?:ha estado|esta|ha salido) mal|te has (?:equivocado|confundido)|no me has entendido|no era eso|eso no era|asi no|te he dicho|te dije|te he pedido|no te he (?:dicho|pedido))\b/;
const CORRECTS =
  /^(?:(?:pero|que|helen|elen|ellen|oye|jo|uf|ay|vale|bueno) )*(?:no\s*[,.;!]|no (?:no|eso|era|es|mejor|el|la|los|las|a|al|en|con|para|por|lo|digo|queria)\b|eso no\b)/;
const AMBIGUOUS = /^(?:no|vale|bueno|mmm+|eh|no se|igual|quizas|puede ser|a ver)(?:[.!?…,\s]+(?:igual|quizas|puede ser))?[.!?…\s]*$/;

export function detectFailure(
  said: string,
  context: { hasPreviousAnswer?: boolean; previousAskedQuestion?: boolean; minutesSincePrevious?: number } = {},
): FailureSignal {
  const text = fold(said).trim();
  if (!text) return { kind: 'none', confidence: 0, reason: 'Sin texto.' };
  const explicit = ORDER.test(text) && BAD.test(text);
  if (explicit) return { kind: 'explicit', confidence: 0.98, reason: 'Orden explícita de apuntar el fallo.' };
  if (JOKE.test(text)) return { kind: 'none', confidence: 0.9, reason: 'Suena a broma: no se apunta como fallo.' };
  if (HIS_OWN.test(text) && !STRONG.test(text.replace(HIS_OWN, '')))
    return { kind: 'none', confidence: 0.9, reason: 'Dice que el error es suyo, no de Helen.' };
  if (!context.hasPreviousAnswer) return { kind: 'none', confidence: 0.6, reason: 'No hay respuesta anterior a la que se refiera.' };
  if (AMBIGUOUS.test(text)) return { kind: 'ambiguous', confidence: 0.4, reason: 'Un «no» suelto puede ser respuesta a su pregunta.' };
  if (STRONG.test(text)) return { kind: 'implicit', confidence: 0.92, reason: 'Dice que lo ha hecho mal o que no le ha entendido.' };
  if (CORRECTS.test(text)) {
    if (context.previousAskedQuestion && text.length < 30)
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
