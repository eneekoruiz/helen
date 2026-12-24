/**
 * «La próxima vez que hablemos del TFG, recuérdame…», «cuando termine Claude, avísame», «cuando conteste Javi…».
 * Matched by words, without the model. They expire in 90 days and never fire more than three times.
 */
import { newId } from '../crypto.ts';
import { NO_CONTACTS } from '../docs.ts';
import { findContact } from '../gestiones/contacts.ts';
import { likeness, tokens } from '../tasks.ts';
import { DAY, HOUR } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { mentions, notHis, plain } from './shared.ts';

export const LIFE = 90 * DAY;
export const MAX_TIMES = 3;

export interface Intent {
  id: string;
  on: 'tema' | 'ia' | 'mensaje';
  /** The topic, the agent ("claude", a project) or the person. */
  about: string;
  remind: string;
  createdAt: string;
  /** How many times it may fire. */
  times: number;
  fired: number;
  firedAt?: string;
  /** For messages: the number to watch. */
  phone?: string;
}
export interface IntentsDoc {
  intents: Intent[];
  /** Notices already sent, so no heartbeat repeats them. */
  told: string[];
}
export const NO_INTENTS: IntentsDoc = { intents: [], told: [] };

const alive = (intent: Intent, now: Date) => intent.fired < intent.times && now.getTime() - Date.parse(intent.createdAt) < LIFE;
export const liveIntents = (ctx: ToolContext): Intent[] => ctx.docs.read('intents', NO_INTENTS).intents.filter((intent) => alive(intent, ctx.now));

/** True the first time an id is seen; it is written down before anything is sent. */
export async function once(ctx: ToolContext, id: string): Promise<boolean> {
  let first = false;
  await ctx.docs.update('intents', NO_INTENTS, (doc) => {
    first = !doc.told.includes(id);
    return first ? { ...doc, told: [...doc.told, id].slice(-200) } : doc;
  });
  return first;
}

/** Marks as fired the ones that match and returns them. */
async function fire(ctx: ToolContext, matches: (intent: Intent) => boolean): Promise<Intent[]> {
  // One that may repeat waits half a day before doing it again.
  const ready = (intent: Intent) => alive(intent, ctx.now) && (!intent.firedAt || ctx.now.getTime() - Date.parse(intent.firedAt) > 12 * HOUR) && matches(intent);
  if (!ctx.docs.read('intents', NO_INTENTS).intents.some(ready)) return [];
  let fired: Intent[] = [];
  await ctx.docs.update('intents', NO_INTENTS, (doc) => {
    fired = doc.intents.filter(ready);
    return { ...doc, intents: doc.intents.map((i) => (ready(i) ? { ...i, fired: i.fired + 1, firedAt: ctx.now.toISOString() } : i)) };
  });
  return fired;
}

/** Every word of the topic is in the text, give or take the ending. */
export function talksAbout(text: string, topic: string): boolean {
  const said = tokens(text);
  const wanted = tokens(topic);
  return wanted.length > 0 && wanted.every((word) => said.some((other) => other === word || (word.length > 4 && other.startsWith(word.slice(0, -1)))));
}

/** What he asked to be reminded of when this came up. Call it with every message of his, before the model. */
export async function intentsFor(text: string, ctx: ToolContext): Promise<string[]> {
  return (await fire(ctx, (i) => i.on === 'tema' && talksAbout(text, i.about))).map((i) => i.remind);
}

export type ExtraEvent =
  | { type: 'agent_done'; agent: string; project?: string; goal?: string }
  /** A WhatsApp that reached one of his computers. `from` is a number. */
  | { type: 'message'; from: string; text: string };

export async function noticeIntents(event: ExtraEvent, ctx: ToolContext): Promise<void> {
  const digits = (phone: string) => phone.replace(/\D/g, '').slice(-9);
  const fired = await fire(ctx, (i) => {
    if (event.type === 'message') return i.on === 'mensaje' && !!i.phone && digits(i.phone) === digits(event.from);
    return i.on === 'ia' && talksAbout(`${event.agent} ${event.project ?? ''} ${event.goal ?? ''} ia agente`, i.about);
  });
  for (const intent of fired)
    await ctx.notify({
      id: `intent-${intent.id}-${intent.fired + 1}`,
      title: event.type === 'message' ? `${intent.about} ha contestado` : `${event.agent} ha terminado`,
      text: intent.remind,
      sensitive: event.type === 'message',
    });
}

