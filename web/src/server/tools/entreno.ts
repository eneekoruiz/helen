/** What he does at the gym by voice: each set in its exercise of Recordatorios, what comes next and how it is going. */
import type { Card } from '../../lib/contract.ts';
import { capital } from '../../lib/diet.ts';
import { lower } from '../../lib/logs.ts';
import { listed } from '../../lib/money.ts';
import { own, type Context } from '../context.ts';
import { NO_CHAT } from '../docs.ts';
import { mentions } from '../extras/shared.ts';
import { best, everDone, exercises, LOOSE, named, nameOf, routine, sayOne, saySets, sessions, type GymSet, type RoutineDay } from '../gym.ts';
import { stamps } from '../lists.ts';
import type { Raw } from '../recordatorios.ts';
import { tokens } from '../tasks.ts';
import { dayOf, instant, sayDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { digits, fold, understandSpan, understandWhen } from '../when.ts';

interface Said {
  nombre: string;
  series?: Array<{ cuantas?: number; repeticiones?: number; kilos?: number }>;
  igual?: boolean;
  notas?: string;
}
interface Args {
  hacer: 'apuntar' | 'que_toca' | 'progreso';
  ejercicios?: Said[];
  corrige?: boolean;
  dia_entero?: boolean;
  cuando?: string;
  ejercicio?: string;
}
/** One exercise, as `log_workout` wants it. */
interface Entry {
  exercise: string;
  taskId?: string;
  sets: Array<{ weightKg?: number; reps?: number }>;
  notes?: string;
}
interface Logged {
  logged: Array<{ exercise: string; matched?: string; taskId?: string; created: boolean }>;
}

const today = ({ now, timeZone }: ToolContext): string => dayOf(now, timeZone);

/** Whether a weight comes from him: a model fills in the one it finds likely, and that is not a record of anything. */
export function hisNumbers(ctx: ToolContext): (value: number) => boolean {
  // What he says live comes in pieces, and a photo has its own numbers.
  if (ctx.live || ctx.files?.length || !ctx.said) return () => true;
  const before = ctx.docs.read('chat', NO_CHAT).turns.slice(-6).filter(({ role }) => role === 'user');
  const text = digits(fold([...before.map((turn) => turn.text), ctx.said].join(' ')));
  if (/\b(?:cien|ciento|doscient\w+)\b/.test(text)) return () => true;
  const heard = text.match(/\d+/g) ?? [];
  /** What goes after the comma is his too: "74 con 3", "74 kilos y 300 gramos", "22 y medio". */
  const decimals = (value: number) => Number.isInteger(value) || /\bmedi[oa]\b|\bcuarto/.test(text) || heard.some((part) => part.replace(/0+$/, '') === String(value).split('.')[1]);
  return (value) => heard.some((part) => Number(part) === Math.floor(value)) && decimals(value);
}

/** The day he says it was. At noon it is still that day wherever it is looked at from. */
export function dayThen(words: string, { now, timeZone }: Context): string {
  const when = understandWhen(words, { now, timeZone, past: true });
  const day = when && dayOf(when.at, timeZone);
  if (!when || !day || day > dayOf(now, timeZone)) throw new ToolError(`No entiendo «${words}» como un día que ya ha pasado.`);
  return day === dayOf(now, timeZone) ? now.toISOString() : (when.allDay ? instant(day, 12, 0, timeZone) : when.at).toISOString();
}

/** An exercise inside a sentence. What it has in brackets is for reading: "Cardio final (Remo / Andar / Bici)". */
const spoken = (name: string): string => lower(name.replace(/ *\([^)]*\)/g, '') || name);
const asSets = (sets: Entry['sets']): GymSet[] => sets.map(({ weightKg = 0, reps }) => ({ kilos: weightKg, ...(reps ? { reps } : {}) }));
/** The same exercise in every day of the routine where it is. */
const same = (raw: Raw, raws: Raw[]): Raw[] => raws.filter((other) => fold(nameOf(other)) === fold(nameOf(raw)));

