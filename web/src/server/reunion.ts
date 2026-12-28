/**
 * The weekly team meeting and the debate between personas (points 16 and 79). One shared context underneath:
 * each persona reads the same data and says her line; Helen gives him one summary, not nine messages.
 */
import { dietOn, lookAt, tell } from '../lib/diet.ts';
import { MODE_NAMES, type Debate, type Meeting, type MeetingLine, type PersonaId } from '../lib/equipo.ts';
import { euros, listed, people } from '../lib/money.ts';
import type { Context } from './context.ts';
import { readFood } from './diet.ts';
import { currentGoals, keepDebate, keepMeeting, lifeMode, personaOf, readPersonas } from './equipo.ts';
import { env } from './env.ts';
import { openOnes, readFailures } from './failures.ts';
import { ask } from './gemini.ts';
import { NO_MEMORY } from './docs.ts';
import { emergencyPlan } from './emergency.ts';
import { everDone, exercises, sessions } from './gym.ts';
import { readMoney } from './money.ts';
import { figure, readSpots } from './spots.ts';
import { readUni } from './uni.ts';
import { readErrands, isOpen } from './gestiones/store.ts';
import { waiting } from './inbox.ts';
import { recordSpend } from './permisos.ts';
import { readTrips } from './trips.ts';
import { isOff } from './switches.ts';
import { addDays, dayOf, sayDay, weekdayOf } from './time.ts';
import { ToolError } from './tool.ts';
import { fold } from './when.ts';

const mondayOf = (day: string): string => addDays(day, -(weekdayOf(day) || 7) + 1);

const some = (count: number, one: string, many: string): string => (count === 1 ? one : `${count} ${many}`);

/**
 * What each specialist has to tell of these seven days, out of his own data. Who has nothing to tell is not in the
 * meeting. What he keeps and is empty may only be not noted: it is asked, never told as not done.
 */
function linesOf(ctx: Context): MeetingLine[] {
  const { docs, now, timeZone, tasks } = ctx;
  const today = dayOf(now, timeZone);
  const from = addDays(today, -6);
  const open = tasks.all().filter((task) => !task.done);
  const late = open.filter(({ due }) => due && dayOf(due, timeZone) < today).length;
  const shopping = open.filter((task) => tasks.kind(task.listId) === 'shopping').length;
  const food = readFood(docs);
  const days = lookAt(from, today, food, timeZone);
  const trained = new Set(sessions(everDone(ctx), timeZone).filter(({ day }) => day >= from).map(({ day }) => day)).size;
  const { spots, visits, health } = readSpots(ctx);
  const gyms = new Set(spots.filter(({ type }) => type === 'deporte').map(({ id }) => id));
  const went = new Set(visits.filter(({ spot }) => gyms.has(spot)).map((visit) => dayOf(visit.in, timeZone)).filter((day) => day >= from)).size;
  // On holiday, ill or in exams nobody asks for what is missing.
  const asks = !lifeMode(ctx);
  const cleaning = emergencyPlan(ctx.store, tasks, now, timeZone);
  const steps = health.flatMap((one) => (one.day >= from && one.steps ? [one.steps] : []));
  const exam = readUni(ctx)
    .exams.filter(({ no, day }) => !no && day >= today)
    .sort((a, b) => a.day.localeCompare(b.day))[0];
  const mail = waiting(ctx).length;
  const errands = readErrands(docs).filter(isOpen);
  const mine = errands.filter(({ status }) => status === 'needs_you').length;
  const owed = people(readMoney(ctx).movements);
  const sum = (way: 1 | -1) => owed.reduce((total, { cents }) => total + Math.max(0, cents * way), 0);
  const trip = readTrips(ctx)
    .filter(({ to }) => to >= today)
    .sort((a, b) => a.from.localeCompare(b.from))[0];
  const failures = openOnes(readFailures(docs).list).length;
  const by: Record<PersonaId, Array<string | false | null | undefined>> = {
    nutricionista: [days.some(({ noted }) => noted) ? tell(days, 'Estos siete días', now, timeZone) : asks && dietOn(food.diets, today) && 'No hay ninguna comida apuntada. ¿Seguiste el plan y se quedó sin apuntar?'],
    coach: [trained > 0 ? `Has entrenado ${some(trained, 'un día', 'días')}.` : asks && exercises(ctx).length > 0 && `${went ? `Has ido ${some(went, 'un día', 'días')} al gimnasio y no` : 'No'} hay ningún entreno apuntado. ¿Hiciste algo, aunque fuera poco, y se quedó sin apuntar?`, steps.length > 0 && `Haces ${figure(Math.round(steps.reduce((a, b) => a + b, 0) / steps.length))} pasos de media.`],
    profesor: [exam && `Lo próximo es ${exam.subject}, ${sayDay(exam.day, today)}.`, late > 0 && `Tienes ${some(late, 'una cosa atrasada', 'cosas atrasadas')}: empieza por la más corta.`],
    correo: [mail > 0 && `${some(mail, 'Un correo espera', 'correos esperan')} tu decisión.`],
    gente: [errands.length > 0 && `${some(errands.length, 'Una gestión', 'gestiones')} en marcha${mine ? `; ${some(mine, 'una espera', 'esperan')} tu decisión` : ''}.`],
    casa: [asks && cleaning && cleaning.pending > 0 && (cleaning.daysSinceLast ?? 7) >= 7 && `No hay nada apuntado de ${cleaning.list} en siete días. ¿Hiciste algo, aunque fuera el plan de emergencia?`],
    dinero: [sum(1) > 0 && `Te deben ${euros(sum(1))}.`, sum(-1) > 0 && `Debes ${euros(sum(-1))}.`, shopping > 0 && `Hay ${some(shopping, 'una cosa', 'cosas')} en la lista de la compra.`],
    calle: [trip && `Tu viaje: ${trip.name}, ${trip.from <= today ? `hasta ${sayDay(trip.to, today)}` : sayDay(trip.from, today)}.`],
    ordenadores: [failures > 0 && `Me quedan ${some(failures, 'un fallo mío', 'fallos míos')} por arreglar.`],
  };
  return readPersonas(ctx).flatMap(({ id, name, role, off }) => {
    const text = by[id].filter(Boolean).join(' ');
    return off || !text ? [] : [{ persona: id, name, role, text }];
  });
}

