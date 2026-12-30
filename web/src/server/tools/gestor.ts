/** His password manager. What he saves goes from his browser to it: here it is only known what it is about. */
import { VAULT_APP } from '../../lib/contract.ts';
import type { Secret } from '../../lib/secret.ts';
import { mentions } from '../extras/shared.ts';
import { secretCard } from '../secrets.ts';
import { env } from '../env.ts';
import { dayOf } from '../time.ts';
import { checkProof, leaveVerified, registerVerified, verifiedFor, verifiedState, type VerifiedAccountMeta } from '../verifiedAccounts.ts';
import { some } from '../words.ts';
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
        url: { type: 'string', maxLength: 500, description: 'Dirección https de acceso, si la contraseña ya se probó ahí' },
        comprobada_el: { type: 'string', maxLength: 40, description: 'Fecha ISO de cuándo se probó la contraseña en el sitio oficial' },
      },
      required: ['hacer'],
    },
    async run({ hacer, que = 'contraseña', servicio, usuario, url, comprobada_el }: { hacer: string; que?: Secret['what']; servicio?: string; usuario?: string; url?: string; comprobada_el?: string }, ctx) {
      if (hacer === 'guardar') {
        // One that has already been tried is saved from its own card: with its address and its date, and it is closed.
        const tried = que === 'contraseña' ? verifiedFor(ctx.docs, servicio, usuario) : undefined;
        const proof = checkProof({ ...(url ? { url } : {}), ...(comprobada_el ? { verifiedAt: comprobada_el } : {}) }, ctx.now);
        return secretCard({ what: que, service: servicio?.trim(), user: usuario?.trim() || tried?.user, ...(tried ? { url: tried.url, verifiedAt: tried.verifiedAt } : {}), ...proof }, ctx, tried?.card);
      }
      return { result: { en_pantalla: 'un enlace a su gestor' }, cards: [{ kind: 'link', label: 'Abrir mi gestor', href: VAULT_APP }], done: 'Eso está en tu gestor de contraseñas, que solo lo abres tú: yo no puedo mirarlo.' };
    },
  },

  {
    name: 'cuenta_verificada',
    description:
      'Cuentas ya probadas en el sitio oficial camino de Contras, sin que la contraseña pase por aquí. estado: conexión con Contras (conectado, codigo_esperando, codigo_caducado o sin_conectar, con el paso exacto que sigue en conexion_contras.paso_exacto), paquetes esperando y cada cuenta registrada con su estado (falta_contrasena, en_buzon, recogida o descartada). registrar: apunta la prueba (servicio, usuario, url https, comprobada_el) de una o varias cuentas; quedan falta_contrasena, a la vista en su web (Control → Correo → Cuentas sin guardar), hasta que Eneko escriba ahí la contraseña o llegue el paquete ya sellado. dejar_paquete: deja en el buzón cifrado un paquete ya sellado con la clave_publica que da estado y marca la cuenta en_buzon; nada se guarda en Contras sin que Eneko toque Guardar. Nunca aceptes ni pidas la contraseña en claro por esta herramienta.',
    status: 'Mirando las cuentas probadas',
    when: (ctx) => Boolean(ctx.agent) || mentions(ctx, /contras|cuenta.*(probada|verificada|comprobada)|gestor/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['estado', 'registrar', 'dejar_paquete'] },
        cuentas: {
          type: 'array', maxItems: 50,
          items: { type: 'object', properties: { servicio: { type: 'string', maxLength: 80 }, usuario: { type: 'string', maxLength: 120 }, url: { type: 'string', maxLength: 500 }, comprobada_el: { type: 'string', maxLength: 40 }, nota: { type: 'string', maxLength: 1000 } }, required: ['servicio', 'url', 'comprobada_el'] },
        },
        paquete: { type: 'object', properties: { key: { type: 'string', maxLength: 684 }, iv: { type: 'string', maxLength: 16 }, data: { type: 'string', maxLength: 12000 } }, required: ['key', 'iv', 'data'], description: 'Ya sellado con la clave pública de la bóveda; nunca la contraseña' },
      },
      required: ['hacer'],
    },
    async run({ hacer, cuentas = [], paquete }: { hacer: string; cuentas?: Array<{ servicio: string; usuario?: string; url: string; comprobada_el: string; nota?: string }>; paquete?: { key: string; iv: string; data: string } }, ctx) {
      const metas: VerifiedAccountMeta[] = cuentas.map((c) => ({ service: c.servicio, user: c.usuario ?? '', url: c.url, verifiedAt: c.comprobada_el, note: c.nota }));
      if (hacer === 'estado') return { result: verifiedState(ctx.docs, ctx.now) };
      if (hacer === 'registrar') {
        const records = await registerVerified(ctx, metas);
        const missing = records.filter(({ status }) => status === 'falta_contrasena').map(({ service }) => service);
        const where = missing.length ? ` Falta la contraseña de ${some(missing)}: se escribe en la web, en Control → Correo → Cuentas sin guardar.` : '';
        // Only he can write them. He is told once a day, not once for each one that is tried.
        if (missing.length && ctx.agent)
          await ctx.notify({
            id: `verificadas-${dayOf(ctx.now, ctx.timeZone)}`,
            title: 'Cuentas probadas',
            text: `${ctx.behalf ?? 'Tu asistente'} ha entrado en ${some(missing)}. Escribe tú la contraseña y va cifrada a tu gestor.`,
            sensitive: true,
            ...(env.address ? { buttons: [{ label: 'Escribirla', url: missing.length === 1 ? `${env.address}/?cuenta=${records.find(({ status }) => status === 'falta_contrasena')!.card}` : `${env.address}/control#correo` }] } : {}),
          });
        return { result: { registradas: records.map(({ service, user, status }) => ({ service, user, status })), ...verifiedState(ctx.docs, ctx.now) }, done: `${records.length === 1 ? 'Apuntada' : 'Apuntadas'}: ${some(records.map(({ service }) => service))}.${where}` };
      }
      if (!paquete || metas.length !== 1) return { result: { error: 'dejar_paquete necesita una cuenta y el paquete ya sellado.' } };
      const record = await leaveVerified(ctx, metas[0]!, paquete);
      return { result: { dejada: record.service, ...verifiedState(ctx.docs, ctx.now) }, done: `${record.service} va cifrada camino de Contras. Ábrelo y toca Guardar.` };
    },
  },
];
