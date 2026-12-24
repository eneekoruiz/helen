/** Who waits for an answer of his on WhatsApp, in words. The same for the screen, the voice and the notices. */
import type { HelenState, Unanswered } from './contract.ts';

const some = (count: number, one: string, many: string) => (count === 1 ? `un ${one}` : `${count} ${many}`);

/** "3 audios (4 min) y 2 mensajes". */
export function pile({ texts, audios, seconds }: Pick<Unanswered, 'texts' | 'audios' | 'seconds'>): string {
  const long = seconds >= 60 ? `${Math.round(seconds / 60)} min` : seconds ? `${seconds} s` : '';
  return [...(audios ? [`${some(audios, 'audio', 'audios')}${long ? ` (${long})` : ''}`] : []), ...(texts ? [some(texts, 'mensaje', 'mensajes')] : [])].join(' y ');
}

/** "desde hace 5 h", "desde hace 3 días". */
export function sinceWhen(iso: string, now: Date): string {
  const hours = (now.getTime() - Date.parse(iso)) / 3_600_000;
  if (hours < 1) return 'desde hace un rato';
  if (hours < 24) return `desde hace ${Math.round(hours)} h`;
  const days = Math.round(hours / 24);
  return `desde hace ${days === 1 ? 'un día' : `${days} días`}`;
}

/** He would want to know: it is longer than he usually takes with them and they expect something. */
export const forgotten = ({ seldom, due, audios, asks, texts }: Unanswered, now: Date): boolean => !seldom && Date.parse(due) <= now.getTime() && (audios > 0 || Boolean(asks) || texts >= 3);

/** What there is for him in WhatsApp right now: people he has left without an answer and answers he has not read. */
export const forHim = ({ whatsapp }: Pick<HelenState, 'whatsapp'>, now: Date) => ({
  waiting: (whatsapp?.waiting ?? []).filter((item) => forgotten(item, now)),
  talks: (whatsapp?.talks ?? []).filter(({ fresh }) => fresh),
});

/** "+34600112233" → "600 11 22 33". */
export const tellPhone = (phone: string): string => (/^\+34\d{9}$/.test(phone) ? phone.slice(3).replace(/(\d{3})(\d\d)(\d\d)(\d\d)/, '$1 $2 $3 $4') : phone);

export const chatLink = (phone: string): string => `https://wa.me/${phone.replace(/\D/g, '')}`;
