/**
 * WhatsApp is not hers to read or send: the experimental linked account on his computer is retired.
 * Helen de Muse carries the real WhatsApp; this Helen only says so honestly and, when there is a
 * text and a person, leaves it written in a draft card to open or to commission from her.
 */
import type { Card } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import { makeDraft } from '../google/send.ts';
import type { HelenTool } from '../tool.ts';
import { recipient } from './correo.ts';

const DELEGATED =
  'WhatsApp lo lleva Helen de Muse, que funciona en el móvil y en el ordenador sin dejar ningún PC encendido. Yo no lo vinculo, no lo leo ni lo envío desde aquí.';

export const whatsappTools: HelenTool[] = [
  {
    name: 'whatsapps',
    description:
      'WhatsApp NO lo controla esta Helen: lo lleva Helen de Muse desde cualquier dispositivo. Úsala cuando pida mirar, leer o mandar WhatsApp para decirlo con honestidad. Si hay un texto y una persona, pásalos en texto y quien y queda escrito en una tarjeta para abrirlo o encargárselo a Helen de Muse por la cola/API. Nunca ofrezcas vincular WhatsApp en un ordenador ni ejecutar comandos. Para redactar un mensaje nuevo, redactar_whatsapp.',
    // Also the words of the voice shortcuts («sin contestar», «qué me ha contestado»): they land here and are handed over, never read here.
    when: (ctx) => mentions(ctx, /whats|wasap|guasap|contest|respond|respuesta|\baudios?\b|\bescrito\b|ha dicho|conversaci|sin leer|no hace falta/),
    status: 'WhatsApp lo lleva Helen de Muse',
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', description: 'Lo que pedía: mirar, leer, mandar…' },
        quien: { type: 'string', description: 'La persona, como la llama él, si hay un texto para ella' },
        texto: { type: 'string', maxLength: 2000, description: 'El texto ya redactado, si lo hay' },
      },
      required: ['hacer'],
    },
    async run({ quien, texto }: { hacer: string; quien?: string; texto?: string }, context) {
      if (quien && texto?.trim()) {
        const ctx = own(context);
        const draft = makeDraft(ctx, { via: 'whatsapp', ...(await recipient(quien, 'whatsapp', ctx)), body: texto.trim() });
        return {
          result: { delegado: 'helen-de-muse', canal: 'cola/API', borrador: 'en pantalla, SIN ENVIAR' },
          cards: [{ kind: 'draft', draft } satisfies Card],
          done: `${DELEGATED} Te dejo el texto preparado en la tarjeta: lo abres ya escrito o se lo encargas a ella.`,
        };
      }
      return {
        result: { delegado: 'helen-de-muse', canal: 'cola/API' },
        done: `${DELEGATED} Encárgaselo a ella; si quieres, te preparo aquí el texto.`,
      };
    },
  },
];
