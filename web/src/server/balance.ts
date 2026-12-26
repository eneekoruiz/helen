/**
 * A bit of everything each day: study, body, wellbeing, home and people. When one is at nothing she proposes the least
 * that counts, once a day, and learns which he does.
 */
import type { ActionRequest, Balance, TaskItem, Thing } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { emergencyPlan } from './emergency.ts';
import { pausing } from './equipo.ts';
import { NO_STUDY } from './extras/study.ts';
import { editSpots, figure, minutesAt, readSpots, sayMinutes, SPORT } from './spots.ts';
import { addDays, dayOf, startOfDay } from './time.ts';
import type { Said } from './routines.ts';
import type { Notice } from './tool.ts';
import { fold } from './when.ts';
import { answer, readWhatsApp } from './whatsapp.ts';
import { inline } from './words.ts';

export const THINGS: Thing[] = ['cuerpo', 'bienestar', 'gente', 'casa', 'estudio'];
export const BALANCE: Balance = { things: THINGS, steps: 8000, hours: 6 };
export const balanceOf = (ctx: Pick<Context, 'docs'>): Balance => readSpots(ctx).balance ?? BALANCE;

const BLOCK = 50;
const WELLBEING = /bienestar|salud|habito|autocuidado/;
type Buttons = NonNullable<Notice['buttons']>;

export interface Look {
  done: boolean;
  /** How it goes, to tell him. */
  got: string;
  /** The least that would count. */
  least: () => { text: string; buttons: Buttons };
}

const act = (label: string, request: ActionRequest): Buttons[number] => ({ label, act: request });
const tick = (task: TaskItem) => act('Hecho', { action: 'complete', id: task.id });
const timer = (minutes: number, label: string) => act(`Pon ${minutes} minutos`, { action: 'startTimer', minutes, label });

/** How that day went, only for what there is something to go by. */
export async function look(ctx: Context, day: string): Promise<Partial<Record<Thing, Look>>> {
  const { now, timeZone, tasks, docs } = ctx;
  const today = day === dayOf(now, timeZone);
  const [from, until] = [startOfDay(day, timeZone), startOfDay(addDays(day, 1), timeZone)];
  const doc = readSpots(ctx);
  const { steps: goal } = balanceOf(ctx);
  const finished = tasks.finished(from, until);
  const open = tasks.all().filter((task) => !task.done && task.repeats === 'day');
  const out: Partial<Record<Thing, Look>> = {};

  // Study: time where he studies, or the blocks of his plan that he has ticked.
  const studies = doc.spots.filter(({ type }) => type === 'estudio' || type === 'clase');
  const plan = new Set(docs.read('study', NO_STUDY).tasks.map(({ id }) => id));
  if (studies.length || plan.size) {
    const there = studies.map((spot) => ({ spot, minutes: minutesAt(doc, day, ({ id }) => id === spot.id, now, timeZone) })).sort((a, b) => b.minutes - a.minutes);
    const minutes = Math.max(there.reduce((sum, item) => sum + item.minutes, 0), finished.filter(({ id }) => plan.has(id)).length * BLOCK);
    // "8 horas de biblioteca": as one says it, without the article.
    const where = ` de ${there[0]?.minutes ? there[0].spot.name.replace(/^(?:el|la) /i, '') : 'estudio'}`;
    out.estudio = {
      done: minutes > 0,
      got: minutes ? `${minutes < 60 ? `${minutes} minutos` : `${Math.round(minutes / 60)} ${Math.round(minutes / 60) === 1 ? 'hora' : 'horas'}`}${where}` : 'nada de estudio',
      least: () => ({ text: 'Un bloque de 25 minutos y te lo quitas.', buttons: [timer(25, 'Estudiar')] }),
    };
  }

  // Body: sport noted by the phone, time where it is done, the gym of Recordatorios or enough steps.
  const health = doc.health.find((item) => item.day === day);
  const sports = doc.spots.some(({ type }) => type === 'deporte');
  const gym = open.filter((task) => tasks.kind(task.listId) === 'gym');
  if (health || sports || gym.length) {
    const sport =
      minutesAt(doc, day, ({ type }) => type === 'deporte', now, timeZone) >= SPORT ||
      Boolean(health?.workouts?.length) ||
      (health?.minutes ?? 0) >= SPORT ||
      finished.some((task) => tasks.kind(task.listId) === 'gym');
    const steps = health?.steps;
    out.cuerpo = {
      done: sport || (steps ?? 0) >= goal,
      got: steps === undefined ? (sport ? 'deporte hecho' : 'sin deporte') : `${figure(steps)} pasos`,
      least: () => {
        const home = doc.spots.find((spot) => spot.type === 'casa' && spot.lat !== undefined);
        const here = doc.visits.findLast((visit) => !visit.out)?.spot;
        if (today && home && here !== home.id && steps !== undefined)
          return { text: 'Vuélvete andando y sale casi solo.', buttons: [{ label: 'Ruta andando a casa', url: `https://maps.apple.com/?daddr=${home.lat},${home.lon}&dirflg=w` }] };
        if (gym[0]) return { text: `Aunque no vayas al gimnasio, haz lo diario: ${inline(gym[0].title)}.`, buttons: [tick(gym[0])] };
        return { text: 'Diez minutos andando y cuenta.', buttons: [timer(10, 'Andar')] };
      },
    };
  }

  // Wellbeing: how he is, noted in his journal, or something of his wellbeing lists.
  const lists = new Set(tasks.lists().filter(({ name }) => WELLBEING.test(fold(name))).map(({ id }) => id));
  const moods = await ctx.store.journal.search({ kind: 'mood', from: startOfDay(addDays(day, -30), timeZone), to: until, limit: 100 }).catch(() => []);
  if (lists.size || moods.length) {
    const done = moods.some(({ data }) => data.date === day) || finished.some(({ listId }) => lists.has(listId));
    const pending = open.filter(({ listId }) => lists.has(listId));
    out.bienestar = {
      done,
      got: done ? 'bienestar hecho' : 'nada de bienestar',
      least: () =>
        pending[0]
          ? { text: `Del bienestar, con uno basta: ${inline(pending[0].title)}.`, buttons: [tick(pending[0])] }
          : { text: 'Dime en dos palabras cómo estás y ya está.', buttons: [{ label: 'Apuntar cómo estoy', say: 'Quiero apuntar cómo estoy hoy' }] },
    };
  }

  // Home: the cleaning does not have to be daily: a week without any is nothing.
  const cleaning = emergencyPlan(ctx.store, tasks, now, timeZone);
  if (cleaning) {
    const done = finished.some(({ listId }) => listId === cleaning.listId) || (cleaning.daysSinceLast !== null && cleaning.daysSinceLast < 7) || !cleaning.pending;
    const first = cleaning.essentials.find((task) => !task.done);
    out.casa = {
      done,
      got: done ? 'la casa al día' : 'la casa parada',
      least: () => ({ text: first ? `De casa, solo una: ${inline(first.title)}.` : 'Diez minutos de casa y ya.', buttons: [first ? tick(first) : timer(10, 'Casa')] }),
    };
  }

  // People: who is waiting for his answer. Only the phone's last report, so it is always about now.
  const whatsapp = readWhatsApp(ctx);
  if (whatsapp.linked && whatsapp.look) {
    const waiting = whatsapp.waiting.filter(({ seldom }) => !seldom);
    const [one] = waiting;
    out.gente = {
      done: !one,
      got: one ? `${waiting.length === 1 ? one.name : `${waiting.length} personas`} sin contestar` : 'nadie esperando',
      least: () => ({ text: `${one!.name} espera respuesta. Dos líneas y listo.`, buttons: answer(one!.phone) }),
    };
  }

  const wanted = new Set(balanceOf(ctx).things);
  return Object.fromEntries(Object.entries(out).filter(([thing]) => wanted.has(thing as Thing)));
}

