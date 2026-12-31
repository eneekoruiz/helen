/** Her own settings, changed by saying so: when she may speak, what is on, her face, her voice and what she is connected to. */
import { ANIMAL_NAMES, ANIMALS, LOOK, type Look } from '../../lib/cara.ts';
import { CONNECTION_IDS, CONNECTIONS, type ConnectionId } from '../../lib/conexiones.ts';
import { DETAIL_NAMES, DETAILS } from '../../lib/details.ts';
import { listed } from '../../lib/money.ts';
import { NUDGES, type Nudge } from '../../lib/nudges.ts';
import { own } from '../context.ts';
import { env } from '../env.ts';
import { settingsOf, setDetails } from '../extras/details.ts';
import { mentions, notHis } from '../extras/shared.ts';
import { accounts } from '../google/accounts.ts';
import { disconnect } from '../google/auth.ts';
import { listKeys, removeKey } from '../keys.ts';
import { disconnectMeross, merossAccountState } from '../meross.ts';
import { disconnectPhilips, philipsAccountState } from '../philips.ts';
import { museLink } from '../muse.ts';
import { nudgesOff, setNudge } from '../nudges.ts';
import { FACTORY, readQuiet, setLook, setQuiet } from '../settings.ts';
import { readFeatures, setFeature } from '../switches.ts';
import { likeness } from '../tasks.ts';
import { clock } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { unlink, vaultState } from '../vault.ts';
import { understandWhen } from '../when.ts';

const WORDS =
  /ajust|configur|\bconect|desconect|vincul|enlaza|\bactiv|desactiv|encien|encend|apag|silencio|no me (?:moles|avis)|(?:menos|mas|muchos|tantos) avisos|\bavisos\b|notificacion|horas? tranquil|\bcara\b|\banimal|\bvoz\b|en voz alta|\bcalla|no (?:me )?hables|habla(?:me)? (?:mas|alto|en alto)|google|gmail|meross|philips|purificador|\bmuse\b|telegram|alexa|\becho\b|\bsiri\b|gestor/;
/** What looks after him: it takes his tap to turn it off. */
const GUARDS = new Set(['copias', 'supervisor_ia']);

interface Switch {
  id: string;
  name: string;
  does: string;
  on: boolean;
  turn(on: boolean): Promise<void>;
}

/** Everything that is only on or off, wherever it is kept. The specialists are in `equipo`. */
function switches(ctx: ToolContext): Switch[] {
  const quiet = new Set(settingsOf(ctx).off ?? []);
  const silent = new Set(nudgesOff(ctx));
  return [
    ...readFeatures(ctx).map(({ id, name, does, off }) => ({ id, name, does, on: !off, turn: (on: boolean) => setFeature(ctx, id, on) })),
    ...DETAILS.map((id) => ({ id, name: DETAIL_NAMES[id], does: '', on: !quiet.has(id), turn: (on: boolean) => setDetails(ctx, { toggle: { id, on } }) })),
    ...(Object.keys(NUDGES) as Nudge[]).map((id) => ({ id, name: NUDGES[id], does: '', on: !silent.has(id), turn: (on: boolean) => setNudge(ctx, id, on) })),
  ];
}

function switchSaid(ctx: ToolContext, said = ''): Switch {
  const all = switches(ctx);
  const best = all
    .map((one) => ({ one, score: Math.max(likeness(one.name, said), likeness(`${one.name} ${one.does}`, said) - 0.1) }))
    .sort((a, b) => b.score - a.score)[0];
  if (!said || !best || best.score < 0.6) throw new ToolError(`¿Qué exactamente? Se puede encender o apagar: ${listed(all.map(({ name }) => name))}.`);
  return best.one;
}

