/** Going out: how long it takes him, what goes in the backpack, when to go to bed, holidays and the computer left on. */
import type { CalendarItem } from '../../lib/contract.ts';
import type { Context } from '../context.ts';
import { newId } from '../crypto.ts';
import { NO_PC } from '../docs.ts';
import { addDays, clock, dayOf, HOUR, instant, MINUTE, startOfDay, wall, weekdayOf } from '../time.ts';
import { ToolError, understandWhen, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';
import { nameEvent } from '../words.ts';
import { holidayOn, houseOf, isOn, named, NO_DETAILS, NO_HOUSE, onDays, setDetails, settingsOf, SLEEP_HOURS, WEEKDAYS, type HouseDoc } from './details.ts';
import { mentions, notHis } from './shared.ts';
import { cityOf, forecast } from './weather.ts';

const WORDS = /tardo|tardare|mochila|llevo|llevar|festivo|fiesta|minutos (?:a|hasta|al)|de camino/;
/** To get up, get ready and go. */
const GETTING_READY = 60;
/** Getting up before this is an early day. */
const EARLY = '07:30';

export interface OutArgs {
  hacer: 'tardo' | 'mochila' | 'festivo' | 'ver' | 'borrar';
  que?: string;
  sitio?: string;
  minutos?: number;
  dias?: string[];
  fecha?: string;
}

const change = (ctx: ToolContext, how: (doc: HouseDoc) => Partial<HouseDoc>): Promise<HouseDoc> =>
  ctx.docs.update('house', NO_HOUSE, (doc) => ({ ...NO_HOUSE, ...doc, ...how({ ...NO_HOUSE, ...doc }) }));

async function run({ hacer, que, sitio, minutos, dias, fecha }: OutArgs, ctx: ToolContext) {
  const house = houseOf(ctx);
  const id = newId();
  const place = sitio?.trim().slice(0, 80);
  const what = que?.trim().slice(0, 80);
  const days = [...new Set((dias ?? []).map((day) => WEEKDAYS.findIndex((name) => fold(name) === fold(day))))].filter((day) => day >= 0).sort();

  if (hacer === 'tardo') {
    if (!place || !minutos) throw new ToolError('¿Cuántos minutos tardas y adónde?');
    await change(ctx, ({ trips }) => ({ trips: [...trips.filter((one) => fold(one.what) !== fold(place)), { id, what: place, minutes: minutos }] }));
    return { result: { apuntado: place, minutos }, done: `Apuntado: ${minutos} minutos hasta ${place}.` };
  }
  if (hacer === 'mochila') {
    if (!what) throw new ToolError('¿Qué hay que meter?');
    if (!days.length && !place) throw new ToolError('¿Qué días, o para qué?');
    await change(ctx, ({ bag }) => ({ bag: [...bag.filter((one) => fold(one.what) !== fold(what)), { id, what, ...(days.length ? { days } : {}), ...(place ? { about: place } : {}) }] }));
    return { result: { apuntado: what }, done: `Apuntado: ${what}, ${days.length ? onDays(days) : `cuando tengas ${place}`}.` };
  }
  if (hacer === 'festivo') {
    const day = fecha ? understandWhen(fecha, ctx) : null;
    if (!day) throw new ToolError('¿Qué día es?');
    const key = dayOf(day.at, ctx.timeZone).slice(5);
    const name = what || 'fiesta';
    await setDetails(ctx, { holiday: { day: key, what: name } });
    return { result: { festivo: key, nombre: name }, done: `Apuntado: el ${key.split('-').reverse().map(Number).join('/')} es fiesta todos los años.` };
  }
  if (hacer === 'borrar') {
    const words = what || place;
    const found = words ? named([...house.trips, ...house.bag], words) : undefined;
    if (!found) throw new ToolError('¿El qué?');
    await change(ctx, ({ trips, bag }) => ({ trips: trips.filter((one) => one.id !== found.id), bag: bag.filter((one) => one.id !== found.id) }));
    return { result: { borrado: found.what }, done: `Borrado: ${found.what}.` };
  }
  return { result: { caminos: house.trips.map(({ what, minutes }) => ({ sitio: what, minutos: minutes })), mochila: house.bag.map(({ what, days, about }) => ({ que: what, dias: days?.map((day) => WEEKDAYS[day]), para: about })), festivos_suyos: settingsOf(ctx).holidays ?? [] } };
}

export const outTool: HelenTool<OutArgs> = {
  name: 'salir',
  description: 'Antes de salir de casa. tardo: «tardo 20 minutos a la uni». mochila: «los martes llevo la raqueta», «a las prácticas el portátil». festivo: añade una fiesta de su ciudad. ver y borrar.',
  status: 'Apuntándolo',
  when: (ctx) => mentions(ctx, WORDS),
  asks: (args, ctx) => (args.hacer !== 'ver' && notHis(ctx, WORDS) ? `Apuntar para cuando salgas: ${[args.hacer, args.que, args.sitio, args.fecha].filter(Boolean).join(', ')}` : null),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['tardo', 'mochila', 'festivo', 'ver', 'borrar'] },
      que: { type: 'string', maxLength: 80, description: 'Lo que lleva, o el nombre de la fiesta' },
      sitio: { type: 'string', maxLength: 80, description: 'Adónde va, o con qué plan se lleva la cosa: «uni», «prácticas»' },
      minutos: { type: 'integer', minimum: 1, maximum: 600 },
      dias: { type: 'array', maxItems: 7, items: { type: 'string', enum: WEEKDAYS } },
      fecha: { type: 'string', maxLength: 60, description: 'Sus palabras: «el 20 de enero»' },
    },
    required: ['hacer'],
  },
  run,
};

