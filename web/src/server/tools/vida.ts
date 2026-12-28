/** What she knows about him, the cleaning, his modes and what she does by herself. */
import type { Automation } from '../../lib/contract.ts';
import { own } from '../context.ts';
import { newId } from '../crypto.ts';
import { MAX_FACTS, NO_MEMORY } from '../docs.ts';
import { emergencyPlan, modeOf, setEmergency } from '../emergency.ts';
import { lifeMode, setLifeMode } from '../equipo.ts';
import { notHis } from '../extras/shared.ts';
import { secretCard } from '../secrets.ts';
import { deleteAutomation, readSettings, saveAutomation, startTimer, stopTimer } from '../settings.ts';
import { supersede } from '../facts.ts';
import { likeness } from '../tasks.ts';
import { clock, MINUTE, sayWhen } from '../time.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { fold, understandWhen } from '../when.ts';
import { moment } from './tareas.ts';

const PASSWORD = /contrase[ñn]a|password|\bpin\b|clave de/i;
const CARD = /\bcvv\b|(?:\d[ -]?){12,}/i;
/** What is never written anywhere of hers. */
export const SECRET = new RegExp(`${PASSWORD.source}|${CARD.source}`, 'i');
export const DAYS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];

const closest = <T>(items: T[], name: (item: T) => string, words: string): T | undefined =>
  items.map((item) => ({ item, score: likeness(name(item), words) })).filter(({ score }) => score >= 0.6).sort((a, b) => b.score - a.score)[0]?.item;

const say = (item: Automation, ctx: ToolContext) => ({ nombre: item.name, hace: item.what, encendida: item.on, ...(item.wake ? { cuando: 'con su primera señal de vida de la mañana: abrir Helen, hablarle o lo que cuente su móvil' } : {}), ...(item.nextAt ? { proxima: sayWhen(item.nextAt, false, ctx.now, ctx.timeZone) } : {}) });

