/** Tasks, reminders and appointments. */
import type { CalendarItem, Card, RecurrencePattern, Repeats, TaskItem } from '../../lib/contract.ts';
import { own, type Context } from '../context.ts';
import { NO_CHAT, type DocUndo } from '../docs.ts';
import { mentions } from '../extras/shared.ts';
import { findDone, readHistory, undoneTurn, undoOne } from '../history.ts';
import { refOf, type Undo } from '../tasks.ts';
import { addDays, DAY, dayOf, instant, MINUTE, sayWhen, startOfDay, wall } from '../time.ts';
import { ToolError, type HelenTool, type TaskInput } from '../tool.ts';
import { fold, repeatsIn, understandSpan, understandWhen } from '../when.ts';

export const REPEATS: Record<string, Repeats> = { diario: 'day', semanal: 'week', mensual: 'month', anual: 'year' };
const RHYTHM: Record<Repeats, string> = { day: 'cada día', week: 'cada semana', month: 'cada mes', year: 'cada año' };
export const CUANDO = 'Sus palabras sobre la fecha, sin calcular nada: «luego», «el jueves por la tarde», «en tres semanas», «una semana antes del 15 de marzo»';
const CUALES = { type: 'array', minItems: 1, maxItems: 30, items: { type: 'string' }, description: 'Ref (#…) o palabras del título' };

/** "Llamar al dentista, el jueves a las 17:00 y Pan". */
const short = (tasks: TaskItem[], ctx: Context): string =>
  new Intl.ListFormat('es').format(tasks.map((task) => (task.due ? `${task.title}, ${sayWhen(task.due, task.allDay, ctx.now, ctx.timeZone)}` : task.title)));

/** What the model reads about a task. */
export const tell = (task: TaskItem, ctx: Context) => ({
  ref: refOf(task.id),
  titulo: task.title,
  cuando: task.due ? sayWhen(task.due, task.allDay, ctx.now, ctx.timeZone) : 'sin fecha',
  ...(task.repeats ? { repite: RHYTHM[task.repeats] } : {}),
  ...(task.recurrencePattern ? { recurrencePattern: task.recurrencePattern } : {}),
  ...(task.overdue ? { atrasada: true } : {}),
  ...(task.done ? { hecha: true } : {}),
  lista: task.list,
});

export const card = (action: Extract<Card, { kind: 'tasks' }>['action'], items: TaskItem[], title = items.length > 1 ? `${items.length} cosas` : ''): Card => ({ kind: 'tasks', action, title, items });

/** The instant he means, or an error the model can act on. */
export function moment(words: string, ctx: Context, { from, about }: { from?: Date; about?: string } = {}) {
  const when = understandWhen(words, { ...ctx, from, about });
  if (!when && !from && /\bantes$/.test(fold(words).trim())) throw new ToolError(`¿Antes de qué? Pasa la fecha entera: «${words.trim()} del 15 de marzo».`);
  if (!when) throw new ToolError(`No se entiende la fecha «${words}». Pásala como «mañana a las 9», «el 3 de marzo» o AAAA-MM-DD HH:MM.`);
  // What was still to come when he said it is noted, even if by now it is gone: he is told that it is.
  const then = ctx.saidAt ?? ctx.now;
  const late = when.allDay ? dayOf(when.at, ctx.timeZone) < dayOf(then, ctx.timeZone) : when.at.getTime() < then.getTime() - MINUTE;
  if (late) throw new ToolError(`${sayWhen(when.at, when.allDay, ctx.now, ctx.timeZone)} ya ha pasado. Si es para otro día, dilo con el día; si no se sabe, pregúntale.`);
  return when;
}

function rhythm(repite: string | undefined, cuando: string | undefined): Repeats | undefined {
  const heard = cuando ? repeatsIn(cuando) : null;
  if (heard === 'odd') throw new ToolError('Solo se puede repetir cada día, semana, mes o año. Para «de lunes a viernes», apunta una semanal por cada día; para lo demás, propón lo más parecido.');
  return (repite ? REPEATS[repite] : undefined) ?? heard ?? undefined;
}

