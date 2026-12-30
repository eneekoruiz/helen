/** What has been run in the terminal of one of his computers: whose idea it was, how it went and what it said. */
import type { PcReport, PcState, TerminalRun } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { NO_PC } from './docs.ts';
import { ToolError, type Docs, type ToolContext } from './tool.ts';

/** How it is comes from its job while there is one: only how it begins and how it ends is written here. */
export type Kept = Omit<TerminalRun, 'status'> & { ok?: boolean };
export interface TerminalDoc {
  runs: Kept[];
}
export const NO_TERMINAL: TerminalDoc = { runs: [] };
const KEEP = 30;

/** The newest first. */
export function readRuns(docs: Docs): TerminalRun[] {
  const { jobs } = docs.read('pc', NO_PC);
  return docs
    .read('terminal', NO_TERMINAL)
    .runs.map(({ ok, ...run }): TerminalRun => {
      const job = jobs.find(({ id }) => id === run.id);
      return { ...run, status: run.endedAt ? (ok ? 'done' : 'failed') : job ? (job.sentAt ? 'running' : 'waiting') : 'lost' };
    })
    .toReversed();
}

/** Why a command cannot go to his terminal, if it cannot. What he would not see whole, and as it is, is not run. */
export const commandProblem = (target: PcState, command: string): string | null =>
  !command
    ? '¿Qué comando ejecuto?'
    : !target.can.includes('terminal')
      ? `${target.name} no deja usar su terminal: al conectarlo hay que contestar «Todo» con «helen conectar».`
      : /[^\P{C}\n\t]/u.test(command)
        ? 'Ese comando lleva caracteres que no se ven y no lo ejecuto. Escríbelo sin ellos.'
        : null;

/** `tell`: he is not going to stay looking at it. */
export async function runIn(ctx: Pick<ToolContext, 'docs' | 'now' | 'behalf' | 'pc'>, target: PcState, command: string, tell = false): Promise<TerminalRun> {
  const problem = commandProblem(target, command);
  if (problem) throw new ToolError(problem);
  const id = await ctx.pc.enqueue({ kind: 'terminal', command }, { device: target.id, tell });
  const run: Kept = { id, at: ctx.now.toISOString(), by: ctx.behalf ?? 'Tú', where: target.name, command };
  await ctx.docs.update('terminal', NO_TERMINAL, ({ runs }) => ({ runs: [...runs, run].slice(-KEEP) }), true);
  return { ...run, status: 'waiting' };
}

type End = { id: string; ok: boolean; output: string };
/** The ones that had not ended before, as they are now. */
async function end(ctx: Pick<ToolContext, 'docs' | 'now'>, ends: End[]): Promise<Kept[]> {
  const over: Kept[] = [];
  if (ends.length)
    await ctx.docs.update('terminal', NO_TERMINAL, ({ runs }) => {
      over.length = 0;
      return {
        runs: runs.map((run) => {
          const how = run.endedAt ? undefined : ends.find(({ id }) => id === run.id);
          if (!how) return run;
          over.push({ ...run, ok: how.ok, output: how.output, endedAt: ctx.now.toISOString() });
          return over.at(-1)!;
        }),
      };
    });
  return over;
}

/** He no longer wants it: it is taken back, or that computer stops it and says so. */
export async function stopRun(ctx: Context, id: string): Promise<void> {
  if ((await ctx.pc.cancel(id)) === 'gone') await end(ctx, [{ id, ok: false, output: 'Quitado antes de empezar.' }]);
}

/**
 * What a computer has just answered (`back`), and with what nobody is going to answer any more, all that has ended
 * (`over`). An answer is good even when its job had been given up: that computer only had no connection.
 */
export async function endRuns(
  ctx: Pick<ToolContext, 'docs' | 'now'>,
  results: NonNullable<PcReport['results']>,
  { late, unsure }: { late: Array<{ id: string }>; unsure: Array<{ id: string }> },
): Promise<{ over: End[]; back: Kept[] }> {
  const open = new Set(ctx.docs.read('terminal', NO_TERMINAL).runs.flatMap(({ id, endedAt }) => (endedAt ? [] : [id])));
  const mine = (list: Array<{ id: string }>, output: string) => list.filter(({ id }) => open.has(id)).map(({ id }) => ({ id, ok: false, output }));
  const answered = results.filter(({ job }) => open.has(job)).map(({ job, ok, output, message }) => ({ id: job, ok, output: output || message || '' }));
  const ended = [...answered, ...mine(late, 'No se encendió a tiempo, así que no se ha hecho.')];
  const over = await end(ctx, ended);
  return {
    over: [...ended, ...mine(unsure, 'Se apagó o se quedó sin conexión a medias: no sé si llegó a hacerse.')],
    back: over.filter(({ id }) => answered.some((one) => one.id === id)),
  };
}
