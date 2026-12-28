/** Errands in the hidden document `errands` and the few moves each one can make. */
import type { Card, Errand, Slot } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { NO_PC } from '../docs.ts';
import { NO_INICIATIVA } from '../iniciativa.ts';
import { DAY } from '../time.ts';
import { ToolError, type Docs, type ToolContext } from '../tool.ts';

/** More than this and it is his turn. */
export const MAX_MESSAGES = 6;
export const LIFE = 5 * DAY;

/** An errand with what only the server needs to carry it on. */
export interface Gestion extends Errand {
  /** "una limpieza": what the appointment is for. */
  reason: string;
  /** Minutes. */
  duration: number;
  /** Messages she has sent and received. */
  sent: number;
  received: number;
  /** Ids of the replies already handled. */
  seen: string[];
  /** PC jobs of this errand. */
  jobs: string[];
  /** When each phone call was placed. */
  calls?: string[];
  /** What has been said on the call in progress. */
  talk?: Array<{ who: 'helen' | 'ellos'; text: string }>;
}

export interface ErrandsDoc {
  errands: Gestion[];
}
export const NONE: ErrandsDoc = { errands: [] };

const CLOSED = new Set<Errand['status']>(['done', 'failed', 'cancelled']);
export const isOpen = (errand: Pick<Errand, 'status'>): boolean => !CLOSED.has(errand.status);

/** Without the ones that went through the browser of his computer: Muse does that now. */
export const readErrands = (docs: Docs): Gestion[] => docs.read('errands', NONE).errands.filter(({ via }) => (via as string) !== 'navegador');

export function newErrand(data: Pick<Gestion, 'kind' | 'title' | 'via' | 'detail'> & Partial<Gestion>, now: Date): Gestion {
  return { id: newId(), status: 'active', reason: '', duration: 45, sent: 0, received: 0, seen: [], jobs: [], createdAt: now.toISOString(), updatedAt: now.toISOString(), ...data };
}

/** Keeps the open ones and the last closed ones. */
const prune = (errands: Gestion[]): Gestion[] => {
  const closed = errands.filter((e) => !isOpen(e)).slice(-30);
  return errands.filter((e) => isOpen(e) || closed.includes(e));
};

export async function addErrand(docs: Docs, errand: Gestion): Promise<Gestion> {
  await docs.update('errands', NONE, ({ errands }) => {
    if (errands.filter(isOpen).length >= 10) throw new ToolError('Ya hay diez gestiones a medias. Cierra o cancela alguna antes.');
    return { errands: prune([...errands, errand]) };
  });
  return errand;
}

/**
 * Changes an open errand. A closed one stays as it is, whatever arrives late. `change` returns null to leave it.
 * Answers the errand as saved, or null when nothing was done.
 */
export async function changeErrand(docs: Docs, id: string, now: Date, change: (errand: Gestion) => Partial<Gestion> | null): Promise<Gestion | null> {
  let saved: Gestion | null = null;
  await docs.update('errands', NONE, (doc) => {
    saved = null;
    return {
      errands: doc.errands.map((errand) => {
        if (errand.id !== id || !isOpen(errand)) return errand;
        const patch = change(errand);
        return patch ? (saved = { ...errand, ...patch, updatedAt: now.toISOString() }) : errand;
      }),
    };
  });
  return saved;
}

export const expired = (errand: Gestion, now: Date): boolean => now.getTime() - Date.parse(errand.createdAt) > LIFE;

/** Closes what nobody has settled in five days. */
export async function expireErrands(docs: Docs, now: Date): Promise<Gestion[]> {
  const gone: Gestion[] = [];
  for (const errand of readErrands(docs).filter((e) => isOpen(e) && expired(e, now))) {
    const closed = await changeErrand(docs, errand.id, now, () => ({ status: 'failed', detail: 'Han pasado cinco días sin cerrarlo y la he dejado.' }));
    if (closed) gone.push(closed);
  }
  return gone;
}

/** What goes on screen: without the machinery. */
export function errandCard({ reason: _r, duration: _d, sent: _s, received: _v, seen: _n, jobs: _j, calls: _c, talk: _t, ...errand }: Gestion): Extract<Card, { kind: 'errand' }> {
  return { kind: 'errand', errand };
}

/** Drops an errand and takes back what no computer has picked up yet. */
export async function cancelErrand(ctx: ToolContext, id: string): Promise<Gestion | null> {
  const errand = await changeErrand(ctx.docs, id, ctx.now, () => ({ status: 'cancelled', detail: 'Lo has cancelado tú.' }));
  if (errand?.jobs.length) {
    await ctx.docs.update('pc', NO_PC, (doc) => ({ ...doc, jobs: doc.jobs.filter((job) => !errand.jobs.includes(job.id)) }));
    // What Muse has not picked up yet, too.
    await ctx.docs.update('iniciativa', NO_INICIATIVA, (doc) => ({ ...doc, helenQueue: (doc.helenQueue ?? []).filter((one) => !errand.jobs.includes(one.id)) }));
  }
  return errand;
}

export const futureSlots = (slots: Slot[], now: Date, duration: number): Slot[] =>
  slots.filter((slot) => Date.parse(slot.end) - duration * 60_000 > now.getTime());
