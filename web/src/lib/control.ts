/** What each part of Control says about itself in one line, so that he knows how everything is without opening it. */
import type { HelenState } from './contract.ts';
import { ago, dayKey, dayName } from './dates.ts';
import { needsHim } from './greeting.ts';
import { forgotten } from './ideas.ts';
import { listed } from './money.ts';
import { yours } from './sessions.ts';

export type Section = 'aprobar' | 'lugar' | 'supervisor' | 'ideas' | 'altavoz' | 'casa' | 'actividad' | 'gestiones' | 'correo' | 'universidad' | 'viajes' | 'cuadernos' | 'comida' | 'equipo' | 'auto' | 'historial' | 'fallos' | 'sugerencias' | 'estado' | 'equipos' | 'terminal' | 'ia' | 'repos';
export interface Line {
  text: string;
  /** How many wait for him. */
  n?: number;
}

const figure = (n: number) => n.toLocaleString('es-ES', { useGrouping: 'always' });
const few = (n: number, one: string, many: string) => `${figure(n)} ${n === 1 ? one : many}`;
const all = (parts: Array<string | false | null | undefined>, none: string) => {
  const text = parts.filter(Boolean).join(', ') || none;
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function lines(state: HelenState, now: Date): Record<Section, Line> {
  const { diets = [], hogar, altavoz, permisos, ideas, ideasB, ideasC, supervisor, iniciativa, errands, watches, inbox, cleanup, uni, trips = [], logs, team = [], automations, history, devices, failures = 0, suggestions = 0, status = [] } = state;
  const today = dayKey(now);
  const mine = errands.filter(({ status }) => status === 'needs_you').length;
  const going = errands.filter(({ status }) => status === 'active' || status === 'waiting').length;
  const undecided = inbox?.matters.filter(({ outcome }) => !outcome).length ?? 0;
  const exam = uni?.exams.filter(({ no, day }) => !no && day >= today).sort((a, b) => a.day.localeCompare(b.day))[0];
  const unsure = uni?.exams.filter(({ ask, no }) => ask && !no).length ?? 0;
  const trip = trips.filter(({ to }) => to >= today).sort((a, b) => a.from.localeCompare(b.from))[0];
  const out = team.filter(({ off, until }) => off || until).map(({ name }) => name);
  const routines = automations.filter(({ on }) => on).length;
  const online = devices.filter((device) => device.online).map(({ name }) => name);
  const sessions = devices.flatMap((device) => device.sessions);
  const working = devices.flatMap((device) => device.tasks).filter(({ status }) => status === 'running').length + sessions.filter(({ state: how }) => how === 'working').length;
  const asks = sessions.filter(yours).length;
  const waiting = needsHim(state, now);
  const runs = state.terminal ?? [];
  const busy = runs.filter(({ status }) => status === 'waiting' || status === 'running').length;
  const { laundry, him, changes = [] } = state.reglas ?? {};
  const unheard = changes.filter(({ from, status }) => from === 'muse' && status === 'pendiente').length;
  const repos = new Map(devices.flatMap((device) => device.repos.map((repo) => [repo.url, repo] as const)));
  const red = [...repos.values()].filter(({ ci }) => ci === 'failing').length;
  const noon = (day: string) => `${day}T12:00:00`;
  const doing = iniciativa?.activity.length ?? 0;
  const proposals = iniciativa?.proposals.length ?? 0;
  return {
    aprobar: { text: waiting ? few(waiting, 'cosa espera por ti', 'cosas esperan por ti') : 'Nada espera por ti', n: waiting },
    lugar: {
      text: all(
        [laundry && { lavando: 'lavadora en marcha', por_tender: 'lavadora sin tender', otra_vez: 'lavadora para repetir' }[laundry.state], him && { casa: 'estás en casa', fuera: 'estás fuera', desconocida: '' }[him.where], unheard > 0 && few(unheard, 'cambio de Muse', 'cambios de Muse')],
        'Lavadora, levantarte, gimnasio y horarios',
      ),
      n: unheard + (laundry && laundry.state !== 'lavando' ? 1 : 0),
    },
    supervisor: { text: supervisor?.counts.preguntar ? `Te he preguntado ${few(supervisor.counts.preguntar, 'vez', 'veces')}` : 'Qué hago sin preguntarte', n: supervisor?.counts.preguntar },
    ideas: {
      text: ideas
        ? all(
            [
              ideasC?.local.items.some(({ kind }) => kind === 'alerta' || kind === 'corte') && 'un aviso en tu zona',
              ideas.triage.important.length > 0 && few(ideas.triage.important.length, 'correo importante', 'correos importantes'),
              ideas.drops.some(({ worth }) => worth) && 'puedes reclamar una bajada',
            ],
            'Compras, viajes, ahorro y pasar el rato',
          )
        : 'Compras, viajes, ahorro y pasar el rato',
      n: ideas && ideas.triage.important.length + ideas.subscriptions.filter(forgotten).length + ideas.drops.filter(({ worth }) => worth).length,
    },
    altavoz: {
      text: all(
        [altavoz?.playback && `suena ${altavoz.playback.title}`, Boolean(altavoz?.alarms.length) && few(altavoz!.alarms.length, 'alarma', 'alarmas'), Boolean(permisos?.paused) && 'todo parado'],
        'Música, alarmas y lo que hace sin preguntarte',
      ),
    },
    casa: {
      text: all([Boolean(hogar?.alerts.length) && few(hogar!.alerts.length, 'cosa a punto de caducar', 'cosas a punto de caducar'), Boolean(hogar?.news.queue.some((item) => !item.heard)) && 'noticias para oír'], 'Despensa, cocina y familia'),
      n: hogar?.alerts.length,
    },
    actividad: { text: all([doing > 0 && few(doing, 'cosa en marcha', 'cosas en marcha'), proposals > 0 && few(proposals, 'cosa que olvidar', 'cosas que olvidar')], 'Nada en marcha'), n: proposals },
    gestiones: { text: all([mine > 0 && few(mine, 'espera tu decisión', 'esperan tu decisión'), going > 0 && `${going} en marcha`, watches.length > 0 && `vigilo ${few(watches.length, 'web', 'webs')}`], 'Citas, encargos y contactos'), n: mine },
    correo: { text: inbox ? all([undecided > 0 && `${undecided} por decidir`, Boolean(cleanup?.unread) && `${figure(cleanup!.unread)} sin leer`], 'Al día') : 'Sin conectar', n: undecided },
    universidad: { text: exam ? `${exam.subject}, ${dayName(noon(exam.day), now)}` : uni?.subjects.length ? few(uni.subjects.length, 'asignatura', 'asignaturas') : 'Notas, exámenes y clases', n: unsure },
    viajes: { text: trip ? `${trip.name}, ${trip.from <= today ? `hasta ${dayName(noon(trip.to), now)}` : dayName(noon(trip.from), now)}` : 'Ninguno a la vista' },
    cuadernos: { text: logs.length ? listed(logs.slice(0, 3).map(({ name }) => name)) : 'Apunta lo que quieras contar' },
    comida: { text: diets.length ? 'Tu dieta y lo que comes' : 'Si tienes dieta, mándamela por la conversación' },
    equipo: { text: out.length ? `En pausa: ${listed(out)}` : 'Todos bien' },
    auto: { text: routines ? few(routines, 'activa', 'activas') : 'Ninguna activa' },
    historial: { text: history[0] ? `${ago(history[0].at, now)}: ${history[0].what}` : 'Todo lo que cambio, para deshacerlo' },
    fallos: { text: failures ? few(failures, 'abierto', 'abiertos') : 'Ninguno abierto' },
    sugerencias: { text: suggestions ? few(suggestions, 'pendiente', 'pendientes') : 'Ideas para mejorarme', n: suggestions },
    estado: { text: status.some(({ how }) => how === 'mal') ? few(status.filter(({ how }) => how === 'mal').length, 'cosa falla', 'cosas fallan') : 'Todo bien', n: status.filter(({ how }) => how === 'mal').length },
    equipos: { text: online.length ? `${listed(online)} en marcha` : devices.length ? 'Ninguno encendido' : 'Conecta el primero' },
    terminal: { text: runs.length ? all([busy > 0 && few(busy, 'comando en marcha', 'comandos en marcha')], `Lo último, ${ago(runs[0]!.at, now)}`) : 'Ejecuta algo a distancia' },
    ia: { text: all([asks > 0 && few(asks, 'te espera', 'te esperan'), working > 0 && `${working} trabajando`], 'Nadie trabajando'), n: asks },
    repos: { text: red ? few(red, 'falla', 'fallan') : repos.size ? few(repos.size, 'proyecto, todo bien', 'proyectos, todo bien') : 'Hace falta un ordenador' },
  };
}
