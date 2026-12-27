/** What it takes to go on from another device: how his AI conversations were, and the shared clipboard. Sealed like the rest of his data. */
import { addCheckpoint, addClip, clipHasSecret, heartbeat, latestCheckpoint, liveClips, NO_BUNKER, restoreBrief, type BunkerDoc, type ClipItem } from '../lib/bunker.ts';
import type { AgentSession, PcState } from '../lib/contract.ts';
import { inTurn } from '../lib/sessions.ts';
import type { Context } from './context.ts';
import { HOUR } from './time.ts';
import { ToolError, type Docs } from './tool.ts';

export const readBunker = (docs: Docs): BunkerDoc => docs.read('bunker', NO_BUNKER);

/** Something has changed in one of them: this is how they all are now. The ones that ended long ago are not worth going on with. */
export async function keepCheckpoint(ctx: Context): Promise<void> {
  const devices = ctx.pc.state();
  const home = new Map(devices.flatMap(({ name, sessions }) => sessions.map(({ id }) => [id, name] as const)));
  const alive = devices.flatMap(({ sessions }) => sessions).filter(({ why, updatedAt }) => why !== 'done' || ctx.now.getTime() - Date.parse(updatedAt) < 12 * HOUR);
  const sessions = inTurn(alive).map(({ id, agent, project, goal, last, state, why, ask, left, updatedAt }) => ({ id, agent, project, goal, last, state, updatedAt, device: home.get(id)!, ...(why ? { why } : {}), ...(ask ? { ask } : {}), ...(left ? { left } : {}) }));
  const at = ctx.now.toISOString();
  await ctx.docs.update('bunker', NO_BUNKER, (doc) => addCheckpoint(doc, { id: at.slice(0, 13), at, sessions }), true);
}

/** What says that something has changed in them, and not only their last words. */
export const howAll = (sessions: AgentSession[] = []): string => JSON.stringify(sessions.map(({ id, state, why, permission }) => [id, state, why, permission]).toSorted());

export function bunkerView(docs: Docs): { at: string; sessions: number; brief: string } | null {
  const latest = latestCheckpoint(readBunker(docs));
  return latest?.sessions.length ? { at: latest.at, sessions: latest.sessions.length, brief: restoreBrief(latest) } : null;
}

export const deviceHeartbeats = (devices: PcState[], now: Date): Array<{ id: string; name: string; heartbeat: ReturnType<typeof heartbeat>; at: string | null }> =>
  devices.map(({ id, name, at }) => ({ id, name, heartbeat: heartbeat(at, now), at }));

export async function pushClip(docs: Docs, item: Omit<ClipItem, 'until'>): Promise<ClipItem[]> {
  if (clipHasSecret(item.text)) throw new ToolError('Eso parece una contraseña o una clave: no viaja por el portapapeles compartido.');
  const doc = await docs.update('bunker', NO_BUNKER, (current) => ({ ...current, clips: addClip(current.clips ?? [], item) }), true);
  return doc.clips ?? [];
}

export const dropClip = async (docs: Docs, id: string): Promise<void> => void (await docs.update('bunker', NO_BUNKER, (doc) => ({ ...doc, clips: doc.clips?.filter((one) => one.id !== id) }), true));

export const pullClips = (docs: Docs, now: Date): ClipItem[] => liveClips(readBunker(docs).clips ?? [], now);
