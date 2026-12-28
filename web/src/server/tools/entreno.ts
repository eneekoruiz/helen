/** What he does at the gym by voice: each set in its exercise of Recordatorios, what comes next and how it is going. */
import type { Card } from '../../lib/contract.ts';
import { capital } from '../../lib/diet.ts';
import { lower } from '../../lib/logs.ts';
import { listed } from '../../lib/money.ts';
import { own, type Context } from '../context.ts';
import { NO_CHAT } from '../docs.ts';
import { alternative, exerciseInfo, guidedFrom, healthLimit, muscleMap, nextTarget, progression, sayMinutes, sayTarget, sleepDebt } from '../../lib/cuerpo.ts';
import { addProposal, readCuerpo, saveGuided, savePhoto } from '../cuerpo.ts';
import { personaOf } from '../equipo.ts';
import { settingsOf, SLEEP_HOURS } from '../extras/details.ts';
import { mentions } from '../extras/shared.ts';
import { keepFile } from '../google/drive.ts';
import { readSpots } from '../spots.ts';
import { best, everDone, exercises, LOOSE, named, nameOf, routine, sayOne, saySets, sessions, type GymSet, type RoutineDay } from '../gym.ts';
import { stamps } from '../lists.ts';
import type { Raw } from '../recordatorios.ts';
import { tokens } from '../tasks.ts';
import { dayOf, instant, sayDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext, type ToolOutcome } from '../tool.ts';
import { digits, fold, understandSpan, understandWhen } from '../when.ts';

