/**
 * How she is, in lines he can read: what works, what is off, what has broken and since when.
 * It only reuses signals that already exist; nothing here asks the model or the network.
 */
import { readBackups } from './backup.ts';
import { appleMirrorView } from './appleMirror.ts';
import type { Context } from './context.ts';
import { env } from './env.ts';
import { hasOwnDb } from './ownStore.ts';
import { openOnes, readFailures } from './failures.ts';
import { HIDDEN } from './lists.ts';
import { awayNotice } from './meantime.ts';
import { readTeam } from './team.ts';
import { DAY, dayOf, wall } from './time.ts';

export interface StatusLine {
  id: string;
  label: string;
  how: 'bien' | 'mal' | 'apagado' | 'sin_datos';
  detail: string;
  /** ISO instant: since when it is like this, when that is known. */
  since?: string;
}

const few = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const names = (list: string[]): string => list.join(', ');
const oldest = (dates: Array<string | undefined>): string | undefined => dates.filter((at): at is string => Boolean(at && Date.parse(at))).sort()[0];

/** A document read without trusting its shape: other pieces write `suggestions`, `settings.quiet` and `nudges.sent`. */
const loose = (ctx: Context, name: 'suggestions' | 'settings' | 'nudges'): Record<string, any> => {
  const doc = ctx.docs.read(name, {} as Record<string, any>);
  return doc && typeof doc === 'object' ? doc : {};
};

function suggestions(ctx: Context): StatusLine {
  const list = loose(ctx, 'suggestions').list;
  if (!Array.isArray(list)) return { id: 'sugerencias', label: 'Sugerencias', how: 'sin_datos', detail: 'Todavía no hay sugerencias.' };
  const pending = list.filter((one) => one && (one.status === undefined || ['pendiente', 'nueva', 'esperando', 'pending', 'new'].includes(String(one.status))));
  return pending.length
    ? { id: 'sugerencias', label: 'Sugerencias', how: 'bien', detail: `${few(pending.length, 'sugerencia espera', 'sugerencias esperan')} tu respuesta.`, since: oldest(pending.map((one) => one.since ?? one.at ?? one.createdAt)) }
    : { id: 'sugerencias', label: 'Sugerencias', how: 'bien', detail: 'Ninguna esperando tu respuesta.' };
}

