/**
 * The extras. What the rest of the server hooks up:
 * `tickExtras` in the heartbeat, `noticeIntents` when an agent finishes or a WhatsApp arrives, `intentNumbers` in
 * `PcReply.watch`, `intentsFor` and `arrivedAt` with each message of his, `morningExtras` in the good morning,
 * `publicWatches` and `removeWatch` for the screens.
 */
import { dayOf } from '../time.ts';
import type { HelenTool, ToolContext } from '../tool.ts';
import { arriveTool } from './arrive.ts';
import { birthdayTool, tickBirthdays, upcoming } from './birthdays.ts';
import { expensesTool } from './expenses.ts';
import { intentTool } from './intents.ts';
import { studyOkTool, studyTool } from './study.ts';
import { tickWatches, watchTool } from './watch.ts';
import { cityOf, forecast, weatherTool } from './weather.ts';

export { arrivedAt } from './arrive.ts';
export { intentNumbers, intentsFor, noticeIntents, type ExtraEvent } from './intents.ts';
export { publicWatches, removeWatch } from './watch.ts';

export const extraTools: HelenTool[] = [watchTool, studyTool, studyOkTool, expensesTool, birthdayTool, weatherTool, arriveTool, intentTool];

/** Safe to call as often as wanted: each thing is marked before it is told. One failing does not stop the other. */
export async function tickExtras(ctx: ToolContext): Promise<void> {
  for (const tick of [tickBirthdays, tickWatches]) {
    try {
      await tick(ctx);
    } catch (error) {
      console.error('[helen] extras:', error instanceof Error ? error.message : 'unknown error');
    }
  }
}

const SKY = { sol: 'sol', nubes: 'nubes', lluvia: 'lluvia', tormenta: 'tormenta', nieve: 'nieve', niebla: 'niebla' };

/** A line about the weather and today's birthdays for the good morning; '' when there is nothing to say. */
export async function morningExtras(ctx: ToolContext): Promise<string> {
  const parts: string[] = [];
  const city = cityOf(ctx);
  if (city) {
    try {
      const { place, days } = await forecast(city, ctx);
      const day = days.find((d) => d.date === dayOf(ctx.now, ctx.timeZone)) ?? days[0]!;
      parts.push(`En ${place}, ${SKY[day.sky]} y de ${day.min} a ${day.max} grados${day.rain >= 45 ? ': coge paraguas' : ''}.`);
    } catch {
      // The morning goes on without weather.
    }
  }
  const today = dayOf(ctx.now, ctx.timeZone);
  const birthdays = upcoming(ctx, 0).filter(({ day }) => day === today);
  if (birthdays.length) parts.push(`Hoy cumple años ${birthdays.map(({ contact }) => contact.name).join(' y ')}.`);
  return parts.join(' ');
}
