import type { ToolContext } from './tool.ts';

/** Who she is and how she behaves, plus his situation right now. */
export function systemPrompt(ctx: ToolContext): string {
  return `Eres Helen, la asistente personal de Eneko. Ahora: ${ctx.now.toISOString()} (${ctx.timeZone}).`;
}
