/** One search in everything of his: what he did, ate, paid or noted, and what they have talked about. */
import { own } from '../context.ts';
import { searchAll, wordsOf } from '../memory.ts';
import { ToolError, type HelenTool } from '../tool.ts';
import { understandSpan } from '../when.ts';

export const memoriaTools: HelenTool[] = [
  {
    name: 'buscar_en_todo',
    description:
      'Busca a la vez en todo lo suyo, también lo ya hecho, lo de hace meses y lo que habéis hablado: «¿cuándo fui al dentista por última vez?», «¿en qué quedé con Iker?», «¿qué hice el sábado?». Úsala antes de decir que no lo sabes. Para lo que tiene que hacer, ver_tareas.',
    status: 'Haciendo memoria',
    readOnly: true,
    parameters: {
      type: 'object',
      properties: {
        que: { type: 'string', maxLength: 200, description: 'Solo lo que busca, sin la pregunta: «dentista», «Iker», «regalo Ane»' },
        cuando: { type: 'string', maxLength: 80, description: 'El periodo con sus palabras, solo si lo dice: «el sábado», «en noviembre»' },
      },
    },
    async run({ que = '', cuando }: { que?: string; cuando?: string }, context) {
      const ctx = own(context);
      const words = wordsOf(que);
      const span = cuando ? understandSpan(cuando, { now: ctx.now, timeZone: ctx.timeZone, past: true }) : null;
      if (!words.length && !span) throw new ToolError(cuando ? `No se entiende el periodo «${cuando}». Prueba con «el sábado» o «noviembre».` : 'Falta qué buscar.');
      let { found, blind } = await searchAll(ctx, { words, span });
      const wider = span && words.length > 0 && !Object.keys(found).length;
      // "Hace un mes" is hardly ever a month to the day.
      if (wider) ({ found, blind } = await searchAll(ctx, { words, span: null }));
      const some = Object.keys(found).length > 0;
      return {
        result: {
          ...(some ? { encontrado: found } : { nada: 'No hay nada de eso ni apuntado ni hablado. Díselo tal cual, sin inventar.' }),
          ...(some && wider ? { ojo: `De «${cuando}» no hay nada: esto es de otras fechas` } : {}),
          ...(blind.length ? { sin_mirar: `No han contestado: ${blind.join(', ')}. Dilo si no lo encuentras` } : {}),
        },
      };
    },
  },
];
