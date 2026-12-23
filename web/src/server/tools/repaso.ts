/** How his week, his month or his year has gone, to be looked at one page at a time. */
import { listed } from '../../lib/money.ts';
import { own } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import { lastRecap, recap, recapId, type Length } from '../recap.ts';
import { dayOf } from '../time.ts';
import { ToolError, understandSpan, type HelenTool } from '../tool.ts';

const LENGTHS: Record<string, Length> = { semana: 'week', mes: 'month', año: 'year' };

export const repasoTools: HelenTool[] = [
  {
    name: 'repaso',
    description: 'Su repaso de una semana, un mes o un año entero, para verlo pasando páginas: lo que ha hecho, sus cuentas, lo que ha comido, el gimnasio. Solo si lo pide: «hazme el repaso», «mi resumen del año», «qué tal me ha ido el mes». Para una cosa suelta (qué ha gastado, qué ha comido) está la herramienta de esa cosa.',
    status: 'Preparando tu repaso',
    readOnly: true,
    when: (ctx) => mentions(ctx, /\brepas|resum|wrapped|balance|estadistic|\b(?:como|que tal)\b.*\b(?:semana|mes|ano)\b/),
    parameters: {
      type: 'object',
      properties: {
        de: { type: 'string', enum: Object.keys(LENGTHS) },
        cual: { type: 'string', maxLength: 60, description: 'Solo si dice cuál: «esta semana», «noviembre», «2025». Vacío, el último que haya terminado' },
      },
      required: ['de'],
    },
    async run({ de, cual }: { de: string; cual?: string }, context) {
      const ctx = own(context);
      const { now, timeZone } = ctx;
      const length = LENGTHS[de]!;
      const span = cual ? understandSpan(cual, { now, timeZone, past: true }) : null;
      if (cual && !span) throw new ToolError(`No se entiende «${cual}». Prueba con «esta semana», «noviembre» o «este año».`);
      const { pages, ...of } = recap(ctx, span ? recapId(length, dayOf(span.from, timeZone)) : lastRecap(length, ctx));
      const facts = pages.flatMap(({ says }) => says ?? []);
      if (!pages.length) return { result: { nada: true }, done: `${of.when} no hay nada apuntado, así que no te puedo contar mucho.` };
      return {
        result: { [of.title]: pages.map(({ big, is, text, items }) => [`${big} ${is}`, text, items?.join('; ')].filter(Boolean).join('. ')) },
        cards: [{ kind: 'recap', recap: of }],
        done: `${of.title}: ${facts.length ? listed(facts.slice(0, 4)) : `${pages[0]!.big} ${pages[0]!.is}`}.`,
      };
    },
  },
];
