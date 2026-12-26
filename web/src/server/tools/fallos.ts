/** Her own mistakes, and the ideas to make her better, when he talks about them. */
import { code } from '../../lib/failures.ts';
import { code as suggestionCode } from '../../lib/suggestions.ts';
import { mentions } from '../extras/shared.ts';
import { complain, understood } from '../failures.ts';
import { readSuggestions, suggest } from '../suggestions.ts';
import { ToolError, type HelenTool } from '../tool.ts';

export const fallosTools: HelenTool[] = [
  {
    name: 'fallo',
    description: 'Él dice que tu respuesta anterior estuvo mal o que apuntes un fallo (apuntar), o pregunta qué has entendido o por qué has hecho eso (entendido).',
    when: (ctx) =>
      mentions(
        ctx,
        /\bfall|\bmal\b|\bbug\b|entendid|por que (?:has|hiciste)|equivoc|apuntalo|apunta(?:lo|te)?\b.*\b(?:fallo|mal|bien)|no lo (?:has|estas) haciendo bien|no lo has hecho bien|te has confundido/,
      ),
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
  {
    name: 'sugerencia',
    description:
      'Apunta una sugerencia o idea de mejora para Helen (apuntar), o enseña las que están pendientes (ver). Si la idea es tuya, de Helen, usa de_quien: ellen; si te la dice él, de_quien: eneko. No es una tarea suya: eso va en apuntar.',
    status: 'Con las sugerencias',
    when: (ctx) => mentions(ctx, /\bsuger|\bideas?\b|\bmejoras?\b|\bmejorar\b|\bpropon|\bse me ocurre/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['apuntar', 'ver'] },
        texto: { type: 'string', maxLength: 400, description: 'La idea, en una frase' },
        de_quien: { type: 'string', enum: ['eneko', 'ellen'], description: 'De quién es la idea: ellen si es tuya, eneko si te la dice él' },
      },
      required: ['hacer'],
    },
    async run({ hacer, texto, de_quien = 'eneko' }: { hacer: 'apuntar' | 'ver'; texto?: string; de_quien?: 'eneko' | 'ellen' }, ctx) {
      if (hacer === 'ver') {
        const pending = readSuggestions(ctx.docs).list.filter(({ status }) => status === 'pendiente');
        return {
          result: {
            pendientes: pending.map((one) => ({ codigo: suggestionCode(one), texto: one.text, de_quien: one.from, veces: one.count })),
            cuantas: pending.length,
          },
        };
      }
      if (!texto?.trim()) throw new ToolError('Falta la idea: dime qué apunto como sugerencia.');
      const one = await suggest(ctx, { text: texto, from: de_quien });
      return {
        result: { apuntada: suggestionCode(one), texto: one.text, de_quien: one.from, veces: one.count },
        done:
          one.count > 1
            ? `Esa ya estaba apuntada como ${suggestionCode(one)}: van ${one.count} veces. La tienes en Control, en Sugerencias.`
            : `Apuntada como ${suggestionCode(one)}. La tienes en Control, en Sugerencias.`,
      };
    },
  },
];
