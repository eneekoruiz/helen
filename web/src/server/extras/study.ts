/** A study plan: blocks of 50 minutes in his free time until each exam, as tasks with a time. */
import type { Slot, TaskItem } from '../../lib/contract.ts';
import { busyTimes } from '../gestiones/slots.ts';
import { likeness } from '../tasks.ts';
import { addDays, clock, DAY, dayOf, daysBetween, instant, MINUTE, sayDay, weekdayOf } from '../time.ts';
import { ToolError, understandWhen, type HelenTool, type ToolContext } from '../tool.ts';
import { mentions } from './shared.ts';

export const BLOCK = 50;
const BREAK = 10;
/** Minutes of the day: morning and afternoon, leaving lunch free. */
const HOURS: Array<[number, number]> = [[600, 840], [960, 1260]];
const WEEK = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const BY_DIFFICULTY = { facil: 6, normal: 10, dificil: 16 };

export interface Exam {
  name: string;
  /** Day of the exam or delivery. */
  day: string;
  /** Blocks of 50 minutes it needs. */
  blocks: number;
}
export interface Prefs {
  hours: Array<[number, number]>;
  /** Weekdays without study, 0 is Sunday. */
  off: number[];
  perDay: number;
  /** Days before the exam with everything already done: 1 means the last block is the day before. */
  margin: number;
}
export const PREFS: Prefs = { hours: HOURS, off: [], perDay: 4, margin: 1 };

export interface Block {
  exam: string;
  start: string;
}

/**
 * Spreads the blocks: every day each exam asks for its share of what is left, the closest one first. What does not
 * fit on a day pushes up the share of the following ones.
 */
export function spread(exams: Exam[], busy: Slot[], prefs: Prefs, now: Date, timeZone: string): { blocks: Block[]; short: Array<{ exam: string; blocks: number }> } {
  const taken = busy.map(({ start, end }) => [Date.parse(start) - BREAK * MINUTE, Date.parse(end) + BREAK * MINUTE] as const);
  const left = exams.map((exam) => ({ ...exam, last: addDays(exam.day, -Math.max(1, prefs.margin)) })).sort((a, b) => a.day.localeCompare(b.day));
  const today = dayOf(now, timeZone);
  const end = left.reduce((max, exam) => (exam.last > max ? exam.last : max), '');
  const usable = (day: string) => !prefs.off.includes(weekdayOf(day));
  const blocks: Block[] = [];

  for (let day = today; day <= end; day = addDays(day, 1)) {
    if (!usable(day)) continue;
    const share = new Map(
      left.map((exam) => {
        let days = 0;
        for (let d = day; d <= exam.last; d = addDays(d, 1)) if (usable(d)) days += 1;
        return [exam, days ? Math.ceil(exam.blocks / days) : 0];
      }),
    );
    let placed = 0;
    for (const [open, close] of prefs.hours)
      for (let minute = open; minute + BLOCK <= close && placed < prefs.perDay; ) {
        const start = instant(day, Math.floor(minute / 60), minute % 60, timeZone).getTime();
        const clash = start < now.getTime() + 30 * MINUTE || taken.some(([a, b]) => start < b && start + BLOCK * MINUTE > a);
        if (clash) {
          minute += 10;
          continue;
        }
        const exam = left.find((e) => e.blocks > 0 && share.get(e)! > 0);
        if (!exam) break;
        blocks.push({ exam: exam.name, start: new Date(start).toISOString() });
        exam.blocks -= 1;
        share.set(exam, share.get(exam)! - 1);
        placed += 1;
        minute += BLOCK + BREAK;
      }
  }
  return { blocks, short: left.filter((exam) => exam.blocks > 0).map(({ name, blocks: missing }) => ({ exam: name, blocks: missing })) };
}

export interface StudyDoc {
  exams: Exam[];
  prefs: Prefs;
  /** The tasks of the plan. */
  tasks: Array<{ id: string; exam: string }>;
}
export const NO_STUDY: StudyDoc = { exams: [], prefs: PREFS, tasks: [] };

