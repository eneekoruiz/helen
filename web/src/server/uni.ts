/** His subjects and their grades, and what goes with his classes. */
import type { MailExam, Subject, Uni } from '../lib/contract.ts';
import { SCALE } from '../lib/grades.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { accountSaid } from './google/accounts.ts';
import { likeness } from './tasks.ts';
import { dayOf } from './time.ts';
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
