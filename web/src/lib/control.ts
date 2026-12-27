/** What each part of Control says about itself in one line, so that he knows how everything is without opening it. */
import { toApprove } from './ahora.ts';
import type { HelenState } from './contract.ts';
import { ago, dayKey, dayName } from './dates.ts';
import { listed } from './money.ts';
import { yours } from './sessions.ts';

export type Section = 'aprobar' | 'lugar' | 'supervisor' | 'ideas' | 'altavoz' | 'casa' | 'actividad' | 'gestiones' | 'correo' | 'universidad' | 'viajes' | 'cuadernos' | 'comida' | 'equipo' | 'auto' | 'historial' | 'fallos' | 'sugerencias' | 'estado' | 'equipos' | 'ia' | 'repos';
export interface Line {
  text: string;
  /** How many wait for him. */
  n?: number;
}

const figure = (n: number) => n.toLocaleString('es-ES', { useGrouping: 'always' });
const few = (n: number, one: string, many: string) => `${figure(n)} ${n === 1 ? one : many}`;
const all = (parts: Array<string | false | undefined>, none: string) => {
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
  const approve = toApprove(state, now).length;
  const { laundry, him, changes = [] } = state.reglas ?? {};
  const unheard = changes.filter(({ from, status }) => from === 'muse' && status === 'pendiente').length;
  const repos = new Map(devices.flatMap((device) => device.repos.map((repo) => [repo.url, repo] as const)));
  const red = [...repos.values()].filter(({ ci }) => ci === 'failing').length;
  const noon = (day: string) => `${day}T12:00:00`;
  const doing = iniciativa?.activity.length ?? 0;
  const proposals = iniciativa?.proposals.length ?? 0;
  return {
    aprobar: { text: approve ? few(approve, 'cosa espera tu sí', 'cosas esperan tu sí') : 'Nada espera tu sí', n: approve },
    lugar: {
      text: all(
        [laundry && { lavando: 'lavadora en marcha', por_tender: 'lavadora sin tender', otra_vez: 'lavadora para repetir' }[laundry.state], him && { casa: 'estás en casa', fuera: 'estás fuera', desconocida: '' }[him.where], unheard > 0 && few(unheard, 'cambio de Muse', 'cambios de Muse')],
        'Lavadora, levantarte y horarios',
      ),
      n: unheard + (laundry && laundry.state !== 'lavando' ? 1 : 0),
    },
    supervisor: {
      text: supervisor
        ? [
            supervisor.aiOn ? 'Reglas fijas e IA en lo dudoso' : 'Reglas fijas, IA apagada',
            supervisor.counts.denegar ? `${supervisor.counts.denegar} denegadas` : '',
            supervisor.counts.preguntar ? `${supervisor.counts.preguntar} preguntadas` : '',
          ]
            .filter(Boolean)
            .join(', ')
        : 'Reglas fijas primero, IA en lo dudoso',
      n: supervisor?.counts.preguntar,
    },
    ideas: {
      text: ideas
        ? [
            ideas.triage.important.length ? `${ideas.triage.important.length} correo importante` : 'Panel y periódico de hoy',
            ideas.subscriptions.length ? `${ideas.subscriptions.length} suscripciones` : '',
            ideas.drops.some(({ worth }) => worth) ? 'una bajada reclamable' : '',
            ideasB?.habits.some(({ plan }) => plan.status === 'activo') ? 'hábito en marcha' : '',
            ideasB?.savings.length ? 'objetivo de ahorro' : '',
            ideasC && !ideasC.crossword.progress?.doneAt ? 'crucigrama de hoy' : '',
            ideasC?.local.items.some(({ kind }) => kind === 'alerta' || kind === 'corte') ? 'novedad local con fuente' : '',
          ]
            .filter(Boolean)
            .join(', ')
        : 'Suscripciones, compras, memoria y panel',
      n: ideas?.panel.waitingTotal,
    },
    altavoz: {
      text: altavoz
        ? [
            altavoz.playback ? `Suena ${altavoz.playback.title}` : 'Música, radio y alarmas',
            altavoz.alarms.length ? `${altavoz.alarms.length} alarmas` : '',
            permisos?.paused ? 'en pausa amable' : '',
            permisos?.pending.length ? `${permisos.pending.length} pendientes con Helen` : '',
          ]
            .filter(Boolean)
            .join(', ')
        : 'Música, radio, alarmas y permisos',
      n: permisos?.pending.length,
    },
    casa: {
      text: hogar
        ? [
            hogar.alerts.length ? `${hogar.alerts.length} avisos de despensa` : hogar.pantry.length ? `${hogar.pantry.length} cosas en la despensa` : 'Despensa, compra y cocina',
            hogar.news.queue.filter((item) => !item.heard).length ? `${hogar.news.queue.filter((item) => !item.heard).length} noticias en la radio` : '',
            hogar.homeAssistant.configured ? 'Home Assistant conectado' : '',
          ]
            .filter(Boolean)
            .join(', ')
        : 'Despensa, compra y cocina',
      n: hogar?.alerts.length,
    },
    actividad: { text: doing ? `${few(doing, 'cosa en marcha', 'cosas en marcha')}${proposals ? `, ${few(proposals, 'propuesta', 'propuestas')} de olvido` : ''}` : 'Qué hace ahora, y parar', n: proposals },
    gestiones: { text: all([mine > 0 && few(mine, 'espera tu decisión', 'esperan tu decisión'), going > 0 && `${going} en marcha`, watches.length > 0 && `vigilo ${few(watches.length, 'web', 'webs')}`], 'Citas, encargos y contactos'), n: mine },
    correo: { text: inbox ? all([undecided > 0 && `${undecided} por decidir`, Boolean(cleanup?.unread) && `${figure(cleanup!.unread)} sin leer`], 'Al día') : 'Sin conectar', n: undecided },
    universidad: { text: exam ? `${exam.subject}, ${dayName(noon(exam.day), now)}` : uni?.subjects.length ? few(uni.subjects.length, 'asignatura', 'asignaturas') : 'Notas, exámenes y clases', n: unsure },
    viajes: { text: trip ? `${trip.name}, ${trip.from <= today ? `hasta ${dayName(noon(trip.to), now)}` : dayName(noon(trip.from), now)}` : 'Ninguno a la vista' },
    cuadernos: { text: logs.length ? listed(logs.slice(0, 3).map(({ name }) => name)) : 'Apunta lo que quieras contar' },
    comida: { text: diets.length ? 'Tu dieta y lo que comes; también por conversación' : 'Sin dieta guardada: mándasela a Helen en la conversación' },
    equipo: { text: out.length ? `En pausa: ${listed(out)}` : 'Todos bien' },
    auto: { text: routines ? few(routines, 'activa', 'activas') : 'Ninguna activa' },
    historial: { text: history[0] ? `${ago(history[0].at, now)}: ${history[0].what}` : 'Lo que cambio, para deshacerlo' },
    fallos: { text: failures ? few(failures, 'abierto', 'abiertos') : 'Ninguno abierto' },
    sugerencias: { text: suggestions ? few(suggestions, 'pendiente', 'pendientes') : 'Ideas para mejorarla', n: suggestions },
    estado: { text: status.some(({ how }) => how === 'mal') ? few(status.filter(({ how }) => how === 'mal').length, 'cosa falla', 'cosas fallan') : 'Todo bien, copias y exportación', n: status.filter(({ how }) => how === 'mal').length },
    equipos: { text: online.length ? `${listed(online)} en marcha` : devices.length ? 'Ninguno encendido' : 'Conecta el primero' },
    ia: { text: all([asks > 0 && few(asks, 'te espera', 'te esperan'), working > 0 && `${working} trabajando`], 'Nadie trabajando'), n: asks },
    repos: { text: red ? few(red, 'falla', 'fallan') : repos.size ? few(repos.size, 'proyecto, todo bien', 'proyectos, todo bien') : 'Hace falta un ordenador' },
  };
}