interface Args {
  examenes?: Array<{ nombre: string; fecha: string; horas?: number; dificultad?: keyof typeof BY_DIFFICULTY }>;
  desde?: string;
  hasta?: string;
  descansa?: string[];
  bloques_al_dia?: number;
  margen_dias?: number;
}

const minutesOf = (text: string): number => {
  const [, h, m = '0'] = /^(\d{1,2})(?::(\d\d))?$/.exec(text.trim()) ?? [];
  if (h === undefined || Number(h) > 24 || Number(m) > 59) throw new ToolError(`La hora «${text}» va como 09:00 o 21:30.`);
  return Number(h) * 60 + Number(m);
};

/** What is already made, split by whether he did it. */
function made(doc: StudyDoc, ctx: ToolContext) {
  const tasks = new Map<string, TaskItem>(ctx.tasks.all().map((task) => [task.id, task]));
  const done = new Map<string, number>();
  const pending: TaskItem[] = [];
  for (const { id, exam } of doc.tasks) {
    const task = tasks.get(id);
    if (task?.done) done.set(exam, (done.get(exam) ?? 0) + 1);
    else if (task) pending.push(task);
  }
  return { done, pending };
}

export const studyTool: HelenTool<Args> = {
  name: 'plan_estudio',
  description: 'Reparte bloques de estudio en sus huecos hasta cada examen o entrega. Para rehacer el plan (ha fallado un día, cambia una fecha) llámala sin examenes o solo con lo que cambia.',
  status: 'Haciendo el plan',
  when: (ctx) => mentions(ctx, /estudi|examen|parcial|entrega|plan|repas/) || ctx.docs.read('study', NO_STUDY).tasks.length > 0,
  parameters: {
    type: 'object',
    properties: {
      examenes: {
        type: 'array',
        maxItems: 8,
        items: {
          type: 'object',
          properties: {
            nombre: { type: 'string', maxLength: 60 },
            fecha: { type: 'string', description: 'Sus palabras' },
            horas: { type: 'number', minimum: 1, maximum: 200, description: 'Horas en total, si las dice' },
            dificultad: { type: 'string', enum: Object.keys(BY_DIFFICULTY) },
          },
          required: ['nombre', 'fecha'],
        },
      },
      desde: { type: 'string', description: 'Hora a la que empieza a estudiar, 09:00' },
      hasta: { type: 'string' },
      descansa: { type: 'array', items: { type: 'string', enum: WEEK } },
      bloques_al_dia: { type: 'integer', minimum: 1, maximum: 10 },
      margen_dias: { type: 'integer', minimum: 1, maximum: 14 },
    },
  },
  async run({ examenes = [], desde, hasta, descansa, bloques_al_dia, margen_dias }, ctx) {
    const { now, timeZone } = ctx;
    const today = dayOf(now, timeZone);
    const doc = ctx.docs.read('study', NO_STUDY);
    const { done, pending } = made(doc, ctx);
    const exams = new Map(doc.exams.filter((exam) => exam.day > today).map((exam) => [exam.name, exam]));
    for (const { nombre, fecha, horas, dificultad } of examenes) {
      const when = understandWhen(fecha, { now, timeZone });
      if (!when || dayOf(when.at, timeZone) <= today) throw new ToolError(`La fecha de ${nombre} («${fecha}») tiene que ser un día que venga. Pregúntasela.`);
      const name = [...exams.keys()].find((old) => likeness(old, nombre) >= 1) ?? nombre.trim();
      const hours = horas ?? (dificultad ? BY_DIFFICULTY[dificultad] : undefined);
      const blocks = hours ? Math.ceil((hours * 60) / BLOCK) : (exams.get(name)?.blocks ?? Math.ceil((BY_DIFFICULTY.normal * 60) / BLOCK));
      exams.set(name, { name, day: dayOf(when.at, timeZone), blocks });
    }
    if (!exams.size) throw new ToolError('No hay ningún examen ni entrega por delante. Pregúntale cuáles, qué días y cuánto le cuesta cada uno.');

    const from = desde ? minutesOf(desde) : null;
    const to = hasta ? minutesOf(hasta) : null;
    const prefs: Prefs = {
      hours: from === null && to === null ? doc.prefs.hours : [[from ?? doc.prefs.hours[0]![0], to ?? doc.prefs.hours.at(-1)![1]]],
      off: descansa ? descansa.map((day) => WEEK.indexOf(day)) : doc.prefs.off,
      perDay: bloques_al_dia ?? doc.prefs.perDay,
      margin: margen_dias ?? doc.prefs.margin,
    };
    const last = [...exams.values()].reduce((max, { day }) => (day > max ? day : max), today);
    if (daysBetween(today, last) > 200) throw new ToolError('Como mucho planifico seis meses.');
    // The blocks it is about to replace do not count as busy.
    const own = new Set(pending.map((task) => task.due && new Date(task.due).toISOString()));
    const busy = (await busyTimes(ctx, now, new Date(now.getTime() + (daysBetween(today, last) + 1) * DAY))).filter((slot) => !own.has(new Date(slot.start).toISOString()));
    const needed = [...exams.values()].map((exam) => ({ ...exam, blocks: Math.max(0, exam.blocks - (done.get(exam.name) ?? 0)) }));
    const { blocks, short } = spread(needed, busy, prefs, now, timeZone);
    if (!blocks.length) throw new ToolError('No cabe ningún bloque antes de esas fechas con ese horario. Pregúntale si estudia más horas.');

    const perExam = [...exams.values()].map(({ name, day }) => {
      const count = blocks.filter((block) => block.exam === name).length;
      return `${name} (${sayDay(day, today)}): ${count} ${count === 1 ? 'bloque' : 'bloques'}`;
    });
    const missing = short.map(({ exam, blocks: n }) => `a ${exam} le faltan ${n}`).join(', ');
    const first = `${sayDay(dayOf(blocks[0]!.start, timeZone), today)} a las ${clock(new Date(blocks[0]!.start), timeZone)}`;
    const detail = `${perExam.join('; ')}. Empieza ${first}.${pending.length ? ` Sustituye los ${pending.length} bloques sin hacer.` : ''}${missing ? ` No cabe todo: ${missing}.` : ''}`;
    return {
      result: { falta_su_si: true, plan: detail },
      ask: { question: `¿Apunto ${blocks.length} bloques de estudio de ${BLOCK} minutos?`, detail, confirm: 'Apúntalos', cancel: 'No', run: { tool: 'plan_estudio_ok', args: { exams: [...exams.values()], prefs, blocks } } },
    };
  },
};

