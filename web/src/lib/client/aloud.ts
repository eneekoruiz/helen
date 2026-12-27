import { pickVoice } from '../speech';

/** Reads a text with the voice of the device, after whatever it is already saying. False where there is no voice. */
export function aloud(text: string, done?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(window.speechSynthesis.getVoices(), null);
  utterance.lang = voice?.lang ?? 'es-ES';
  if (voice) utterance.voice = voice;
  if (done) utterance.onend = done;
  window.speechSynthesis.speak(utterance);
  return true;
}
export const hush = (): void => {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
};