/** He was correcting himself: what was noted that day of those exercises, before what has just been noted, goes away. */
async function replace(before: Raw[], entries: Entry[], day: string, ctx: Context): Promise<void> {
  const on = (at: number) => dayOf(at, ctx.timeZone) === day;
  const deleted_at = ctx.now.toISOString();
  await ctx.store.write(({ tasks }) => ({
    tasks: before.flatMap((old): Raw[] => {
      const raw = tasks.get(old.id);
      const again = entries.find(({ taskId, exercise }) => (taskId ? taskId === old.id : LOOSE.test(old.title) && fold(nameOf(old)) === fold(exercise)));
      const was = (old.weightLogs ?? []).filter(({ date }: { date?: string }) => stamps([date]).some(on));
      if (!raw || !again || !(was.length || stamps(old.completionHistory).some(on))) return [];
      if (!again.taskId) return [{ ...raw, deleted_at }];
      const gone = new Set(was.map((log: object) => JSON.stringify(log)));
      const [target, count] = [Math.max(1, Number(raw.targetCount) || 1), again.sets.length];
      let set = 0;
      const weightLogs = (raw.weightLogs ?? []).filter((log: object) => !gone.has(JSON.stringify(log))).map((log: { date?: string }) => (stamps([log.date]).some(on) ? { ...log, set: (set += 1) } : log));
      return [{ ...raw, weightLogs, currentCount: Math.min(target, count), completionHistory: stamps(raw.completionHistory).filter((at) => count >= target || !on(at)) }];
    }),
  }));
}

/** More than this in the counter of an exercise is not sets but repetitions: "Abs 50". */
const MAX_SETS = 12;

