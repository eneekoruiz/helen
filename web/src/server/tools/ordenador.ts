/** His computers, as things he can use from wherever he is: see how they are, turn one on, put something on it, or bring a file from it. */
import type { PcAction, PcState } from '../../lib/contract.ts';
import type { Context } from '../context.ts';
import { own } from '../context.ts';
import { NO_PC } from '../docs.ts';
import { CPU_MAX, perfNow, setPerf } from '../potencia.ts';
import { presence } from '../spots.ts';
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
  hacer: 'ver' | keyof typeof DOES | 'archivo' | 'ritmo' | 'terminal';
  equipo?: string;
  valor?: string;
}

const NONE = 'Todavía no hay ningún ordenador conectado a Helen: no se puede ver, despertar ni cambiar el ritmo de ninguno. Hay que conectarlo una vez con «helen conectar» y contestar «Todo».';

const targetOf = (context: ToolContext, { hacer, equipo }: Args): PcState => {
  const { pc } = own(context);
  if (equipo) return pc.named(equipo);
  const states = pc.state();
  if (!states.length) throw new ToolError(NONE);
  const fit = states.filter(({ online }) => online === (hacer !== 'encender'));
  if (fit.length === 1 || (fit.length && hacer !== 'encender')) return fit[0]!;
  throw new ToolError(fit.length ? `¿Cuál? Están apagados ${fit.map(({ name }) => name).join(' y ')}.` : hacer === 'encender' ? 'Todos sus ordenadores están ya encendidos.' : 'Ahora mismo no hay ningún ordenador encendido.');
};

/** Why a command cannot go to his terminal, if it cannot. What his phone would not show him whole, and as it is, is not asked. */
const commandProblem = (target: PcState, command: string): string | null =>
  !command
    ? '¿Qué comando ejecuto?'
    : !target.can.includes('terminal')
      ? `${target.name} no deja usar su terminal: al conectarlo hay que contestar «Todo» con «helen conectar».`
      : /[^\P{C}\n\t]/u.test(command)
        ? 'Ese comando lleva caracteres que no se ven y no lo ejecuto. Escríbelo sin ellos.'
        : null;

/** Who could wake it: another computer of his, on line now, that is allowed to send the signal on its network. */
const wakeVia = (states: PcState[], target: PcState): PcState | undefined => states.find((one) => one.online && one.id !== target.id && one.can.includes('wake'));

/** Whether waking it is possible at all, and if not, why not. The network address itself never leaves here. */
function waking(ctx: Context, states: PcState[], target: PcState): { puede: boolean; via: string | null; porque: string } {
  if (target.online) return { puede: false, via: null, porque: 'ya está en línea' };
  const via = wakeVia(states, target);
  if (!via) return { puede: false, via: null, porque: 'no hay otro ordenador en línea en su red que pueda mandarle la señal' };
  if (!ctx.docs.read('pc', NO_PC).devices[target.id]?.report.lan) return { puede: false, via: via.name, porque: 'no consta su dirección de red: tiene que haberse conectado alguna vez con el programa al día' };
  return { puede: true, via: via.name, porque: `${via.name} está en línea y puede mandarle la señal` };
}

/** The pace that is kept, and to whom it can actually be given right now. Kept is not the same as applied. */
function pace(ctx: Context) {
  const { manual, mode, why } = perfNow(ctx);
  const states = ctx.pc.state();
  const able = states.filter(({ online, can }) => online && can.includes('power'));
  return {
    manual,
    modo: mode,
    porque: why,
    aplicable_a: able.map(({ name }) => name),
    // The receipt: what each computer read back from itself. Encargado is not confirmado.
    confirmado_a: able.filter(({ power }) => power?.cpuMax === CPU_MAX[mode]).map(({ name }) => name),
    esperando_acuse: able
      .filter(({ power }) => power?.cpuMax !== CPU_MAX[mode])
      .map(({ name, power, version }) => ({ equipo: name, porque: power ? `él mismo lee un máximo de procesador del ${power.cpuMax} % y el ritmo ${mode} es el ${CPU_MAX[mode]} %` : `aún no ha leído de vuelta su ritmo (programa ${version ?? 'sin versión'}: si es anterior al acuse, hay que actualizarlo en el PC; si no, no ha podido leerlo con powercfg)` })),
    sin_aplicar: states
      .filter(({ online, can }) => !(online && can.includes('power')))
      .map(({ name, online }) => ({ equipo: name, porque: online ? 'no deja cambiar el ritmo: al conectarlo hay que contestar «Todo»' : 'desconectado: se le dirá cuando vuelva, si deja cambiarlo' })),
  };
}

