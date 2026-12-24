/** Closing her everywhere with one sentence: the day his phone is lost there is no time to look for a button. */
import { shut } from '../access.ts';
import type { HelenTool } from '../tool.ts';

export const seguridadTools: HelenTool[] = [
  {
    name: 'cerrar_todo',
    description:
      'Cierra Helen en todas partes al momento: web, Telegram, Echo, Siri y ordenadores. Solo se abre otra vez con su contraseña. Úsala si lo pide («bloquéalo todo»). Si cuenta que le han robado o ha perdido un dispositivo, o que alguien ha entrado, propónselo.',
    status: 'Cerrándolo todo',
    parameters: { type: 'object', properties: {} },
    async run(_args, ctx) {
      if (ctx.demo) return { result: { demo: true }, done: 'En el modo de prueba no hay nada que cerrar.' };
      await shut(ctx);
      return {
        result: { cerrado: true },
        done: 'Cerrado todo: la web, Telegram, el Echo, Siri y tus ordenadores. No miro tu correo ni mando nada. Para abrirlo otra vez, entra en la web con tu contraseña.',
      };
    },
  },
];