async function note({ ejercicios = [], corrige, dia_entero, cuando }: Args, ctx: Context): Promise<ToolOutcome> {
  const date = cuando ? dayThen(cuando, ctx) : ctx.now.toISOString();
  const plan = routine(ctx)?.now;
  const his = exercises(ctx);
  const byId = new Map(his.map((raw) => [raw.id, raw]));
  const said = hisNumbers(ctx);
  /** In the day he is on, if it is there: noted in another one, tomorrow it would not be known which comes next. */
  const find = (words: string): Raw | undefined => {
    const all = named(words, his);
    return all.find((raw) => plan?.exercises.includes(raw)) ?? all[0];
  };
  const entries: Entry[] = [];
  for (const { nombre, series = [], igual, notas } of ejercicios.filter((one) => one.nombre.trim())) {
    const task = find(nombre);
    const last = igual && task ? sessions(same(task, his), ctx.timeZone)[0]?.sets : undefined;
    if (igual && !last) throw new ToolError(`De «${nombre}» no hay nada apuntado de antes. Pregúntale cuánto ha hecho.`);
    const sets = last
      ? last.map(({ kilos, reps }) => ({ ...(kilos ? { weightKg: kilos } : {}), ...(reps ? { reps } : {}) }))
      : series.flatMap(({ cuantas = 1, repeticiones, kilos }) => Array.from({ length: cuantas }, () => ({ ...(kilos !== undefined && said(kilos) ? { weightKg: kilos } : {}), ...(repeticiones ? { reps: repeticiones } : {}) })));
    // "Tres con 60, y luego dos más con 70": the app takes each exercise once.
    const twin = entries.find(({ taskId, exercise }) => (task ? taskId === task.id : fold(exercise) === fold(nombre)));
    if (twin) Object.assign(twin, { sets: [...twin.sets, ...sets].slice(0, 20), ...(notas ? { notes: [twin.notes, notas].filter(Boolean).join(', ') } : {}) });
    else entries.push({ exercise: nombre.trim(), ...(task ? { taskId: task.id } : {}), sets: sets.length ? sets.slice(0, 20) : [{}], ...(notas?.trim() ? { notes: notas.trim() } : {}) });
  }
  if (dia_entero) {
    if (!plan) throw new ToolError('En su rutina no hay días. Pregúntale qué ejercicios ha hecho.');
    const rest = plan.left.filter((raw) => !entries.some(({ taskId }) => taskId === raw.id));
    if (!rest.length && !entries.length) return { result: { ya_estaba: plan.name }, done: `El ${plan.name} ya lo tenías apuntado entero.` };
    entries.push(...rest.map((raw) => ({ exercise: nameOf(raw), taskId: raw.id, sets: Array.from({ length: Math.min(20, Math.max(1, Number(raw.targetCount) || 1)) }, () => ({})) })));
  }
  if (!entries.length) throw new ToolError('Falta qué ejercicios ha hecho. Pregúntaselo.');

  const before = everDone(ctx);
  const day = dayOf(date, ctx.timeZone);
  const marks = entries.map(({ taskId = '' }) => sessions(byId.has(taskId) ? same(byId.get(taskId)!, his) : [], ctx.timeZone).filter((session) => !corrige || session.day !== day).flatMap(({ sets }) => sets));
  const { logged } = await ctx.tasks.through(
    async () => {
      const done = (await ctx.store.mcp('log_workout', { date, entries })) as Logged;
      if (corrige) await replace(before, entries, day, ctx);
      return done;
    },
    (raw, old, done) => (old ? done.logged.some(({ taskId }) => taskId === raw.id) || (LOOSE.test(raw.title) && Boolean(raw.deleted_at)) : done.logged.some(({ created }) => created) && LOOSE.test(raw.title)),
  );
  const whole = entries.filter(({ taskId = '', sets }) => {
    const target = Number(byId.get(taskId)?.targetCount) || 0;
    const reps = sets.reduce((sum, set) => sum + (set.reps ?? 0), 0);
    return target > MAX_SETS && (!reps || reps >= target);
  });
  if (whole.length) await ctx.tasks.setDone(whole.map(({ taskId }) => taskId!), true);

  const lines = logged.map(({ exercise, matched }, i) => ({ name: capital(matched ?? exercise), note: [saySets(asSets(entries[i]!.sets)), entries[i]!.notes].filter(Boolean).join(', ') }));
  const tell = ({ name, note }: (typeof lines)[number]) => [spoken(name), note].filter(Boolean).join(', ');
  const loose = logged.filter(({ created }) => created).map(({ exercise }) => spoken(exercise));
  const records = logged.flatMap(({ matched = '' }, i) => {
    const [now, was] = [best(asSets(entries[i]!.sets)), marks[i]!.length ? best(marks[i]!) : undefined];
    return was?.kilos && now.kilos > was.kilos ? [`Es tu mejor marca en ${spoken(matched)}: antes, ${sayOne(was)}.`] : [];
  });
  const done = [
    dia_entero && !ejercicios.length ? `Apuntado entero el ${plan!.name}.` : `${corrige ? 'Cambiado' : 'Apuntado'}: ${lines.map(tell).join('; ')}.`,
    ...records,
    loose.length ? `${capital(listed(loose))} no ${loose.length === 1 ? 'está' : 'están'} en tu rutina: lo tienes en «Qué he hecho».` : '',
  ].filter(Boolean).join(' ');
  return { result: { resumen: done, se_puede_deshacer: true }, cards: [{ kind: 'lines', title: corrige ? 'Cambiado' : 'Apuntado', lines, place: 'gimnasio' }], done };
}

/** What each exercise of a day has, and what he did of it last time. */
function sheet({ name, exercises: raws }: RoutineDay, ctx: Context): { card: Card; told: string[] } {
  const all = exercises(ctx);
  const lines = raws.map((raw) => {
    const last = sessions(same(raw, all), ctx.timeZone)[0];
    const sets = Number(raw.targetCount) > 1 && raw.targetCount <= MAX_SETS ? `${raw.targetCount} series` : '';
    return { name: nameOf(raw), sets, last: last ? saySets(last.sets) : '' };
  });
  return {
    card: { kind: 'lines', title: capital(name), lines: lines.map((line) => ({ name: line.name, note: [line.sets, line.last && `${line.sets ? 'la' : 'La'} última vez ${line.last}`].filter(Boolean).join('; ') })), place: 'gimnasio' },
    told: lines.map((line) => `${capital(spoken(line.name))}${line.last ? `, la última vez ${line.last}` : ''}`),
  };
}