interface Said {
  nombre: string;
  series?: Array<{ cuantas?: number; repeticiones?: number; kilos?: number; reserva?: number }>;
  igual?: boolean;
  notas?: string;
}
interface Args {
  hacer: 'apuntar' | 'que_toca' | 'progreso' | 'guiado' | 'alternativa' | 'musculos' | 'progresion' | 'tecnica' | 'foto_progreso' | 'comparar_fotos' | 'sueno' | 'salud';
  pose?: string;
  peso_kg?: number;
  nota?: string;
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
  sets: Array<{ weightKg?: number; reps?: number; rir?: number }>;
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

/** «le quedaban 2», «al límite». '' when he has not said. */
function effort(sets: Entry['sets']): string {
  const left = sets.flatMap(({ rir }) => (rir === undefined ? [] : [rir]));
  if (!left.length) return '';
  const least = Math.min(...left);
  return least ? `le ${least === 1 ? 'quedaba 1' : `quedaban ${least}`} en reserva` : 'al límite';
}

/** Next to each of the sets that have just gone in, so that the next target knows whether he can take more. */
async function keepEffort(ctx: Context, { logged }: Logged, entries: Entry[], day: string): Promise<void> {
  const hard = logged.flatMap(({ taskId }, i) => (taskId && entries[i]!.sets.some(({ rir }) => rir !== undefined) ? [{ id: taskId, sets: entries[i]!.sets }] : []));
  if (!hard.length) return;
  await ctx.store.write(({ tasks }) => ({
    tasks: hard.flatMap(({ id, sets }): Raw[] => {
      const raw = tasks.get(id);
      const logs: Array<{ date?: string }> = Array.isArray(raw?.weightLogs) ? raw.weightLogs : [];
      const mine = logs.flatMap(({ date }, at) => (stamps([date]).some((one) => dayOf(one, ctx.timeZone) === day) ? [at] : [])).slice(-sets.length);
      if (!raw || mine.length !== sets.length) return [];
      return [{ ...raw, weightLogs: logs.map((log, at) => { const rir = sets[mine.indexOf(at)]?.rir; return rir === undefined ? log : { ...log, rir }; }) }];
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
      : series.flatMap(({ cuantas = 1, repeticiones, kilos, reserva }) => Array.from({ length: cuantas }, () => ({ ...(kilos !== undefined && said(kilos) ? { weightKg: kilos } : {}), ...(repeticiones ? { reps: repeticiones } : {}), ...(reserva === undefined ? {} : { rir: reserva }) })));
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
      // The app has no field for how hard it was: it is said in its note and kept next to each set.
      const plain = entries.map(({ sets, notes, ...entry }) => ({ ...entry, sets: sets.map(({ rir: _, ...set }) => set), ...((words) => (words ? { notes: words } : {}))([notes, effort(sets)].filter(Boolean).join(', ')) }));
      const done = (await ctx.store.mcp('log_workout', { date, entries: plain })) as Logged;
      if (corrige) await replace(before, entries, day, ctx);
      await keepEffort(ctx, done, entries, day);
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

  const lines = logged.map(({ exercise, matched }, i) => ({ name: capital(matched ?? exercise), note: [saySets(asSets(entries[i]!.sets)), effort(entries[i]!.sets), entries[i]!.notes].filter(Boolean).join(', ') }));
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
    const before = sessions(same(raw, all), ctx.timeZone);
    const target = nextTarget(before);
    const sets = Number(raw.targetCount) > 1 && raw.targetCount <= MAX_SETS ? `${raw.targetCount} series` : '';
    return { name: nameOf(raw), sets, last: before[0] ? saySets(before[0].sets) : '', aim: target ? sayTarget(target) : '' };
  });
  return {
    card: { kind: 'lines', title: capital(name), lines: lines.map((line) => ({ name: line.name, note: [line.sets, line.last && `${line.sets ? 'la' : 'La'} última vez ${line.last}`, line.aim && `ahora, ${line.aim}`].filter(Boolean).join('; ') })), place: 'gimnasio' },
    told: lines.map((line) => `${capital(spoken(line.name))}${line.last ? `, la última vez ${line.last}` : ''}${line.aim ? `; ahora, ${line.aim}` : ''}`),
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
  const target = span ? null : nextTarget(days);
  const top = days.map(({ day, sets }) => ({ day, set: best(sets) })).reduce((a, b) => (best([a.set, b.set]) === b.set ? b : a));
  const mark = top.set.kilos === now.kilos && top.set.reps === now.reps ? 'Es tu mejor marca.' : `Tu mejor marca es ${sayOne(top.set)}, ${when(top.day)}.`;
  const done =
    days.length === 1
      ? `De ${name} solo tienes apuntado un día, ${when(last.day)}: ${saySets(last.sets)}.${target ? ` La próxima, ${sayTarget(target)}.` : ''}`
      : `En ${name}, ${when(first.day)} hacías ${sayOne(then)} y la última vez, ${when(last.day)}, ${sayOne(now)}. ${mark}${target ? ` La próxima, ${sayTarget(target)}.` : ''}`;
  const lines = days.slice(0, 10).map(({ day, sets }) => ({ name: capital(when(day)), note: saySets(sets) }));
  return {
    result: { resumen: done, ...(target ? { proxima_vez: { kilos: target.kilos, repeticiones_minimas: target.reps, por_que: target.why } } : {}), dias: lines.map((line) => `${line.name}: ${line.note}`), ...(days.length > 10 ? { antes_hay: days.length - 10 } : {}) },
    cards: [{ kind: 'lines', title: nameOf(raw), lines, place: ctx.tasks.kind(raw.categoryId) === 'gym' ? `tarea:${raw.id}` : 'gimnasio' }],
    done,
  };
}


// ---------------------------------------------------------------- phase 4: guided, alternatives, muscles, progression, photos, sleep

function history(ctx: Context): Array<{ exercise: string; sessions: ReturnType<typeof sessions> }> {
  const all = everDone(ctx);
  const names = [...new Set(all.map(nameOf))];
  return names.map((exercise) => ({ exercise, sessions: sessions(all.filter((raw) => nameOf(raw) === exercise), ctx.timeZone) }));
}

async function guided(ctx: Context): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit && /dolor|lesion|duele/.test(fold(ctx.said))) return { result: { limite_salud: limit }, done: limit };
  const days = routine(ctx);
  const raws = days ? (days.now.left.length ? days.now.left : days.next.exercises) : exercises(ctx).slice(0, 8);
  if (!raws.length) throw new ToolError('En Recordatorios no tiene ninguna rutina de gimnasio para guiar. Díselo: allí puede elegir una.');
  const all = exercises(ctx);
  const prefs = readCuerpo(ctx.docs).prefs;
  const accepted = (readCuerpo(ctx.docs).proposals ?? []).filter((one) => one.kind === 'progresion' && one.status === 'aceptada');
  const session = guidedFrom(days?.now.name ?? 'Entreno', today(ctx), raws.map((raw) => {
    const before = sessions(same(raw, all), ctx.timeZone);
    const last = before[0];
    const aim = nextTarget(before);
    const up = accepted.find((one) => fold(one.exercise ?? '') === fold(nameOf(raw)));
    return {
      name: nameOf(raw),
      sets: Math.min(10, Math.max(1, Number(raw.targetCount) > 1 && Number(raw.targetCount) <= MAX_SETS ? Number(raw.targetCount) : last?.sets.length || 3)),
      kilos: up?.kilos ?? aim?.kilos,
      reps: aim?.reps,
    };
  }), prefs?.restSeconds ?? 90, `guiado-${today(ctx)}`);
  await saveGuided(ctx, session);
  const first = session.exercises[0]!;
  const done = `Entreno guiado: ${session.name}. Empiezas con ${spoken(first.name)}, ${first.sets.length} series${first.sets[0]?.kilos ? ` con ${first.sets[0].kilos} kg` : ''}, y ${session.exercises[0]!.restSeconds} segundos de descanso entre series. Lo tienes en Comida, en Entreno, y funciona sin conexión: lo que marques se envía solo cuando vuelva.`;
  return {
    result: { guiado: session.name, ejercicios: session.exercises.map(({ name, sets, alternative: alt }) => ({ que: name, series: sets.length, kilos: sets[0]?.kilos, repeticiones: sets[0]?.reps, ...(alt ? { si_esta_ocupada: alt } : {}) })), descanso_segundos: session.exercises[0]!.restSeconds },
    cards: [{ kind: 'lines', title: capital(session.name), lines: session.exercises.map(({ name, sets, alternative: alt }) => ({ name, note: `${sets.length} series${sets[0]?.kilos ? ` · ${sets[0].kilos} kg` : ''}${alt ? ` · si está ocupada: ${alt}` : ''}` })), place: 'gimnasio' }],
    done,
  };
}

function alternativeFor({ ejercicio }: Args, ctx: Context): ToolOutcome {
  if (!ejercicio?.trim()) throw new ToolError('¿Qué máquina está ocupada?');
  const inRoutine = exercises(ctx).map(nameOf);
  const found = alternative(ejercicio, inRoutine);
  return { result: { ejercicio: found.exercise, alternativas: found.alternatives }, cards: found.alternatives.length ? [{ kind: 'lines', title: 'Si está ocupada', lines: found.alternatives.map((name) => ({ name: capital(name) })) }] : [], done: found.why };
}

function muscles(ctx: Context): ToolOutcome {
  const map = muscleMap(history(ctx), today(ctx));
  const forgotten = map.filter(({ state }) => state === 'olvidado');
  const recovering = map.filter(({ state }) => state === 'en recuperación');
  const done = [
    recovering.length ? `En recuperación: ${listed(recovering.map(({ muscle }) => muscle))}.` : '',
    forgotten.length ? `Olvidados desde hace más de diez días: ${listed(forgotten.map(({ muscle, daysAgo }) => `${muscle} (${daysAgo} días)`))}.` : 'Ningún músculo lleva más de diez días olvidado.',
  ].filter(Boolean).join(' ');
  return {
    result: { musculos: map.map(({ muscle, lastDay, daysAgo, setsWeek, state }) => ({ musculo: muscle, ultimo: lastDay, hace_dias: daysAgo, series_semana: setsWeek, estado: state })) },
    cards: [{ kind: 'lines', title: 'Mapa de músculos', lines: map.map(({ muscle, state, daysAgo, setsWeek }) => ({ name: capital(muscle), note: `${state}${daysAgo === undefined ? '' : ` · hace ${daysAgo} días`} · ${setsWeek} series esta semana` })) }],
    done,
  };
}

async function proposeProgression({ ejercicio }: Args, ctx: Context): Promise<ToolOutcome> {
  const limit = healthLimit(ctx.said);
  if (limit) return { result: { limite_salud: limit }, done: limit };
  const all = history(ctx).filter(({ exercise }) => !ejercicio || fold(exercise).includes(fold(ejercicio)));
  const found = all.flatMap(({ exercise, sessions: done }) => {
    const up = progression(exercise, done);
    return up ? [up] : [];
  });
  if (!found.length) return { result: { propuestas: [] }, done: 'Todavía no toca subir peso: primero, llegar a 12 en todas las series con el que llevas. Con «qué me toca» te digo a cuántas ir.' };
  const who = personaOf(ctx, 'coach').name;
  for (const up of found) await addProposal(ctx, { kind: 'progresion', who, text: `Subir ${up.exercise.toLowerCase()} de ${up.from} a ${up.to} kg.`, detail: up.why, exercise: up.exercise, kilos: up.to });
  return { result: { propuestas: found.map(({ exercise, from, to, why }) => ({ ejercicio: exercise, de_kg: from, a_kg: to, por_que: why })) }, done: `${found.map(({ why }) => why).join(' ')} Queda como propuesta hasta que digas que sí.` };
}

function technique({ ejercicio, nota }: Args, ctx: Context): ToolOutcome {
  const limit = healthLimit(`${ctx.said} ${nota ?? ''}`);
  if (limit && /dolor|duele|lesion/.test(fold(`${ctx.said} ${nota ?? ''}`))) return { result: { limite_salud: limit }, done: limit };
  const info = ejercicio ? exerciseInfo(ejercicio) : undefined;
  if (!info) throw new ToolError('¿De qué ejercicio es la duda de técnica?');
  const done = `${capital(info.name)}: ${info.technique} Trabaja ${listed(info.muscles)}. Si me mandas un vídeo o una foto de cómo lo haces, te digo qué veo; si duele, para y que lo vea un médico o un fisio.`;
  return { result: { ejercicio: info.name, tecnica: info.technique, musculos: info.muscles, ...(ctx.files?.length ? { foto_recibida: true } : {}) }, done };
}

async function progressPhoto(args: Args, ctx: Context): Promise<ToolOutcome> {
  if (!ctx.files?.length) throw new ToolError('Falta la foto de progreso. Pídesela: se guarda en privado, en su carpeta de Drive, y no se comparte con nadie.');
  let file: { id: string; url: string } | undefined;
  for (const photo of ctx.files) file ??= (await keepFile(ctx, 'Progreso', photo)) ?? undefined;
  const weight = args.peso_kg ?? readSpots(ctx).health.at(-1)?.weightKg;
  const saved = await savePhoto(ctx, { at: ctx.now.toISOString(), ...(args.pose ? { pose: args.pose.slice(0, 60) } : {}), ...(weight ? { weightKg: weight } : {}), ...(args.nota ? { note: args.nota.slice(0, 300) } : {}), ...(file ? { file } : {}) });
  const all = readCuerpo(ctx.docs).photos ?? [];
  const done = `Foto de progreso guardada en privado${file ? ', en tu Drive, en la carpeta Progreso' : ' (sin Drive conectado queda solo la fecha y la nota)'}. Tienes ${all.length} guardada${all.length === 1 ? '' : 's'}; te las comparo cuando quieras.`;
  return { result: { guardada: saved.at, fotos: all.length, privada: true }, done };
}

function comparePhotos(ctx: Context): ToolOutcome {
  const photos = [...(readCuerpo(ctx.docs).photos ?? [])].sort((a, b) => a.at.localeCompare(b.at));
  if (photos.length < 2) return { result: { fotos: photos.length }, done: photos.length ? 'Solo hay una foto de progreso: con la siguiente te las comparo.' : 'Todavía no hay fotos de progreso guardadas.' };
  const [first, last] = [photos[0]!, photos.at(-1)!];
  const days = Math.round((Date.parse(last.at) - Date.parse(first.at)) / 86_400_000);
  const weight = first.weightKg && last.weightKg ? ` El peso entre una y otra: de ${first.weightKg} a ${last.weightKg} kg.` : '';
  const done = `Entre tu primera foto (${sayDay(first.at.slice(0, 10), today(ctx))}) y la última (${sayDay(last.at.slice(0, 10), today(ctx))}) hay ${days} días y ${photos.length} fotos.${weight} Están en privado en tu Drive; míralas una junto a otra y dime qué ves, que yo no opino de tu cuerpo.`;
  return {
    result: { fotos: photos.map(({ at, pose, weightKg, file }) => ({ cuando: at, pose, peso_kg: weightKg, ...(file ? { en_drive: file.url } : {}) })) },
    cards: [{ kind: 'lines', title: 'Fotos de progreso (privadas)', lines: photos.map(({ at, pose, weightKg }) => ({ name: capital(sayDay(at.slice(0, 10), today(ctx))), note: [pose, weightKg ? `${weightKg} kg` : ''].filter(Boolean).join(' · ') })) }],
    done,
  };
}

function sleep(ctx: Context): ToolOutcome {
  const health = readSpots(ctx).health;
  const debt = sleepDebt(health, settingsOf(ctx).sleepHours ?? SLEEP_HOURS);
  if (!debt) return { result: { sueno: [] }, done: 'No me han llegado horas de sueño. Si tu reloj o tu móvil las cuentan, se configuran en Ajustes, en «Tus sitios y tu equilibrio»; sin ese dato no me invento la deuda.' };
  const done = `En las últimas ${debt.nights} noches contadas duermes ${sayMinutes(debt.averageMinutes)} de media, contra las ${sayMinutes(debt.targetMinutes)} que quieres: deuda de ${sayMinutes(debt.debtMinutes)}. ${debt.debtMinutes >= 300 ? 'Hoy, entreno suave y a dormir antes si puedes.' : 'Nada grave: una noche buena lo deja en su sitio.'}`;
  return { result: { noches: debt.nights, media: sayMinutes(debt.averageMinutes), deuda: sayMinutes(debt.debtMinutes), objetivo: sayMinutes(debt.targetMinutes) }, done };
}

function health(ctx: Context): ToolOutcome {
  const days = readSpots(ctx).health.slice(-7);
  if (!days.length) return { result: { salud: [] }, done: 'No me han llegado datos del reloj ni del móvil. Se configuran en Ajustes; sin dispositivo no puedo contar pasos, sueño ni frecuencia.' };
  const last = days.at(-1)!;
  const parts = [
    last.steps === undefined ? '' : `${last.steps.toLocaleString('es-ES')} pasos`,
    last.sleepMinutes === undefined ? '' : `dormido ${sayMinutes(last.sleepMinutes)}`,
    last.restingHeartRate === undefined ? '' : `frecuencia en reposo ${last.restingHeartRate}`,
    last.heartRate === undefined ? '' : `frecuencia ${last.heartRate}`,
    last.weightKg === undefined ? '' : `${String(last.weightKg).replace('.', ',')} kg`,
  ].filter(Boolean);
  const done = `${capital(sayDay(last.day, today(ctx)))}${last.source ? `, de ${last.source}` : ''}: ${listed(parts) || 'sin cifras'}.`;
  return { result: { dias: days }, cards: [{ kind: 'lines', title: 'Del reloj y el móvil', lines: days.map((day) => ({ name: capital(sayDay(day.day, today(ctx))), note: [day.steps === undefined ? '' : `${day.steps} pasos`, day.sleepMinutes === undefined ? '' : sayMinutes(day.sleepMinutes), day.weightKg === undefined ? '' : `${day.weightKg} kg`].filter(Boolean).join(' · ') })) }], done };
}

const SPOKEN =
  /guiado|maquina ocupada|esta ocupada|musculos|progresion|subir (el )?peso|tecnica|fotos? de progreso|comparar.*fotos|deuda de sueno|cuanto he dormido|reloj|frecuencia cardiaca|gimnas|\bgym\b|entren|(?:mi|la) rutina de|(?:hecho|hacer|haciendo) ejercicio|\d+ series\b|series de \d|\brepes?\b|repeticion|\bpress\b|banca|sentadill|peso muerto|dominada|\bremo\b|jalon|\bprensa\b|\bcurl\b|[bt]riceps|biceps|mancuerna|\bpoleas?\b|\bcardio\b|eliptica|\bbici|\bcorr(?:er|ido|i)\b|\bnad(?:ar|ado|e)\b|\byoga\b|pilates|abdominal|\babs\b|\bflexiones|\bpesas\b|mejor marca|(?:hecho|toca|tocaba|dia de) (?:de )?(?:pecho|espalda|piernas?|hombros?|brazos?|femoral|gluteos?)\b/;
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
    description: 'Su gimnasio y su deporte: apunta serie a serie y cuánto le ha costado, dice qué toca y con qué peso y repeticiones, guía el entreno ejercicio a ejercicio con descansos, busca alternativa si la máquina está ocupada, enseña el mapa de músculos, propone subir peso solo con su sí, guarda fotos de progreso en privado, y dice la deuda de sueño y los datos del reloj. Nunca inventes pesos ni repeticiones. Con dolor o lesión, al médico.',
    status: 'Con tu entreno',
    when: (ctx) => mentions(ctx, SPOKEN) || sets(ctx) || hisExercise(ctx),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['apuntar', 'que_toca', 'progreso', 'guiado', 'alternativa', 'musculos', 'progresion', 'tecnica', 'foto_progreso', 'comparar_fotos', 'sueno', 'salud'] },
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
                  properties: { cuantas: { type: 'integer', minimum: 1, maximum: 20, description: 'Series iguales' }, repeticiones: { type: 'integer', minimum: 1, maximum: 1000 }, kilos: { type: 'number', minimum: 0, maximum: 1000, description: 'Solo si lo dice: «22 y medio» es 22.5' }, reserva: { type: 'integer', minimum: 0, maximum: 10, description: 'Cuánto le ha costado, solo si lo dice: las que aún podía haber hecho. «Al fallo» es 0, «me sobraban dos» es 2, RPE 8 es 2' } },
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
        ejercicio: { type: 'string', maxLength: 100, description: 'En progreso, alternativa, progresión o técnica: cuál' },
        pose: { type: 'string', maxLength: 60, description: 'En foto_progreso: de frente, de perfil…' },
        peso_kg: { type: 'number', minimum: 20, maximum: 400 },
        nota: { type: 'string', maxLength: 300 },
      },
      required: ['hacer'],
    },
    async run(args: Args, context) {
      const ctx = own(context);
      return args.hacer === 'apuntar' ? note(args, ctx)
        : args.hacer === 'que_toca' ? next(ctx)
        : args.hacer === 'guiado' ? guided(ctx)
        : args.hacer === 'alternativa' ? alternativeFor(args, ctx)
        : args.hacer === 'musculos' ? muscles(ctx)
        : args.hacer === 'progresion' ? proposeProgression(args, ctx)
        : args.hacer === 'tecnica' ? technique(args, ctx)
        : args.hacer === 'foto_progreso' ? progressPhoto(args, ctx)
        : args.hacer === 'comparar_fotos' ? comparePhotos(ctx)
        : args.hacer === 'sueno' ? sleep(ctx)
        : args.hacer === 'salud' ? health(ctx)
        : progress(args, ctx);
    },
  },
];
