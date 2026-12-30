/** Duolingo: his streak from the public profile, and his daily task marked when he wins it. */
import { own } from '../context.ts';
import { connectDuolingo, disconnectDuolingo, duolingoState, tickDuolingo } from '../duolingo.ts';
import { mentions } from '../extras/shared.ts';
import { ToolError, type HelenTool } from '../tool.ts';

export const duolingoTools: HelenTool[] = [
  {
    name: 'duolingo',
    description:
      'Su racha de Duolingo y su tarea diaria. estado: si está conectado, la racha y si hoy ya está ganada. conectar: solo con su nombre de usuario público, sin contraseña ni sesión; se comprueba contra Duolingo antes de guardarlo y, si el perfil es privado o el usuario no es ese, no se conecta a ciegas. mirar: mira la racha ahora y marca su tarea diaria de Duolingo si hoy ya la ha ganado. desconectar: lo olvida. Conectado, Helen lo mira sola cada hora y marca la tarea el día que gane la racha, sin notas. Nunca pidas su contraseña de Duolingo.',
    status: 'Mirando Duolingo',
    when: (ctx) => Boolean(ctx.agent) || mentions(ctx, /duolingo|cubolingo/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['estado', 'conectar', 'mirar', 'desconectar'] },
        usuario: { type: 'string', maxLength: 60, description: 'Su nombre de usuario público de Duolingo, solo con conectar' },
      },
      required: ['hacer'],
    },
    async run({ hacer, usuario }: { hacer: string; usuario?: string }, context) {
      const ctx = own(context);
      try {
        if (hacer === 'estado') return { result: duolingoState(ctx) };
        if (hacer === 'conectar') {
          if (!usuario?.trim()) throw new ToolError('Falta su nombre de usuario público de Duolingo. La contraseña no hace falta ni se pide.');
          const state = await connectDuolingo(ctx, usuario);
          return { result: state, done: `Duolingo conectado como ${state.usuario}: racha de ${state.racha}. Cuando la ganes, te marco la tarea diaria sola.` };
        }
        if (hacer === 'mirar') {
          await tickDuolingo(ctx, true);
          return { result: duolingoState(ctx) };
        }
        return { result: await disconnectDuolingo(ctx), done: 'Duolingo desconectado: ya no miro la racha.' };
      } catch (error) {
        if (error instanceof ToolError) throw error;
        throw new ToolError(error instanceof Error ? error.message : 'Duolingo no ha contestado.');
      }
    },
  },
];