function next(ctx: Context): ToolOutcome {
  const days = routine(ctx);
  if (!days) {
    const all = exercises(ctx);
    if (!all.length) throw new ToolError('En Recordatorios no tiene ninguna rutina de gimnasio. Díselo: allí puede elegir una, y a ti te puede contar lo que haga aunque no esté en ninguna.');
    const { card, told } = sheet({ name: 'Tus ejercicios', exercises: all, left: all }, ctx);
    return { result: { rutina_sin_dias: told }, cards: [card] };
  }
  const { now, next: after } = days;
  const over = now.exercises.length > 0 && !now.left.length;
  const begun = !over && now.left.length < now.exercises.length;
  const { card, told } = sheet(over ? after : { ...now, exercises: now.left }, ctx);
  const first = over ? `Hoy ya has hecho el ${now.name}. El próximo es el ${after.name}.` : begun ? `Estás con el ${now.name}. Te ${now.left.length === 1 ? 'queda' : 'quedan'} ${listed(now.left.map((raw) => spoken(nameOf(raw))))}.` : `Te toca el ${now.name}.`;
  // Where he sees the card there is no need to read it to him.
  const done = ctx.channel === 'web' ? first : `${first} ${told.join('. ')}.`;
  return { result: { resumen: first, ejercicios: told }, cards: [card], done };
}

function progress({ ejercicio, cuando }: Args, ctx: Context): ToolOutcome {
  const all = everDone(ctx);
  const noted = [...new Set(all.filter((raw) => sessions([raw], ctx.timeZone).length).map(nameOf))];
  const have = noted.length ? `Con series apuntadas tiene: ${noted.slice(0, 12).join(', ')}.` : 'Todavía no tiene ninguna serie apuntada.';
  if (!ejercicio?.trim()) throw new ToolError(`¿De qué ejercicio? ${have}`);
  const found = named(ejercicio, all);
  const raw = found.find((one) => noted.includes(nameOf(one))) ?? found[0];
  if (!raw) throw new ToolError(`No hay ningún ejercicio que se parezca a «${ejercicio}». ${have}`);
  const span = cuando ? understandSpan(cuando, { now: ctx.now, timeZone: ctx.timeZone, past: true }) : null;
  if (cuando && !span) throw new ToolError(`No se entiende el periodo «${cuando}». Prueba con «este mes» o «noviembre».`);
  const days = sessions(same(raw, all), ctx.timeZone).filter(({ day }) => !span || (day >= dayOf(span.from, ctx.timeZone) && day < dayOf(span.to, ctx.timeZone)));
  const name = spoken(nameOf(raw));
  const when = (day: string) => sayDay(day, today(ctx));
  const [last, first] = [days[0], days.at(-1)];
  if (!last || !first) return { result: { nada: name }, done: `De ${name} no tienes nada apuntado${span ? ' en ese tiempo' : ''}.` };
  const [then, now] = [best(first.sets), best(last.sets)];
  const top = days.map(({ day, sets }) => ({ day, set: best(sets) })).reduce((a, b) => (best([a.set, b.set]) === b.set ? b : a));
  const mark = top.set.kilos === now.kilos && top.set.reps === now.reps ? 'Es tu mejor marca.' : `Tu mejor marca es ${sayOne(top.set)}, ${when(top.day)}.`;
  const done =
    days.length === 1
      ? `De ${name} solo tienes apuntado un día, ${when(last.day)}: ${saySets(last.sets)}.`
      : `En ${name}, ${when(first.day)} hacías ${sayOne(then)} y la última vez, ${when(last.day)}, ${sayOne(now)}. ${mark}`;
  const lines = days.slice(0, 10).map(({ day, sets }) => ({ name: capital(when(day)), note: saySets(sets) }));
  return {
    result: { resumen: done, dias: lines.map((line) => `${line.name}: ${line.note}`), ...(days.length > 10 ? { antes_hay: days.length - 10 } : {}) },
    cards: [{ kind: 'lines', title: nameOf(raw), lines, place: ctx.tasks.kind(raw.categoryId) === 'gym' ? `tarea:${raw.id}` : 'gimnasio' }],
    done,
  };
}

