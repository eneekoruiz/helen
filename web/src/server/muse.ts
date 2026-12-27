/**
 * The way out to Muse, the assistant with his accounts connected: a list that she reads with her key and closes with what
 * came out of it (`/api/agent/v2/local/state` and `/local/queue/answer`, docs/AGENT-API.md). If she has no key, or has
 * stopped coming for it, nothing is left here pretending that somebody is going to do it.
 */
import { DEFAULT_PERMISSIONS, type HelenQueueItem, type RunPermissions } from '../lib/iniciativa.ts';
import { newId } from './crypto.ts';
import { NO_INICIATIVA } from './iniciativa.ts';
import { agentKeyProblem, listKeys } from './keys.ts';
import { DAY, sayWhen } from './time.ts';
import { ToolError, type ToolContext } from './tool.ts';

/** Without coming for this long, she is not looking at the list. */
const AWAY = 2 * DAY;

/** Whether Muse has a key that can read the list and close it, and when she last came. */
export function museLink({ docs, now }: Pick<ToolContext, 'docs' | 'now'>): { on: boolean; seen?: string } {
  const seen = listKeys(docs)
    .filter((key) => !key.person && !agentKeyProblem(key, now) && ['local:read', 'jobs:write'].every((scope) => key.scopes?.some((one) => one === scope)))
    .flatMap(({ lastUsedAt }) => lastUsedAt ?? [])
    .sort()
    .at(-1);
  return { on: Boolean(seen && now.getTime() - Date.parse(seen) < AWAY), ...(seen ? { seen } : {}) };
}

/** Leaves something on her list. `errand`: the one that is told what she answers. */
export async function toMuse(ctx: ToolContext, what: string, more: { errand?: string; permissions?: RunPermissions } = {}): Promise<HelenQueueItem> {
  const { on, seen } = museLink(ctx);
  if (!on) throw new ToolError(`${seen ? `Muse no viene a por encargos desde ${sayWhen(seen, false, ctx.now, ctx.timeZone)}` : 'Muse todavía no está conectada conmigo'}. Pídeselo tú a ella: «${what}»`);
  const item: HelenQueueItem = {
    id: newId(),
    what: what.slice(0, 2000),
    permissions: more.permissions ?? { ...DEFAULT_PERMISSIONS, escribir: true, red: true, gastarPublicarLlamar: false },
    ...(more.errand ? { errand: more.errand } : {}),
    at: ctx.now.toISOString(),
    status: 'pendiente',
  };
  await ctx.docs.update('iniciativa', NO_INICIATIVA, (doc) => ({ ...doc, helenQueue: [...(doc.helenQueue ?? []), item].slice(-60) }));
  return item;
}
