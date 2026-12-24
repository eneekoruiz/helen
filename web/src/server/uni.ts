/** His subjects and their grades, what goes with his classes, and the heartbeat of all of it. */
import type { MailExam, Subject, Uni } from '../lib/contract.ts';
import { SCALE } from '../lib/grades.ts';
import { remember } from './chat.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { accountSaid } from './google/accounts.ts';
import { asleep } from './notices.ts';
import { likeness } from './tasks.ts';
import { addDays, clock, dayOf, HOUR, instant, MINUTE, startOfDay, wall } from './time.ts';
import { ToolError, type ToolContext } from './tool.ts';
import { fold } from './when.ts';

export interface UniDoc {
  max: number;
  pass: number;
  subjects: Subject[];
  exams: MailExam[];
  domains: string[];
  travel?: number;
  /** He does not want to be asked after class. */
  quiet?: true;
  /** The day she last asked. */
  asked?: string;
  /** When there will be something to say, for the heartbeat. */
  wake?: string;
}
export const NO_UNI: UniDoc = { ...SCALE, subjects: [], exams: [], domains: [] };
export const readUni = (ctx: Pick<ToolContext, 'docs'>): UniDoc => ctx.docs.read('grades', NO_UNI);
const change = (ctx: Pick<ToolContext, 'docs'>, how: (doc: UniDoc) => UniDoc, quiet = false) => ctx.docs.update('grades', NO_UNI, how, quiet);

export const subjectOf = (doc: UniDoc, said: string): Subject | undefined =>
  doc.subjects.find(({ name }) => fold(name) === fold(said).trim()) ?? doc.subjects.find(({ name }) => said.trim() && (likeness(name, said) >= 1 || likeness(said, name) >= 1));

export async function saveSubject(ctx: Pick<ToolContext, 'docs'>, { id, ...subject }: Omit<Subject, 'id'> & { id?: string }): Promise<Subject> {
  const { max } = readUni(ctx);
  if (subject.parts.some(({ score, min }) => (score ?? 0) > max || (min ?? 0) > max)) throw new ToolError(`Las notas van de 0 a ${max}.`);
  const saved = { id: id ?? newId(), ...subject };
  await change(ctx, (doc) => ({ ...doc, subjects: doc.subjects.some((old) => old.id === saved.id) ? doc.subjects.map((old) => (old.id === saved.id ? saved : old)) : [...doc.subjects, saved].slice(-40) }));
  return saved;
}
export const deleteSubject = (ctx: Pick<ToolContext, 'docs'>, id: string) => change(ctx, (doc) => ({ ...doc, subjects: doc.subjects.filter((one) => one.id !== id) }));

/** "https://www.ehu.eus", "@ehu.eus" → "ehu.eus". */
export const domainOf = (text: string): string | null => /^(?:https?:\/\/)?(?:www\.)?(?:[^@\s]*@)?((?:[a-z0-9-]+\.)+[a-z]{2,})\/?$/.exec(text.trim().toLowerCase())?.[1] ?? null;

export async function setUni(ctx: Pick<ToolContext, 'docs'>, { max, pass, domains, travel, classAsk }: { max?: number; pass?: number; domains?: string[]; travel?: number; classAsk?: boolean }): Promise<void> {
  const now = readUni(ctx);
  if ((pass ?? now.pass) > (max ?? now.max)) throw new ToolError('El aprobado no puede ser más que la nota máxima.');
  const clean = domains?.map((text) => domainOf(text));
  if (clean?.includes(null)) throw new ToolError('Un dominio es como ehu.eus.');
  await change(ctx, ({ quiet, ...doc }) => ({
    ...doc,
    ...(max ? { max } : {}),
    ...(pass !== undefined ? { pass } : {}),
    ...(clean ? { domains: [...new Set(clean as string[])].slice(0, 8) } : {}),
    ...(travel !== undefined ? { travel } : {}),
    ...((classAsk === undefined ? quiet : !classAsk) ? { quiet: true as const } : {}),
  }));
}

export function uniState(ctx: Pick<Context, 'docs' | 'now' | 'timeZone'>): Uni {
  const { max, pass, subjects, exams, domains, travel, quiet } = readUni(ctx);
  const today = dayOf(ctx.now, ctx.timeZone);
  const college = accountSaid(ctx.docs, 'universidad')?.from.split('@')[1];
  return {
    max,
    pass,
    subjects,
    exams: exams.filter((exam) => !exam.no && (exam.ask ?? exam).day >= today),
    domains,
    ...(college && !domains.includes(college) ? { suggested: college } : {}),
    ...(travel !== undefined ? { travel } : {}),
    classAsk: !quiet,
  };
}