// ---------------------------------------------------------------- the first thing of a day

const about = (event: CalendarItem): string => ` ${fold(`${event.title} ${event.location ?? ''}`)}`;

/** His timed events of a day, the first one first. */
export const timed = async (ctx: ToolContext, day: string): Promise<CalendarItem[]> =>
  (await ctx.calendar.between(startOfDay(day, ctx.timeZone), startOfDay(addDays(day, 1), ctx.timeZone))).filter((event) => !event.allDay && dayOf(event.start, ctx.timeZone) === day);

function tripTo(ctx: ToolContext, event: CalendarItem): number | null {
  const text = about(event);
  return houseOf(ctx).trips.find((trip) => text.includes(` ${fold(trip.what)}`))?.minutes ?? null;
}

/** "Para llegar a X a las 9:00, sal a las 8:40.", for the good morning; '' when there is nothing to say. */
export async function leaveLine(ctx: ToolContext): Promise<string> {
  if (!isOn(ctx, 'leave') || !houseOf(ctx).trips.length) return '';
  const [first] = await timed(ctx, dayOf(ctx.now, ctx.timeZone));
  const minutes = first && tripTo(ctx, first);
  if (!first || !minutes) return '';
  const leave = new Date(Date.parse(first.start) - minutes * MINUTE);
  return leave > ctx.now ? `Para llegar a ${nameEvent(first, ctx)}, sal a las ${clock(leave, ctx.timeZone)}.` : '';
}

// ---------------------------------------------------------------- the end of the day

/** Tomorrow's cold or heat, only when it is worth a coat or changes from today. */
export async function coatLine(ctx: ToolContext): Promise<string> {
  const city = isOn(ctx, 'coat') ? cityOf(ctx) : null;
  if (!city) return '';
  try {
    const { days, hours } = await forecast(city, ctx);
    const today = dayOf(ctx.now, ctx.timeZone);
    const [now, next] = [today, addDays(today, 1)].map((day) => days.find((one) => one.date === day));
    if (!now || !next) return '';
    const early = hours.find((hour) => hour.at === `${next.date}T08:00`)?.temp ?? next.min;
    if (early < 5) return `Mañana ${early} grados a primera hora: coge abrigo.`;
    if (next.max > 33) return `Mañana llega a ${next.max} grados: lleva agua.`;
    if (now.min - next.min >= 6) return `Mañana refresca: ${early} grados a primera hora.`;
    if (next.max - now.max >= 6) return `Mañana hace bastante más calor: hasta ${next.max} grados.`;
    return '';
  } catch {
    return '';
  }
}

