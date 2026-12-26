/** Notebooks by voice: he says what he wants to keep track of, and she rules the columns, fills them in with what he tells her and adds them up. */
import type { Card, LogBook, LogEntry, LogField, LogGoal } from '../../lib/contract.ts';
import { adds, amount, around, BEFORE, comesTo, goalLine, goalName, groupings, inARow, inGoal, inOrder, isNumber, lower, mainField, measure, NOW, often, previous, review, shares, summary, tellEntry, times, towards, valueOf, within, type Dated, type Per, type Stretch } from '../../lib/logs.ts';
import { listed } from '../../lib/money.ts';
import { NO_CHAT } from '../docs.ts';
import { pausing } from '../equipo.ts';
import { mentions } from '../extras/shared.ts';
import { clockOf, deleteLog, readLogs, saveLog, type Draft, type Shape } from '../logs.ts';
import { likeness, tokens } from '../tasks.ts';
import { dayOf, instant, MINUTE, mondayOf, sayDay, weekdayOf } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { digits, fold, understandSpan, understandWhen } from '../when.ts';

type Value = LogEntry['values'][string];
interface SaidColumn {
  nombre: string;
  antes?: string;
  tipo?: LogField['type'];
  unidad?: string;
  se_suma?: boolean;
}
interface SaidEntry {
  cuando?: string;
  valores?: Array<{ columna: string; valor: Value }>;
  nota?: string;
}
interface Args {
  hacer: 'crear' | 'apuntar' | 'ver' | 'corregir' | 'borrar' | 'cambiar';
  cuaderno?: string;
  columnas?: SaidColumn[];
  apuntes?: SaidEntry[];
  meta?: { cantidad: number | string; cada?: 'dia' | 'semana' | 'mes'; columna?: string; como_mucho?: boolean };
  cuando?: string;
  cual?: string;
  nombre?: string;
  entero?: boolean;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const names = (items: Array<{ name: string }>): string => listed(items.map(({ name }) => lower(name)));

// ---------------------------------------------------------------- columns

const UNITS: Array<[string, RegExp]> = [
  ['km', /^(?:kms?|kilometros?)$/],
  ['m', /^(?:m|metros?)$/],
  ['cm', /^(?:cm|centimetros?)$/],
  ['l', /^(?:l|litros?)$/],
  ['ml', /^(?:ml|mililitros?)$/],
  ['kg', /^(?:kgs?|kilos?|kilogramos?)$/],
  ['g', /^(?:gr?|gramos?)$/],
  ['kWh', /^(?:kwh?|kilovatios?(?: hora)?)$/],
  ['°C', /^(?:°c?|º|grados?)$/],
  ['%', /^(?:%|por ?ciento|porcentaje)$/],
];
const unitOf = (text = ''): string | undefined => UNITS.find(([, words]) => words.test(fold(text).trim()))?.[0];
const TIME = /\bhoras\b|\bminutos?\b|\bmin\b|\btiempo\b|\bduracion\b|\brato\b/;
const MONEY = /€|\beuros?\b|\bprecio\b|\bcoste\b|\bimporte\b|\bdinero\b|\bgast(?:o|ado)\b|\bpagado\b/;
/** What goes up and down: adding it up means nothing even if nobody says so. */
const LEVEL = /\bprecio (?:del?|por|al|medio)\b|€ ?\/|temperatura|\bnota\b|calificacion|puntuacion|valoracion|\bpeso\b|\baltura\b|tension|\bpuls|bateria|\bnivel\b|\bsaldo\b|cuentakilometros|\bmarcador?\b|porcentaje|\bindice\b|\britmo\b|velocidad|calidad/;

/** A new column, with the type and the unit that its name and its first value ask for: small models get them wrong. */
function rule({ nombre, tipo, unidad, se_suma }: SaidColumn, fields: LogField[], sample?: Value): LogField {
  const name = capital(nombre.trim().replace(/\s+/g, ' ').slice(0, 40));
  const about = fold(`${name} ${unidad ?? ''}`);
  const [first, words] = [typeof sample === 'string' ? fold(sample).trim() : '', tipo === 'texto' || tipo === 'si_no'];
  const isAmount = typeof sample === 'number' || /^[\d€-]/.test(digits(first));
  const type: LogField['type'] = words ? tipo! : TIME.test(about) || (isAmount && (TIME.test(first) || /\d ?h\b/.test(first))) ? 'minutos' : MONEY.test(about) || (isAmount && MONEY.test(first)) ? 'euros' : (tipo ?? (typeof sample === 'boolean' || /^(?:si|no)$/.test(first) ? 'si_no' : isAmount || unitOf(unidad ?? name) ? 'numero' : 'texto'));
  const unit = type === 'numero' ? (unitOf(unidad) ?? (unidad?.trim().slice(0, 12) || undefined) ?? unitOf(name) ?? unitOf(first.replace(/^[-\d.,\s]+/, ''))) : undefined;
  const level = se_suma === false || (se_suma !== true && LEVEL.test(about));
  const base = fold(name).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'dato';
  let key = base;
  for (let n = 2; key in {} || fields.some((field) => field.key === key); n += 1) key = `${base}_${n}`;
  const field: LogField = { key, name, type, ...(unit ? { unit } : {}) };
  return level && isNumber(field) ? { ...field, sum: false } : field;
}

/** The column he means: by its name, by its unit, or because it is the only one of money or of time. */
function columnOf(said: string, fields: LogField[]): LogField | undefined {
  const words = fold(said).trim();
  const exact = fields.find(({ name, key }) => fold(name) === words || key === words);
  if (exact) return exact;
  const only = (some: LogField[]) => (some.length === 1 ? some[0] : undefined);
  const unit = unitOf(words);
  const kind = /^(?:(?:el|los?|las?) )?(?:€|euros?|dinero|importe|precio|coste|costo|total|gasto|pagado)$/.test(words) ? 'euros' : /^(?:(?:el|los?|las?) )?(?:tiempo|duracion|minutos?|min|horas?|h|rato)$/.test(words) ? 'minutos' : undefined;
  return (
    only(fields.filter(({ name }) => likeness(name, said) >= 1)) ??
    (unit ? only(fields.filter((field) => field.unit === unit)) : undefined) ??
    (kind ? only(fields.filter((field) => field.type === kind && adds(field))) : undefined) ??
    only(fields.filter(({ name }) => likeness(said, name) >= 1))
  );
}

/** A value for its column. "Dos horas" that arrives as a 2 is still two hours. */
function read(field: LogField, said: Value, ctx: ToolContext, entries: LogEntry[] = [], most = 24): Value {
  const spoken = fold(ctx.said);
  const hours = typeof said === 'number' && Number.isInteger(said) && said <= most && field.type === 'minutos' && /\bhoras?\b/.test(spoken) && !/\bmin(?:uto)?s?\b/.test(spoken);
  const value = hours ? (said as number) * 60 : valueOf(field, typeof said === 'string' && isNumber(field) ? digits(fold(said)) : said);
  if (value === null) throw new ToolError(`«${said}» no encaja en la columna «${field.name}». Si no se sabe qué ha dicho, pregúntaselo.`);
  if (typeof value !== 'string') return value;
  // "redes" and "Redes" are the same subject.
  return entries.map(({ values }) => values[field.key]).find((other) => typeof other === 'string' && fold(other) === fold(value)) ?? capital(value);
}

/** When he says it was. With only the day it is noon, so it is still that day from any time zone. */
function moment(words: string | undefined, { now, timeZone }: ToolContext): Pick<LogEntry, 'at' | 'allDay'> {
  if (!words?.trim()) return { at: now.toISOString() };
  const when = understandWhen(words, { now, timeZone, past: true });
  const [day, today] = [when && dayOf(when.at, timeZone), dayOf(now, timeZone)];
  if (!when || !day || day > today) throw new ToolError(`No entiendo «${words}» como un día que ya ha pasado.`);
  if (!when.allDay) return { at: when.at.toISOString() };
  return day === today ? { at: now.toISOString() } : { at: instant(day, 12, 0, timeZone).toISOString(), allDay: true };
}

/** What he has said of each time, in its columns. What has nowhere to go gets a new one. */
function fill(said: SaidEntry[], fields: LogField[], ctx: ToolContext, before: LogEntry[] = []): { fields: LogField[]; entries: Draft[] } {
  const entries = said.map(({ cuando, valores = [], nota }): Draft => {
    const values: LogEntry['values'] = {};
    for (const { columna, valor } of valores) {
      if (valor === '') continue;
      let field = columnOf(columna, fields);
      if (!field) fields = [...fields, (field = rule({ nombre: columna }, fields, valor))];
      values[field.key] = read(field, valor, ctx, before);
    }
    return { ...moment(cuando, ctx), values, ...(nota ? { note: nota } : {}) };
  });
  return { fields, entries };
}

const PER: Record<string, Per> = { dia: 'day', semana: 'week', mes: 'month' };
/** Undefined takes it away. */
function goalOf({ cantidad, cada = 'semana', columna, como_mucho }: NonNullable<Args['meta']>, fields: LogField[], ctx: ToolContext): LogGoal | undefined {
  if (Number(cantidad) === 0) return undefined;
  const words = typeof cantidad === 'string' ? digits(fold(cantidad)) : '';
  const named = columna && !/^(?:veces|vez|dias?)$/.test(fold(columna)) ? columnOf(columna, fields) : undefined;
  // "10 horas a la semana" says by itself which column it is about.
  const field = named ?? fields.filter(adds).find((other) => (TIME.test(words) || /\d ?h\b|\bhoras?\b/.test(words) ? other.type === 'minutos' : MONEY.test(words) ? other.type === 'euros' : other.unit !== undefined && unitOf(words.replace(/^[\d.,\s]+/, '')) === other.unit));
  if (field && !adds(field)) throw new ToolError(`«${field.name}» no se suma, así que no vale para una meta.`);
  const wanted = field ? read(field, cantidad, ctx, [], 744) : valueOf({ name: '', type: 'numero' }, words || cantidad);
  if (typeof wanted !== 'number' || !(wanted > 0)) throw new ToolError('Falta de cuánto es la meta. Pregúntaselo.');
  return { ...(field ? { field: field.key } : {}), amount: wanted, per: PER[cada] ?? 'week', way: como_mucho ? 'como_mucho' : 'al_menos' };
}

// ---------------------------------------------------------------- which one

const alike = (a: string, b: string): number => Math.max(likeness(a, b), likeness(b, a));
const about = (book: LogBook): string => `${book.name}${book.fields.length ? ` (${names(book.fields)})` : ''}`;

function byName(name: string, books: LogBook[]): LogBook | undefined {
  const [best, next] = books.map((book) => ({ book, score: alike(book.name, name) })).filter(({ score }) => score >= 1).sort((a, b) => b.score - a.score);
  if (best && next && next.score === best.score) throw new ToolError(`¿En cuál? Hay: ${best.book.name} y ${next.book.name}.`);
  return best?.book;
}

/** The notebook he means, also when he does not name it. Undefined when he names one he does not have. */
function chosen({ cuaderno, apuntes = [], cual }: Args, books: LogBook[], ctx: ToolContext): LogBook | undefined {
  if (cuaderno) return byName(cuaderno, books);
  if (books.length < 2) return books[0];
  const only = (some: LogBook[]) => (some.length === 1 ? some[0] : undefined);
  const said = apuntes.flatMap(({ valores = [] }) => valores.map(({ columna }) => columna));
  const last = ctx.docs.read('chat', NO_CHAT).turns.flatMap(({ cards = [] }) => cards.flatMap((card) => (card.kind === 'log' ? [card.book.id] : []))).at(-1);
  const found =
    (said.length && only(books.filter(({ fields }) => said.every((name) => columnOf(name, fields))))) ||
    (cual && only(books.filter((book) => book.entries.some((entry) => likeness(tellEntry(book, entry), cual) >= 1)))) ||
    books.find(({ id }) => id === last);
  if (!found) throw new ToolError(`¿En qué cuaderno? Tiene: ${books.map(({ name }) => name).join(', ')}.`);
  return found;
}

const need = (args: Args, books: LogBook[], ctx: ToolContext): LogBook => {
  const book = chosen(args, books, ctx);
  if (!book) throw new ToolError(books.length ? `No tiene ningún cuaderno «${args.cuaderno}». Tiene: ${books.map(({ name }) => name).join(', ')}.` : 'Todavía no tiene ningún cuaderno.');
  return book;
};

/** One of the things noted: the last one, or the one of that day or with those words. */
function pick(book: LogBook, cual: string | undefined, ctx: ToolContext): LogEntry {
  const { now, timeZone } = ctx;
  const all = [...book.entries].reverse();
  if (!all[0]) throw new ToolError(`En «${book.name}» no hay nada apuntado.`);
  if (!cual?.trim() || /^(?:(?:el|la|lo) )?ultim[oa]s?(?: apuntes?| vez)?$/.test(fold(cual).trim())) return all[0];
  const today = dayOf(now, timeZone);
  const day = (entry: LogEntry) => dayOf(entry.at, timeZone);
  const when = understandWhen(cual, { now, timeZone, past: true });
  const found = when ? all.find((entry) => day(entry) === dayOf(when.at, timeZone)) : all.map((entry) => ({ entry, score: likeness(`${tellEntry(book, entry)} ${sayDay(day(entry), today)} ${names(book.fields)}`, cual) })).sort((a, b) => b.score - a.score).find(({ score }) => score >= 0.6)?.entry;
  if (!found) throw new ToolError(`No veo nada de «${cual}» en «${book.name}». Lo último es: ${all.slice(0, 4).map((entry) => dated(book, entry, ctx)).join('; ')}.`);
  return found;
}

// ---------------------------------------------------------------- telling him

/** "El viernes: 38 l, 61,20 €". */
const dated = (book: LogBook, entry: LogEntry, { now, timeZone }: ToolContext): string => [sayDay(dayOf(entry.at, timeZone), dayOf(now, timeZone)), tellEntry(book, entry)].filter(Boolean).join(': ');
const show = (title: string, { entries: _, ...book }: LogBook, entries: LogEntry[], gone?: string[]): Card => ({ kind: 'log', title, book, entries: entries.slice(-12), ...(gone ? { gone } : {}) });

/** What has just gone in and how it is going since then. */
function noted(done: string, book: LogBook, saved: LogEntry[], ctx: ToolContext): string {
  const { today, day } = clockOf(ctx);
  const all = inOrder(book, clockOf(ctx));
  const lines = saved.map((entry) => [tellEntry(book, entry), day(entry.at) === today ? '' : sayDay(day(entry.at), today)].filter(Boolean).join(', ')).filter(Boolean);
  const what = saved.length > 3 ? `: ${saved.length} apuntes` : lines.length ? `: ${lines.join('; ')}` : '';
  const span = around(book.goal?.per ?? 'month', today);
  const here = within(all, span);
  // The first time, how it is going is what has just been said.
  const more = saved.some(({ at }) => day(at) >= span.from) && (book.goal || here.length > saved.length);
  return `${done}${what}.${more ? ` ${summary(book, all, today, pausing(ctx))[0]}` : ''}`;
}

/** The summary is not what he has asked: the model answers with the details. */
const finer = (said: string): boolean => /\b(?:mas|menos|media|cuando|cual(?:es)?|que dias?|compara\w*|ultim[oa]s?|cada cuanto|racha|seguid[oa]s|maxim[oa]|minim[oa]|mejor|peor|mayor|menor|record|por (?:dia|semana|mes|cada))\b/.test(fold(said));

function look(args: Args, books: LogBook[], ctx: ToolContext): ToolOutcome {
  const { cuando, cual } = args;
  const clock = clockOf(ctx);
  const { today } = clock;
  if (!books.length) return { result: { cuadernos: [] }, done: 'Todavía no llevas ningún cuaderno. Dime qué quieres llevar y lo empiezo.' };
  if (!args.cuaderno && !cual && books.length > 1) {
    const last = (book: LogBook) => inOrder(book, clock).at(-1);
    const lines = books.map((book) => `${book.name}, ${last(book) ? `lo último ${sayDay(last(book)!.day, today)}` : 'todavía vacío'}`);
    return { result: { cuadernos: books.map((book) => ({ nombre: about(book), apuntes: book.entries.length, ...(last(book) ? { ultimo: dated(book, last(book)!, ctx) } : {}), ...(book.goal ? { meta: goalLine({ ...book, goal: book.goal }, inOrder(book, clock), today) } : {}) })) }, done: `Llevas ${books.length} cuadernos: ${lines.slice(0, 6).join('; ')}${lines.length > 6 ? '; y otros más' : ''}.` };
  }
  const book = need(args, books, ctx);
  const all = inOrder(book, clock).filter((entry) => !cual || likeness(tellEntry(book, entry), cual) >= 1);
  if (cual && !all.length) return { result: { apuntes: [] }, done: `En ${book.name} no hay nada de «${cual}».` };

  const words = cuando?.trim() ?? '';
  const ever = !words || /^(?:siempre|todo|en total|desde siempre)$/.test(fold(words));
  const span = ever ? null : understandSpan(words, { now: ctx.now, timeZone: ctx.timeZone, past: true });
  if (!ever && !span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «esta semana», «noviembre» o «este año».`);
  const stretch: Stretch | null = span && { from: dayOf(span.from, ctx.timeZone), to: dayOf(span.to, ctx.timeZone) };
  const seen = stretch ? within(all, stretch) : all;
  const is = (other: Stretch) => stretch?.from === other.from && stretch.to === other.to;
  const per = (['day', 'week', 'month'] as const).find((name) => is(around(name, today)));
  const past = (['day', 'week', 'month'] as const).find((name) => is(previous(around(name, today))));
  const label = !stretch ? 'En total' : per ? NOW[per] : past ? BEFORE[past] : /^(?:(?:est[ea]|el|la) |anteayer)/i.test(words) ? capital(words) : `En ${words.replace(/^[uú]ltim[oa]s /i, (last) => `${/o/i.test(last) ? 'los' : 'las'} ${last}`)}`;

  const sentences = summary(book, all, today, pausing(ctx));
  // How the goal is going says it all, when he does not ask about another time.
  const main = !cual && (!stretch || (per && per === book.goal?.per)) ? sentences[0]! : review(book, seen, label, !stretch || stretch.to > today);
  const [by] = cual ? [] : groupings(book, seen);
  const top = by && mainField(book) && shares(book, by, seen)[0];
  const done = cual ? `${capital(cual)}: ${lower(main)}` : [main, stretch ? (top ? `Sobre todo, ${top.name}: ${inGoal(book, top.value)}.` : '') : sentences.length > 1 ? sentences.at(-1) : ''].filter(Boolean).join(' ');
  const full = ctx.live || finer(ctx.said);
  return {
    result: { resumen: done, ...(full ? detail(book, seen, all, stretch, ctx) : {}) },
    cards: seen.length ? [show(cual ? `${book.name}: ${cual}` : book.name, book, seen.slice(-5).map(({ day: _, ...entry }) => entry))] : [],
    ...(full ? {} : { done }),
  };
}

/** The sums the model may be asked for, so it does none. */
function detail(book: LogBook, seen: Dated[], all: Dated[], stretch: Stretch | null, ctx: ToolContext) {
  const { today } = clockOf(ctx);
  const [last, every, row] = [all.at(-1), often(all), inARow(book, all, today, pausing(ctx))];
  const before = stretch && within(all, previous(stretch));
  return {
    veces: seen.length,
    ...(last ? { ultima_vez: dated(book, last, ctx) } : {}),
    ...(every ? { cada: every } : {}),
    ...(row ? { racha: row } : {}),
    ...(book.goal ? { meta: `${goalName(book, book.goal)}; en este periodo, ${inGoal(book, towards(book, seen))}` } : {}),
    ...(before?.length ? { periodo_anterior: comesTo(book, before) } : {}),
    columnas: Object.fromEntries(
      book.fields.flatMap((field): Array<[string, unknown]> => {
        const total = isNumber(field) ? measure(field, seen) : null;
        const say = (point: { value: number; day: string }) => `${amount(field, point.value)}, ${sayDay(point.day, today)}`;
        if (total) return [[lower(field.name), { ...(adds(field) ? { suma: amount(field, total.sum) } : { primera: say(total.first) }), media: amount(field, total.mean), mayor: say(total.max), menor: say(total.min), ultima: say(total.last) }]];
        if (field.type === 'si_no') return [[lower(field.name), `sí en ${seen.filter(({ values }) => values[field.key] === true).length} de ${seen.length}`]];
        const some = shares(book, field, seen).slice(0, 10);
        return some.length ? [[lower(field.name), Object.fromEntries(some.map((share) => [share.name, mainField(book) ? `${inGoal(book, share.value)} en ${times(share.times)}` : times(share.times)]))]] : [];
      }),
    ),
    ultimos: seen.slice(-8).reverse().map((entry) => dated(book, entry, ctx)),
  };
}

// ---------------------------------------------------------------- doing it

async function work(args: Args, books: LogBook[], ctx: ToolContext): Promise<ToolOutcome> {
  const { docs, now } = ctx;
  const { hacer, columnas = [], apuntes, meta, cual, nombre } = args;
  const told = (done: string, cards: Card[] = []): ToolOutcome => ({ result: { resumen: done }, cards, done });

  if (hacer === 'borrar') {
    const book = need(args, books, ctx);
    if (args.entero)
      return {
        result: { falta_su_si: `borrar el cuaderno ${book.name}` },
        ask: { question: `¿Borro el cuaderno ${book.name}?`, detail: book.entries.length ? `Se van también ${book.entries.length === 1 ? 'su único apunte' : `sus ${book.entries.length} apuntes`}` : undefined, confirm: 'Sí, bórralo', cancel: 'No, déjalo', run: { tool: 'cuadernos_borrar_ok', args: { id: book.id } } },
      };
    const old = pick(book, cual, ctx);
    await saveLog(docs, now, book.id, { drop: [old.id] });
    return told(`Borrado de ${book.name}: ${dated(book, old, ctx)}.`, [show(`Borrado de ${book.name}`, book, [old], [old.id])]);
  }

  if (hacer === 'corregir') {
    if (!apuntes?.[0]) throw new ToolError('Falta qué hay que cambiar.');
    const book = need(args, books, ctx);
    const old = pick(book, cual, ctx);
    const { fields, entries } = fill([apuntes[0]], book.fields, ctx, book.entries);
    const [change] = entries as [Draft];
    const next = { ...old, ...(apuntes[0].cuando ? { allDay: undefined, ...moment(apuntes[0].cuando, ctx) } : {}), values: { ...old.values, ...change.values }, ...(change.note ? { note: change.note } : {}) };
    const after = await saveLog(docs, now, book.id, { shape: { ...book, fields }, entries: [next] });
    return told(noted(`Cambiado en ${after.book.name}`, after.book, after.saved, ctx), [show(`Cambiado en ${book.name}`, after.book, after.saved)]);
  }

  if (hacer === 'cambiar') {
    const book = need(args, books, ctx);
    let { fields } = book;
    const done: string[] = [];
    for (const column of columnas) {
      const old = columnOf(column.antes ?? column.nombre, fields);
      if (column.antes && !old) throw new ToolError(`«${book.name}» no tiene la columna «${column.antes}». Tiene: ${names(fields)}.`);
      // Its type is the one of what is already noted in it; its name, its unit and whether it is added up can change.
      const fresh = rule(old ? { ...column, tipo: old.type } : column, fields);
      const { sum, ...before } = old ?? fresh;
      fields = old ? fields.map((field) => (field === old ? { ...before, ...(sum === false && !column.se_suma ? { sum } : {}), ...fresh, key: old.key, type: old.type } : field)) : [...fields, fresh];
      done.push(old ? (old.name === fresh.name ? `${lower(old.name)}, al día` : `${lower(old.name)} ahora es ${lower(fresh.name)}`) : `columna nueva, ${lower(fresh.name)}`);
    }
    const goal = meta ? goalOf(meta, fields, ctx) : book.goal;
    const shape: Shape = { name: nombre?.trim() ? capital(nombre.trim()) : book.name, fields, ...(goal ? { goal } : {}) };
    if (meta) done.push(goal ? `meta, ${lower(goalName(shape, goal))}` : 'sin meta');
    if (shape.name !== book.name) done.push(`ahora se llama ${shape.name}`);
    if (!done.length) throw new ToolError('Falta qué hay que cambiar: el nombre, una columna o la meta.');
    await saveLog(docs, now, book.id, { shape });
    return told(`Cambiado en ${book.name}: ${done.join('; ')}.`);
  }

  // The connection drops and he sends it again: the same words right after are the same thing.
  const before = docs.read('chat', NO_CHAT).turns.findLast(({ role }) => role === 'user');
  if (ctx.said && before?.text === ctx.said && now.getTime() - Date.parse(before.at) < 3 * MINUTE && books.some(({ entries }) => entries.some(({ at }) => at === before.at)))
    return { result: { repetido: 'Lo acaba de decir con las mismas palabras y ya está apuntado.' }, done: 'Eso ya está apuntado. Si es otra vez, dime «otra más».' };

  const name = capital((args.cuaderno ?? nombre ?? '').trim().replace(/^(?:(?:un|el|mi) )?cuaderno (?:del? (?:la |el |las |los )?|para )?/i, ''));
  // To make one it has to be another; to note something, the one that looks like it is enough.
  const there = hacer === 'crear' ? books.find((book) => fold(book.name) === fold(name)) : chosen({ ...args, cuaderno: name }, books, ctx);
  if (hacer === 'crear' && there && !apuntes?.length) throw new ToolError(`Ya tiene el cuaderno ${about(there)}. Para añadirle columnas o una meta, usa cambiar.`);
  if (!there && !name) throw new ToolError('Falta cómo se llama el cuaderno.');
  const said = apuntes ?? (hacer === 'apuntar' ? [{}] : []);
  if (there) {
    const { fields, entries } = fill(said, there.fields, ctx, there.entries);
    const { book, saved } = await saveLog(docs, now, there.id, { shape: { ...there, fields }, entries });
    const added = fields.slice(there.fields.length);
    return told(`${noted(`Apuntado en ${book.name}`, book, saved, ctx)}${added.length ? ` He añadido ${added.length === 1 ? 'la columna' : 'las columnas'} ${names(added)}.` : ''}`, [show(`Apuntado en ${book.name}`, book, saved)]);
  }
  // The first value of a column helps to know what it is.
  const sample = (nombre: string) => said.flatMap(({ valores = [] }) => valores).find(({ columna }) => fold(columna) === fold(nombre))?.valor;
  const ruled = columnas.reduce<LogField[]>((fields, column) => (fields.some((field) => fold(field.name) === fold(column.nombre)) ? fields : [...fields, rule(column, fields, sample(column.nombre))]), []);
  const { fields, entries } = fill(said, ruled, ctx);
  const goal = meta && goalOf(meta, fields, ctx);
  const { book, saved } = await saveLog(docs, now, null, { shape: { name, fields, ...(goal ? { goal } : {}) }, entries });
  const born = `${hacer === 'crear' ? 'Creado el cuaderno' : 'No llevabas nada de eso, así que he creado el cuaderno'} ${book.name}${fields.length ? `, con ${names(fields)}` : ''}.${goal ? ` ${goalName(book, goal)}.` : ''}`;
  return told(`${born} ${saved.length ? noted('Apuntado', book, saved, ctx) : 'Cuéntamelo cada vez y yo lo apunto.'}`, [show(saved.length ? `Apuntado en ${book.name}` : 'Cuaderno nuevo', book, saved)]);
}

// ---------------------------------------------------------------- the tool

const SPOKEN =
  /cuadernos?\b|\bregistr|\bllev(?:a|ar|ame|as|es|o)\b.{0,12}\b(?:cuenta de|control|registro|historial|historico|seguimiento|horas|veces|dias|cuant[oa]s?)\b|\bquiero (?:llevar|controlar|medir|contar)\b|cada vez que|cuantas veces|\bcontrol(?:a|ame|ar) (?:cuant|lo que|las?|los?)|seguimiento|estadistic|\bmeta\b|\bracha\b|\bhistorico\b/;
/** Too common to mean one of his notebooks. */
const COMMON = new Set('dato datos dia dias dinero duracion euros fecha gasto hora horas importe minutos nombre nota notas nuevo precio que quien rato tiempo tipo total veces cantidad coste'.split(' '));

/**
 * The names of his notebooks, their columns, their units and what is noted in them, by the beginning of each word:
 * "estudio" is there in "he estudiado", and "gasolina" in "gasoil". Null when he has none.
 */
function his({ docs }: ToolContext): RegExp | null {
  const all = readLogs(docs).flatMap(({ name, fields, entries }) => [name, ...fields.flatMap(({ name: column, unit = '' }) => [column, unit]), ...entries.slice(-200).flatMap(({ values }) => Object.values(values).filter((value) => typeof value === 'string'))]);
  const words = new Set(all.flatMap(tokens).filter((word) => /^[a-z]{2}/.test(word) && !COMMON.has(word)).map((word) => (word.length > 4 ? `${word.slice(0, 4)}[a-z]` : `${word}\\b`)));
  return words.size ? new RegExp(`\\b(?:${[...words].join('|')})`) : null;
}

export const cuadernosTools: HelenTool[] = [
  {
    name: 'cuadernos',
    description:
      'Cuadernos para llevar la cuenta de cualquier cosa que se repite (gasolina, horas de estudio, sueño, salir a correr, plantas, luz, cosas prestadas): los crea, apunta lo que va contando y saca estadísticas. Lo que ya tiene cuaderno va ahí, aunque lleve euros, salvo que diga que lo ha gastado o pagado: «me he gastado 47 en gasolina» es de finanzas. No es para dinero y deudas (finanzas), comidas, tareas (apuntar), la compra ni datos sueltos sobre él (memoria), y si hay herramienta para el gimnasio, el peso, el ánimo o las series, tampoco para eso.',
    status: 'Con tus cuadernos',
    when: (ctx) => mentions(ctx, SPOKEN) || mentions(ctx, his(ctx) ?? /$^/),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['crear', 'apuntar', 'ver', 'corregir', 'borrar', 'cambiar'], description: 'corregir: un apunte que ya está. cambiar: el nombre, las columnas o la meta del cuaderno' },
        cuaderno: { type: 'string', description: 'Su nombre, corto: «Gasolina»' },
        columnas: {
          type: 'array',
          maxItems: 12,
          description: 'Al crear, las que tengan sentido sin preguntarle: gasolina → litros, euros, kilómetros; estudio → asignatura, tiempo. Al cambiar, las nuevas o las que cambian',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string' },
              antes: { type: 'string', description: 'Al cambiarle el nombre: cómo se llamaba' },
              tipo: { type: 'string', enum: ['numero', 'euros', 'minutos', 'texto', 'si_no'], description: 'minutos: cualquier duración' },
              unidad: { type: 'string', description: '«km», «l», «kg»' },
              se_suma: { type: 'boolean', description: 'false si sumarlo no dice nada: el precio del litro, una temperatura, una nota, lo que marca el cuentakilómetros' },
            },
            required: ['nombre'],
          },
        },
        apuntes: {
          type: 'array',
          maxItems: 31,
          description: 'Uno por cada vez. Al crear, solo si ya da algún dato. Al corregir, uno con lo que cambia',
          items: {
            type: 'object',
            properties: {
              cuando: { type: 'string', description: 'Sus palabras, si no es de ahora: «ayer», «el lunes por la tarde»' },
              valores: {
                type: 'array',
                maxItems: 12,
                description: 'Solo lo que haya dicho',
                items: { type: 'object', properties: { columna: { type: 'string' }, valor: { type: ['number', 'string', 'boolean'], description: 'Tal cual, con su unidad: «hora y media», «38,5 litros», «Redes»' } }, required: ['columna', 'valor'] },
              },
              nota: { type: 'string', maxLength: 200 },
            },
          },
        },
        meta: {
          type: 'object',
          properties: { cantidad: { type: ['number', 'string'], description: '«10 horas», 3; 0 la quita' }, cada: { type: 'string', enum: ['dia', 'semana', 'mes'] }, columna: { type: 'string', description: 'Sin ella, cuenta las veces' }, como_mucho: { type: 'boolean', description: 'Si es un tope' } },
          required: ['cantidad'],
        },
        cuando: { type: 'string', description: 'Al ver: el periodo con sus palabras, si lo dice: «este mes», «noviembre»' },
        cual: { type: 'string', description: 'Al ver, solo lo de eso: «Redes». Al corregir o borrar, palabras o día de ese apunte; sin él, el último' },
        nombre: { type: 'string', description: 'Al cambiar: el nombre nuevo del cuaderno' },
        entero: { type: 'boolean', description: 'Al borrar: el cuaderno entero' },
      },
      required: ['hacer'],
    },
    run: async (args: Args, ctx) => (args.hacer === 'ver' ? look : work)(args, readLogs(ctx.docs), ctx),
  },
  {
    name: 'cuadernos_borrar_ok',
    description: 'Borra el cuaderno que él ha confirmado.',
    status: 'Borrándolo',
    approvedOnly: true,
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    async run({ id }: { id: string }, ctx) {
      const gone = await deleteLog(ctx.docs, id);
      if (!gone) throw new ToolError('Ese cuaderno ya no estaba.');
      return { result: { borrado: gone.name, se_puede_deshacer: true }, done: `Borrado el cuaderno ${gone.name}.` };
    },
  },
];

// ---------------------------------------------------------------- Monday morning

/** How last week went in the notebooks with a goal. '' on any other day, or when there is none. */
export function logsMorning(ctx: ToolContext): string {
  const clock = clockOf(ctx);
  if (weekdayOf(clock.today) !== 1) return '';
  const week = previous(around('week', mondayOf(clock.today)));
  const lines = readLogs(ctx.docs).flatMap((book) => {
    const { goal } = book;
    const all = inOrder(book, clock);
    if (!goal || !all.length) return [];
    const some = within(all, week);
    const so = inGoal(book, towards(book, some));
    if (goal.per === 'week') return [`${book.name}, ${so} ${goal.way === 'al_menos' ? `de ${inGoal(book, goal.amount)}` : `(${inGoal(book, goal.amount)} como mucho)`}`];
    if (goal.per === 'month') return [`${book.name}, ${so}; este mes van ${inGoal(book, towards(book, within(all, around('month', clock.today))))} de ${inGoal(book, goal.amount)}`];
    const days = Array.from({ length: 7 }, (_, i) => around('day', dayOf(Date.parse(`${week.from}T12:00:00Z`) + i * 86_400_000, 'UTC')));
    const kept = days.filter((day) => (goal.way === 'al_menos' ? towards(book, within(all, day)) >= goal.amount : towards(book, within(all, day)) <= goal.amount)).length;
    return [`${book.name}, ${kept} de 7 días`];
  });
  return lines.length ? `${BEFORE.week}: ${lines.slice(0, 5).join('; ')}.` : '';
}
