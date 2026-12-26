/**
 * Búnker en la nube: checkpoint de conversación y sesiones para seguir en otro
 * dispositivo si un ordenador se apaga. Vive en el documento oculto `bunker`,
 * cifrado como el resto de documentos de Helen; no viaja texto en claro fuera.
 */
import { addCheckpoint, addClip, latestCheckpoint, liveClips, NO_BUNKER, restoreBrief, type BunkerCheckpoint, type BunkerDoc, type ClipItem } from '../lib/bunker.ts';
import type { PcState } from '../lib/contract.ts';
import { heartbeat } from '../lib/bunker.ts';
import type { Docs } from './tool.ts';

export const readBunker = (docs: Docs): BunkerDoc => docs.read('bunker', NO_BUNKER);

export async function saveCheckpoint(docs: Docs, checkpoint: BunkerCheckpoint): Promise<BunkerDoc> {
  return docs.update('bunker', NO_BUNKER, (doc) => addCheckpoint(doc, checkpoint), true);
}

/** Brief de relevo del último checkpoint, o null si aún no hay búnker. */
export function bunkerBrief(docs: Docs): string | null {
  const latest = latestCheckpoint(readBunker(docs));
  return latest ? restoreBrief(latest) : null;
}

/** Estado de cada PC para la orquestadora: quién está, quién dudoso y quién cayó. */
export function deviceHeartbeats(devices: PcState[], now: Date): Array<{ id: string; name: string; heartbeat: ReturnType<typeof heartbeat>; at: string | null }> {
  return devices.map((device) => ({ id: device.id, name: device.name, heartbeat: heartbeat(device.at, now), at: device.at }));
}

/** Portapapeles compartido: vive en el mismo documento cifrado, con caducidad de 30 min. */
export async function pushClip(docs: Docs, item: Omit<ClipItem, 'until'>): Promise<ClipItem[]> {
  const doc = await docs.update('bunker', NO_BUNKER, (current) => ({ ...current, clips: addClip(current.clips ?? [], item) }), true);
  return doc.clips ?? [];
}

export const pullClips = (docs: Docs, now: Date): ClipItem[] => liveClips(readBunker(docs).clips ?? [], now);
