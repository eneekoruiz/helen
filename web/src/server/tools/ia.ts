/** His AI agents: how they are doing on each computer, and new work for them. */
import type { AgentName, AgentPolicy, AgentSession, PcState, SessionDo } from '../../lib/contract.ts';
import { canMove, how, inTurn, progress, turnOf, yours } from '../../lib/sessions.ts';
import { own, type Context } from '../context.ts';
import { intervened } from '../interventions.ts';
import { AGENTS, chooseAgent, quotaOf, type Purpose } from '../devices.ts';
import { mentions } from '../extras/shared.ts';
import { answerSession, placeFor } from '../sessions.ts';
import { readSettings, setPolicy } from '../settings.ts';
import { likeness } from '../tasks.ts';
import { sayWhen } from '../time.ts';
import { ToolError, type HelenTool } from '../tool.ts';
import { understandWhen } from '../when.ts';

const AGENTE = { type: 'string', enum: Object.keys(AGENTS), description: 'Solo si lo nombra. ChatGPT es codex' };
const STATUS = { requested: 'pedida, sin empezar', waiting: 'esperando su hora', blocked: 'parada, le necesita', running: 'en marcha', done: 'terminada', failed: 'ha fallado' };

const describe = (device: PcState, ctx: Context) => {
  const when = (iso: string | null) => (iso ? sayWhen(iso, false, ctx.now, ctx.timeZone) : undefined);
  return {
    equipo: device.name,
    encendido: device.online,
    ...(device.online ? {} : { visto: when(device.at) }),
    encargos: device.tasks.slice(0, 8).map((task) => ({ ia: AGENTS[task.agent], que: task.goal.slice(0, 160), proyecto: task.project, estado: STATUS[task.status], ...(task.answer ? { respuesta: task.answer.slice(0, 300) } : {}), ...(task.reason ? { motivo: task.reason } : {}) })),
    sesiones: inTurn(device.sessions).slice(0, 8).map((session) => ({ ia: AGENTS[session.agent], proyecto: session.project, que: session.goal.slice(0, 160), estado: how(session), ...(session.ask ? { pide: session.ask.slice(0, 300) } : {}), ...(session.options ? { opciones: session.options } : {}), ...(progress(session) ? { lleva: progress(session) } : {}), ultimo: session.last.slice(0, 300) })),
    cuota_usada: device.quotas.map((quota) => `${AGENTS[quota.agent]}, ${quota.window}: ${quota.usedPercent ?? '?'} %${quota.resetsAt ? `, vuelve ${when(quota.resetsAt)}` : ''}`),
    repos_con_algo: device.repos.filter((repo) => repo.ci === 'failing' || repo.prs > 0 || (repo.alerts ?? 0) > 0).map((repo) => ({ repo: repo.name, ...(repo.ci === 'failing' ? { ci_en_rojo_desde: when(repo.since ?? null) ?? 'hace poco' } : {}), pr_abiertas: repo.prs, alertas: repo.alerts ?? 0 })),
  };
};

const hasDevices = (ctx: { pc: { state(): PcState[] } }): boolean => ctx.pc.state().length > 0;

interface Job {
  encargo: string;
  proyecto?: string;
  agente?: AgentName;
  tipo?: Purpose;
  equipo?: string;
  cuando?: string;
  sesion?: string;
}

const all = (ctx: Context) => inTurn(ctx.pc.state().flatMap((device) => device.sessions));
/** The conversation he means. If only one waits for him and he does not say which, that one. */
function meant(ctx: Context, words = '', only: (session: AgentSession) => boolean): AgentSession {
  const sessions = all(ctx).filter(only);
  if (!sessions.length) throw new ToolError('No hay ninguna conversación a la que se le pueda hacer eso.');
  const named = words && sessions.map((session) => ({ session, score: likeness(`${AGENTS[session.agent]} ${session.project} ${session.goal}`, words) })).sort((a, b) => b.score - a.score)[0];
  const session = named && named.score >= 0.5 ? named.session : sessions.length === 1 ? sessions[0] : undefined;
  if (!session) throw new ToolError(`¿Cuál? Hay: ${sessions.slice(0, 5).map((one) => `${AGENTS[one.agent]} en ${one.project} (${one.goal.slice(0, 60)})`).join('; ')}.`);
  return session;
}
const DOES: Record<SessionDo, (name: string) => string> = {
  seguir: (name) => `Le digo a ${name} que siga. Sale en un minuto.`,
  contestar: (name) => `Se lo digo a ${name}. Sale en un minuto.`,
  permitir: (name) => `${name} ya tiene tu permiso.`,
  denegar: (name) => `Le digo a ${name} que no lo haga.`,
  cerrar: (name) => `Cerrada la conversación con ${name}.`,
  mover: (name) => `Se lo paso a ${name} con lo que se sabe. Empieza en un minuto.`,
};

