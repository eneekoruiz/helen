/** His password manager. What he saves goes from his browser to it: here it is only known what it is about. */
import { VAULT_APP } from '../../lib/contract.ts';
import type { Secret } from '../../lib/secret.ts';
import { mentions } from '../extras/shared.ts';
import { secretCard } from '../secrets.ts';
import type { HelenTool } from '../tool.ts';

export const gestorTools: HelenTool[] = [
  {
    name: 'contrasena',
    description:
      'Una contraseña, un PIN o un código suyo. guardar: uno nuevo, uno que ha cambiado o que se le genere; le sale una tarjeta y lo escribe él. abrir_gestor: ver, buscar o borrar los que ya tiene. Tú no los ves: no se los pidas, no te los inventes y, si sale uno en una foto o un correo, no lo repitas.',
    status: 'Preparando la tarjeta',
    readOnly: true,
    when: (ctx) => Boolean(ctx.files) || mentions(ctx, /contras|passw|\bclaves?\b|\bp(?:in|uk)\b|\bcodigos?\b|gestor|credencial|\bwi-?fi\b/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['guardar', 'abrir_gestor'] },
        que: { type: 'string', enum: ['contraseña', 'PIN', 'código'] },
        servicio: { type: 'string', maxLength: 80, description: 'De qué es: «Netflix», «Wifi de casa»' },
        usuario: { type: 'string', maxLength: 120, description: 'Su correo o su usuario ahí, solo si lo dice' },
      },
      required: ['hacer'],
    },
    async run({ hacer, que = 'contraseña', servicio, usuario }: { hacer: string; que?: Secret['what']; servicio?: string; usuario?: string }, ctx) {
      if (hacer === 'guardar') return secretCard({ what: que, service: servicio?.trim(), user: usuario?.trim() }, ctx);
      return { result: { en_pantalla: 'un enlace a su gestor' }, cards: [{ kind: 'link', label: 'Abrir mi gestor', href: VAULT_APP }], done: 'Eso está en tu gestor de contraseñas, que solo lo abres tú: yo no puedo mirarlo.' };
    },
  },
];
