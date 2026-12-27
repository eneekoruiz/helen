/** His home: what has to be done every so often, which bin it is today, what he has lent and the models of his things. */
import type { Context } from '../context.ts';
import { newId } from '../crypto.ts';
import { readReglas } from '../reglas.ts';
import { addDays, dayOf, daysBetween, instant, wall, HOUR } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { fold } from '../when.ts';
import { houseOf, isOn, named, NO_HOUSE, onDays, settingsOf, TRASH_AT, WEEKDAYS, type HouseDoc } from './details.ts';
import { mentions, notHis } from './shared.ts';

const WORDS = /regad|sabanas|toalla|filtro|limpiad|cambiad|cada \d+ dias|basura|organic|vidrio|envases|papel|prest|dejado|devuelt|talla|toner|bombilla|modelo|uso (?:un|el|la)|cenar|ceno|caduc/;
const LOAN_DAYS = 30;
const FOOD_DAYS = 5;

export interface HouseArgs {
  hacer: 'hecho' | 'cada' | 'basura' | 'prestado' | 'devuelto' | 'dato' | 'ver' | 'cenar' | 'borrar';
  que?: string;
  quien?: string;
  cada_dias?: number;
  dias?: string[];
  valor?: string;
}

const change = (ctx: ToolContext, how: (doc: HouseDoc) => Partial<HouseDoc>): Promise<HouseDoc> =>
  ctx.docs.update('house', NO_HOUSE, (doc) => ({ ...NO_HOUSE, ...doc, ...how({ ...NO_HOUSE, ...doc }) }));

/** Marks a chore as done today, or a loan as returned. */
export async function settleHouse(ctx: ToolContext, id: string): Promise<void> {
  const today = dayOf(ctx.now, ctx.timeZone);
  await change(ctx, ({ chores, loans }) => ({ chores: chores.map((one) => (one.id === id ? { ...one, last: today } : one)), loans: loans.filter((one) => one.id !== id) }));
}

function need(value: string | undefined, question: string): string {
  const text = value?.trim().slice(0, 80);
  if (!text) throw new ToolError(question);
  return text;
}

async function run(args: HouseArgs, ctx: ToolContext) {
  const { hacer } = args;
  const house = houseOf(ctx);
  const today = dayOf(ctx.now, ctx.timeZone);
  const id = newId();

  if (hacer === 'hecho' || hacer === 'cada') {
    if (!isOn(ctx, 'chores')) throw new ToolError('Las cosas de casa están apagadas en Ajustes.');
    const what = need(args.que, '¿El qué?');
    const old = named(house.chores, what);
    const every = args.cada_dias ?? old?.every;
    if (hacer === 'cada' && !every) throw new ToolError('¿Cada cuántos días?');
    const item = { id: old?.id ?? id, what: old?.what ?? what, ...(every ? { every } : {}), last: hacer === 'hecho' ? today : (old?.last ?? today) };
    await change(ctx, ({ chores }) => ({ chores: [...chores.filter((one) => one.id !== item.id), item] }));
    return { result: { apuntado: item }, done: every ? `Apuntado. Te aviso dentro de ${Math.max(0, every - daysBetween(item.last, today))} días.` : 'Apuntado.' };
  }

  if (hacer === 'basura') {
    const what = need(args.que, '¿Qué basura?');
    const days = [...new Set((args.dias ?? []).map((day) => WEEKDAYS.findIndex((name) => fold(name) === fold(day))))].filter((day) => day >= 0).sort();
    if (!days.length) throw new ToolError('¿Qué días de la semana?');
    await change(ctx, ({ trash }) => ({ trash: [...trash.filter((one) => fold(one.what) !== fold(what)), { id, what, days }] }));
    const hour = settingsOf(ctx).trashAt ?? TRASH_AT;
    return { result: { apuntado: what, dias: days.map((day) => WEEKDAYS[day]) }, done: `Apuntado: ${what}, ${onDays(days)}. ${isOn(ctx, 'trash') ? `Te aviso a las ${hour}.` : 'El aviso está apagado en Ajustes.'}` };
  }

  if (hacer === 'prestado') {
    const what = need(args.que, '¿El qué?');
    const who = need(args.quien, '¿A quién?');
    await change(ctx, ({ loans }) => ({ loans: [...loans, { id, what, who, at: today }] }));
    return { result: { apuntado: what, a: who }, done: `Apuntado: ${who} tiene ${what}.` };
  }

  if (hacer === 'devuelto') {
    const theirs = house.loans.filter((loan) => !args.quien || fold(loan.who) === fold(args.quien));
    const loan = args.que ? named(theirs, args.que) : theirs.length === 1 ? theirs[0] : undefined;
    if (!loan) throw new ToolError(theirs.length ? `¿Qué te han devuelto? Tiene prestado: ${theirs.map((one) => `${one.what} (${one.who})`).join(', ')}.` : 'No tenía nada prestado apuntado.');
    await settleHouse(ctx, loan.id);
    return { result: { devuelto: loan.what }, done: `Hecho: ${loan.who} ya no tiene ${loan.what}.` };
  }

  if (hacer === 'dato') {
    if (!isOn(ctx, 'sizes')) throw new ToolError('Las tallas y modelos están apagados en Ajustes.');
    const what = need(args.que, '¿De qué es?');
    const value = need(args.valor, '¿Cuál es?');
    await change(ctx, ({ facts }) => ({ facts: [...facts.filter((one) => fold(one.what) !== fold(what)), { id, what, value }] }));
    return { result: { apuntado: what, valor: value }, done: `Apuntado: ${what}, ${value}.` };
  }

  if (hacer === 'cenar') {
    if (!isOn(ctx, 'dinner')) throw new ToolError('La idea de cena está apagada en Ajustes.');
    const until = addDays(today, FOOD_DAYS);
    const soon = ctx.tasks
      .all()
      .filter((task) => !task.done && task.due && ctx.tasks.kind(task.listId) === 'expiry' && dayOf(task.due, ctx.timeZone) <= until)
      .sort((a, b) => a.due!.localeCompare(b.due!))
      .map((task) => ({ que: task.title, caduca: dayOf(task.due!, ctx.timeZone) }));
    if (!soon.length) return { result: { caduca_pronto: [] }, done: 'No tienes nada apuntado que caduque estos días.' };
    return { result: { caduca_pronto: soon, nota: 'Propón una cena corta con lo que sea comida, empezando por lo primero. Lo que no sea comida no lo menciones.' } };
  }

  if (hacer === 'borrar') {
    const what = need(args.que, '¿El qué?');
    const found = named([...house.chores, ...house.trash, ...house.facts, ...house.loans], what);
    if (!found) throw new ToolError(`No tengo nada apuntado de «${what}».`);
    await change(ctx, (doc) => ({ chores: doc.chores.filter((one) => one.id !== found.id), trash: doc.trash.filter((one) => one.id !== found.id), facts: doc.facts.filter((one) => one.id !== found.id), loans: doc.loans.filter((one) => one.id !== found.id) }));
    return { result: { borrado: found.what }, done: `Borrado: ${found.what}.` };
  }

  return {
    result: {
      tareas_de_casa: house.chores,
      basura: house.trash.map(({ what, days }) => ({ que: what, dias: days.map((day) => WEEKDAYS[day]) })),
      prestado: house.loans.map(({ what, who, at }) => ({ que: what, a: who, desde: at })),
      tallas_y_modelos: house.facts.map(({ what, value }) => ({ que: what, valor: value })),
    },
  };
}

