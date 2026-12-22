/** Helen in the Echo: what he says goes to the same conversation, and the answer has to be there before Alexa gives up. */
import type { X509Certificate } from 'node:crypto';
import model from '../../data/alexa-es.json' with { type: 'json' };
import { verifyAlexa, type AlexaRequest } from './alexaVerify.ts';
import { hear, type Heard } from './askRoute.ts';
import type { Talk } from './chat.ts';
import { createContext } from './context.ts';
import { env, redact } from './env.ts';
import { json, readBytes, toApiError } from './http.ts';
import { serviceStore } from './recordatorios.ts';

/** Alexa waits eight seconds, and the network takes its part. */
const PATIENCE = 6_500;

const intents: Array<{ name: string; samples: string[] }> = model.interactionModel.languageModel.intents;

/** What he said, whole. Alexa only sends what comes after "borra" or "cuándo": the first sample of each intent gives it back. */
export function utterance({ name, slots }: NonNullable<AlexaRequest['request']['intent']>): string | null {
  if (name === 'AMAZON.YesIntent') return 'sí';
  if (name === 'AMAZON.NoIntent') return 'no';
  if (name === 'AMAZON.HelpIntent') return '¿Qué puedes hacer?';
  const text = slots?.texto?.value?.trim();
  if (!text || name === 'HablarIntent') return text || null;
  return (intents.find((intent) => intent.name === name)?.samples[0] ?? '{texto}').replace('{texto}', () => text);
}

/** `open`: she keeps listening, and whatever he says next arrives whole. */
function speak(text: string, { open = false, chat = false } = {}): object {
  return {
    version: '1.0',
    sessionAttributes: { chat },
    response: {
      outputSpeech: { type: 'PlainText', text: text.slice(0, 6000) },
      shouldEndSession: !open,
      ...(open ? { directives: [{ type: 'Dialog.ElicitSlot', slotToElicit: 'texto', updatedIntent: { name: 'HablarIntent', confirmationStatus: 'NONE', slots: { texto: { name: 'texto', confirmationStatus: 'NONE' } } } }] } : {}),
    },
  };
}

/** The trusted roots and how long to wait only change in the tests. */
export const alexaRoute = (later: (job: () => Promise<void>) => void, { patience = PATIENCE, roots }: { patience?: number; roots?: X509Certificate[] } = {}) => async (req: Request): Promise<Response> => {
  const started = Date.now();
  let envelope: AlexaRequest;
  try {
    envelope = await verifyAlexa(await readBytes(req, 200_000), req.headers, env.alexaSkills, { roots });
  } catch (error) {
    console.warn('[helen] alexa refused:', redact(error instanceof Error ? error.message : 'unknown'));
    return json({ ok: false }, { status: 400 });
  }
  return json(await respond(envelope, later, Math.max(0, patience - (Date.now() - started))));
};

async function respond({ session, request }: AlexaRequest, later: (job: () => Promise<void>) => void, patience: number): Promise<object> {
  const chat = session?.attributes?.chat === true;
  if (request.type === 'LaunchRequest') return speak('Dime.', { open: true, chat: true });
  if (request.type !== 'IntentRequest' || !request.intent) return { version: '1.0', response: {} };
  const { intent } = request;
  const text = utterance(intent);
  if (/^AMAZON\.(?:Stop|Cancel|NavigateHome)Intent$/.test(intent.name) || /^(?:para|ya está|nada(?: más)?|adiós|hasta luego|eso es todo|gracias)$/i.test(text ?? '')) return speak('Hasta luego.');
  if (!text) return speak('No te he entendido. ¿Me lo repites?', { open: true, chat });

  const work = (async (): Promise<Heard> => {
    const store = await serviceStore();
    return hear({ request: { text }, store, channel: 'alexa', later: later as Talk['later'] });
  })();
  const slow = Symbol('slow');
  let timer: NodeJS.Timeout | undefined;
  const first = await Promise.race([work, new Promise<typeof slow>((resolve) => (timer = setTimeout(() => resolve(slow), patience)))]).catch((error) => error as Error);
  clearTimeout(timer);
  if (first === slow) {
    // It goes on without him; what comes out reaches his phone.
    later(async () => {
      const heard = await work.catch((error): Heard => ({ text: toApiError(error).message, speech: '' }));
      const buttons = heard.ask ? [{ label: heard.ask.confirm, confirm: { id: heard.ask.id, ok: true } }, { label: heard.ask.cancel, confirm: { id: heard.ask.id, ok: false } }] : [];
      await createContext(await serviceStore(), { channel: 'alexa' }).notify({ id: `alexa-${request.requestId}`, title: 'Lo del Echo', text: heard.text, buttons, sensitive: true, loud: true });
    });
    return speak(env.telegramToken ? 'Sigo con ello, te lo mando a Telegram.' : 'Sigo con ello, lo verás en la web.');
  }
  if (first instanceof Error) return speak(toApiError(first).message);
  const { speech, ask } = first as Heard;
  // A question keeps the microphone open; so does having started by calling her.
  return speak(speech || 'Hecho.', { open: chat || Boolean(ask) || speech.endsWith('?'), chat });
}