export async function bagLine(ctx: ToolContext): Promise<string> {
  const { bag } = houseOf(ctx);
  if (!isOn(ctx, 'bag') || !bag.length) return '';
  const tomorrow = addDays(dayOf(ctx.now, ctx.timeZone), 1);
  const plans = [
    ...(await ctx.calendar.between(startOfDay(tomorrow, ctx.timeZone), startOfDay(addDays(tomorrow, 1), ctx.timeZone))).map(about),
    ...ctx.tasks.all().filter((task) => !task.done && task.due && dayOf(task.due, ctx.timeZone) === tomorrow).map((task) => ` ${fold(task.title)}`),
  ];
  const take = bag.filter(({ days, about }) => days?.includes(weekdayOf(tomorrow)) || (about && plans.some((plan) => plan.includes(` ${fold(about)}`))));
  return take.length ? `Para mañana, mete en la mochila ${new Intl.ListFormat('es').format(take.map(({ what }) => what))}.` : '';
}

// ---------------------------------------------------------------- what the clock does

async function soon(ctx: Context, key: 'leave' | 'bed', at: number): Promise<void> {
  const iso = at > ctx.now.getTime() ? new Date(at).toISOString() : undefined;
  if (settingsOf(ctx).soon?.[key] === iso) return;
  await ctx.docs.update('details', NO_DETAILS, (doc) => ({ ...doc, soon: { ...doc.soon, [key]: iso } }));
}

/** Time to leave, time to sleep before an early day and the eve of a holiday. */
export async function tickOut(ctx: Context): Promise<void> {
  const { now, timeZone } = ctx;
  const today = dayOf(now, timeZone);
  const { hh } = wall(now, timeZone);
  const t = now.getTime();

  const next = addDays(today, 1);
  const holiday = holidayOn(ctx, next);
  if (holiday && isOn(ctx, 'holiday') && hh >= 17 && hh < 21)
    await ctx.notify({ id: `holiday-${next}`, title: 'Mañana es festivo', text: `Mañana es ${holiday}: si te falta algo, compra hoy.` });

  if (isOn(ctx, 'leave') && houseOf(ctx).trips.length) {
    const [first] = await timed(ctx, today);
    const minutes = first && tripTo(ctx, first);
    if (first && minutes) {
      const start = Date.parse(first.start);
      const warn = start - (minutes + 5) * MINUTE;
      if (t >= warn && t < start)
        await ctx.notify({ id: `leave-${today}`, title: 'Hora de salir', text: `${first.title} es a las ${clock(start, timeZone)} y tardas ${minutes} minutos: sal ya.`, loud: true });
      await soon(ctx, 'leave', warn);
    }
  }

  if (isOn(ctx, 'bedtime') && hh >= 17) {
    const [first] = await timed(ctx, next);
    if (!first) return;
    const wake = Date.parse(first.start) - ((tripTo(ctx, first) ?? 0) + GETTING_READY) * MINUTE;
    const [h, m] = EARLY.split(':').map(Number) as [number, number];
    if (wake >= instant(next, h, m, timeZone).getTime()) return;
    const hours = settingsOf(ctx).sleepHours ?? SLEEP_HOURS;
    const bed = wake - hours * HOUR;
    if (t >= bed - 45 * MINUTE && t < bed)
      await ctx.notify({ id: `bed-${next}`, title: 'Mañana madrugas', text: `Acuéstate sobre las ${clock(bed, timeZone)} para dormir ${hours} horas.`, loud: true });
    await soon(ctx, 'bed', bed - 45 * MINUTE);
  }
}

/** A computer on at night with nothing to do. Before eleven, so it does not have to wake him. */
export async function tickPcOff(ctx: Context): Promise<void> {
  if (!isOn(ctx, 'pcoff') || wall(ctx.now, ctx.timeZone).hh !== 22) return;
  const today = dayOf(ctx.now, ctx.timeZone);
  const { jobs } = ctx.docs.read('pc', NO_PC);
  for (const pc of ctx.pc.state()) {
    if (!pc.online || pc.always || !pc.can.includes('shutdown')) continue;
    const busy =
      pc.tasks.some((task) => ['requested', 'waiting', 'running'].includes(task.status)) ||
      pc.sessions.some((session) => session.state === 'working') ||
      jobs.some((job) => job.device === pc.id);
    if (!busy)
      await ctx.notify({ id: `pcoff-${pc.id}-${today}`, title: '¿Apago el ordenador?', text: `${pc.name} sigue encendido y no está haciendo nada.`, buttons: [{ label: 'Sí, apágalo', act: { action: 'device', id: pc.id, do: 'shutdown' } }, { label: 'Déjalo' }] });
  }
}