export const houseTool: HelenTool<HouseArgs> = {
  name: 'casa',
  description:
    'Su casa. hecho: «he regado las plantas». cada: «las sábanas cada 15 días». basura: qué se saca qué días. prestado y devuelto: cosas que deja a alguien. dato: talla o modelo («el tóner es el TN-2420»). ver: lo apuntado («¿qué he prestado?», «¿qué tóner uso?»). cenar: qué cenar con lo que caduca. borrar.',
  status: 'Mirando las cosas de casa',
  when: (ctx) => mentions(ctx, WORDS),
  asks: (args, ctx) => (!['ver', 'cenar'].includes(args.hacer) && notHis(ctx, WORDS) ? `Apuntar en las cosas de casa: ${[args.hacer, args.que, args.quien, args.valor].filter(Boolean).join(', ')}` : null),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['hecho', 'cada', 'basura', 'prestado', 'devuelto', 'dato', 'ver', 'cenar', 'borrar'] },
      que: { type: 'string', maxLength: 80, description: '«las plantas», «orgánico», «el taladro», «tóner»' },
      quien: { type: 'string', maxLength: 60 },
      cada_dias: { type: 'integer', minimum: 1, maximum: 730 },
      dias: { type: 'array', maxItems: 7, items: { type: 'string', enum: WEEKDAYS }, description: 'Días de recogida' },
      valor: { type: 'string', maxLength: 80, description: 'La talla o el modelo' },
    },
    required: ['hacer'],
  },
  run,
};

/** Bins at his hour, chores when their days have gone by and, after a month, what has not come back. */
export async function tickHouse(ctx: Context): Promise<void> {
  const { now, timeZone } = ctx;
  const today = dayOf(now, timeZone);
  const { trash, chores, loans } = houseOf(ctx);
  const [hh, mm] = (settingsOf(ctx).trashAt ?? TRASH_AT).split(':').map(Number) as [number, number];
  const hour = instant(today, hh, mm, timeZone).getTime();
  const out = trash.filter(({ days }) => days.includes(wall(now, timeZone).weekday));
  // It has an hour of his, so it does not wait for the morning if that is late.
  if (isOn(ctx, 'trash') && out.length && now.getTime() >= hour && now.getTime() < hour + 2 * HOUR)
    await ctx.notify({ id: `trash-${today}`, title: 'La basura', text: `Hoy toca sacar ${new Intl.ListFormat('es').format(out.map(({ what }) => what))}.`, loud: true });

  const clock = wall(now, timeZone).hh;
  if (clock < 10 || clock >= 21) return;
  // Told together as he got home, they do not come one by one as well.
  if (isOn(ctx, 'chores') && readReglas(ctx.docs).homed !== today)
    for (const { id, what, every, last } of chores)
      if (every && last && daysBetween(last, today) >= every)
        await ctx.notify({ id: `chore-${id}-${last}`, title: 'En casa', text: `Toca ${what}: hace ${daysBetween(last, today)} días.`, buttons: [{ label: 'Hecho', act: { action: 'settleHouse', id } }, { label: 'Déjalo' }] });
  if (isOn(ctx, 'loans'))
    for (const { id, what, who, at } of loans)
      if (daysBetween(at, today) >= LOAN_DAYS)
        await ctx.notify({ id: `loan-${id}`, title: 'Prestado', text: `Hace un mes que ${who} tiene ${what}. Por si quieres pedírselo.`, buttons: [{ label: 'Ya me lo ha devuelto', act: { action: 'settleHouse', id } }, { label: 'Déjalo' }] });
}