export const studyOkTool: HelenTool<{ exams: Exam[]; prefs: Prefs; blocks: Block[] }> = {
  name: 'plan_estudio_ok',
  description: 'Apunta el plan que ha aprobado.',
  approvedOnly: true,
  parameters: {
    type: 'object',
    properties: { exams: { type: 'array', items: { type: 'object' } }, prefs: { type: 'object' }, blocks: { type: 'array', items: { type: 'object' } } },
    required: ['exams', 'prefs', 'blocks'],
  },
  async run({ exams, prefs, blocks }, ctx) {
    const doc = ctx.docs.read('study', NO_STUDY);
    const { pending } = made(doc, ctx);
    const fresh = blocks.filter((block) => Date.parse(block.start) > ctx.now.getTime());
    if (!fresh.length) throw new ToolError('Ese plan ya se ha quedado viejo. Hazlo otra vez.');
    if (pending.length) await ctx.tasks.remove(pending.map((task) => task.id));
    const tasks = await ctx.tasks.add(fresh.map((block) => ({ title: `Estudiar ${block.exam}`, due: block.start, list: 'Estudio', notes: `Bloque de ${BLOCK} minutos` })));
    const gone = new Set(pending.map((task) => task.id));
    await ctx.docs.update('study', NO_STUDY, (old) => ({
      exams,
      prefs,
      tasks: [...old.tasks.filter(({ id }) => !gone.has(id)), ...tasks.map((task, i) => ({ id: task.id, exam: fresh[i]!.exam }))].slice(-400),
    }));
    return { result: { apuntados: tasks.length }, cards: [{ kind: 'tasks', action: 'created', title: 'Plan de estudio', items: tasks.slice(0, 20) }] };
  },
};
