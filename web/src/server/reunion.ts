/**
 * The weekly team meeting and the debate between personas (points 16 and 79). One shared context underneath:
 * each persona reads the same data and says her line; Ellen gives him one summary, not nine messages.
 */
import type { Debate, Meeting, MeetingLine, PersonaId } from '../lib/equipo.ts';
import type { Context } from './context.ts';
import { currentGoals, keepDebate, keepMeeting, lifeMode, personaOf, readPersonas } from './equipo.ts';
import { env } from './env.ts';
import { openOnes, readFailures } from './failures.ts';
import { ask } from './gemini.ts';
import { NO_MEMORY } from './docs.ts';
import { readErrands, isOpen } from './gestiones/store.ts';
import { waiting } from './inbox.ts';
import { readTrips } from './trips.ts';
import { isOff } from './switches.ts';
import { addDays, dayOf, weekdayOf } from './time.ts';
import { ToolError } from './tool.ts';
import { fold } from './when.ts';

const mondayOf = (day: string): string => addDays(day, -(weekdayOf(day) || 7) + 1);

/** Each persona's line from the shared context: her area, in one sentence, or nothing when she has nothing. */
function linesOf(ctx: Context): MeetingLine[] {
  const today = dayOf(ctx.now, ctx.timeZone);
  const open = ctx.tasks.all().filter((task) => !task.done);
  const overdue = open.filter((task) => task.due && dayOf(task.due, ctx.timeZone) < today);
  const goals = currentGoals(ctx);
  const failures = openOnes(readFailures(ctx.docs).list).length;
  const mode = lifeMode(ctx);
  const by: Partial<Record<PersonaId, string>> = {
    nutricionista: mode?.kind === 'enfermo' ? 'Estás enfermo: el plan espera, primero recuperarte y, si hay síntomas, al médico.' : 'Sigo tu dieta contra el plan de la persona real; los ajustes te los propongo, no los impongo.',
    coach: mode ? `Modo ${mode.kind}: rachas y objetivos en pausa, sin perder lo hecho.` : 'Entreno y pasos al día; la progresión, pequeña y constante.',
    profesor: overdue.length ? `${overdue.length} ${overdue.length === 1 ? 'cosa atrasada' : 'cosas atrasadas'}: empezamos por la más pequeña.` : 'Sin atrasos: buen momento para repasar lagunas.',
    correo: waiting(ctx).length ? `${waiting(ctx).length} ${waiting(ctx).length === 1 ? 'cosa de correo espera' : 'cosas de correo esperan'} tu decisión.` : 'Correo al día; nada espera tu decisión.',
    gente: readErrands(ctx.docs).filter(isOpen).length ? `${readErrands(ctx.docs).filter(isOpen).length} gestiones con gente en marcha.` : 'Sin gestiones con gente en marcha.',
    casa: open.filter((task) => ctx.tasks.kind(task.listId) === 'shopping').length ? `${open.filter((task) => ctx.tasks.kind(task.listId) === 'shopping').length} cosas en la lista de la compra.` : 'Compra y casa sin nada pendiente que yo sepa.',
    dinero: goals.length ? `El dinero mira a tus objetivos del trimestre: ${goals.map(({ text }) => text).join('; ')}.` : 'Cuentas al día; sin objetivo trimestral que guíe al equipo todavía.',
    calle: readTrips(ctx).filter(({ to }) => to >= today).length ? `Próximo viaje: ${readTrips(ctx).filter(({ to }) => to >= today).sort((a, b) => a.from.localeCompare(b.from))[0]!.name}, el ${readTrips(ctx).filter(({ to }) => to >= today).sort((a, b) => a.from.localeCompare(b.from))[0]!.from}.` : 'Sin viajes a la vista; tiempo vigilado.',
    ordenadores: failures ? `${failures} ${failures === 1 ? 'fallo abierto' : 'fallos abiertos'} de Ellen, con diagnóstico preparado para Helen.` : 'Ordenadores e IA sin fallos abiertos.',
  };
  return readPersonas(ctx)
    .filter((persona) => !persona.off && by[persona.id])
    .map((persona) => ({ persona: persona.id, name: persona.name, role: persona.role, text: by[persona.id]! }));
}

/** The meeting: one summary for him, each persona's line underneath. Kept, so Control can show the last one. */
export async function runMeeting(ctx: Context): Promise<Meeting> {
  if (isOff(ctx, 'equipo')) throw new ToolError('El equipo de especialistas está apagado. Puedes encenderlo en Control, en Funciones.');
  const lines = linesOf(ctx);
  const goals = currentGoals(ctx);
  const mode = lifeMode(ctx);
  const summary = [
    `Reunión del equipo: ${lines.length} especialistas han repasado su parte sobre el mismo contexto.`,
    goals.length ? `Objetivos del trimestre: ${goals.map(({ text }) => text).join('; ')}.` : 'Sin objetivos trimestrales todavía: dime uno y guiará al equipo.',
    mode ? `Modo ${mode.kind} en marcha: ritmo bajo y rachas en pausa.` : '',
    lines.find(({ persona }) => persona === 'profesor')?.text ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return keepMeeting(ctx, { week: mondayOf(dayOf(ctx.now, ctx.timeZone)), summary, lines });
}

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

/**
 * Two personas, same shared context, different stances: kept so he can see the debate and overrule the decision.
 * With no model (or it fails) the stances come from their roles, plainly labelled as such in the decision.
 */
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
  let positions = personas.map((persona) => ({
    persona: persona.id,
    name: persona.name,
    role: persona.role,
    stance: persona.id === 'nutricionista' ? 'El plan base manda; cualquier ajuste, como propuesta.' : persona.id === 'coach' ? 'Progresión pequeña aunque el plan apriete.' : `Desde ${persona.role}: ${persona.personality}`,
    reason: 'Su papel en el equipo, sobre el mismo contexto que la otra.',
  }));
  let agreement = 'Las dos miran el mismo contexto y tus objetivos del trimestre.';
  let decision = 'Sin modelo para debatirlo a fondo, Ellen se queda con la opción prudente; tú mandas.';
  if (env.geminiKey) {
    try {
      const { text } = await ask({
        light: true,
        think: true,
        json: SHAPE,
        system: `Dos especialistas de un equipo debaten sobre el mismo contexto compartido. Cada una defiende su papel sin inventar datos. Si hay enfermedad, medicación, alergias, lesiones o síntomas, la decisión es decirlo claro y mandar al médico. Lo que dijo una persona real manda sobre lo que proponga el equipo. Devuelve posturas en el orden dado, acuerdo y decision prudente que él puede cambiar.`,
        contents: [{ role: 'user', parts: [{ text: JSON.stringify({ tema: clean, especialistas: personas.map(({ name, role, personality }) => ({ nombre: name, papel: role, personalidad: personality })), objetivos_trimestre: goals, modo: mode?.kind ?? 'normal', lo_que_sabe_de_el: facts }) }] }],
      });
      const told = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      if (Array.isArray(told.posturas) && told.posturas.length === 2)
        positions = personas.map((persona, i) => ({ persona: persona.id, name: persona.name, role: persona.role, stance: String(told.posturas[i].postura ?? '').slice(0, 300), reason: String(told.posturas[i].razon ?? '').slice(0, 300) }));
      if (told.acuerdo) agreement = String(told.acuerdo).slice(0, 300);
      if (told.decision) decision = String(told.decision).slice(0, 300);
    } catch {
      // The structured debate from their roles still stands.
    }
  }
  return keepDebate(ctx, { topic: clean, positions, agreement, decision });
}
