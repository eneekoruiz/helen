/**
 * la profesora, the teacher (phase 5), over Estudio: gaps and their checks, the culture game, missions and levels,
 * habit strength, what influences what, two-minute lessons, role-play practice and visual explanations.
 * Questions about his notes stay in `apuntes`; everything here is hers and switches off with her.
 */
import { sayCorrelation, suspectedGaps, type Priority } from '../../lib/profesor.ts';
import { mentions } from '../extras/shared.ts';
import {
  answerGame,
  answerLesson,
  deepenLesson,
  endPractice,
  ensureMissions,
  gameOpen,
  habitLines,
  keepVisual,
  practiceOpen,
  practiceTurn,
  profesorView,
  recentMoods,
  startGame,
  startLesson,
  startPractice,
  whatGoesWithWhat,
} from '../profesor.ts';
import { gapsOf, NO_QUIZ, sayGaps, startQuiz, type NewQuestion } from '../quiz.ts';
import { ToolError, type HelenTool } from '../tool.ts';
import { fold } from '../when.ts';

interface Args {
  hacer:
    | 'lagunas'
    | 'comprobar_lagunas'
    | 'prioridad'
    | 'juego'
    | 'responder_juego'
    | 'misiones'
    | 'habito'
    | 'correlaciones'
    | 'leccion'
    | 'responder_leccion'
    | 'profundizar'
    | 'practicar'
    | 'turno_practica'
    | 'terminar_practica'
    | 'visual';
  asignatura?: string;
  tema?: string;
  prioridad?: Priority;
  categoria?: string;
  preguntas?: NewQuestion[];
  respuestas?: number[];
  ruta?: string;
  escenario?: string;
  error?: { dicho: string; mejor: string; porque?: string };
  visual?: unknown;
}