/** The meeting: one summary for him, each specialist's line underneath. Kept, so Control can show the last one. */
export async function runMeeting(ctx: Context): Promise<Meeting> {
  if (isOff(ctx, 'equipo')) throw new ToolError('El equipo de especialistas está apagado. Puedes encenderlo en Control, en Equipo.');
  const lines = linesOf(ctx);
  const goals = currentGoals(ctx);
  const mode = lifeMode(ctx);
  const summary = [
    lines.length ? 'Así ha ido la semana.' : 'Esta semana no tengo nada apuntado que contarte.',
    lines.some(({ text }) => text.includes('¿')) ? 'Lo que falta por apuntar, dímelo y lo dejo al día.' : '',
    goals.length ? `Este trimestre vas a por ${listed(goals.map(({ text }) => text.charAt(0).toLowerCase() + text.slice(1).replace(/[.\s]+$/, '')))}.` : '',
    mode ? `Sigues en modo ${MODE_NAMES[mode.kind].toLowerCase()}, así que rachas y objetivos esperan.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return keepMeeting(ctx, { week: mondayOf(dayOf(ctx.now, ctx.timeZone)), summary, lines });
}
/** The same, said in one go. */
export const sayMeeting = ({ summary, lines }: Meeting): string => [summary, ...lines.map(({ name, text }) => `${name}: ${text}`)].join(' ');

// ---------------------------------------------------------------- debate

/** Who usually disagrees about what. */
export function debaters(topic: string): [PersonaId, PersonaId] {
  const said = fold(topic);
  if (/com|dieta|peso|entren|gimnasio|correr|deporte/.test(said)) return ['nutricionista', 'coach'];
  if (/estudi|examen|entren|dormir|descans/.test(said)) return ['profesor', 'coach'];
  if (/compr|gast|dinero|ahorr/.test(said)) return ['dinero', 'casa'];
  if (/viaj|salir|tiempo/.test(said)) return ['calle', 'profesor'];
  return ['nutricionista', 'coach'];
}

const SHAPE = {
  type: 'object',
  properties: {
    posturas: { type: 'array', items: { type: 'object', properties: { postura: { type: 'string' }, razon: { type: 'string' } }, required: ['postura', 'razon'] } },
    acuerdo: { type: 'string' },
    decision: { type: 'string' },
  },
  required: ['posturas', 'acuerdo', 'decision'],
};

/** Two specialists with the same context and a different side, kept so that he can see it and overrule the decision. */
export async function runDebate(ctx: Context, topic: string, who?: [PersonaId, PersonaId]): Promise<Debate> {
  if (isOff(ctx, 'equipo')) throw new ToolError('El equipo de especialistas está apagado. Puedes encenderlo en Control, en Funciones.');
  const clean = topic.trim().slice(0, 200);
  if (clean.length < 3) throw new ToolError('Falta el tema del debate.');
  const [a, b] = who ?? debaters(clean);
  const personas = [personaOf(ctx, a), personaOf(ctx, b)];
  if (personas.some(({ off }) => off)) throw new ToolError(`${personas.find(({ off }) => off)!.name} está apagada: enciéndela en Control, Equipo, para que debata.`);
  const goals = currentGoals(ctx).map(({ text }) => text);
  const facts = ctx.docs.read('memory', NO_MEMORY).facts.slice(-10).map(({ text, by }) => (by ? `${text} (lo dijo ${by})` : text));
  const mode = lifeMode(ctx);
  let told: { posturas?: Array<{ postura?: string; razon?: string }>; acuerdo?: string; decision?: string } = {};
  if (env.geminiKey) {
    try {
      const { text, tokens } = await ask({
        light: true,
        think: true,
        json: SHAPE,
        system: `Dos especialistas de un equipo debaten sobre el mismo contexto compartido. Cada una defiende su papel sin inventar datos. Si hay enfermedad, medicación, alergias, lesiones o síntomas, la decisión es decirlo claro y mandar al médico. Lo que dijo una persona real manda sobre lo que proponga el equipo. Devuelve posturas en el orden dado, acuerdo y decision prudente que él puede cambiar.`,
        contents: [{ role: 'user', parts: [{ text: JSON.stringify({ tema: clean, especialistas: personas.map(({ name, role, personality }) => ({ nombre: name, papel: role, personalidad: personality })), objetivos_trimestre: goals, modo: mode?.kind ?? 'normal', lo_que_sabe_de_el: facts }) }] }],
      });
      await recordSpend(ctx, tokens);
      told = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    } catch {
      // Without a real answer there is no debate: what each one would say is not made up from its role.
    }
  }
  const { posturas = [], acuerdo, decision } = told;
  if (posturas.length !== 2 || !decision || posturas.some(({ postura }) => !postura)) throw new ToolError('Ahora mismo no puedo ponerlos a debatir: la IA no me ha contestado. Prueba en un rato.');
  const short = (text = '') => String(text).slice(0, 300);
  const positions = personas.map(({ id, name, role }, i) => ({ persona: id, name, role, stance: short(posturas[i]!.postura), reason: short(posturas[i]!.razon) }));
  return keepDebate(ctx, { topic: clean, positions, agreement: short(acuerdo), decision: short(decision) });
}