/** How many notices went out today, however `nudges` keeps them: `{ day, n }`, a list, a record of dates, or a number. */
function sentToday(ctx: Context): number {
  const doc = loose(ctx, 'nudges');
  const sent = doc.sent ?? doc.told;
  const today = dayOf(ctx.now, ctx.timeZone);
  const ofToday = (at: unknown): boolean => typeof at === 'string' && dayOf(new Date(at), ctx.timeZone) === today;
  if (typeof sent === 'number') return sent;
  if (Array.isArray(sent)) return sent.filter((one) => ofToday(typeof one === 'string' ? one : (one?.at ?? one?.sentAt))).length;
  if (sent && typeof sent === 'object') {
    if (typeof sent.day === 'string' && typeof sent.n === 'number') return sent.day === today ? sent.n : 0;
    return Object.values(sent).filter(ofToday).length;
  }
  return 0;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

function notices(ctx: Context): StatusLine {
  const quiet = loose(ctx, 'settings').quiet;
  const sent = sentToday(ctx);
  const today = sent ? `Hoy ${few(sent, 'aviso ha salido', 'avisos han salido')}.` : 'Hoy no ha salido ningún aviso.';
  // His quiet hours, `{ from, to, max? }`; without them the factory ones, 23:00 to 08:00.
  const from = CLOCK.test(quiet?.from ?? '') ? quiet.from : '23:00';
  const to = CLOCK.test(quiet?.to ?? '') ? quiet.to : '08:00';
  const { hh, mm } = wall(ctx.now, ctx.timeZone);
  const now = hh * 60 + mm;
  const [start, end] = [minutes(from), minutes(to)];
  const asleep = start !== end && (start < end ? now >= start && now < end : now >= start || now < end);
  const max = typeof quiet?.max === 'number' && quiet.max > 0 ? `, máximo ${quiet.max} al día` : '';
  // Without his account the clock of Vercel has nobody to look for: only an open page or a computer that is on moves her.
  if (!env.channels && !ctx.demo)
    return { id: 'avisos', label: 'Avisos', how: 'mal', detail: `${hasOwnDb() ? 'Los de tus tareas solo salen' : 'Solo salen'} con Helen abierta o con un ordenador tuyo encendido. Para que salgan siempre faltan RECORDATORIOS_EMAIL y RECORDATORIOS_PASSWORD en Vercel. ${today}` };
  return asleep
    ? { id: 'avisos', label: 'Avisos', how: 'apagado', detail: `Modo tranquilo hasta las ${to}. ${today}` }
    : { id: 'avisos', label: 'Avisos', how: 'bien', detail: `${today} Horas tranquilas de ${from} a ${to}${max}.` };
}

export async function buildStatus(ctx: Context): Promise<StatusLine[]> {
  const { data } = ctx.store;
  const tasks = [...data.tasks.values()].filter((row) => !row.deleted_at).length;
  const lists = [...data.lists.values()].filter((row) => !row.deleted_at && !row.id.startsWith(HIDDEN)).length;

  const team = readTeam(ctx);
  const off = team.filter((mate) => mate.off).map(({ name }) => name);
  const resting = team.filter((mate) => mate.until && !mate.off);
  const failed = team.filter((mate) => mate.fail && !mate.until && !mate.off);
  const teamParts = [
    resting.length ? `${names(resting.map(({ name }) => name))} apartado${resting.length === 1 ? '' : 's'} por fallar` : '',
    failed.length ? `${names(failed.map(({ name }) => name))} ha fallado hace poco` : '',
    off.length ? `${names(off)} apagado${off.length === 1 ? '' : 's'} por ti` : '',
  ].filter(Boolean);

  const failures = openOnes(readFailures(ctx.docs).list);
  const computers = ctx.pc.state();
  const online = computers.filter((one) => one.online);
  const lastSeen = computers.map((one) => one.at).filter((at): at is string => Boolean(at)).sort().at(-1);
  const apple = appleMirrorView(ctx);
  const [copy] = readBackups(ctx.docs);
  const copyAge = copy ? ctx.now.getTime() - Date.parse(copy.at) : 0;
  const out = awayNotice(ctx);

  return [
    ctx.demo
      ? { id: 'recordatorios', label: 'Recordatorios', how: 'sin_datos', detail: 'Estás en la demo: no es tu cuenta.' }
      : out
        ? { id: 'recordatorios', label: 'Recordatorios', how: 'mal', detail: out }
        : { id: 'recordatorios', label: 'Recordatorios', how: 'bien', detail: `Datos cargados: ${few(tasks, 'tarea', 'tareas')} y ${few(lists, 'lista', 'listas')}.` },
    {
      id: 'google',
      label: 'Google',
      how: ctx.google === 'connected' ? 'bien' : 'apagado',
      detail: ctx.google === 'connected' ? 'Gmail, Drive y Calendar conectados.' : ctx.google === 'ready' ? 'Sin conectar todavía.' : 'No está configurado en el servidor.',
    },
    {
      id: 'telegram',
      label: 'Telegram',
      how: env.telegramToken && env.telegramOwner ? 'bien' : env.telegramToken ? 'mal' : 'apagado',
      detail: env.telegramToken && env.telegramOwner ? 'Configurado: te aviso por ahí.' : env.telegramToken ? 'Hay bot, pero falta tu chat en el servidor.' : 'No configurado en el servidor.',
    },
    {
      id: 'modelo',
      label: 'Modelo',
      how: env.geminiKey ? 'bien' : 'mal',
      detail: env.geminiKey ? 'La clave del modelo está en el servidor.' : 'Falta la clave del modelo en el servidor: no puedo pensar.',
    },
    ...(env.borrowedSecret && !ctx.demo
      ? [{ id: 'secreto', label: 'Clave de cifrado', how: 'mal' as const, detail: 'Falta HELEN_SECRET en el servidor: ahora hace de clave la de Gemini, y si la cambias se cierran tus sesiones y hace falta tu código para volver a leer tus datos. Crea HELEN_SECRET en Vercel con el mismo valor que tiene hoy GEMINI_API_KEY.' }]
      : []),
    {
      id: 'equipo',
      label: 'Equipo',
      how: resting.length || failed.length ? 'mal' : off.length ? 'apagado' : 'bien',
      detail: teamParts.length ? `${teamParts.join('. ')}.` : 'Todos en su sitio.',
      since: oldest([...resting, ...failed].map((mate) => mate.fail?.at)),
    },
    !apple.on
      ? { id: 'apple', label: 'Espejo en Apple', how: 'apagado', detail: 'Apagado: Helen manda y Apple no avisa. Enciéndelo en Funciones cuando Helen tenga su clave.' }
      : apple.lastError
        ? { id: 'apple', label: 'Espejo en Apple', how: 'mal', detail: apple.lastError, since: apple.lastRun }
        : { id: 'apple', label: 'Espejo en Apple', how: 'bien', detail: `${few(apple.mirrored, 'recordatorio suena', 'recordatorios suenan')} en Apple${apple.pending ? `, ${few(apple.pending, 'operación espera', 'operaciones esperan')} a Helen` : ''}${apple.conflicts.length ? `, ${few(apple.conflicts.length, 'conflicto', 'conflictos')} por mirar` : ''}.`, since: apple.lastRun },
    failures.length
      ? { id: 'fallos', label: 'Fallos', how: 'mal', detail: `${few(failures.length, 'fallo abierto', 'fallos abiertos')}.`, since: oldest(failures.map(({ at }) => at)) }
      : { id: 'fallos', label: 'Fallos', how: 'bien', detail: 'Sin fallos abiertos.' },
    !computers.length
      ? { id: 'ordenadores', label: 'Ordenadores', how: 'sin_datos', detail: 'Ningún ordenador conectado todavía.' }
      : online.length
        ? {
            id: 'ordenadores',
            label: 'Ordenadores',
            how: 'bien',
            detail: `${names(online.map(({ name }) => name))} en línea${computers.length > online.length ? `; ${few(computers.length - online.length, 'apagado', 'apagados')}` : ''}.`,
          }
        : { id: 'ordenadores', label: 'Ordenadores', how: 'apagado', detail: `Ninguno en línea (${names(computers.map(({ name }) => name))}).`, since: lastSeen },
    !copy
      ? { id: 'copias', label: 'Copias', how: 'sin_datos', detail: 'Todavía no hay ninguna copia.' }
      : {
          id: 'copias',
          label: 'Copias',
          how: copyAge > 2 * DAY ? 'mal' : 'bien',
          detail: copyAge > 2 * DAY ? 'La última copia es vieja: la automática no ha podido hacerse.' : 'Copia diaria al día.',
          since: copy.at,
        },
    suggestions(ctx),
    notices(ctx),
  ];
}