/** Whoever set her up has something to do once before anybody can connect it. */
const UNREADY = 'sin preparar en el servidor';
/** How each connection is. */
function connections(ctx: ToolContext): Record<ConnectionId, string> {
  const online = ctx.pc.state().filter((one) => one.online);
  const server = (there: boolean) => (there && env.channels ? 'conectado' : UNREADY);
  return {
    google: ctx.google === 'connected' ? `conectado: ${listed(accounts(ctx.docs).map(({ email }) => email))}` : ctx.google === 'off' ? UNREADY : 'sin conectar',
    muse: museLink(ctx).on ? 'conectada' : 'sin conectar',
    ordenadores: online.length ? `en línea: ${listed(online.map(({ name }) => name))}` : ctx.pc.state().length ? 'apagados' : 'ninguno',
    siri: !env.channels ? UNREADY : listKeys(ctx.docs).some(({ kind }) => kind !== 'agent') ? 'conectado' : 'sin conectar',
    telegram: server(Boolean(env.telegramToken && env.telegramOwner)),
    echo: server(env.alexaSkills.length > 0),
    gestor: vaultState(ctx.docs) ? 'conectado' : env.channels ? 'sin conectar' : UNREADY,
    meross: (() => { const meross = merossAccountState(ctx.docs); return meross.connected ? `conectado: ${meross.email}` : meross.fromServer ? 'conectado en el servidor' : 'sin conectar'; })(),
    philips: (() => { const philips = philipsAccountState(ctx.docs); return philips.connected ? `conectado: ${philips.email}` : 'sin conectar'; })(),
  };
}

/** Takes one away. It can be made again with its card. */
async function cut(ctx: ToolContext, what: ConnectionId, which?: string): Promise<string> {
  if (what === 'google') {
    const all = accounts(ctx.docs);
    if (!all.length) throw new ToolError('Google no está conectado.');
    const one = which ? all.find(({ name, email }) => likeness(`${name} ${email}`, which) >= 0.6 || email === which) : all.length === 1 ? all[0] : undefined;
    if (!one) throw new ToolError(`¿Qué cuenta? Hay: ${listed(all.map(({ email }) => email))}.`);
    await disconnect(ctx.docs, one.email);
    return `${one.email} ya no está conectada. Google también ha olvidado el permiso.`;
  }
  if (what === 'meross') {
    if (!merossAccountState(ctx.docs).connected) throw new ToolError('Meross no está conectado desde Helen.');
    await disconnectMeross(ctx.docs);
    return 'Meross ya no está conectado: he olvidado tu cuenta.';
  }
  if (what === 'philips') {
    if (!philipsAccountState(ctx.docs).connected) throw new ToolError('Philips Air+ no está conectado desde Helen.');
    await disconnectPhilips(ctx.docs);
    return 'Philips Air+ ya no está conectado: he olvidado tu cuenta.';
  }
  if (what === 'gestor') {
    await unlink(ctx.docs);
    return 'Tu gestor de contraseñas ya no está conectado.';
  }
  if (what === 'ordenadores') {
    const all = ctx.pc.state();
    const one = which ? all.find(({ name }) => likeness(name, which) >= 0.6) : all.length === 1 ? all[0] : undefined;
    if (!one) throw new ToolError(all.length ? `¿Cuál? Hay: ${listed(all.map(({ name }) => name))}.` : 'No hay ningún ordenador conectado.');
    await own(ctx).pc.set(one.id, null);
    return `${one.name} ya no está conectado.`;
  }
  if (what === 'telegram' || what === 'echo') throw new ToolError(`${CONNECTIONS[what]} se quita en el servidor, no desde aquí.`);
  const keys = listKeys(ctx.docs).filter(({ kind, person, revokedAt }) => !revokedAt && !person && (kind === 'agent') === (what === 'muse'));
  if (!keys.length) throw new ToolError(`${CONNECTIONS[what]}: no hay nada conectado.`);
  for (const { id } of keys) await removeKey(ctx.docs, id, ctx.now);
  return what === 'muse' ? 'Hecho: ni Muse ni otra IA pueden entrar ya.' : 'Hecho: el atajo del iPhone ya no vale.';
}

interface Args {
  hacer: 'ver' | 'horas_tranquilas' | 'maximo_avisos' | 'encender' | 'apagar' | 'cara' | 'voz' | 'conectar' | 'desconectar';
  que?: string;
  conexion?: ConnectionId;
  desde?: string;
  hasta?: string;
  numero?: number;
  cara?: Look['who'];
  voz?: 'encendida' | 'apagada' | 'lenta' | 'normal' | 'rapida';
}
const RATE = { lenta: 0.9, normal: 1.05, rapida: 1.3 } as const;

