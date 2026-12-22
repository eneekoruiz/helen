/** Text side of the voice: what was heard, what will be said and the shape of the mouth. No browser APIs, so it can be tested. */

export type Viseme = 'sil' | 'a' | 'e' | 'i' | 'o' | 'u' | 'm';

/** What was said so far, from every result of the recognizer. Android repeats the whole phrase in each one. */
export function joinHeard(parts: string[]): string {
  let text = '';
  for (const part of parts) {
    const next = part.trim();
    if (!next) continue;
    text = next.toLowerCase().startsWith(text.toLowerCase()) ? next : `${text} ${next}`;
  }
  return text;
}

/** How long a silence means "that's it". Short orders end sooner than somebody thinking out loud. */
export function silenceToSend(text: string): number {
  return text.trim().split(/\s+/).length < 6 ? 1500 : 2400;
}

const CALL =
  /(?:^|[\s,.;!?¡¿])(?:oye|oy[ea]|hey|ey|hola|ok|okey|vale)[\s,]+(?:el+en|hel+en|elena?|helena?|elem|helem|jelen|gelen)(?=$|[\s,.;:!?])[\s,.;:!?]*/gi;

/** What comes after "oye Helen". Null when nobody called her, empty when there is nothing after the name yet. */
export function afterCall(heard: string): string | null {
  let rest: string | null = null;
  for (const match of heard.matchAll(CALL)) rest = heard.slice(match.index + match[0].length);
  return rest === null ? null : rest.trim();
}

/** Drops what only makes sense on screen before reading it aloud. */
export function speakable(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>|~]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Splits off the sentences that are complete, so she starts talking before the answer ends. */
export function takeSentences(buffer: string, done: boolean): { ready: string[]; rest: string } {
  const ready: string[] = [];
  const end = /[.!?…]+["»”)]*(?=\s)\s*|\n+/g;
  let from = 0;
  for (const match of buffer.matchAll(end)) {
    const cut = match.index + match[0].length;
    // "Sr. López", "1. Cocer": too short to stand alone, it goes with what follows.
    if (buffer.slice(from, cut).trim().length < 12 && !match[0].includes('\n')) continue;
    const sentence = buffer.slice(from, cut).trim();
    if (sentence) ready.push(sentence);
    from = cut;
  }
  const rest = buffer.slice(from);
  if (!done) return { ready, rest };
  if (rest.trim()) ready.push(rest.trim());
  return { ready, rest: '' };
}

const MOUTH: Record<string, Viseme> = { a: 'a', e: 'e', i: 'i', y: 'i', o: 'o', u: 'u', w: 'u', m: 'm', b: 'm', p: 'm', v: 'm', f: 'm' };

/** Mouth for the letter being said. Consonants that do not close the lips keep the shape of the next vowel. */
export function visemeAt(text: string, index: number): Viseme {
  for (let i = Math.max(0, index); i < Math.min(text.length, index + 3); i += 1) {
    const letter = text[i]!.normalize('NFD')[0]!.toLowerCase();
    if (/[\s.,;:!?¡¿()«»"…]/.test(letter)) return i === index ? 'sil' : 'e';
    const mouth = MOUTH[letter];
    if (mouth) return mouth;
  }
  return 'e';
}

/** Best Spanish voice of the device. The names are the ones Apple, Microsoft and Google ship. */
export function pickVoice<V extends { name: string; lang: string }>(voices: V[], wanted?: string | null): V | null {
  const spanish = voices.filter((voice) => /^es\b/i.test(voice.lang));
  const chosen = wanted ? spanish.find((voice) => voice.name === wanted) : undefined;
  if (chosen) return chosen;
  const score = (voice: V) =>
    (/es[-_]ES/i.test(voice.lang) ? 100 : 0) +
    (/natural|neural|premium|enhanced|mejorada/i.test(voice.name) ? 60 : 0) +
    (/elvira|ximena|abril|m[oó]nica|marisol|paulina|google|helena|laura/i.test(voice.name) ? 20 : 0) -
    (/jorge|pablo|[aá]lvaro|diego|juan|eddy|reed|rocko|grandpa|abuelo/i.test(voice.name) ? 30 : 0);
  return spanish.toSorted((a, b) => score(b) - score(a))[0] ?? null;
}
