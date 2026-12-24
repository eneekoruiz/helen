/**
 * The extras. What the rest of the server hooks up:
 * `noticeIntents` when an agent finishes or a WhatsApp arrives, `intentNumbers` in `PcReply.watch`, `intentsFor` and
 * `arrivedAt` with each message of his, `morningExtras` in the good morning, `publicWatches` and `removeWatch` for the
 * screens. What the clock does goes in `BEATS`, in `tick.ts`.
 */
import { away } from '../team.ts';
import { dayOf } from '../time.ts';
import type { HelenTool, ToolContext } from '../tool.ts';
import { arriveTool } from './arrive.ts';
import { birthdayTool, upcoming } from './birthdays.ts';
import { freeTimeTool } from './freetime.ts';
import { intentTool } from './intents.ts';
import { linkTool } from './link.ts';
import { livesTool } from './lives.ts';
import { houseTool } from './house.ts';
import { outTool } from './out.ts';
import { studyOkTool, studyTool } from './study.ts';
import { watchTool } from './watch.ts';
import { cityOf, forecast, rainOnTheWayBack, weatherTool } from './weather.ts';

export { arrivedAt } from './arrive.ts';
export { intentNumbers, intentsFor, noticeIntents, type ExtraEvent } from './intents.ts';
export { publicWatches, removeWatch } from './watch.ts';

export const extraTools: HelenTool[] = [watchTool, studyTool, studyOkTool, birthdayTool, weatherTool, arriveTool, intentTool, linkTool, livesTool, freeTimeTool, houseTool, outTool];

const SKY = { sol: 'sol', nubes: 'nubes', lluvia: 'lluvia', tormenta: 'tormenta', nieve: 'nieve', niebla: 'niebla' };

/** A line about the weather and today's birthdays for the good morning; '' when there is nothing to say. */
export async function morningExtras(ctx: ToolContext): Promise<string> {
  const parts: string[] = [];
  const city = away(ctx, 'calle') ? null : cityOf(ctx);
  if (city) {
    try {
      const found = await forecast(city, ctx);
      const { place, days } = found;
      const day = days.find((d) => d.date === dayOf(ctx.now, ctx.timeZone)) ?? days[0]!;
      const back = day.rain >= 45 ? await rainOnTheWayBack(ctx, found) : null;
      const umbrella = back ? `: coge paraguas, que a la vuelta, sobre las ${back}, llueve` : day.rain >= 45 ? ': coge paraguas' : '';
      parts.push(`En ${place}, ${SKY[day.sky]} y de ${day.min} a ${day.max} grados${umbrella}.`);
    } catch {
      // The morning goes on without weather.
    }
  }
  const today = dayOf(ctx.now, ctx.timeZone);
  const birthdays = away(ctx, 'gente') ? [] : upcoming(ctx, 0).filter(({ day }) => day === today);
  if (birthdays.length) parts.push(`Hoy cumple años ${birthdays.map(({ contact }) => contact.name).join(' y ')}.`);
  return parts.join(' ');
}