const PATTERN = { type: 'object' }; // interval/days | weekdays/days | seasonal/summerDays+winterDays
export function pattern(p: any): RecurrencePattern | null | undefined {
  if (p === undefined) return undefined; if (p === null) return null;
  if (p?.type === 'interval' && p.days > 0) return { type: 'interval', days: Math.round(p.days) };
  if (p?.type === 'weekdays' && Array.isArray(p.days) && p.days.length) return { type: 'weekdays', days: [...new Set((p.days as number[]).filter((d) => d >= 0 && d <= 6))].sort() };
  if (p?.type === 'seasonal' && p.summerDays > 0 && p.winterDays > 0) return { type: 'seasonal', summerDays: Math.round(p.summerDays), winterDays: Math.round(p.winterDays) };
  throw new ToolError('recurrencePattern no válido: interval+days, weekdays+days o seasonal+summerDays/winterDays.');
}
interface Thing {
  titulo: string;
  cuando?: string;
  repite?: string;
  recurrencePattern?: RecurrencePattern | null;
  lista?: string;
  urgente?: boolean;
  notas?: string;
}

export const tareasTools: HelenTool[] = [
  {
    name: 'apuntar',
    description: 'Apunta directo: «cosas» o plana. «Cuando puedas»: sin fecha. No duplica. Citas: crear_evento.',
    status: 'Apuntándolo',
    parameters: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        cuando: { type: 'string' },
        repite: { type: 'string', enum: Object.keys(REPEATS) },
        recurrencePattern: PATTERN,
        lista: { type: 'string' },
        urgente: { type: 'boolean' },
        notas: { type: 'string' },
        cosas: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string', description: 'Corto, sin fecha' },
              cuando: { type: 'string', description: 'Sus palabras: «el jueves», «cuando puedas»' },
              repite: { type: 'string', enum: Object.keys(REPEATS) },
              recurrencePattern: PATTERN,
              lista: { type: 'string' },
              urgente: { type: 'boolean' },
              notas: { type: 'string' },
            },
            required: ['titulo'],
          },
        },
      },
    },
    async run(args: { cosas?: Thing[] } & Partial<Thing>, context) {
      const ctx = own(context);
      // One flat task is the same as a batch of one (Eneko, 2027-01-01: noting over MCP is direct and complete).
      const cosas: Thing[] = args.cosas?.length ? args.cosas : args.titulo ? [{ titulo: args.titulo, cuando: args.cuando, repite: args.repite, recurrencePattern: args.recurrencePattern, lista: args.lista, urgente: args.urgente, notas: args.notas }] : [];
      if (!cosas.length) throw new ToolError('Falta qué apuntar: pasa «cosas» con el lote, o «titulo» para una sola.');
      const items: TaskInput[] = [];
      const failed: Array<{ titulo: string; motivo: string }> = [];
      /** "Y avísame una semana antes": before what he has just said. */
      let last: Date | undefined;
      for (const { titulo, cuando, repite, recurrencePattern, lista, urgente, notas } of cosas) {
        try {
          const repeats = rhythm(repite, cuando);
          // "cuando puedas" is his no-date pile, not a date to parse.
          const noDate = cuando ? /^(?:cuando (?:puedas|pueda)|sin fecha|sin prisa)$/.test(fold(cuando).trim()) : false;
          // "todos los días" says how often, not when it starts.
          const when = cuando?.trim() && !noDate && !(repeats && !understandWhen(cuando, ctx)) ? moment(cuando, ctx, { about: titulo, from: /\b(?:antes|despues)$/.test(fold(cuando).trim()) ? last : undefined }) : null;
          last = when?.at ?? last;
          items.push({ title: titulo, due: when?.at.toISOString() ?? null, allDay: when?.allDay, repeats, recurrencePattern: pattern(recurrencePattern), list: lista, priority: urgente ? 'high' : 'normal', notes: notas });
        } catch (error) {
          if (!(error instanceof ToolError)) throw error;
          failed.push({ titulo, motivo: error.message });
        }
      }
      if (!items.length) throw new ToolError(failed.map(({ titulo, motivo }) => `«${titulo}»: ${motivo}`).join(' '));
      const detailed = await ctx.tasks.addDetailed(items);
      const made = detailed.filter(({ yaEstaba }) => !yaEstaba).map(({ task }) => task);
      const already = detailed.filter(({ yaEstaba }) => yaEstaba).map(({ task }) => task);
      return {
        result: {
          apuntado: made.map((task) => tell(task, ctx)),
          ...(already.length ? { ya_estaba: already.map((task) => tell(task, ctx)) } : {}),
          ...(failed.length ? { sin_apuntar: failed } : {}),
        },
        cards: made.length ? [card('created', made)] : [],
        ...(failed.length ? {} : { done: made.length ? `Apuntado: ${short(made, ctx)}.` : `Ya estaba apuntado: ${short(already, ctx)}.` }),
      };
    },
  },
  {
    name: 'ver_tareas',
    description: 'Mira sus tareas, recordatorios y citas: periodo, lista o búsqueda. Úsala antes de decir qué tiene.',
    status: 'Mirando tus tareas',
    readOnly: true,
    parameters: {
      type: 'object',
      properties: {
        cuando: { type: 'string', description: '«hoy», «esta semana», «enero». Sin él: atrasado, hoy y próximo' },
        buscar: { type: 'string' },
        lista: { type: 'string' },
        solo: { type: 'string', enum: ['atrasadas', 'sin_fecha', 'hechas'] },
        limite: { type: 'integer', minimum: 1, maximum: 100 },
        desde: { type: 'integer', minimum: 0 },
        breve: { type: 'boolean' },
      },
    },
    async run({ cuando, buscar, lista, solo, limite = 20, desde = 0, breve = false }: { cuando?: string; buscar?: string; lista?: string; solo?: string; limite?: number; desde?: number; breve?: boolean }, context) {
      const ctx = own(context);
      const { now, timeZone, tasks } = ctx;
      const today = dayOf(now, timeZone);
      const past = solo === 'hechas';
      const span = cuando ? understandSpan(cuando, { ...ctx, past }) : null;
      if (cuando && !span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «hoy», «esta semana» o «enero».`);
      const list = lista ? tasks.list(lista) : null;
      if (lista && !list) throw new ToolError(`No hay ninguna lista «${lista}». Tiene: ${tasks.lists().map(({ name }) => name).join(', ')}.`);
      const todayIncluded = span && span.from <= now && span.to > now;

      let found = past ? tasks.finished(span?.from ?? startOfDay(today, timeZone), span?.to ?? startOfDay(addDays(today, 1), timeZone)) : tasks.all().filter((task) => !task.done);
      let events: CalendarItem[] = [];
      if (buscar) found = tasks.search(buscar, found);
      if (list) found = found.filter((task) => task.listId === list.id);
      else if (!buscar && !past) found = found.filter((task) => ['plain', 'expiry'].includes(tasks.kind(task.listId)));
      if (solo === 'atrasadas') found = found.filter((task) => task.overdue);
      else if (solo === 'sin_fecha') found = found.filter((task) => !task.due);
      else if (span && !past) {
        const inside = (task: TaskItem) => task.due && new Date(task.due) >= span.from && new Date(task.due) < span.to;
        found = found.filter((task) => inside(task) || (todayIncluded && task.overdue));
        if (!buscar && !list) events = await ctx.calendar.between(span.from, span.to);
      } else if (!buscar && !list && !past) {
        // Nothing said: what presses, then what comes next.
        const week = startOfDay(addDays(today, 8), timeZone);
        found = found.filter((task) => task.due && new Date(task.due) < week);
        events = await ctx.calendar.between(startOfDay(today, timeZone), week);
      }
      found.sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'));
      const title = buscar ? `Con «${buscar}»` : list ? list.name : solo === 'atrasadas' ? 'Atrasadas' : solo === 'sin_fecha' ? 'Sin fecha' : past ? 'Hecho' : cuando && !ctx.saidAt ? cuando.charAt(0).toUpperCase() + cuando.slice(1) : 'Lo que viene';
      const page = found.slice(desde, desde + limite);
      return {
        result: {
          tareas: page.map((task) => (breve ? { ref: refOf(task.id), titulo: task.title, ...(task.due ? { cuando: sayWhen(task.due, task.allDay, now, timeZone) } : {}) } : tell(task, ctx))),
          total: found.length,
          por_secciones: Object.fromEntries([...new Set(found.map((task) => task.list))].map((list) => [list, found.filter((task) => task.list === list).length])),
          ...(desde + page.length < found.length ? { hay_mas: found.length - desde - page.length, siguiente_desde: desde + page.length } : {}),
          ...(events.length ? { citas: events.slice(0, 15).map((event) => ({ titulo: event.title, cuando: sayWhen(event.start, event.allDay, now, timeZone), ...(event.location ? { lugar: event.location } : {}) })) } : {}),
        },
        cards: [
          ...(page.length ? [card('found', page, title)] : []),
          ...(events.length ? [{ kind: 'events', action: 'found', title: 'Citas', items: events.slice(0, 15) } satisfies Card] : []),
        ],
      };
    },
  },
  {
    name: 'cambiar_tareas',
    description: 'Cambia tareas/citas. «cambios»: uno por tarea, por ref.',
    status: 'Cambiándolo',
    parameters: {
      type: 'object',
      properties: {
        cuales: CUALES,
        cambios: {
          type: 'array', minItems: 1, maxItems: 30, description: 'Uno por tarea',
          items: { type: 'object', description: '{cual,cuando?,titulo?,lista?,repite?,recurrencePattern?,notas?}', properties: { cual: { type: 'string' } }, required: ['cual'] },
        },
        cuando: { type: 'string', description: 'Fecha nueva: «mejor el jueves», «una hora antes»' },
        sin_fecha: { type: 'boolean' },
        titulo: { type: 'string' },
        lista: { type: 'string' },
        repite: { type: 'string', enum: [...Object.keys(REPEATS), 'nunca'] },
        recurrencePattern: PATTERN,
        urgente: { type: 'boolean' },
        notas: { type: 'string' },
      },
    },
    async run(args: Omit<Thing, 'titulo'> & { cuales?: string[]; titulo?: string; sin_fecha?: boolean; cambios?: Array<Omit<Thing, 'titulo'> & { cual: string; titulo?: string; sin_fecha?: boolean }> }, context) {
      const ctx = own(context);
      if (args.cambios?.length) {
        const changed: TaskItem[] = [];
        const failed: Array<{ cual: string; motivo: string }> = [];
        for (const one of args.cambios) {
          try {
            const [task] = ctx.tasks.find([one.cual]);
            if (one.lista && !ctx.tasks.list(one.lista)) throw new ToolError(`No hay ninguna lista «${one.lista}». Tiene: ${ctx.tasks.lists().map(({ name }) => name).join(', ')}.`);
            const patch: Partial<TaskInput> = {
              ...(one.titulo ? { title: one.titulo } : {}),
              ...(one.lista ? { list: one.lista } : {}),
              ...(one.repite === 'nunca' ? { repeats: null } : one.repite || (one.cuando && repeatsIn(one.cuando)) ? { repeats: rhythm(one.repite, one.cuando) } : {}),
              ...(one.recurrencePattern === undefined ? {} : { recurrencePattern: pattern(one.recurrencePattern) }),
              ...(one.urgente === undefined ? {} : { priority: one.urgente ? 'high' : 'normal' }),
              ...(one.notas ? { notes: one.notas } : {}),
              ...(one.sin_fecha ? { due: null } : {}),
              ...(one.cuando ? moveTo(task!, one.cuando, ctx) : {}),
            };
            if (!Object.keys(patch).length) throw new ToolError('Falta decir qué cambia.');
            changed.push(await ctx.tasks.change(task!.id, patch));
          } catch (error) {
            if (!(error instanceof ToolError)) throw error;
            failed.push({ cual: one.cual, motivo: error.message });
          }
        }
        if (!changed.length) throw new ToolError(failed.map(({ cual, motivo }) => `«${cual}»: ${motivo}`).join(' '));
        return { result: { cambiado: changed.map((task) => tell(task, ctx)), ...(failed.length ? { sin_cambiar: failed } : {}) }, cards: [card('updated', changed)], ...(failed.length ? {} : { done: `Cambiado: ${short(changed, ctx)}.` }) };
      }
      const { cuales, cuando, sin_fecha, titulo, lista, repite, recurrencePattern, urgente, notas } = args;
      if (!cuales?.length) throw new ToolError('Falta decir cuáles, o pasar «cambios» con una entrada por tarea.');
      const chosen = ctx.tasks.find(cuales);
      if (titulo && chosen.length > 1) throw new ToolError('Un título nuevo es para una sola tarea.');
      if (lista && !ctx.tasks.list(lista)) throw new ToolError(`No hay ninguna lista «${lista}». Tiene: ${ctx.tasks.lists().map(({ name }) => name).join(', ')}.`);
      const patch: Partial<TaskInput> = {
        ...(titulo ? { title: titulo } : {}),
        ...(lista ? { list: lista } : {}),
        ...(repite === 'nunca' ? { repeats: null } : repite || (cuando && repeatsIn(cuando)) ? { repeats: rhythm(repite, cuando) } : {}),
        ...(recurrencePattern === undefined ? {} : { recurrencePattern: pattern(recurrencePattern) }),
        ...(urgente === undefined ? {} : { priority: urgente ? 'high' : 'normal' }),
        ...(notas ? { notes: notas } : {}),
        ...(sin_fecha ? { due: null } : {}),
      };
      if (!cuando && !Object.keys(patch).length) throw new ToolError('Falta decir qué cambia.');
      const plans = chosen.map((task) => ({ task, patch: { ...patch, ...(cuando ? moveTo(task, cuando, ctx) : {}) } }));
      const changed: TaskItem[] = [];
      for (const { task, patch: mine } of plans) changed.push(await ctx.tasks.change(task.id, mine));
      return { result: { cambiado: changed.map((task) => tell(task, ctx)) }, cards: [card('updated', changed)], done: `Cambiado: ${short(changed, ctx)}.` };
    },
  },
  {
    name: 'completar_tareas',
    description: 'Marca tareas hechas (en lote). Con pendiente: true, por hacer otra vez.',
    status: 'Marcándolo',
    parameters: { type: 'object', properties: { cuales: CUALES, pendiente: { type: 'boolean' } }, required: ['cuales'] },
    async run({ cuales, pendiente = false }: { cuales: string[]; pendiente?: boolean }, context) {
      const ctx = own(context);
      const items = await ctx.tasks.setDone(ctx.tasks.find(cuales, { done: pendiente }).map(({ id }) => id), !pendiente);
      const left = ctx.tasks.all().filter((task) => !task.done && task.due && dayOf(task.due, ctx.timeZone) <= dayOf(ctx.now, ctx.timeZone)).length;
      return { result: { [pendiente ? 'pendiente_otra_vez' : 'hecho']: items.map((task) => ({ ref: refOf(task.id), titulo: task.title })), quedan_para_hoy: left }, cards: [card(pendiente ? 'updated' : 'completed', items)], done: pendiente ? 'Otra vez por hacer.' : `${items.length === 1 ? 'Una menos' : `${items.length} menos`}. ${left ? `Para hoy te ${left === 1 ? 'queda una' : `quedan ${left}`}.` : 'Por hoy no te queda nada.'}` };
    },
  },
  {
    name: 'borrar_tareas',
    description: 'Borra tareas o citas que ya no quiere. Directo, también en lote.',
    status: 'Borrándolo',
    parameters: { type: 'object', properties: { cuales: CUALES }, required: ['cuales'] },
    async run({ cuales }: { cuales: string[] }, context) {
      const ctx = own(context);
      const items = ctx.tasks.find(cuales);
      // Eneko (2027-01-01): via MCP/API with his explicit instruction, deleting tasks is not critical and never waits in «Por decidir», however many. In her own chat, several at once still ask first.
      if (items.length > 1 && !context.agent) return askToRemove(items);
      const gone = await ctx.tasks.remove(items.map(({ id }) => id));
      return { result: { borrado: gone.map((task) => ({ ref: refOf(task.id), titulo: task.title })), se_puede_deshacer: true }, cards: [card('deleted', gone)], done: `Borrado: ${gone.map(({ title }) => title).join(' y ')}.` };
    },
  },
  {
    name: 'borrar_tareas_ok',
    description: 'Borra las que él ha confirmado.',
    approvedOnly: true,
    parameters: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
    async run({ ids }: { ids: string[] }, context) {
      const { tasks } = own(context);
      const gone = await tasks.remove(ids.filter((id) => tasks.raw(id) && !tasks.raw(id)!.deleted_at));
      if (!gone.length) throw new ToolError('Ya no estaban.');
      return { result: { borrado: gone.map(({ title }) => title), se_puede_deshacer: true }, cards: [card('deleted', gone)] };
    },
  },
  {
    name: 'deshacer',
    description: 'Deshace algo que cambiaste. Sin nada, lo último: «deshazlo», «no, recupérala», «déjalo como estaba». Con «cual», algo de antes: «deshaz lo del dentista de ayer».',
    status: 'Deshaciéndolo',
    when: (ctx) => Boolean(ctx.docs.read('chat', NO_CHAT).undo?.length || readHistory(ctx).some(({ can }) => can)),
    parameters: { type: 'object', properties: { cual: { type: 'string', description: 'Solo si no es lo último que hiciste: de qué era, con sus palabras' } } },
    async run({ cual }: { cual?: string }, context) {
      const { tasks, docs } = own(context);
      if (cual?.trim()) {
        const line = findDone(own(context), cual);
        if (!line) throw new ToolError('No encuentro nada de eso que se pueda deshacer. En Control, en Historial, está todo lo que has hecho.');
        await undoOne(own(context), line.id);
        return { result: { deshecho: line.what }, done: `Deshecho. Era esto: ${line.what}` };
      }
      const last = docs.read('chat', NO_CHAT).undo ?? [];
      if (!last.length) throw new ToolError('No hay nada reciente que deshacer. Pregúntale qué quiere deshacer.');
      const { items, skipped } = await tasks.revert(last.filter((entry): entry is Undo => !('doc' in entry)));
      const lists = await docs.revert(last.filter((entry): entry is DocUndo => 'doc' in entry));
      if (!items.length && !lists.back.length && !lists.gone.length) throw new ToolError('Eso ha cambiado después en otro sitio: ya no se puede deshacer sin pisar lo nuevo.');
      await undoneTurn(own(context), last);
      const back = items.filter(({ id }) => !tasks.raw(id)?.deleted_at);
      const gone = items.filter(({ id }) => tasks.raw(id)?.deleted_at);
      return {
        result: { como_estaba: [...back.map((task) => tell(task, own(context))), ...lists.back], quitado: [...gone.map(({ title }) => title), ...lists.gone], ...(skipped ? { sin_tocar: skipped } : {}) },
        cards: [...(back.length ? [card('updated', back)] : []), ...(gone.length ? [card('deleted', gone)] : [])],
      };
    },
  },
  {
    name: 'historial',
    description: 'Lo que has hecho tú, Helen, con sus cosas: qué has apuntado, cambiado, borrado o decidido sola, y cuándo. Para «¿qué has hecho hoy?» o «¿quién ha borrado eso?».',
    status: 'Mirando lo que he hecho',
    when: (ctx) => mentions(ctx, /\bhas (?:hecho|apuntado|cambiado|borrado|movido|tocado|decidido)|historial|\bquien (?:ha|lo)|por tu cuenta|\bsola\b/),
    readOnly: true,
    parameters: { type: 'object', properties: { dia: { type: 'string', enum: ['hoy', 'ayer', 'todo'] } } },
    async run({ dia = 'todo' }: { dia?: 'hoy' | 'ayer' | 'todo' }, context) {
      const ctx = own(context);
      const day = dia === 'todo' ? null : dayOf(new Date(ctx.now.getTime() - (dia === 'ayer' ? DAY : 0)), ctx.timeZone);
      const lines = readHistory(ctx).filter(({ at }) => !day || dayOf(at, ctx.timeZone) === day);
      return {
        result: { hecho: lines.slice(0, 25).map(({ at, what, by, undone }) => ({ cuando: sayWhen(at, false, ctx.now, ctx.timeZone), que: what, ...(by === 'sola' ? { sola: true } : {}), ...(undone ? { deshecho: true } : {}) })), donde: 'Está todo en Control, en Historial, con un botón para deshacer cada cosa.' },
        ...(lines.length ? {} : { done: dia === 'todo' ? 'Todavía no he cambiado nada.' : `${dia === 'hoy' ? 'Hoy' : 'Ayer'} no ${dia === 'hoy' ? 'he cambiado' : 'cambié'} nada.` }),
      };
    },
  },
  {
    name: 'crear_evento',
    description: 'Apunta en su agenda una cita cerrada: médico, clase, cena. Sin día, pregúntaselo.',
    status: 'Poniéndolo en la agenda',
    parameters: {
      type: 'object',
      properties: { titulo: { type: 'string' }, cuando: { type: 'string', description: CUANDO }, minutos: { type: 'integer', minimum: 5, maximum: 1440 }, lugar: { type: 'string' }, notas: { type: 'string' } },
      required: ['titulo', 'cuando'],
    },
    async run({ titulo, cuando, minutos, lugar, notas }: { titulo: string; cuando: string; minutos?: number; lugar?: string; notas?: string }, context) {
      const ctx = own(context);
      const { at, allDay } = moment(cuando, ctx, { about: titulo });
      const end = minutos && !allDay ? new Date(at.getTime() + minutos * MINUTE).toISOString() : undefined;
      const event = await ctx.calendar.add({ title: titulo, start: at.toISOString(), end, allDay, location: lugar, notes: notas });
      const near = (await ctx.calendar.between(new Date(event.start), new Date(event.end))).filter((other) => other.id !== event.id && !other.allDay && !event.allDay);
      return {
        result: { apuntado: event.title, cuando: sayWhen(event.start, event.allDay, ctx.now, ctx.timeZone), ...(near.length ? { a_la_vez_tiene: near.map(({ title, start }) => `${title}, ${sayWhen(start, false, ctx.now, ctx.timeZone)}`) } : {}) },
        cards: [{ kind: 'events', action: 'created', title: 'En la agenda', items: [event] }],
        ...(near.length ? {} : { done: `En la agenda: ${event.title}, ${sayWhen(event.start, event.allDay, ctx.now, ctx.timeZone)}.` }),
      };
    },
  },
];

/** Several at once are only deleted with his yes. */
export function askToRemove(items: TaskItem[]) {
  const names = items.map(({ title }) => title);
  return {
    result: { falta_su_si: `borrar ${items.length}`, cuales: names },
    ask: {
      question: `¿Borro ${items.length === 2 ? 'las dos' : `las ${items.length}`}?`,
      detail: names.join(', '),
      confirm: 'Sí, bórralas',
      cancel: 'No, déjalas',
      run: { tool: 'borrar_tareas_ok', args: { ids: items.map(({ id }) => id) } },
    },
  };
}

/** Moving something keeps what he does not mention: the hour when he names a day, the day when he names an hour. */
function moveTo(task: TaskItem, words: string, ctx: Context): Pick<TaskInput, 'due' | 'allDay'> {
  const before = task.due ? new Date(task.due) : undefined;
  const when = moment(words, ctx, { from: before, about: task.title });
  if (!when.allDay || !before || task.allDay) return { due: when.at.toISOString(), allDay: when.allDay };
  const { hh, mm } = wall(before, ctx.timeZone);
  return { due: instant(dayOf(when.at, ctx.timeZone), hh, mm, ctx.timeZone).toISOString(), allDay: false };
}
