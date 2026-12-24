/** The heartbeat of his classes. Apart from `uni.ts`: it writes in the conversation, which the tools cannot reach back into. */
import { remember } from './chat.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { asleep } from './notices.ts';
import { addDays, clock, dayOf, HOUR, instant, MINUTE, startOfDay } from './time.ts';
import { NO_UNI, readUni, subjectOf, type UniDoc } from './uni.ts';
import { fold } from './when.ts';

const change = (ctx: Context, how: (doc: UniDoc) => UniDoc) => ctx.docs.update('grades', NO_UNI, how, true);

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
      await change(ctx, (old) => ((mine = old.asked !== today) ? { ...old, asked: today } : old));
      if (mine) await askAfterClass(ctx, doc.subjects.find(({ name }) => fold(last.title).includes(fold(name)))?.name ?? last.title);
    }
  }

  const wake = coming.filter((time) => time > at).sort((a, b) => a - b)[0];
  const text = wake ? new Date(wake).toISOString() : undefined;
  if (text !== readUni(ctx).wake) await change(ctx, ({ wake: _, ...old }) => ({ ...old, ...(text ? { wake: text } : {}) }));
  return true;
}

/** It stays in the conversation too, so that what he answers has something to answer to. */
async function askAfterClass(ctx: Context, subject: string): Promise<void> {
  const text = `¿Te han mandado algo en ${subject}? Dímelo y lo apunto en tareas.`;
  const at = ctx.now.toISOString();
  await remember(ctx, { user: { id: newId(), at, channel: 'cron', role: 'user', text: '' }, turn: { id: newId(), at, channel: 'cron', role: 'helen', text }, tokens: 0 });
  await ctx.notify({ id: `class-${dayOf(ctx.now, ctx.timeZone)}`, title: 'Después de clase', text, buttons: [{ label: 'Sí', say: `Me han mandado algo en ${subject}` }, { label: 'Nada' }] });
}