function view(ctx: Context) {
  const states = ctx.pc.state();
  const ritmo = pace(ctx);
  const ordenadores = states.map((one) => ({
    equipo: one.name,
    estado: one.online ? 'en_linea' : 'desconectado',
    ultima_vez: one.at,
    ...(one.always ? { siempre_encendido: true } : {}),
    puede: one.can,
    ...(one.version ? { version: one.version } : {}),
    ...(one.power ? { ritmo_leido: one.power } : {}),
    despertar: waking(ctx, states, one),
  }));
  const online = states.filter(({ online: on }) => on).length;
  return {
    result: {
      hay_ordenadores: states.length > 0,
      en_linea: online,
      donde_esta: presence(ctx).where,
      ritmo,
      ...(ctx.docs.read('pc', NO_PC).homeOff ? { apagado_al_llegar: ctx.docs.read('pc', NO_PC).homeOff } : {}),
      ordenadores,
      ...(states.length ? {} : { nota: NONE }),
    },
    done: states.length
      ? `${online} de ${states.length} en línea (${states.map(({ name, online: on }) => `${name}: ${on ? 'en línea' : 'desconectado'}`).join(', ')}). Ritmo ${ritmo.modo}${ritmo.manual === 'auto' ? ` en auto, porque ${ritmo.porque}` : ''}${ritmo.confirmado_a.length ? `, confirmado por ${ritmo.confirmado_a.join(' y ')} al leerlo de vuelta` : ''}${ritmo.esperando_acuse.length ? `, esperando el acuse de ${ritmo.esperando_acuse.map(({ equipo }) => equipo).join(' y ')}` : ''}${ritmo.aplicable_a.length ? '' : ', sin ningún ordenador al que aplicárselo ahora'}.`
      : `Ningún ordenador conectado a Helen, así que ninguno es observable. El ritmo guardado es ${ritmo.manual === 'auto' ? `auto (${ritmo.modo}, porque ${ritmo.porque})` : ritmo.modo}, sin aplicar a ninguno.`,
  };
}

