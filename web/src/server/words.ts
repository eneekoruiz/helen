/** Lists of his things said in a sentence. */
import type { CalendarItem, TaskItem } from '../lib/contract.ts';
import { clock } from './time.ts';
import type { ToolContext } from './tool.ts';

type Around = Pick<ToolContext, 'timeZone'>;

export const join = (items: string[]): string => new Intl.ListFormat('es').format(items);
/** Lower-case start for a title inside a sentence, unless it looks like a name. */
export const inline = (title: string): string => (/^\p{Lu}\p{Ll}+ \p{Ll}/u.test(title) ? title.charAt(0).toLowerCase() + title.slice(1) : title);
export const nameTask = (task: TaskItem, ctx: Around): string => `${inline(task.title)}${task.due && !task.allDay ? ` a las ${clock(new Date(task.due), ctx.timeZone)}` : ''}`;
export const nameEvent = (event: CalendarItem, ctx: Around): string => `${inline(event.title)}${event.allDay ? '' : ` a las ${clock(new Date(event.start), ctx.timeZone)}`}`;
/** The first ones, and how many more. */
export const some = (names: string[], max = 4): string => join([...names.slice(0, max), ...(names.length > max ? [`${names.length - max} más`] : [])]);
