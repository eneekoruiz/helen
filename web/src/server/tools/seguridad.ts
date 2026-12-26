/** Closing her everywhere with one sentence, and the gentle stop (71): a kind, reversible pause beside it. */
import { shut } from '../access.ts';
import { mentions } from '../extras/shared.ts';
import { isPaused, pauseAll, resumeAll } from '../permisos.ts';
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
  {
    name: 'parar_todo',
    description:
      'Parar todo con calma (71): pausa amable y reversible de avisos por iniciativa, rutinas, encargos en segundo plano y altavoz. No es el cierre de seguridad: no pide contraseña para volver, y los temporizadores y alarmas siguen. Úsala con «para todo», «pausa todo», «déjame en paz un rato». Para robo o pérdida, cerrar_todo.',
    status: 'Parándolo todo con calma',
    when: (ctx) => mentions(ctx, /para todo|pausa todo|parar todo|dejame en paz|silencio total/),
    parameters: { type: 'object', properties: { por_que: { type: 'string', maxLength: 160 } } },
    async run({ por_que }: { por_que?: string }, ctx) {
      const pause = await pauseAll(ctx, por_que);
      return {
        result: { pausa: pause },
        done: 'Parado todo con calma: sin avisos por iniciativa, rutinas ni encargos en segundo plano. Los temporizadores y alarmas siguen, y tus datos quedan como están. Di «reanuda todo» cuando quieras volver; sin contraseñas.',
      };
    },
  },
  {
    name: 'reanudar_todo',
    description: 'Vuelve de la pausa amable de parar_todo: avisos, rutinas y encargos otra vez como estaban.',
    status: 'Reanudando',
    when: (ctx) => mentions(ctx, /reanuda|vuelve a la normalidad|ya puedes|quita la pausa/) || Boolean(isPaused(ctx)),
    parameters: { type: 'object', properties: {} },
    async run(_args, ctx) {
      const was = await resumeAll(ctx);
      return { result: { reanudado: was }, done: was ? 'Reanudado todo: avisos, rutinas y encargos como estaban.' : 'No estaba en pausa; todo sigue como estaba.' };
    },
  },
];