/** "Cómo llevo el día": the five in a line, at any time. */
export async function howItGoes(ctx: Context): Promise<string> {
  const all = await look(ctx, dayOf(ctx.now, ctx.timeZone));
  const got = THINGS.flatMap((thing) => all[thing]?.got ?? []);
  return got.length ? `Hoy llevas: ${got.join(', ')}.` : 'Todavía no tengo con qué mirar tu día. Guarda tus sitios o pasa los pasos desde el iPhone.';
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The routine of the afternoon. Null when there is nothing to say, or it has been said, or he has said «hoy no». */
export async function balance(ctx: Context): Promise<Said | null> {
  // Día malo, viaje, exámenes, enfermo o vacaciones: nobody proposes anything (points 67 and 77).
  if (pausing(ctx)) return null;
  const today = dayOf(ctx.now, ctx.timeZone);
  const { day: last } = readSpots(ctx);
  if (last?.day === today && (last.told || last.off)) return null;

  // Whether he did what she proposed the last time.
  const did = last?.thing && last.day < today ? Boolean((await look(ctx, last.day))[last.thing]?.done) : undefined;
  const all = await look(ctx, today);
  const learned = readSpots(ctx).learned ?? {};
  const known = last?.thing && did !== undefined ? { ...learned, [last.thing]: { asked: (learned[last.thing]?.asked ?? 0) + 1, done: (learned[last.thing]?.done ?? 0) + (did ? 1 : 0) } } : learned;
  // What he usually does goes first; between equals, the order of the list.
  const often = (thing: Thing) => ((known[thing]?.done ?? 0) + 1) / ((known[thing]?.asked ?? 0) + 2);
  const thing = THINGS.filter((item) => all[item] && !all[item].done).sort((a, b) => often(b) - often(a))[0];

  const studied = minutesAt(readSpots(ctx), today, ({ type }) => type === 'estudio' || type === 'clase', ctx.now, ctx.timeZone);
  const tooMuch = !thing && all.estudio && studied >= (balanceOf(ctx).hours + 2) * 60;
  let mine = false;
  await editSpots(ctx, (doc) => {
    mine = !(doc.day?.day === today && (doc.day.told || doc.day.off));
    if (!mine) return doc;
    return { ...doc, learned: known, day: { day: today, ...(thing ? { thing } : {}), ...(thing || tooMuch ? { told: true } : {}) } };
  });
  if (!mine || (!thing && !tooMuch)) return null;
  const notToday = act('Hoy no', { action: 'notToday' });
  if (!thing) return { text: `Llevas ${sayMinutes(studied)} de estudio. Con eso ya está: sal un rato.`, buttons: [notToday] };
  const context = [all.estudio?.done && thing !== 'estudio' ? all.estudio.got : '', thing === 'cuerpo' || thing === 'estudio' ? all[thing]!.got : ''].filter(Boolean).join(' y ');
  const { text, buttons } = all[thing]!.least();
  return { text: [context && `${capital(context)}.`, text].filter(Boolean).join(' '), buttons: [...buttons, notToday] };
}

export const notToday = async (ctx: Context): Promise<void> =>
  void (await editSpots(ctx, (doc) => ({ ...doc, day: { ...doc.day, day: dayOf(ctx.now, ctx.timeZone), off: true } })));

export const setBalance = async (ctx: Context, next: Balance): Promise<void> => void (await editSpots(ctx, (doc) => ({ ...doc, balance: next })));
