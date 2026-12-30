/** Which computer does each job and which agent, decided by rules that can be read and tested. */
import type { AgentName, AgentPolicy, PcState } from '../lib/contract.ts';
import type { StoredJob } from './docs.ts';
import { HOUR, MINUTE, sayWhen } from './time.ts';

export { AGENTS } from '../lib/sessions.ts';

// ---------------------------------------------------------------- agents

export type Purpose = 'mantenimiento' | 'desarrollo' | 'dificil';
type Rules = Pick<AgentPolicy, 'maintenance' | 'reserve'>;

export interface Choice {
  agent: AgentName;
  /** Nobody has enough quota: better to wait for this one to get it back. */
  runAt?: 'quota';
  /** % free in its tightest window. Null when no computer has told. */
  free: number | null;
  /** The reason, to finish a sentence: "Elijo Codex: …". */
  why: string;
}

/** What an agent has left, by its tightest window on any computer. A window that has already been renewed counts as new. */
export function quotaOf(devices: PcState[], agent: AgentName, now: Date): { free: number; back: string | null } | null {
  const windows = devices
    .flatMap(({ quotas }) => quotas)
    .filter((quota) => quota.agent === agent && quota.usedPercent !== null)
    .map(({ usedPercent, resetsAt }) => ({ free: resetsAt && new Date(resetsAt) <= now ? 100 : Math.max(0, 100 - usedPercent!), back: resetsAt }));
  return windows.sort((a, b) => a.free - b.free)[0] ?? null;
}

const HARD: AgentName[] = ['claude', 'codex', 'antigravity', 'opencode'];

export function chooseAgent(purpose: Purpose, devices: PcState[], now: Date, policy: Rules, timeZone: string): Choice {
  const known = HARD.flatMap((agent) => {
    const quota = quotaOf(devices, agent, now);
    return quota ? [{ agent, ...quota }] : [];
  });
  type Known = (typeof known)[number];
  const wait = ({ agent, free, back }: Known, why: string): Choice => ({ agent, runAt: 'quota', free, why: `${why}${back ? `; vuelve ${sayWhen(back, false, now, timeZone)}` : ''}` });

  if (purpose === 'mantenimiento' && policy.maintenance !== 'auto') {
    const agent = policy.maintenance;
    const quota = known.find((item) => item.agent === agent);
    if (quota && quota.free < policy.reserve) return wait(quota, `es quien lleva tu mantenimiento, pero solo le queda un ${quota.free} %`);
    return { agent, free: quota?.free ?? null, why: 'es quien lleva tu mantenimiento' };
  }
  const enough = known.filter(({ free }) => free >= policy.reserve);
  if (!enough.length) {
    const first = [...known].sort((a, b) => (a.back ?? '9').localeCompare(b.back ?? '9'))[0];
    if (!first) return { agent: 'claude', free: null, why: 'ningún ordenador me ha dicho cuánta cuota queda' };
    return wait(first, `ninguno llega al ${policy.reserve} % de cuota libre`);
  }
  if (purpose === 'dificil') {
    const best = HARD.flatMap((agent) => enough.filter((item) => item.agent === agent))[0]!;
    return { agent: best.agent, free: best.free, why: `para algo difícil es el mejor de los que tienen cuota, le queda un ${best.free} %` };
  }
  // What is not spent before a window is renewed is lost: those go first.
  const worth = ({ free, back }: Known) => free + (back && new Date(back).getTime() - now.getTime() < 12 * HOUR ? 15 : 0);
  const last = ({ agent }: Known) => Number(purpose === 'mantenimiento' && agent === 'claude');
  const [best] = [...enough].sort((a, b) => last(a) - last(b) || worth(b) - worth(a));
  const spared = purpose === 'mantenimiento' && best!.agent !== 'claude' ? ' y así no gastas Claude' : '';
  return { agent: best!.agent, free: best!.free, why: enough.length > 1 ? `le queda un ${best!.free} % de cuota${spared}` : `es el único con cuota de sobra, un ${best!.free} %` };
}

// ---------------------------------------------------------------- computers