const SPOKEN =
  /gimnas|\bgym\b|entren|(?:mi|la) rutina de|(?:hecho|hacer|haciendo) ejercicio|\d+ series\b|series de \d|\brepes?\b|repeticion|\bpress\b|banca|sentadill|peso muerto|dominada|\bremo\b|jalon|\bprensa\b|\bcurl\b|[bt]riceps|biceps|mancuerna|\bpoleas?\b|\bcardio\b|eliptica|\bbici|\bcorr(?:er|ido|i)\b|\bnad(?:ar|ado|e)\b|\byoga\b|pilates|abdominal|\babs\b|\bflexiones|\bpesas\b|mejor marca|(?:hecho|toca|tocaba|dia de) (?:de )?(?:pecho|espalda|piernas?|hombros?|brazos?|femoral|gluteos?)\b/;
/** "Fondos, tres de doce", unless it is the cards he sells: "dos de veinte a Ane". */
function sets({ said }: ToolContext): boolean {
  const words = digits(fold(said));
  return /\b\d+ ?(?:series )?(?:de|x|por) ?\d+\b/.test(words) && !/vend|tarjet|euro|€|\bdeb|cobr|\bpag/.test(words);
}
/** Words of his exercises that he says every day about something else. */
const COMMON = /^(?:final|maquina|practic|intent|previo|posterior|profund|libre|descarga|series?$)/;
/** "Jaca, 4 de 10 con 80": the name of one of his exercises is enough. */
function hisExercise(ctx: ToolContext): boolean {
  const words = new Set(tokens(ctx.said).filter((word) => word.length > 3 && !COMMON.test(word)));
  return words.size > 0 && exercises(own(ctx)).some((raw) => tokens(raw.title).some((word) => words.has(word)));
}

export const entrenoTools: HelenTool[] = [
  {
    name: 'entreno',
    description: 'Su gimnasio y su deporte: apunta lo que ha hecho serie a serie, dice qué día de la rutina le toca con los pesos de la última vez, y cómo va en un ejercicio. Nunca inventes pesos ni repeticiones.',
    status: 'Con tu entreno',
    when: (ctx) => mentions(ctx, SPOKEN) || sets(ctx) || hisExercise(ctx),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['apuntar', 'que_toca', 'progreso'] },
        ejercicios: {
          type: 'array',
          maxItems: 20,
          description: 'Al apuntar, cada ejercicio que haya hecho, en orden',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string', maxLength: 100, description: 'Como lo dice: «press banca», «cardio»' },
              series: {
                type: 'array',
                maxItems: 20,
                description: '«3 de 10 con 60» es una línea: cuantas 3, repeticiones 10, kilos 60. «80 por 8 y 85 por 6» son dos: kilos 80, repeticiones 8, y kilos 85, repeticiones 6',
                items: {
                  type: 'object',
                  properties: { cuantas: { type: 'integer', minimum: 1, maximum: 20, description: 'Series iguales' }, repeticiones: { type: 'integer', minimum: 1, maximum: 1000 }, kilos: { type: 'number', minimum: 0, maximum: 1000, description: 'Solo si lo dice: «22 y medio» es 22.5' } },
                },
              },
              igual: { type: 'boolean', description: 'Dice que ha hecho lo mismo que la última vez' },
              notas: { type: 'string', maxLength: 200, description: 'El tiempo o cómo le ha ido: «media hora», «me molestaba el hombro»' },
            },
            required: ['nombre'],
          },
        },
        corrige: { type: 'boolean', description: 'Está corrigiendo lo que acaba de contar de esos ejercicios («no, eran 65»): sustituye lo de ese día' },
        dia_entero: { type: 'boolean', description: 'Al apuntar: ha hecho todo lo que le tocaba ese día, sin decir cada ejercicio' },
        cuando: { type: 'string', maxLength: 80, description: 'Sus palabras: al apuntar, el día si no es hoy; en progreso, el periodo' },
        ejercicio: { type: 'string', maxLength: 100, description: 'En progreso: cuál' },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      return args.hacer === 'apuntar' ? note(args, ctx) : args.hacer === 'que_toca' ? next(ctx) : progress(args, ctx);
    },
  },
];