export const ajustesTools: HelenTool<any>[] = [
  {
    name: 'ajustes',
    description:
      'Tus propios ajustes: los cambias tú, no le mandes a la pantalla de Ajustes. Horas sin avisos (horas_tranquilas), máximo de avisos al día (0, sin límite), encender o apagar una función o un aviso (que), tu cara, tu voz en ese aparato, y conectar o desconectar algo (conexion). Al conectar le sale una tarjeta con un botón que lo hace todo: nunca le expliques claves, secretos ni pasos. La hora de una rutina va en rutinas, y los especialistas, en equipo.',
    status: 'Con mis ajustes',
    when: (ctx) => mentions(ctx, WORDS),
    asks: ({ hacer, que, conexion, desde, hasta, numero }: Args, ctx) =>
      hacer !== 'ver' && hacer !== 'conectar' && notHis(ctx, WORDS) ? `Mis ajustes, ${hacer.replaceAll('_', ' ')}: ${[que, conexion && CONNECTIONS[conexion], desde, hasta, numero].filter((one) => one !== undefined).join(', ') || 'sin más detalles'}.` : null,
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'horas_tranquilas', 'maximo_avisos', 'encender', 'apagar', 'cara', 'voz', 'conectar', 'desconectar'] },
        que: { type: 'string', description: 'Al encender o apagar, qué: «el paraguas», «sugerencias». Al desconectar, qué cuenta u ordenador si hay varios' },
        conexion: { type: 'string', enum: [...CONNECTION_IDS], description: 'muse vale también para Claude, ChatGPT u otra IA' },
        desde: { type: 'string', description: 'Sus palabras: «las 11 de la noche»' },
        hasta: { type: 'string', description: 'Sus palabras: «las 9 de la mañana»' },
        numero: { type: 'integer', minimum: 0, maximum: 100 },
        cara: { type: 'string', enum: ['momento', 'helen', ...ANIMALS] },
        voz: { type: 'string', enum: ['encendida', 'apagada', 'lenta', 'normal', 'rapida'] },
      },
      required: ['hacer'],
    },
    async run({ hacer, que, conexion, desde, hasta, numero, cara, voz }: Args, ctx) {
      const quiet = readQuiet(ctx.docs);
      const look = ctx.docs.read('settings', FACTORY).look ?? LOOK;
      if (hacer === 'conectar') {
        if (!conexion) throw new ToolError(`¿Qué conecto? Puede ser: ${listed(Object.values(CONNECTIONS))}.`);
        const state = connections(ctx)[conexion];
        return {
          result: { conexion: CONNECTIONS[conexion], esta: state, tarjeta: 'ya la tiene delante' },
          cards: [{ kind: 'connect', what: conexion }],
          done:
            state === UNREADY
              ? `${CONNECTIONS[conexion]} todavía no está preparado en el servidor. Se hace una vez y después es tocar un botón.`
              : ctx.channel !== 'web'
                ? 'Te lo he dejado en la conversación de Helen: ábrela y se conecta con un toque.'
                : /^(?:conectad|en línea)/.test(state)
                  ? 'Ya está conectado. Aquí puedes cambiarlo.'
                  : 'Aquí lo tienes, se hace con un toque.',
        };
      }
      if (hacer === 'desconectar') {
        if (!conexion) throw new ToolError(`¿Qué desconecto? Hay: ${listed(Object.values(CONNECTIONS))}.`);
        const name = conexion === 'ordenadores' && que ? que : que ? `${CONNECTIONS[conexion]} (${que})` : CONNECTIONS[conexion];
        return {
          result: { falta_su_si: `desconectar ${name}` },
          ask: { question: `¿Desconecto ${name}?`, detail: 'Dejo de poder usarlo hasta que lo vuelvas a conectar. Lo que ya tengo apuntado se queda.', confirm: 'Sí, desconéctalo', cancel: 'No', run: { tool: 'ajustes_ok', args: { hacer, conexion, ...(que ? { que } : {}) } } },
        };
      }
      if (hacer === 'encender' || hacer === 'apagar') {
        const one = switchSaid(ctx, que);
        const on = hacer === 'encender';
        if (one.on === on) return { result: { ya_estaba: one.name }, done: `«${one.name}» ya estaba ${on ? 'encendido' : 'apagado'}.` };
        if (!on && GUARDS.has(one.id))
          return { result: { falta_su_si: `apagar ${one.name}` }, ask: { question: `¿Apago «${one.name}»?`, detail: `Es lo que te protege: ${one.does.charAt(0).toLowerCase()}${one.does.slice(1)}.`, confirm: 'Sí, apágalo', cancel: 'No', run: { tool: 'ajustes_ok', args: { hacer, que: one.id } } } };
        await one.turn(on);
        return { result: { [on ? 'encendido' : 'apagado']: one.name }, done: `Hecho: «${one.name}» ${on ? 'encendido' : 'apagado'}.` };
      }
      if (hacer === 'horas_tranquilas') {
        const hour = (words: string | undefined, before: string) => {
          if (!words) return before;
          // An hour belongs to any day, so it is read as tomorrow's.
          const at = understandWhen(`mañana ${words}`, ctx);
          if (!at || at.allDay) throw new ToolError(`No se entiende la hora «${words}».`);
          return clock(at.at, ctx.timeZone).padStart(5, '0');
        };
        if (!desde && !hasta) throw new ToolError(`¿De qué hora a qué hora? Ahora es de ${quiet.from} a ${quiet.to}.`);
        const next = await setQuiet(ctx.docs, { ...quiet, from: hour(desde, quiet.from), to: hour(hasta, quiet.to) });
        return { result: { horas_tranquilas: next }, done: next.from === next.to ? 'Hecho: te aviso a cualquier hora.' : `Hecho: de ${next.from} a ${next.to} no te aviso, salvo lo que tenga hora.` };
      }
      if (hacer === 'maximo_avisos') {
        if (numero === undefined) throw new ToolError('¿Cuántos avisos al día como mucho?');
        await setQuiet(ctx.docs, { ...quiet, max: numero });
        return { result: { maximo_al_dia: numero || 'sin límite' }, done: numero ? `Hecho: como mucho ${numero} ${numero === 1 ? 'aviso' : 'avisos'} al día. Lo que tiene hora suena igual.` : 'Hecho: sin límite de avisos.' };
      }
      if (hacer === 'cara') {
        if (!cara) throw new ToolError(`¿Qué cara? Puede cambiar según el momento, ser la mía o ser siempre una: ${listed(Object.values(ANIMAL_NAMES))}.`);
        await setLook(ctx.docs, { ...look, who: cara });
        return { result: { cara }, done: cara === 'momento' ? 'Hecho: cambio de cara según el momento.' : cara === 'helen' ? 'Hecho: siempre mi cara.' : `Hecho: ahora soy ${ANIMAL_NAMES[cara].toLowerCase()}.` };
      }
      if (hacer === 'voz') {
        if (!voz) throw new ToolError('¿Hablo en voz alta, me callo, o voy más despacio o más deprisa?');
        if (ctx.channel !== 'web') throw new ToolError('La voz se cambia en cada aparato: pídemelo con Helen abierta en él.');
        const change = voz === 'encendida' ? { on: true } : voz === 'apagada' ? { on: false } : { on: true, rate: RATE[voz] };
        return { result: { voz }, cards: [{ kind: 'voice', ...change }], done: voz === 'apagada' ? 'Vale, en este aparato solo escribo.' : voz === 'encendida' ? 'Vale, en este aparato te hablo en voz alta.' : `Vale, en este aparato hablo a velocidad ${voz === 'rapida' ? 'rápida' : voz}.` };
      }
      return {
        result: {
          horas_tranquilas: quiet.from === quiet.to ? 'ninguna' : `de ${quiet.from} a ${quiet.to}`,
          maximo_de_avisos_al_dia: quiet.max || 'sin límite',
          cara: look.who,
          apagado: switches(ctx).filter(({ on }) => !on).map(({ name }) => name),
          conexiones: Object.fromEntries(Object.entries(connections(ctx)).map(([id, state]) => [CONNECTIONS[id as ConnectionId], state])),
        },
      };
    },
  },
  {
    name: 'ajustes_ok',
    description: 'Apaga o desconecta lo que él ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['apagar', 'desconectar'] }, que: { type: 'string' }, conexion: { type: 'string', enum: [...CONNECTION_IDS] } }, required: ['hacer'] },
    async run({ hacer, que, conexion }: Args, ctx) {
      if (hacer === 'desconectar') return { result: { desconectado: conexion }, done: await cut(ctx, conexion!, que) };
      const one = switches(ctx).find(({ id }) => id === que);
      if (!one) throw new ToolError('Eso ya no existe.');
      await one.turn(false);
      return { result: { apagado: one.name }, done: `«${one.name}» apagado. Para que vuelva, dime «enciende ${one.name.toLowerCase()}».` };
    },
  },
];
