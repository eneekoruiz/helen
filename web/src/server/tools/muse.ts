/** What Muse does and she does not: she says so plainly and, when Muse comes for errands, leaves it on her list with his yes. */
import { comingIn, PROXIMAMENTE } from '../../lib/proximamente.ts';
import { mentions } from '../extras/shared.ts';
import { museLink, toMuse } from '../muse.ts';
import type { HelenTool } from '../tool.ts';
import { fold } from '../when.ts';

const WORDS = new RegExp([...PROXIMAMENTE.flatMap(({ muse, words }) => (muse ? [words.source] : [])), '\\bmuse\\b'].join('|'));
const errand = { type: 'string', minLength: 5, maxLength: 2000, description: 'Lo que hay que hacer, completo y claro para quien no ha oído la conversación, sin añadir nada que no haya pedido' };

export const museTools: HelenTool[] = [
  {
    name: 'pasar_a_muse',
    description:
      'Lo que tú no haces y hace Muse, su otra asistente, con sus cuentas conectadas: leer y mandar WhatsApp, llamar, elegir música en Spotify, Instagram, comprar y pagar, reservar, seguir un vuelo, tramitar bajas y cambios, crear imágenes o vídeos y entrar en webs con su usuario. Úsala en cuanto pida algo de eso, o que se lo digas a Muse. Apuntar que tiene que llamar o comprar algo no es esto. Un WhatsApp nuevo para alguien, antes redactar_whatsapp.',
    status: 'Mirando si se lo paso a Muse',
    when: (ctx) => mentions(ctx, WORDS),
    parameters: { type: 'object', properties: { encargo: errand }, required: ['encargo'] },
    async run({ encargo }: { encargo: string }, ctx) {
      const { on } = museLink(ctx);
      if (!on) {
        const coming = comingIn(fold(encargo));
        return {
          result: { proximamente: coming?.label ?? 'todavía no lo hago yo', lo_hace: 'Muse' },
          done: `Eso todavía no lo hago yo: próximamente. ${coming?.meanwhile ?? 'Lo hace Muse.'} Díselo así: «${encargo.replace(/[.\s]+$/, '')}».`,
        };
      }
      return {
        result: { falta_su_si: 'dejárselo a Muse' },
        ask: { question: '¿Se lo dejo a Muse?', detail: encargo, confirm: 'Sí, pásaselo', cancel: 'No', run: { tool: 'pasar_a_muse_ok', args: { encargo } } },
      };
    },
  },
  {
    name: 'pasar_a_muse_ok',
    description: 'Deja en la lista de Muse el encargo que él ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { encargo: errand }, required: ['encargo'] },
    async run({ encargo }: { encargo: string }, ctx) {
      await toMuse(ctx, encargo);
      return { result: { en_la_lista_de: 'Muse' }, done: 'Está en la lista de Muse. Te aviso cuando conteste.' };
    },
  },
];