/** Numbers to add to `PcReply.watch`, so the computer reports what they write. */
export const intentNumbers = (ctx: ToolContext): string[] => [...new Set(liveIntents(ctx).flatMap((i) => (i.phone ? [i.phone] : [])))];

export async function addIntent(ctx: ToolContext, { on, about, remind, always }: { on: Intent['on']; about: string; remind?: string; always?: boolean }): Promise<Intent> {
  if (!about.trim() || !tokens(about).length) throw new ToolError('Falta de qué o de quién depende.');
  let phone: string | undefined;
  if (on === 'mensaje') {
    phone = findContact(ctx.docs.read('contacts', NO_CONTACTS).contacts, about)?.phone;
    if (!phone) throw new ToolError(`No tengo el teléfono de ${about}: guárdalo antes en tus contactos.`);
  }
  const intent: Intent = { id: newId(), on, about: about.trim(), remind: plain(remind ?? `Ya ha pasado: ${about}`, 300), createdAt: ctx.now.toISOString(), times: always ? MAX_TIMES : 1, fired: 0, ...(phone ? { phone } : {}) };
  await ctx.docs.update('intents', NO_INTENTS, (doc) => {
    const kept = doc.intents.filter((i) => alive(i, ctx.now));
    if (kept.length >= 30) throw new ToolError('Ya hay 30 pendientes de este tipo. Que quite alguno.');
    return { ...doc, intents: [...kept, intent] };
  });
  return intent;
}

interface Args {
  hacer: 'apuntar' | 'ver' | 'quitar';
  al?: Intent['on'];
  de?: string;
  recordar?: string;
  cada_vez?: boolean;
}

export const intentTool: HelenTool<Args> = {
  name: 'cuando_pase',
  description: 'Recordatorios sin fecha, ligados a algo que pase: «la próxima vez que hablemos del TFG…», «cuando termine Claude, avísame», «cuando conteste Javi…». Con fecha, apuntar.',
  status: 'Apuntándolo para entonces',
  asks: ({ hacer, de, recordar }, ctx) => (hacer === 'apuntar' && notHis(ctx, /cuando|proxima vez|en cuanto|recuerd|avis/) ? `Cuando pase lo de «${de ?? ''}», recordarte: «${recordar ?? ''}».` : null),
  when: (ctx) => mentions(ctx, /cuando|proxima vez|en cuanto|si (?:hablamos|contesta|escribe)/) || liveIntents(ctx).length > 0,
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['apuntar', 'ver', 'quitar'] },
      al: { type: 'string', enum: ['tema', 'ia', 'mensaje'], description: 'tema: al hablar de ello; ia: al terminar un agente; mensaje: al escribir alguien' },
      de: { type: 'string', maxLength: 60, description: 'El tema (una o dos palabras), el agente o proyecto, o la persona' },
      recordar: { type: 'string', maxLength: 300, description: 'Lo que hay que decirle entonces' },
      cada_vez: { type: 'boolean', description: 'Solo si dice que cada vez: hasta tres' },
    },
    required: ['hacer'],
  },
  async run({ hacer, al = 'tema', de, recordar, cada_vez }, ctx) {
    const all = liveIntents(ctx);
    if (hacer === 'ver') return { result: { pendientes: all.map((i) => ({ cuando: `${i.on}: ${i.about}`, recordar: i.remind })) } };
    if (hacer === 'quitar') {
      const found = all.length === 1 ? all[0] : all.find((i) => likeness(`${i.about} ${i.remind}`, de ?? recordar ?? '') >= 0.6);
      if (!found) throw new ToolError(all.length ? `¿Cuál? Hay: ${all.map((i) => i.about).join(', ')}.` : 'No hay nada pendiente de ese tipo.');
      await ctx.docs.update('intents', NO_INTENTS, (doc) => ({ ...doc, intents: doc.intents.filter((i) => i.id !== found.id) }));
      return { result: { quitado: found.remind } };
    }
    const { remind } = await addIntent(ctx, { on: al, about: de ?? '', remind: recordar, always: cada_vez });
    const computer = al !== 'mensaje' || ctx.pc.state().some((pc) => pc.tools.includes('whatsapp'));
    return { result: { apuntado: remind, cuando: `${al}: ${de}`, ...(computer ? {} : { ojo: 'Para ver si contesta hace falta un ordenador suyo encendido con WhatsApp.' }) } };
  },
};
