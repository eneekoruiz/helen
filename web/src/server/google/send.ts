/** Sends exactly the draft he has on screen. The Gmail and WhatsApp module fills it in. */
import type { Draft } from '../../lib/contract.ts';
import { ToolError, type ToolContext } from '../tool.ts';

export async function sendDraft(_draft: Draft, _ctx: ToolContext): Promise<void> {
  throw new ToolError('Todavía no puedo enviarlo yo. Ábrelo en el correo o en WhatsApp, que ya va escrito.');
}
