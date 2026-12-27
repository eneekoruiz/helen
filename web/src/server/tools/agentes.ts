/** What other agents of his, like Muse, have asked for: he hears it and answers, and what he says yes to is done here. */
import type { Approval } from '../../lib/contract.ts';
import { decide, readApprovals } from '../approvals.ts';
import { own, type Context } from '../context.ts';
import { decideRequest, requestTitle } from '../financeRequests.ts';
import { runHome, type HomeOrder } from '../homeDevices.ts';
import { likeness } from '../tasks.ts';
import { clock } from '../time.ts';
import { ToolError, type HelenTool } from '../tool.ts';

const waiting = (ctx: Context): Approval[] => readApprovals(ctx).filter(({ status }) => status === 'pending');

function meant(ctx: Context, words = ''): Approval {
  const all = waiting(ctx);
  if (!all.length) throw new ToolError('No hay nada esperando su sí.');
  const [best] = words ? all.map((one) => ({ one, score: likeness(`${one.by} ${one.question} ${one.detail ?? ''}`, words) })).sort((a, b) => b.score - a.score) : [];
  const one = best && best.score >= 0.5 ? best.one : all.length === 1 ? all[0] : undefined;
  if (!one) throw new ToolError(`¿Cuál? Hay: ${all.slice(0, 5).map(({ by, question }) => `${by}: ${question}`).join('; ')}.`);
  return one;
}

/** «Encendida, y se apaga sola a las 21:40». */
export const homeDone = ({ device, timer }: Awaited<ReturnType<typeof runHome>>, { action, temperature }: Pick<HomeOrder, 'action' | 'temperature'>, timeZone: string): string =>
  `${device.name}: ${action === 'turn_off' ? 'apagado' : action === 'turn_on' ? 'encendido' : `a ${temperature} °C`}${timer ? `, y se apaga solo a las ${clock(new Date(timer.offAt), timeZone)}` : ''}.`;

const text = (maxLength: number) => ({ type: 'string', maxLength });

export const agentesTools: HelenTool[] = [
  {
    name: 'por_aprobar',
    description: 'Lo que otros agentes suyos, como Muse, le piden hacer y espera su sí: verlo, aprobarlo o rechazarlo. Solo lo decide él.',
    status: 'Mirando lo que te piden',
    when: (ctx) => waiting(own(ctx)).length > 0 || Boolean(ctx.live),
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['ver', 'aprobar', 'rechazar'] }, cual: { ...text(200), description: 'Cuál, si lo dice' } }, required: ['hacer'] },
    async run({ hacer, cual }: { hacer: 'ver' | 'aprobar' | 'rechazar'; cual?: string }, context) {
      const ctx = own(context);
      if (hacer === 'ver') return { result: { esperan: waiting(ctx).map(({ by, question, detail }) => ({ quien: by, que: question, ...(detail ? { detalle: detail } : {}) })) } };
      const one = meant(ctx, cual);
      if (hacer === 'rechazar') {
        await decide(ctx, one.id, false);
        return { result: { ok: true }, done: `Le he dicho que no a ${one.by}.` };
      }
      return { result: { pendiente: 'Se lo he preguntado.' }, ask: { question: `${one.by}: ${one.question}`, detail: one.detail, confirm: one.confirm, cancel: one.cancel, run: { tool: 'por_aprobar_ok', args: { id: one.id } }, minutes: 30 } };
    },
  },
  {
    name: 'por_aprobar_ok',
    description: 'Lo que pidió otro agente y él ha aprobado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: text(80) }, required: ['id'] },
    async run({ id }: { id: string }, context) {
      const { result } = await decide(own(context), id, true);
      return { result: { hecho: result }, done: result };
    },
  },
  {
    name: 'casa_ok',
    description: 'Lo que ha aprobado encender, apagar o poner en casa.',
    approvedOnly: true,
    parameters: {
      type: 'object',
      properties: { adapter: { type: 'string', enum: ['home_assistant', 'alexa'] }, entityId: text(120), action: { type: 'string', enum: ['turn_on', 'turn_off', 'set_temperature'] }, minutes: { type: 'number' }, temperature: { type: 'number' } },
      required: ['entityId', 'action'],
    },
    async run(order: HomeOrder, context) {
      const ctx = own(context);
      const done = await runHome(ctx, ctx.behalf ?? 'eneko', order);
      return { result: { aparato: done.device, ...(done.timer ? { se_apaga: done.timer.offAt } : {}) }, done: homeDone(done, order, ctx.timeZone) };
    },
  },
  {
    name: 'pedido_ok',
    description: 'Su respuesta al pedido de dinero o tarjetas de una persona.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: text(80), ok: { type: 'boolean' } }, required: ['id', 'ok'] },
    async run({ id, ok }: { id: string; ok: boolean }, context) {
      const request = await decideRequest(own(context), id, ok);
      return { result: { pedido: request.status }, done: ok ? `${requestTitle(request)}. Se lo paso a Muse para que te lo recuerde al salir y lo apunte.` : `Le he dicho que no a ${request.person}.` };
    },
  },
];