const profesora: HelenTool<Args> = {
  name: 'profesora',
  description:
    'La profesora: lagunas con temas relacionados y sospechas por comprobar, juego de cultura general con seguimiento, misiones y nivel, fuerza del hábito, qué va con qué entre su ánimo, sueño, pasos, agua, comida, gimnasio y cuadernos, lecciones de 2 minutos con ruta, practicar idiomas y conversaciones difíciles (role-play con corrección) y explicaciones visuales como datos (tabla, diagrama, línea, comparación; nunca imágenes de fuera). Si contesta a una pregunta del juego, de una lección o sigue una práctica, usa responder_juego, responder_leccion o turno_practica con sus palabras tal cual.',
  status: 'Con la profesora',
  when: (ctx) =>
    gameOpen(ctx) ||
    Boolean(practiceOpen(ctx)) ||
    mentions(
      ctx,
      /laguna|floje|cultura general|juego|trivia|mision|nivel|habito|racha|influye|tiene que ver|me sienta|correlac|leccion|dos minutos|2 minutos|practica|idioma|ingles|frances|euskera|conversacion dificil|decir que no|aumento|reclamar|diagrama|tabla|explicame|profesora/,
    ),
  parameters: {
    type: 'object',
    properties: {
      hacer: {
        type: 'string',
        enum: ['lagunas', 'comprobar_lagunas', 'prioridad', 'juego', 'responder_juego', 'misiones', 'habito', 'correlaciones', 'leccion', 'responder_leccion', 'profundizar', 'practicar', 'turno_practica', 'terminar_practica', 'visual'],
      },
      asignatura: { type: 'string', maxLength: 60 },
      tema: { type: 'string', maxLength: 80 },
      prioridad: { type: 'string', enum: ['alta', 'media', 'baja'] },
      categoria: { type: 'string', maxLength: 40, description: 'Del juego: Historia, Geografía, Ciencia, Arte y letras, Deporte, Lengua y mundo' },
      preguntas: {
        type: 'array',
        maxItems: 10,
        description: 'Para comprobar_lagunas: una pregunta tuya por cada tema sospechoso, con su tema',
        items: {
          type: 'object',
          properties: {
            pregunta: { type: 'string', maxLength: 400 },
            respuesta: { type: 'string', maxLength: 600 },
            tema: { type: 'string', maxLength: 80 },
            relacionados: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 80 } },
          },
          required: ['pregunta', 'respuesta'],
        },
      },
      respuestas: { type: 'array', maxItems: 6, items: { type: 'integer', minimum: 0, maximum: 3 }, description: 'De la lección: 0=a, 1=b, 2=c' },
      ruta: { type: 'string', maxLength: 60, description: 'Ruta de lecciones: Ciencia cotidiana, Historia en breve, Palabras e idiomas, Tecnología sin humo' },
      escenario: { type: 'string', maxLength: 80, description: 'Qué practicar: un idioma, una conversación difícil o el título de la escena' },
      error: {
        type: 'object',
        description: 'En turno_practica, el error que has oído, si lo hay: lo que dijo, cómo se dice y por qué',
        properties: { dicho: { type: 'string', maxLength: 200 }, mejor: { type: 'string', maxLength: 200 }, porque: { type: 'string', maxLength: 200 } },
        required: ['dicho', 'mejor'],
      },
      visual: {
        type: 'object',
        description:
          'Explicación visual como datos: {kind:"tabla",title,columns,rows} | {kind:"diagrama",title,nodes:[{id,label,detail}],edges:[{from,to,label}]} | {kind:"linea",title,steps:[{label,detail}]} | {kind:"comparacion",title,left:{name,points},right:{name,points}}',
      },
    },
    required: ['hacer'],
  },
  async run(args, ctx) {
    const { hacer } = args;
    switch (hacer) {
      case 'lagunas':
        return { result: {}, done: sayGaps(ctx, args.asignatura ?? '') };
      case 'prioridad': {
        if (!args.tema?.trim() || !args.prioridad) throw new ToolError('Falta el tema o la prioridad.');
        let found = false;
        await ctx.docs.update('quiz', NO_QUIZ, (quiz) => ({
          ...quiz,
          gaps: (quiz.gaps ?? []).map((gap) => {
            const hit = fold(gap.topic) === fold(args.tema!) && (!args.asignatura || fold(gap.subject) === fold(args.asignatura));
            found = found || hit;
            return hit ? { ...gap, pinned: args.prioridad } : gap;
          }),
        }));
        if (!found) throw new ToolError(`No tengo ninguna laguna de «${args.tema}». Mira primero las lagunas.`);
        return { result: {}, done: `«${args.tema}» queda con prioridad ${args.prioridad}.` };
      }
      case 'comprobar_lagunas': {
        const suspected = suspectedGaps(gapsOf(ctx)).filter((gap) => !args.asignatura || fold(gap.subject) === fold(args.asignatura));
        if (!suspected.length) return { result: {}, done: 'No hay sospechas de lagunas por comprobar. Las abiertas ya están en el registro.' };
        if (!args.preguntas?.length)
          return {
            result: {
              sospechas: suspected.slice(0, 6).map(({ subject, topic }) => ({ asignatura: subject, tema: topic })),
              instruccion: 'Escribe una pregunta corta por cada tema sospechoso y vuelve a llamar a profesora con hacer comprobar_lagunas y las preguntas con su tema. No le enseñes las respuestas.',
            },
          };
        const subject = args.asignatura?.trim() || suspected[0]!.subject;
        return { result: {}, done: `Comprobamos las sospechas de ${subject}, una pregunta por tema.\n\n${await startQuiz(ctx, subject, args.preguntas)}` };
      }
      case 'juego':
        return { result: {}, done: await startGame(ctx, args.categoria ?? '') };
      case 'responder_juego':
        return { result: {}, done: await answerGame(ctx, ctx.said) };
      case 'misiones': {
        const missions = await ensureMissions(ctx);
        const view = profesorView(ctx);
        const lines = missions.map((mission) => {
          const progress = view.missions.find(({ id }) => id === mission.id)?.progress ?? 0;
          return `- ${mission.doneAt ? 'Hecha' : `${progress} de ${mission.target}`}: ${mission.title} (+${mission.xp} XP).`;
        });
        return { result: {}, done: [`Nivel ${view.level.level}, ${view.level.xp} XP; faltan ${view.level.missing} para el nivel ${view.level.level + 1}. Misiones de hoy:`, ...lines].join('\n') };
      }
      case 'habito': {
        const habits = habitLines(ctx);
        if (!habits.length) return { result: {}, done: 'Aún no hay cuadernos con días bastantes para medir la fuerza de un hábito. Apunta unos días y lo vemos.' };
        return {
          result: {},
          done: habits
            .map(({ book, strength, word, streakNote }) => `- ${book}: fuerza ${Math.round(strength * 100)} de 100, ${word} (${streakNote}).`)
            .join('\n'),
        };
      }
      case 'correlaciones': {
        const found = whatGoesWithWhat(ctx, await recentMoods(ctx));
        if (!found.length)
          return {
            result: {},
            done: 'Con lo que hay no se ve ninguna relación clara. Miro tu ánimo, lo que duermes, los pasos, el agua, la comida, el gimnasio y tus cuadernos: hacen falta al menos doce días con datos de dos de ellos y que se muevan juntos de verdad.',
          };
        return { result: {}, done: found.slice(0, 4).map(sayCorrelation).join('\n') };
      }
      case 'leccion':
        return { result: {}, done: await startLesson(ctx, args.ruta ?? '') };
      case 'responder_leccion': {
        const answers = args.respuestas ?? [...ctx.said.toLowerCase().matchAll(/[abc]/g)].map(([letter]) => 'abc'.indexOf(letter));
        return { result: {}, done: await answerLesson(ctx, answers) };
      }
      case 'profundizar':
        return { result: {}, done: await deepenLesson(ctx) };
      case 'practicar':
        return { result: {}, done: await startPractice(ctx, args.escenario ?? '') };
      case 'turno_practica':
        return {
          result: {},
          done: await practiceTurn(ctx, ctx.said, args.error ? { said: args.error.dicho, better: args.error.mejor, why: args.error.porque ?? '' } : undefined),
        };
      case 'terminar_practica':
        return { result: {}, done: await endPractice(ctx) };
      case 'visual':
        return { result: {}, done: await keepVisual(ctx, args.visual) };
    }
  },
};

export const profesoraTools: HelenTool[] = [profesora];