// ---------------------------------------------------------------- the heartbeat

const EXAM = /\bexamen|\bparcial\b|\bazterketa/;
const EVENING = 19;

/** After his last class, the evening before an exam and an hour before leaving for it. */
export async function tickUni(ctx: Context): Promise<boolean> {
  const doc = readUni(ctx);
  if (!doc.subjects.length && !doc.exams.length) return false;
  const { now, timeZone } = ctx;
  const today = dayOf(now, timeZone);
  const at = now.getTime();
  const events = (await ctx.calendar.between(startOfDay(today, timeZone), startOfDay(addDays(today, 2), timeZone))).filter(({ allDay }) => !allDay);
  const coming: number[] = [];

  for (const event of events.filter(({ title }) => EXAM.test(fold(title)))) {
    const start = Date.parse(event.start);
    const day = dayOf(start, timeZone);
    const stored = doc.exams.find((exam) => exam.ref === event.id);
    const bring = [...new Set([...(subjectOf(doc, stored?.subject ?? '')?.bring ?? doc.subjects.find(({ name }) => fold(event.title).includes(fold(name)))?.bring ?? []), ...(stored?.bring ?? [])])];
    const room = event.location ?? stored?.room;
    const leave = start - (doc.travel ?? 0) * MINUTE;
    const things = [room ? `Aula ${room.replace(/^aula\s+/i, '')}.` : '', bring.length ? `Lleva ${bring.join(', ')}.` : ''].filter(Boolean).join(' ');
    const eve = instant(addDays(day, -1), EVENING, 0, timeZone).getTime();
    const before = leave - HOUR;
    coming.push(eve, before);
    if (day === addDays(today, 1) && at >= eve)
      await ctx.notify({ id: `exam-eve-${event.id}-${day}`, title: event.title, text: [`Mañana a las ${clock(new Date(start), timeZone)}.`, things, doc.travel ? `Sal a las ${clock(new Date(leave), timeZone)}.` : ''].filter(Boolean).join(' ') });
    if (at >= before && at < start)
      await ctx.notify({ id: `exam-go-${event.id}-${event.start}`, title: event.title, text: [doc.travel ? `Sal a las ${clock(new Date(leave), timeZone)}.` : `Es a las ${clock(new Date(start), timeZone)}.`, things].filter(Boolean).join(' '), loud: true });
  }

  const classes = events.filter((event) => dayOf(event.start, timeZone) === today && !EXAM.test(fold(event.title)) && (/\bclase\b/.test(fold(event.title)) || doc.subjects.some(({ name }) => fold(event.title).includes(fold(name)))));
  const last = classes.sort((a, b) => a.end.localeCompare(b.end)).at(-1);
  if (last && !doc.quiet && doc.asked !== today) {
    const end = Date.parse(last.end);
    coming.push(end);
    if (at >= end && at - end < 3 * HOUR && !asleep(ctx)) {
      let mine = false;
      await change(ctx, (old) => ((mine = old.asked !== today) ? { ...old, asked: today } : old), true);
      if (mine) await askAfterClass(ctx, doc.subjects.find(({ name }) => fold(last.title).includes(fold(name)))?.name ?? last.title);
    }
  }

  const wake = coming.filter((time) => time > at).sort((a, b) => a - b)[0];
  const text = wake ? new Date(wake).toISOString() : undefined;
  if (text !== readUni(ctx).wake) await change(ctx, ({ wake: _, ...old }) => ({ ...old, ...(text ? { wake: text } : {}) }), true);
  return true;
}

/** It stays in the conversation too, so that what he answers has something to answer to. */
async function askAfterClass(ctx: Context, subject: string): Promise<void> {
  const text = `¿Te han mandado algo en ${subject}? Dímelo y lo apunto en tareas.`;
  const at = ctx.now.toISOString();
  await remember(ctx, { user: { id: newId(), at, channel: 'cron', role: 'user', text: '' }, turn: { id: newId(), at, channel: 'cron', role: 'helen', text }, tokens: 0 });
  await ctx.notify({ id: `class-${dayOf(ctx.now, ctx.timeZone)}`, title: 'Después de clase', text, buttons: [{ label: 'Sí', say: `Me han mandado algo en ${subject}` }, { label: 'Nada' }] });
}
