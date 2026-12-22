/**
 * Errands: appointments, messages, groceries and websites Helen sorts out with someone else.
 * This is the hook the brain calls; the errands module fills it in.
 */
import type { PcReport } from '../../lib/contract.ts';
import type { HelenTool, ToolContext } from '../tool.ts';

export const gestionesTools: HelenTool[] = [];

/** WhatsApp replies the PC saw, only from the numbers of `watchedNumbers`. */
export async function handleErrandReply(_messages: NonNullable<PcReport['messages']>, _ctx: ToolContext): Promise<void> {}

/** Results of `whatsapp` and `browse` jobs. */
export async function handleErrandResult(_results: NonNullable<PcReport['results']>, _ctx: ToolContext): Promise<void> {}

/** Numbers (E.164) with an errand open, so the PC reports what they answer. */
export function watchedNumbers(_ctx: ToolContext): string[] {
  return [];
}
