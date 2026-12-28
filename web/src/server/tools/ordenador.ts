/** His computers, as things he can use from wherever he is: turn one on, put something on it, or bring a file from it. */
import type { PcAction, PcState } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { setPerf } from '../potencia.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';

const DOES: Record<string, { action: PcAction; needs?: string; done: (name: string, value: string) => string }> = {
  encender: { action: 'wake', done: (name) => `Le he mandado a ${name} la señal de encenderse. Tarda un minuto.` },
  abrir: { action: 'open', needs: '¿Qué abro?', done: (name, value) => `Abro ${value} en ${name}.` },
  volumen: { action: 'volume', needs: '¿A cuánto? De 0 a 100, sube, baja o silencio.', done: (name, value) => `Volumen de ${name}: ${value}.` },
  musica: { action: 'media', needs: '¿Play, siguiente o anterior?', done: (name) => `Hecho en ${name}.` },
  bloquear: { action: 'lock', done: (name) => `Bloqueo ${name}.` },
  captura: { action: 'screenshot', done: (name) => `Le pido a ${name} una captura. Te llega por Telegram.` },
  avisar: { action: 'notify', needs: '¿Qué texto pongo?', done: (name) => `Sale en la pantalla de ${name}.` },
  suspender: { action: 'sleep', done: (name) => `${name} se suspende en unos segundos.` },
  apagar: { action: 'shutdown', done: (name) => `${name} se apaga en un minuto.` },
};

interface Args {
  hacer: keyof typeof DOES | 'archivo' | 'ritmo';
  equipo?: string;
  valor?: string;
}
const targetOf = (context: ToolContext, { hacer, equipo }: Args): PcState => {
  const { pc } = own(context);
  if (equipo) return pc.named(equipo);
  const fit = pc.state().filter(({ online }) => online === (hacer !== 'encender'));
  if (fit.length === 1 || (fit.length && hacer !== 'encender')) return fit[0]!;
  throw new ToolError(fit.length ? `¿Cuál? Están apagados ${fit.map(({ name }) => name).join(' y ')}.` : hacer === 'encender' ? 'Todos sus ordenadores están ya encendidos.' : 'Ahora mismo no hay ningún ordenador encendido.');
};

export const ordenadorTools: HelenTool[] = [
  {
    name: 'ordenador',
    description:
      'Sus ordenadores: encender, abrir un programa o una página https, volumen (0 a 100, sube, baja, silencio), musica (play, siguiente, anterior), bloquear, captura (a su Telegram), avisar (un texto en la pantalla), suspender y apagar. ritmo, y con él el ruido: pleno, equilibrado, silencioso o auto, según esté en casa y la hora. archivo: lo busca por como lo llama y se lo manda a Telegram.',
    status: 'Con tu ordenador',
    when: (ctx) => ctx.pc.state().length > 0,
    asks(args: Args, ctx) {
      if (!['abrir', 'captura', 'suspender', 'apagar'].includes(args.hacer)) return null;
      // Said by him, only what turns it off is asked: he may be in the middle of something there.
      if (!ctx.others.read && args.hacer !== 'suspender' && args.hacer !== 'apagar') return null;
      const { name } = targetOf(ctx, args);
      return { abrir: `Abrir ${args.valor} en ${name}`, captura: `Hacer una captura de la pantalla de ${name} y mandarla a tu Telegram`, suspender: `Suspender ${name}`, apagar: `Apagar ${name}` }[args.hacer as string] ?? null;
    },
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: [...Object.keys(DOES), 'ritmo', 'archivo'] },
        equipo: { type: 'string', maxLength: 80, description: 'Cuál, si lo dice' },
        valor: { type: 'string', maxLength: 250, description: 'Qué abrir, el volumen, el texto del aviso o cómo llama al archivo' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      const value = args.valor?.trim() ?? '';
      if (args.hacer === 'ritmo') {
        const manual = (['auto', 'pleno', 'equilibrado', 'silencioso'] as const).find((one) => one === value.toLowerCase());
        if (!manual) throw new ToolError('¿Pleno, equilibrado, silencioso o auto?');
        const { mode, why } = await setPerf(ctx, manual);
        const deaf = ctx.pc.state().filter(({ can }) => !can.includes('power')).map(({ name }) => name);
        return { result: { ritmo: mode, porque: why, ...(deaf.length ? { no_me_dejan: deaf } : {}) }, done: `Ritmo ${mode}${manual === 'auto' ? `, porque ${why}` : ''}.${deaf.length ? ` ${deaf.join(' y ')} no me ${deaf.length === 1 ? 'deja' : 'dejan'} cambiarlo.` : ''}` };
      }
      const target = targetOf(ctx, args);
      if (args.hacer === 'archivo') {
        if (value.length < 2) throw new ToolError('¿Qué archivo? Dime cómo lo llamas.');
        await ctx.pc.enqueue({ kind: 'file', query: value.slice(0, 200), to: 'telegram' }, { device: target.id, tell: true });
        return { result: { pedido: true }, done: `Lo busco en ${target.name}. Si lo encuentro, te llega por Telegram.` };
      }
      const { action, needs, done } = DOES[args.hacer]!;
      if (needs && !value) throw new ToolError(needs);
      await ctx.pc.control(target.id, action, value || undefined);
      return { result: { pedido: true, equipo: target.name }, done: done(target.name, value) };
    },
  },
];
