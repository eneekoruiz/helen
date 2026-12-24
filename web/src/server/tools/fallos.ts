/** Her own mistakes, when he talks about them. */
import { code } from '../../lib/failures.ts';
import { mentions } from '../extras/shared.ts';
import { complain, understood } from '../failures.ts';
import type { HelenTool } from '../tool.ts';

export const fallosTools: HelenTool[] = [
  {
    name: 'fallo',
    description: 'Él dice que tu respuesta anterior estuvo mal o que apuntes un fallo (apuntar), o pregunta qué has entendido o por qué has hecho eso (entendido).',
    when: (ctx) => mentions(ctx, /\bfall|\bmal\b|\bbug\b|entendid|por que (?:has|hiciste)|equivoc/),
    parameters: {
      type: 'object',
      properties: { hacer: { type: 'string', enum: ['apuntar', 'entendido'] }, esperaba: { type: 'string', maxLength: 300, description: 'Lo que él quería, si lo ha dicho' } },
      required: ['hacer'],
    },
    async run({ hacer, esperaba }: { hacer: 'apuntar' | 'entendido'; esperaba?: string }, ctx) {
      if (hacer === 'entendido') {
        const done = understood(ctx.docs);
        return { result: { explicacion: done }, done };
      }
      const failure = await complain(ctx, { note: esperaba });
      return { result: { apuntado: code(failure) }, done: `Apuntado como ${code(failure)}. Lo tienes en Control, en Fallos, para pasárselo a Claude o copiarlo.` };
    },
  },
];
