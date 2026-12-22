/**
 * Extras: pages she watches, expenses, birthdays, the weather, places… This is where the rest of the server calls them;
 * the extras module fills it in.
 */
import type { HelenTool, ToolContext } from '../tool.ts';

export const extrasTools: HelenTool[] = [];

/** One beat of the clock: look at what is due and tell him with `ctx.notify`. Cheap when nothing is. */
export async function tickExtras(_ctx: ToolContext): Promise<void> {}

/** Sentences to add to the good morning or to the end of the day: the weather, a birthday… */
export async function briefing(_ctx: ToolContext, _when: 'manana' | 'noche'): Promise<string[]> {
  return [];
}