export const iaTools: HelenTool[] = [
  {
    name: 'sesion_ia',
    description: 'Una conversación que ya tiene con una de sus IA: que siga, contestarle, darle o negarle el permiso que pide, cerrarla, o mover: que siga en otro ordenador o con otra IA. Lo nuevo, en encargar_ia.',
    status: 'Hablando con tu IA',
    when: (ctx) => ctx.pc.state().some(({ sessions }) => sessions.length > 0),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['seguir', 'contestar', 'permitir', 'denegar', 'cerrar', 'mover'] },
        equipo: { type: 'string', maxLength: 80, description: 'Con mover: dónde sigue' },
        ia: { ...AGENTE, description: 'Con mover: con cuál, si es otra' },
        cual: { type: 'string', description: 'De qué iba, la IA o el proyecto, si lo dice' },
        texto: { type: 'string', maxLength: 1800, description: 'Con contestar: lo que ha dicho él, tal cual, sin añadir nada' },
      },
      required: ['hacer'],
    },
    async run({ hacer, cual, texto, equipo, ia }: { hacer: SessionDo; cual?: string; texto?: string; equipo?: string; ia?: AgentName }, context) {
      const ctx = own(context);
      const homeOf = (id: string) => ctx.pc.state().find(({ sessions }) => sessions.some((one) => one.id === id))!;
      const can: Record<SessionDo, (session: AgentSession) => boolean> = {
        permitir: ({ permission, sent }) => Boolean(permission) && !sent,
        denegar: ({ permission, sent }) => Boolean(permission) && !sent,
        contestar: (session) => session.state !== 'working' && session.why !== 'permission' && !session.sent,
        seguir: ({ state, why, sent }) => state !== 'working' && why !== 'permission' && !sent,
        cerrar: ({ state }) => state !== 'working',
        mover: (session) => canMove(session, homeOf(session.id).online),
      };
      // "Dile que sí": the one that asks, before the ones that have finished.
      const waiting = all(ctx).filter((session) => can[hacer](session) && yours(session));
      const session = meant(ctx, cual, waiting.length && !cual ? yours : can[hacer]);
      const name = `${AGENTS[session.agent]}${session.project ? `, en ${session.project}` : ''}`;
      if (hacer === 'cerrar' || hacer === 'denegar') {
        await answerSession(ctx, session.id, hacer, '', turnOf(session));
        return { result: { ok: true }, done: DOES[hacer](name) };
      }
      if (hacer === 'contestar' && !texto?.trim()) throw new ToolError('Falta qué le digo. Pregúntaselo.');
      if (hacer === 'mover') {
        const from = homeOf(session.id);
        const { target, agent } = placeFor(ctx.pc.state(), from, session, { device: equipo ? ctx.pc.named(equipo).id : undefined, agent: ia });
        return {
          result: { pendiente: 'Se lo he preguntado.' },
          ask: {
            question: `¿Sigue ${AGENTS[agent]} en ${target.name}?`,
            detail: `${session.goal}\nSolo tendrá allí lo que esté subido al repositorio.${texto ? `\n«${texto.trim()}»` : ''}`,
            confirm: 'Sí, pásalo',
            cancel: 'No',
            run: { tool: 'sesion_ia_ok', args: { id: session.id, hacer, turno: turnOf(session), equipo: target.id, ia: agent, ...(texto ? { texto } : {}) } },
            minutes: 30,
          },
        };
      }
      // It runs on his computer: he sees exactly what goes out, or what is going to be done, before it is.
      return {
        result: { pendiente: 'Se lo he preguntado.' },
        ask: {
          question: hacer === 'permitir' ? `¿Le das permiso a ${name}?` : hacer === 'seguir' ? `¿Le digo a ${name} que siga?` : `¿Se lo digo a ${name}?`,
          detail: hacer === 'permitir' ? session.ask : hacer === 'seguir' ? `${session.goal}${progress(session) ? `\n${progress(session)}` : ''}` : `${session.why === 'question' && session.ask ? `${session.ask}\n` : ''}«${texto!.trim()}»`,
          confirm: hacer === 'permitir' ? 'Permitir' : hacer === 'seguir' ? 'Que siga' : 'Díselo',
          cancel: 'No',
          run: { tool: 'sesion_ia_ok', args: { id: session.id, hacer, turno: turnOf(session), ...(texto ? { texto } : {}) } },
          minutes: 30,
        },
      };
    },
  },
  {
    name: 'sesion_ia_ok',
    description: 'Lo que ha aprobado decirle a una de sus IA.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: { type: 'string' }, hacer: { type: 'string', enum: ['seguir', 'contestar', 'permitir', 'denegar', 'mover'] }, texto: { type: 'string' }, turno: { type: 'string' }, equipo: { type: 'string' }, ia: AGENTE }, required: ['id', 'hacer', 'turno'] },
    async run({ id, hacer, texto, turno, equipo, ia }: { id: string; hacer: SessionDo; texto?: string; turno: string; equipo?: string; ia?: AgentName }, context) {
      const session = await answerSession(own(context), id, hacer, texto, turno, { device: equipo, agent: ia });
      return { result: { ok: true }, done: DOES[hacer](AGENTS[session.agent]) };
    },
  },
  {
    name: 'estado_ia',
    description: 'Cómo van sus IA (Claude, Codex, Antigravity, OpenCode) y sus ordenadores: encargos, sesiones que esperan respuesta, cuota y repositorios.',
    status: 'Preguntando a tus ordenadores',
    readOnly: true,
    when: hasDevices,
    parameters: { type: 'object', properties: {} },
    async run(_args, context) {
      const ctx = own(context);
      const devices = ctx.pc.state();
      return { result: { equipos: devices.map((device) => describe(device, ctx)) }, cards: [{ kind: 'agents', devices }] };
    },
  },
  {
    name: 'encargar_ia',
    description: 'Prepara un trabajo de programación o de ordenador para una de sus IA. Se le pregunta antes de mandarlo.',
    status: 'Preparando el encargo',
    when: hasDevices,
    parameters: {
      type: 'object',
      properties: {
        encargo: { type: 'string', maxLength: 1900, description: 'Lo que hay que hacer, completo y claro para alguien que no ha oído la conversación, sin añadir nada que no haya pedido' },
        proyecto: { type: 'string' },
        agente: AGENTE,
        tipo: { type: 'string', enum: ['mantenimiento', 'desarrollo', 'dificil'], description: 'mantenimiento: dependencias, CI, limpieza. dificil: diseño o un fallo que se resiste' },
        equipo: { type: 'string', description: 'Solo si dice en qué ordenador' },
        cuando: { type: 'string', description: 'Sus palabras: «esta noche», o «cuando vuelva la cuota». Sin él, ya' },
        sesion: { type: 'string', description: 'Si es para seguir una sesión que ya existe: de qué iba' },
      },
      required: ['encargo'],
    },
    async run({ encargo, proyecto, agente, tipo = 'desarrollo', equipo, cuando, sesion }: Job, context) {
      const ctx = own(context);
      const devices = ctx.pc.state();
      const device = equipo ? ctx.pc.named(equipo) : undefined;
      const projects = [...new Set(devices.flatMap((device) => device.projects))];
      const best = <T>(items: T[], text: (item: T) => string, words: string) => items.map((item) => ({ item, score: likeness(text(item), words) })).filter(({ score }) => score >= 0.6).sort((a, b) => b.score - a.score)[0]?.item;
      const session = sesion ? best(devices.flatMap((device) => device.sessions), (item) => `${item.project} ${item.goal}`, sesion) : undefined;
      if (sesion && !session) throw new ToolError(`No hay ninguna sesión parecida a «${sesion}». Mira estado_ia o encárgalo como algo nuevo.`);
      const project = session?.project ?? (proyecto ? (projects.find((name) => name.toLowerCase() === proyecto.toLowerCase()) ?? best(projects, (name) => name.replace(/[-_]/g, ' '), proyecto.replace(/[-_]/g, ' '))) : undefined);
      if (proyecto && !project) throw new ToolError(`Ningún ordenador tiene el proyecto «${proyecto}». Tienen: ${projects.join(', ') || 'ninguno'}.`);
      const { policy } = readSettings(ctx.docs, ctx.now, ctx.timeZone);
      const choice = session || agente ? null : chooseAgent(tipo, devices, ctx.now, policy, ctx.timeZone);
      const agent = session?.agent ?? agente ?? choice!.agent;
      const quota = cuando ? /cuota|l[ií]mite/i.test(cuando) : choice?.runAt === 'quota';
      if (quota && agent === 'opencode') throw new ToolError('OpenCode no dice cuánta cuota le queda ni cuándo vuelve. ¿A qué hora, o ya?');
      const when = cuando && !quota ? understandWhen(cuando, ctx) : null;
      if (cuando && !quota && !when) throw new ToolError(`No se entiende cuándo: «${cuando}».`);
      const runAt = quota ? 'quota' : (when && when.at > ctx.now ? when.at : ctx.now).toISOString();
      const free = quotaOf(devices, agent, ctx.now)?.free ?? null;
      const on = (device ? [device] : devices).some(({ online }) => online);
      const start = quota ? 'Empieza cuando vuelva la cuota' : when && when.at > ctx.now ? `Empieza ${sayWhen(when.at, when.allDay, ctx.now, ctx.timeZone)}` : on ? 'Empieza ya' : `Empieza cuando se encienda ${device?.name ?? 'un ordenador'}`;
      const reason = choice ? ` Elijo ${AGENTS[agent]}: ${choice.why}.` : free === null ? '' : ` Le queda un ${free} % de cuota.`;
      return {
        result: { falta_su_si: `encargárselo a ${AGENTS[agent]}`, cuota_libre: free === null ? 'no se sabe' : `${free} %` },
        ask: {
          question: `¿Le encargo esto a ${AGENTS[agent]}${project ? ` en ${project}` : ''}?`,
          detail: `«${encargo}». ${start}${device && on ? `, en ${device.name}` : ''}.${reason}`,
          confirm: 'Sí, encárgalo',
          cancel: 'No',
          run: { tool: 'encargar_ia_ok', args: { agente: agent, encargo, proyecto: project, cuando: runAt, sesion: session?.id, equipo: device?.id } },
        },
      };
    },
  },
  {
    name: 'encargar_ia_ok',
    description: 'Manda el encargo que él ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { agente: AGENTE, encargo: { type: 'string' }, proyecto: { type: 'string' }, cuando: { type: 'string' }, sesion: { type: 'string' }, equipo: { type: 'string' } }, required: ['agente', 'encargo', 'cuando'] },
    async run({ agente = 'claude', encargo, proyecto, cuando, sesion, equipo }: Job, context) {
      const ctx = own(context);
      const id = await ctx.pc.enqueue({ kind: 'queue', agent: agente, goal: encargo, project: proyecto, runAt: cuando!, resume: sesion }, { device: equipo, tell: true });
      const devices = ctx.pc.state();
      await intervened(ctx, { device: devices.find((device) => device.id === equipo)?.name ?? 'El primero que pueda', agent: agente, project: proyecto ?? '', ...(sesion ? { session: sesion, do: 'contestar' } : { do: 'empezar' }), text: encargo });
      const on = devices.filter((device) => device.online);
      return {
        result: { encargado_a: AGENTS[agente], estado: on.length ? `lo recoge ${on[0]!.name} en unos segundos` : 'esperando a que se encienda un ordenador' },
        cards: [{ kind: 'agents', devices: devices.filter((device) => device.tasks.some((task) => task.id === id)) }],
      };
    },
  },
  {
    name: 'cancelar_ia',
    description: 'Cancela un encargo a sus IA, esté esperando o en marcha.',
    status: 'Cancelándolo',
    when: (ctx) => ctx.pc.state().some((device) => device.tasks.some((task) => ['requested', 'waiting', 'blocked', 'running'].includes(task.status))),
    parameters: { type: 'object', properties: { cual: { type: 'string', description: 'De qué iba' } }, required: ['cual'] },
    async run({ cual }: { cual: string }, context) {
      const { pc } = own(context);
      const open = pc.state().flatMap((device) => device.tasks).filter((task) => task.status !== 'done' && task.status !== 'failed');
      const task = open.length === 1 ? open[0]! : open.map((item) => ({ item, score: likeness(`${item.goal} ${item.project} ${item.agent}`, cual) })).filter(({ score }) => score >= 0.6).sort((a, b) => b.score - a.score)[0]?.item;
      if (!task) throw new ToolError(`¿Cuál? Hay: ${open.map(({ goal }) => `«${goal.slice(0, 80)}»`).join(', ')}.`);
      const how = await pc.cancel(task.id);
      return { result: { cancelado: task.goal.slice(0, 160), ...(how === 'asked' ? { nota: 'se ha pedido al ordenador que lo pare' } : {}) } };
    },
  },
  {
    name: 'preferencias_ia',
    description: 'Cómo repartes el trabajo entre sus IA: quién lleva el mantenimiento de los repositorios, con cuánta cuota libre se pregunta antes y si los arreglos se proponen o se mandan solos.',
    status: 'Guardándolo',
    when: (ctx) => hasDevices(ctx) && mentions(ctx, /mantenimiento|cuota|cupo|repart|reserva|arregl|pregunt|repositorio|\brepos?\b|claude|codex|antigravity|\bia\b|\bias\b/),
    parameters: { type: 'object', properties: { mantenimiento: { type: 'string', enum: ['auto', ...Object.keys(AGENTS)] }, reserva: { type: 'integer', minimum: 0, maximum: 90, description: '% de cuota libre' }, repos: { type: 'string', enum: ['preguntar', 'solo', 'no'] }, sin_cupo: { type: 'string', enum: ['preguntar', 'sola'], description: 'sola: la que se quede sin cupo sigue cuando vuelva' } } },
    async run({ mantenimiento, reserva, repos, sin_cupo }: { mantenimiento?: AgentPolicy['maintenance']; reserva?: number; repos?: AgentPolicy['repos']; sin_cupo?: AgentPolicy['quota'] }, ctx) {
      const { policy } = readSettings(ctx.docs, ctx.now, ctx.timeZone);
      const next: AgentPolicy = { ...policy, ...(mantenimiento ? { maintenance: mantenimiento } : {}), ...(reserva === undefined ? {} : { reserve: reserva }), ...(repos ? { repos } : {}), ...(sin_cupo ? { quota: sin_cupo } : {}) };
      // From then on she would run things on his computers without asking: that takes a yes of its own.
      if (next.repos === 'solo' && policy.repos !== 'solo')
        return {
          result: { falta_su_si: 'mandar arreglos sin preguntar' },
          ask: { question: '¿Mando yo sola los arreglos de tus repositorios?', detail: 'Cada arreglo irá en su propia rama, sin fusionar ni publicar nada. Puedes cambiarlo en Control.', confirm: 'Sí, hazlo sola', cancel: 'No, pregúntame', run: { tool: 'preferencias_ia_ok', args: next } },
        };
      await setPolicy(ctx.docs, next);
      return { result: { queda: next } };
    },
  },
  {
    name: 'preferencias_ia_ok',
    description: 'Guarda el reparto que él ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { maintenance: { type: 'string', enum: ['auto', ...Object.keys(AGENTS)] }, reserve: { type: 'integer', minimum: 0, maximum: 90 }, repos: { type: 'string', enum: ['preguntar', 'solo', 'no'] }, tell: { type: 'string' }, quota: { type: 'string' } }, required: ['maintenance', 'reserve', 'repos'] },
    async run(policy: AgentPolicy, ctx) {
      await setPolicy(ctx.docs, policy);
      return { result: { queda: policy } };
    },
  },
];
