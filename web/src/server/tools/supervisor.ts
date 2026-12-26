/** The security supervisor by voice (lote 10): what it decided, and its AI layer switch. The fixed rules have no switch. */
import { mentions } from '../extras/shared.ts';
import { setAi, setSupervisorLimits, supervisorView } from '../supervisor.ts';
import type { HelenTool } from '../tool.ts';

export const supervisorTools: HelenTool[] = [
  {
    name: 'supervisor',
    description:
      'El supervisor de seguridad que revisa cada acción antes de hacerla: reglas fijas primero (permisos, interruptores, límites de gasto y cuota, acciones prohibidas, secretos, confirmaciones obligatorias) y revisión con IA solo en lo dudoso, que puede permitir, denegar o preguntarle a él. ver: qué ha decidido cada capa y por qué, y si la capa de IA está encendida. capa_ia: encender o apagar solo la capa de IA, nunca las reglas fijas; apagada, lo dudoso se le pregunta a él. limites: su límite de gasto por acción en euros y de cuota en tokens, 0 sin límite. Solo cuando él lo pide en sus palabras.',
    status: 'Mirando el supervisor',
    when: (ctx) => mentions(ctx, /supervisor|revision con ia|capa de (seguridad|ia)/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'capa_ia', 'limites'] },
        encendida: { type: 'boolean' },
        limite_euros: { type: 'number', minimum: 0 },
        limite_tokens: { type: 'integer', minimum: 0 },
      },
      required: ['hacer'],
    },
    async run(args: { hacer: string; encendida?: boolean; limite_euros?: number; limite_tokens?: number }, ctx) {
      if (args.hacer === 'capa_ia') {
        await setAi(ctx, Boolean(args.encendida));
        return {
          result: { capa_ia: Boolean(args.encendida) },
          done: args.encendida
            ? 'Capa de IA del supervisor encendida: solo revisa lo que las reglas fijas dejan dudoso, y nunca aprueba lo prohibido.'
            : 'Capa de IA del supervisor apagada. Las reglas fijas siguen igual; lo dudoso te lo pregunto a ti.',
        };
      }
      if (args.hacer === 'limites') {
        await setSupervisorLimits(ctx, { spendLimitEuros: args.limite_euros, tokenBudget: args.limite_tokens });
        const view = supervisorView(ctx);
        return {
          result: { limite_euros: view.spendLimitEuros, limite_tokens: view.tokenBudget },
          done: `Límites del supervisor: ${view.spendLimitEuros ? `${view.spendLimitEuros} € por acción` : 'sin límite de gasto por acción'} y ${view.tokenBudget ? `${view.tokenBudget.toLocaleString('es-ES')} tokens por acción` : 'sin límite de cuota por acción'}.`,
        };
      }
      const view = supervisorView(ctx);
      const last = view.audit.slice(0, 5).map(({ tool, final, rules, ai }) => `${tool}: ${final} (${ai && 'decision' in ai ? `IA, ${ai.why}` : rules.why})`);
      return {
        result: { capa_ia: view.aiOn, cuentas: view.counts, ultimas: view.audit.slice(0, 10) },
        done: `Supervisor: reglas fijas siempre, capa de IA ${view.aiOn ? 'encendida, solo para lo dudoso' : 'apagada, lo dudoso te lo pregunto'}. En el registro: ${view.counts.permitir} permitidas, ${view.counts.denegar} denegadas y ${view.counts.preguntar} preguntadas.${last.length ? ` Últimas: ${last.join('; ')}.` : ' Todavía no hay decisiones registradas.'} El detalle está en Control, en Supervisor.`,
      };
    },
  },
];