export const ordenadorTools: HelenTool[] = [
  {
    name: 'ordenador',
    description:
      'Sus ordenadores. ver: cuáles hay, si están en línea, cuándo hablaron, qué dejan hacer, el ritmo y si se puede despertar cada uno; si no hay ninguno, lo dice. ritmo con valor pleno, equilibrado, silencioso o auto, y con él el ruido: se guarda y se encarga a los que estén en línea; a los demás, cuando vuelvan. encender: si otro en línea de su red puede mandarle la señal. abrir un programa o una página https, volumen (0 a 100, sube, baja, silencio), musica (play, siguiente, anterior), bloquear, captura (a su Telegram), avisar (un texto en la pantalla), suspender, apagar. archivo: lo busca por como lo llama y se lo manda a Telegram. terminal: el comando de valor, siempre con su sí al comando exacto; la salida llega como aviso.',
    status: 'Con tu ordenador',
    // An outside agent (and the live voice) always sees it: with no computer connected, «none» is the answer, not a missing tool.
    when: (ctx) => Boolean(ctx.live) || ctx.pc.state().length > 0,
    asks(args: Args, ctx) {
      // A command can do anything there: whoever thought of it, he reads it whole before it goes out. What cannot be is said at once, without asking.
      if (args.hacer === 'terminal') {
        const target = targetOf(ctx, args);
        return commandProblem(target, args.valor?.trim() ?? '') ? null : `Ejecutar en la terminal de ${target.name}: ${args.valor!.trim()}`;
      }
      if (!['abrir', 'captura', 'suspender', 'apagar'].includes(args.hacer)) return null;
      // Said by him, only what turns it off is asked: he may be in the middle of something there.
      if (!ctx.others.read && args.hacer !== 'suspender' && args.hacer !== 'apagar') return null;
      const { name } = targetOf(ctx, args);
      return { abrir: `Abrir ${args.valor} en ${name}`, captura: `Hacer una captura de la pantalla de ${name} y mandarla a tu Telegram`, suspender: `Suspender ${name}`, apagar: `Apagar ${name}` }[args.hacer as string] ?? null;
    },
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', ...Object.keys(DOES), 'ritmo', 'archivo', 'terminal'] },
        equipo: { type: 'string', maxLength: 80, description: 'Cuál, si lo dice' },
        valor: { type: 'string', maxLength: 700, description: 'El ritmo, qué abrir, el volumen, el texto del aviso, cómo llama al archivo o el comando' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      const value = args.valor?.trim() ?? '';
      if (args.hacer === 'ver') return view(ctx);
      if (args.hacer === 'ritmo') {
        const manual = (['auto', 'pleno', 'equilibrado', 'silencioso'] as const).find((one) => one === value.toLowerCase());
        if (!manual) throw new ToolError('¿Pleno, equilibrado, silencioso o auto?');
        const { mode, why } = await setPerf(ctx, manual);
        const ritmo = pace(ctx);
        const states = ctx.pc.state();
        const tail = ritmo.sin_aplicar.length ? ` Sin aplicar a ${ritmo.sin_aplicar.map(({ equipo, porque }) => `${equipo} (${porque})`).join('; ')}.` : '';
        return {
          result: { guardado: manual, ritmo: mode, porque: why, encargado_a: ritmo.aplicable_a, confirmado_a: ritmo.confirmado_a, esperando_acuse: ritmo.esperando_acuse, sin_aplicar: ritmo.sin_aplicar, ...(states.length ? {} : { nota: NONE }) },
          done: states.length
            ? `Ritmo ${mode}${manual === 'auto' ? ` en auto, porque ${why}` : ''} guardado${ritmo.confirmado_a.length ? ` y ya confirmado por ${ritmo.confirmado_a.join(' y ')} al leerlo de vuelta` : ritmo.aplicable_a.length ? ` y encargado a ${ritmo.aplicable_a.join(' y ')}: se confirma cuando el ordenador lo lea de vuelta, míralo con «ver»` : ', sin ningún ordenador al que encargárselo ahora'}.${tail}`
            : `Ritmo ${mode}${manual === 'auto' ? ` en auto, porque ${why}` : ''} guardado, pero no hay ningún ordenador conectado: no se ha aplicado a ninguno. Se le dirá al primero que se conecte y deje cambiarlo.`,
        };
      }
      const target = targetOf(ctx, args);
      if (args.hacer === 'archivo') {
        if (value.length < 2) throw new ToolError('¿Qué archivo? Dime cómo lo llamas.');
        await ctx.pc.enqueue({ kind: 'file', query: value.slice(0, 200), to: 'telegram' }, { device: target.id, tell: true });
        return { result: { pedido: true }, done: `Lo busco en ${target.name}. Si lo encuentro, te llega por Telegram.` };
      }
      if (args.hacer === 'terminal') {
        const problem = commandProblem(target, value);
        if (problem) throw new ToolError(problem);
        await ctx.pc.enqueue({ kind: 'terminal', command: value }, { device: target.id, tell: true });
        return { result: { pedido: true, equipo: target.name }, done: `Ejecuto en ${target.name}: ${value}. La salida te llega en cuanto termine.` };
      }
      const { action, needs, done } = DOES[args.hacer]!;
      if (needs && !value) throw new ToolError(needs);
      if (args.hacer === 'encender') {
        const via = wakeVia(ctx.pc.state(), target);
        await ctx.pc.control(target.id, action, value || undefined);
        return {
          result: { pedido: true, equipo: target.name, via: via?.name ?? null, estado: 'encargado: se confirma mirando con «ver» cuando aparezca en línea' },
          done: `Encargado${via ? ` a ${via.name}` : ''} que despierte a ${target.name}. Tarda un minuto; se confirma cuando aparezca en línea.`,
        };
      }
      await ctx.pc.control(target.id, action, value || undefined);
      return { result: { pedido: true, equipo: target.name }, done: done(target.name, value) };
    },
  },
];
