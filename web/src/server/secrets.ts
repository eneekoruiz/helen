/** Passwords in what he says: they are taken out before anyone reads them, and he saves them from a card that only his browser fills in. */
import type { Card } from '../lib/contract.ts';
import { nameSecret, secretIn, secretSaid, type Secret } from '../lib/secret.ts';
import { newId } from './crypto.ts';
import { NO_CHAT } from './docs.ts';
import { env } from './env.ts';
import type { ToolContext, ToolOutcome } from './tool.ts';
import { vaultState } from './vault.ts';
import { fold } from './when.ts';

type About = Omit<Secret, 'value'> & { url?: string; verifiedAt?: string };

const ELSEWHERE = 'Guárdala en la web, escribiéndola tú: ahí no la veo ni yo.';

/** Where he writes it. Only the web has a card for that: from anywhere else, the way to it. */
const cardsFor = (secrets: About[], channel: ToolContext['channel'], open?: string): Card[] =>
  channel === 'web'
    ? secrets.map(({ what, service, user, url, verifiedAt }) => ({ kind: 'secret', id: open ?? newId(), what, ...(service ? { service } : {}), ...(user ? { user } : {}), ...(url ? { url } : {}), ...(verifiedAt ? { verifiedAt } : {}) }))
    : env.address
      ? [{ kind: 'link', label: 'Guardarla en la web', href: `${env.address}/?${new URLSearchParams({ texto: `Guarda ${nameSecret(secrets[0]!).replace(/^U/, 'u')}` })}` }]
      : [];

/** A card to write one. Nothing is saved until he does. */
export function secretCard(about: About, { channel }: Pick<ToolContext, 'channel'>, id?: string): ToolOutcome {
  const web = channel === 'web';
  return {
    result: { en_pantalla: web ? 'la tarjeta para escribirla' : 'un enlace a la web', guardada: 'todavía no: la guarda él' },
    cards: cardsFor([about], channel, id),
    done: web ? 'Escríbela aquí o deja que la genere: yo no la veo.' : `Las contraseñas no me las des por aquí. ${ELSEWHERE}`,
  };
}

/** One in what the model was about to write somewhere: heard in the live voice, or read in a photo or a mail. */
export function secretInside(args: unknown): About | null {
  if (typeof args === 'string') return secretIn(args)?.secrets[0] ?? null;
  if (!args || typeof args !== 'object') return null;
  for (const value of Object.values(args)) {
    const found = secretInside(value);
    if (found) return found;
  }
  return null;
}

export interface Guarded {
  /** What else he said, to go on with it. '' when there was nothing else. */
  said: string;
  reply: string;
  cards: Card[];
  /** What is kept of his words in the conversation. */
  kept: string;
}

/** Before anyone reads what he says. Null when there is nothing to hide. */
export function guardSecret(said: string, { channel, docs, now }: Pick<ToolContext, 'channel' | 'docs' | 'now'>): Guarded | null {
  const found = secretSaid(said, docs.read('chat', NO_CHAT).turns, now);
  if (!found) return null;
  const { secrets, rest, kept, open } = found;
  const one = secrets.length === 1;
  const it = one ? (secrets[0]!.what === 'contraseña' ? 'la' : 'lo') : 'las';
  const sending = /\b(?:di|escribi|envia|manda|pasa)r{0,1}(?:se|le|les)(?:lo|la|)\b/.test(fold(said));
  const reply =
    channel === 'web'
      ? `${sending ? 'Eso no lo mando yo, que tendría que leerlo. ' : ''}Te ${it} he puesto ${one ? 'en la tarjeta' : 'cada una en su tarjeta'}${vaultState(docs) ? `: dale a guardar y va${one ? '' : 'n'} a tu gestor` : `, para que ${it} lleves a tu gestor`}. Yo no me ${it} quedo.`
      : channel === 'alexa' || channel === 'siri'
        ? `Las contraseñas no me las digas en voz alta. ${ELSEWHERE}`
        : `Las contraseñas no me las escribas por aquí, que se quedan en el historial: borra ese mensaje. ${ELSEWHERE}`;
  return { said: rest, reply, cards: cardsFor(secrets, channel, one ? open : undefined), kept };
}
