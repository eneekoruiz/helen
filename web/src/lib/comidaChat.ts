/**
 * Food lives in the conversation, not in a section: when he attaches a photo or a PDF
 * in the normal chat, these are the things Helen can do with it, one tap away.
 * The words go with the file, so the turn routes to the nutritionist behind Helen.
 */
export interface AttachedLike {
  mime?: string;
  name?: string;
}

const isImage = (file: AttachedLike): boolean => (file.mime ?? '').startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|gif)$/i.test(file.name ?? '');
const isPdf = (file: AttachedLike): boolean => file.mime === 'application/pdf' || /\.pdf$/i.test(file.name ?? '');

/** What to offer in the composer for what he just attached. Empty when it is not food-shaped. */
export function foodChips(files: AttachedLike[]): string[] {
  if (!files.length) return [];
  if (files.some(isPdf)) return ['Esta es mi dieta, guárdala', 'Esto me lo he comido'];
  if (files.some(isImage))
    return [
      'Esto me lo he comido: desglósalo y no lo apuntes hasta que te diga que sí',
      'Esta es mi dieta, guárdala',
      'Lee esta etiqueta y dime cuánto suma lo que me como',
      'Esta es la carta: dime qué me entra mejor hoy',
    ];
  return [];
}

/** Short labels for the chips; the full words are what get sent. */
export const chipLabel = (what: string): string =>
  what.startsWith('Esto me lo he comido')
    ? 'Me lo he comido'
    : what.startsWith('Esta es mi dieta')
      ? 'Es mi dieta'
      : what.startsWith('Lee esta etiqueta')
        ? 'Es una etiqueta'
        : what.startsWith('Esta es la carta')
          ? 'Es la carta'
          : what;