export function canDo(job: StoredJob, device: PcState): boolean {
  if (job.tried?.includes(device.id)) return false;
  switch (job.kind) {
    case 'queue':
      // A conversation only goes on where it lives.
      if (job.resume) return device.sessions.some(({ id }) => id === job.resume);
      return job.project ? device.projects.includes(job.project) : device.projects.length > 0;
    case 'permission':
      return device.sessions.some(({ permission }) => permission === job.request);
    case 'cancel':
      return device.tasks.some(({ id }) => id === job.taskId);
    case 'do':
      return device.can.includes(job.action);
    case 'file':
      return true;
    case 'terminal':
      return device.can.includes('terminal');
  }
}

/** The one that is on, can do it and has less to do. Null: it waits for the first that can. */
export function chooseDevice(job: StoredJob, devices: PcState[]): PcState | null {
  const cost = ({ tasks, load, quotas, always }: PcState): number =>
    tasks.filter(({ status }) => status === 'running').length * 25 +
    (load?.cpu ?? 0) / 2 +
    (load?.battery && !load.battery.charging && load.battery.percent <= 30 ? 100 : 0) +
    (job.kind === 'queue' && !quotas.some(({ agent }) => agent === job.agent) ? 50 : 0) -
    (job.kind === 'queue' && always ? 40 : 0);
  return devices.filter((device) => device.online && canDo(job, device)).sort((a, b) => cost(a) - cost(b))[0] ?? null;
}

/** OpenCode has no queue of its own there: that computer runs it as it comes, like a command. */
const isOpenCode = (job: StoredJob): job is Extract<StoredJob, { kind: 'queue' }> => job.kind === 'queue' && job.agent === 'opencode';
/** It runs in that computer with nothing in between, and only that one can stop it. */
export const runsThere = (job: StoredJob): boolean => Boolean(job.sentAt) && (job.kind === 'terminal' || isOpenCode(job));
/** When it can go out. OpenCode begins as soon as it arrives, so its hour is waited for here. */
export const startsAt = (job: StoredJob): number => (isOpenCode(job) && !job.sentAt && job.runAt !== 'quota' ? Date.parse(job.runAt) : 0);

/** Something that reaches other people or the outside is never done twice by mistake. */
const ONCE = new Set<StoredJob['kind']>(['do', 'permission']);
/** "Sube el volumen" makes no sense ten minutes later, and a command, the next day. */
const lasts = (job: StoredJob): number => (job.kind === 'do' || job.kind === 'permission' ? 5 * MINUTE : job.kind === 'terminal' ? 12 * HOUR : runsThere(job) ? 24 * HOUR : Infinity);
const expires = (job: StoredJob): number => Date.parse(job.sentAt ?? job.createdAt) + lasts(job);

/** Until when the jobs can be left alone. 0: one is under way, or a computer that is on is about to take it. */
export const settled = (jobs: StoredJob[], devices: PcState[]): number =>
  Math.min(
    ...jobs.map((job) => {
      if (devices.some(({ id, online }) => id === job.device && online)) return startsAt(job);
      if (runsThere(job)) return expires(job);
      return job.sentAt ? 0 : !job.fixed && chooseDevice(job, devices) ? startsAt(job) : expires(job);
    }),
  );

export interface Shared {
  jobs: StoredJob[];
  /** Handed to a computer that went off: nobody knows whether they were done. */
  unsure: StoredJob[];
  /** Too late to do them. */
  late: StoredJob[];
}

/**
 * Gives every job to a computer, and takes back those of the ones that have gone off. What a computer runs itself is not
 * taken back: it wrote it down before beginning, so when it is on again it says how it went and does not repeat it.
 */
export function share(jobs: StoredJob[], devices: PcState[], now: Date): Shared {
  const out: Shared = { jobs: [], unsure: [], late: [] };
  for (const job of jobs) {
    const { sentAt: _, device: before, ...fresh } = job;
    const old = now.getTime() > expires(job);
    if (devices.some(({ id, online }) => id === before && online) || (runsThere(job) && !old)) out.jobs.push(job);
    else if (job.sentAt && (ONCE.has(job.kind) || runsThere(job))) out.unsure.push(job);
    else if (old) out.late.push(job);
    else {
      const device = job.fixed ? before : chooseDevice(job, devices)?.id;
      out.jobs.push({ ...fresh, ...(device ? { device } : {}) } as StoredJob);
    }
  }
  return out;
}