export const vidaTools: HelenTool[] = [
  {
    name: 'memoria',
    description:
      'Guarda datos duraderos sobre él que sirvan más adelante (gustos, horarios, personas, estudios) u olvida los que diga. Si algo ha dejado de ser verdad, guárdalo así: «Ya no es vegetariano», y sustituye a lo de antes. Si viene de una persona real, pasa quién en de_quien. Lo que hay que hacer va en apuntar.',
    status: 'Guardándolo',
    asks: ({ guardar = [], olvidar = [] }, ctx) => (notHis(ctx, /recuerd|acuerd|memori|guard|aprend|apunt|quedat|olvid/) ? [guardar.length ? `Guardar en lo que sé de ti: «${guardar.join('», «')}».` : '', olvidar.length ? `Olvidar: «${olvidar.join('», «')}».` : ''].filter(Boolean).join(' ') || null : null),
    parameters: {
      type: 'object',
      properties: {
        guardar: { type: 'array', maxItems: 10, items: { type: 'string' }, description: 'Frases cortas en tercera persona: «Es alérgico a las nueces»' },
        olvidar: { type: 'array', maxItems: 10, items: { type: 'string' } },
        de_quien: { type: 'string', maxLength: 60, description: 'Quién lo dijo, si es una persona real: «su madre»' },
      },
    },
    async run({ guardar = [], olvidar = [], de_quien }: { guardar?: string[]; olvidar?: string[]; de_quien?: string }, ctx) {
      if (guardar.some((text) => CARD.test(text))) throw new ToolError('Los números de tarjeta y de cuenta no se guardan aquí. Díselo: eso lo apunta él en su gestor de contraseñas.');
      if (guardar.some((text) => PASSWORD.test(text))) return secretCard({ what: 'contraseña' }, ctx);
      const gone: string[] = [];
      const doc = await ctx.docs.update('memory', NO_MEMORY, ({ facts }) => {
        gone.length = 0;
        for (const words of olvidar) {
          const fact = closest(facts, (item) => item.text, words);
          if (!fact) continue;
          gone.push(fact.text);
          facts = facts.filter((item) => item !== fact);
        }
        for (const text of guardar) {
          // The same thing said again replaces what she knew, and so does that it is no longer so.
          const before = /\bya no\b/i.test(text) ? text.replace(/\bya no\b/i, ' ').trim() : '';
          const replaced = facts.find((item) => likeness(item.text, text) >= 1.4 || (before && likeness(item.text, before) >= 1));
          facts = facts.filter((item) => likeness(item.text, text) < 1.4 && !(before && likeness(item.text, before) >= 1));
          // What it was before stays in the history of the new one (point 25), it is not erased.
          facts.push(supersede(replaced, { id: replaced?.id ?? newId(), text: text.trim().slice(0, 200), at: ctx.now.toISOString(), ...(de_quien?.trim() ? { by: de_quien.trim().slice(0, 60) } : {}) }));
        }
        return { facts: facts.slice(-MAX_FACTS) };
      });
      if (olvidar.length && !gone.length && !guardar.length) throw new ToolError(`No sabes nada parecido a «${olvidar.join('», «')}».`);
      return { result: { ...(guardar.length ? { guardado: guardar } : {}), ...(guardar.length && de_quien?.trim() ? { de_quien: de_quien.trim() } : {}), ...(gone.length ? { olvidado: gone } : {}), datos: doc.facts.length } };
    },
  },
  {
    name: 'limpieza',
    description: 'Cómo va la limpieza del mes, y el plan de emergencia: quedarse solo con lo imprescindible cuando no puede con todo.',
    status: 'Mirando la limpieza',
    when: (ctx) => emergencyPlan(own(ctx).store, own(ctx).tasks, ctx.now, ctx.timeZone) !== null,
    parameters: { type: 'object', properties: { hacer: { type: 'string', enum: ['ver', 'empezar_plan', 'salir_del_plan'] } }, required: ['hacer'] },
    async run({ hacer }: { hacer: 'ver' | 'empezar_plan' | 'salir_del_plan' }, context) {
      const { store, tasks, now, timeZone } = own(context);
      const plan = () => emergencyPlan(store, tasks, now, timeZone)!;
      if (hacer !== 'ver') await setEmergency(store, plan().listId, hacer === 'empezar_plan', now, timeZone);
      const { list, active, daysLeft, daysSinceLast, essentials, pending } = plan();
      return {
        result: { lista: list, plan_activo: active, dias_que_quedan_del_mes: daysLeft, dias_sin_limpiar: daysSinceLast, pendientes_del_mes: pending, imprescindibles: essentials.map((task) => ({ titulo: task.title, hecha: task.done })) },
        cards: [{ kind: 'emergency', plan: plan() }],
      };
    },
  },
  {
    name: 'modo',
    description:
      'Su modo: dia_malo, viaje, examenes, enfermo, vacaciones, normal o ver. Pausan rachas.',
    status: 'Cambiando el modo',
    parameters: { type: 'object', properties: { modo: { type: 'string', enum: ['normal', 'examenes', 'vacaciones', 'viaje', 'enfermo', 'dia_malo', 'ver'] }, hasta: { type: 'string', description: 'Sus palabras: «hasta el 20 de enero» es «el 20 de enero»' } }, required: ['modo'] },
    async run({ modo, hasta }: { modo: 'normal' | 'examenes' | 'vacaciones' | 'viaje' | 'enfermo' | 'dia_malo' | 'ver'; hasta?: string }, context) {
      const ctx = own(context);
      if (modo === 'ver') {
        const now = lifeMode(ctx);
        return { result: { modo: now?.kind ?? 'normal', ...(now?.until ? { hasta: sayWhen(now.until, false, ctx.now, ctx.timeZone) } : {}) } };
      }
      const until = hasta && modo !== 'normal' ? moment(hasta, ctx) : null;
      // "hasta el viernes" includes the Friday.
      const end = until && new Date(until.at.getTime() + (until.allDay ? 24 * 60 - 1 : 0) * MINUTE);
      // Exámenes y vacaciones también van a Recordatorios, que es quien los conocía; los nuevos viven en el equipo.
      if (modo === 'normal' || modo === 'examenes' || modo === 'vacaciones') {
        await ctx.store.mcp('manage_app_mode', { action: 'set', mode: modo, ...(end ? { until: end.toISOString() } : {}) });
        if (modeOf(ctx.store, ctx.now).mode !== modo) throw new ToolError('Recordatorios no ha guardado el cambio.');
      }
      await setLifeMode(ctx, modo, end ?? undefined);
      const done =
        modo === 'normal'
          ? 'Modo normal: el equipo vuelve a su ritmo.'
          : modo === 'dia_malo'
            ? 'Día malo apuntado: hoy bajo el ritmo de todo el equipo, una sola cosa pequeña y sin insistir. Mañana vuelve solo a normal.'
            : `Modo ${modo} en marcha: rachas y objetivos en pausa, sin perder lo hecho${modo === 'enfermo' ? '. Y si hay síntomas o medicación de por medio, al médico: yo no diagnostico' : ''}.`;
      return { result: { modo, hasta: until ? sayWhen(until.at, until.allDay, ctx.now, ctx.timeZone) : modo === 'dia_malo' ? 'mañana' : 'que lo cambie' }, done };
    },
  },
  {
    name: 'temporizador',
    description: 'Pone o para una cuenta atrás corta: «avísame en 10 minutos», «25 minutos para estudiar». Para algo que hay que hacer, apuntar.',
    status: 'Con el temporizador',
    parameters: { type: 'object', properties: { duracion: { type: 'string', description: 'Sus palabras: «10 minutos», «hora y media»' }, para: { type: 'string', description: 'Qué avisar: «la pasta»' }, parar: { type: 'string', description: 'Cuál parar, o «todos»' } } },
    async run({ duracion, para, parar }: { duracion?: string; para?: string; parar?: string }, ctx) {
      const { timers } = readSettings(ctx.docs, ctx.now, ctx.timeZone);
      if (parar) {
        const chosen = /^tod[oa]s?$/i.test(parar.trim()) || timers.length === 1 ? timers : [closest(timers, (timer) => timer.label, parar)].filter((timer) => timer !== undefined);
        if (!chosen.length) throw new ToolError(timers.length ? `¿Cuál? Hay: ${timers.map(({ label }) => label).join(', ')}.` : 'No hay ningún temporizador en marcha.');
        for (const { id } of chosen) await stopTimer(ctx.docs, id);
        return { result: { parado: chosen.map(({ label }) => label) }, done: 'Parado.' };
      }
      const end = duracion && understandWhen(`en ${duracion.replace(/^(?:en|dentro de)\s+/i, '')}`, ctx);
      const from = ctx.saidAt ?? ctx.now;
      const minutes = end && !end.allDay ? Math.round((end.at.getTime() - from.getTime()) / MINUTE) : 0;
      if (minutes < 1 || minutes > 24 * 60) throw new ToolError('Falta la duración, entre un minuto y un día: «10 minutos», «hora y media».');
      if (end && end.at <= ctx.now) return { result: { ya_ha_pasado: clock(end.at, ctx.timeZone) }, done: `Lo de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} ya ha pasado: acababa a las ${clock(end.at, ctx.timeZone)}.` };
      const timer = await startTimer(ctx.docs, minutes, para?.trim().slice(0, 80) || `${minutes} minutos`, from);
      return { result: { en_marcha: timer.label, suena_a_las: clock(new Date(timer.endsAt), ctx.timeZone) }, cards: [{ kind: 'timer', timer }], done: `Te aviso a las ${clock(new Date(timer.endsAt), ctx.timeZone)}.` };
    },
  },
  {
    name: 'rutinas',
    description: 'Lo que haces tú sola a una hora (buenos días, cierre del día, ronda de repositorios, insistir con la limpieza) y lo que él te pida hacer cada cierto tiempo: «los domingos a las 8 dime la semana». Los recordatorios de cosas suyas van en apuntar.',
    status: 'Con tus rutinas',
    asks: ({ hacer, nombre, orden, hora }, ctx) => (hacer !== 'ver' && notHis(ctx, /rutina|\bcada\b|tod[oa]s l[oa]s|siempre|a diario|semanal/) ? `Rutinas, ${hacer}: ${[nombre, orden, hora].filter(Boolean).join(', ') || 'sin más detalles'}.` : null),
    parameters: {
      type: 'object',
      properties: {
        hacer: { type: 'string', enum: ['ver', 'crear', 'cambiar', 'encender', 'apagar', 'borrar'] },
        nombre: { type: 'string' },
        orden: { type: 'string', description: 'Al crear: lo que harás, como si te lo pidiera él en ese momento' },
        hora: { type: 'string', description: 'Sus palabras: «a las 8 de la tarde», o «al despertarme»' },
        dias: { type: 'array', items: { type: 'string', enum: DAYS }, description: 'Vacío: todos' },
        dia_del_mes: { type: 'integer', minimum: 1, maximum: 31 },
      },
      required: ['hacer'],
    },
    async run({ hacer, nombre, orden, hora, dias, dia_del_mes }: { hacer: string; nombre?: string; orden?: string; hora?: string; dias?: string[]; dia_del_mes?: number }, ctx) {
      const { automations } = readSettings(ctx.docs, ctx.now, ctx.timeZone);
      if (hacer === 'ver') return { result: { rutinas: automations.map((item) => say(item, ctx)) } };
      // An hour belongs to any day, so it is read as tomorrow's.
      const wake = Boolean(hora && /despi?ert|\blevant/.test(fold(hora)));
      const at = hora && !wake ? understandWhen(`mañana ${hora}`, ctx) : null;
      if (hora && !wake && (!at || at.allDay)) throw new ToolError(`No se entiende la hora «${hora}».`);
      const time = at && clock(at.at, ctx.timeZone).padStart(5, '0');
      const when = { ...(wake ? { wake } : time ? { at: time, wake: false } : {}), ...(dias || dia_del_mes ? { days: dia_del_mes ? [] : dias!.map((day) => DAYS.indexOf(day) + 1).sort(), monthDay: dia_del_mes } : {}) };
      if (hacer === 'crear') {
        if (!orden || (!time && !wake)) throw new ToolError('Para crear una rutina hacen falta qué hacer y a qué hora.');
        const automation = await saveAutomation(ctx.docs, { kind: 'orden', name: (nombre ?? orden).slice(0, 60), what: orden.slice(0, 500), on: true, days: [], ...when, at: time || '08:30' }, ctx.now, ctx.timeZone);
        return { result: { creada: say(automation, ctx) }, cards: [{ kind: 'automation', automation }] };
      }
      const old = nombre ? closest(automations, (item) => `${item.name} ${item.what}`, nombre) : undefined;
      if (!old) throw new ToolError(`¿Cuál? Hay: ${automations.map(({ name }) => name).join(', ')}.`);
      if (hacer === 'borrar') {
        await deleteAutomation(ctx.docs, old.id);
        return { result: { borrada: old.name } };
      }
      const on = hacer === 'apagar' ? false : hacer === 'encender' ? true : old.on;
      const { nextAt: _, lastAt: __, last: ___, ...before } = old;
      const automation = await saveAutomation(ctx.docs, { ...before, ...(orden && old.kind === 'orden' ? { what: orden.slice(0, 500) } : {}), ...when, on }, ctx.now, ctx.timeZone);
      return { result: { queda: say(automation, ctx) }, cards: [{ kind: 'automation', automation }] };
    },
  },
];
