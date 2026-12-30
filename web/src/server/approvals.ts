/**
 * What waits for his yes because somebody else asked for it: an outside agent he has let in, like Muse. One inbox for
 * all of it: who asks, exactly what would be done, until when, what he said and how it ended. Only he decides, from his
 * own session or his Telegram. Whoever asked can look at its own, and nothing else.
 */
import type { Approval } from '../lib/contract.ts';
import { capError } from './capabilities.ts';
import type { Context } from './context.ts';
import { canonical, newId, same, sign } from './crypto.ts';
import { failed, plain } from './think.ts';
import { HOUR, MINUTE } from './time.ts';
import { ToolError, type Ask } from './tool.ts';
import { runApproved } from './tools/index.ts';

type Run = Ask['run'];
/** The agent key he made: its id and the name he gave it. */
export interface Asker {
  id: string;
  name: string;
}

interface Stored extends Omit<Approval, 'by'> {
  by: Asker;
  run: Run;
  /** What has to be put away when he says no. */
  no?: Run;
  /** It goes on in one of his computers: the job that brings how it ends. */
  job?: string;
  sign: string;
}
export interface ApprovalsDoc {
  list: Stored[];
}
export const NO_APPROVALS: ApprovalsDoc = { list: [] };

/** What would be run, or has been, and the job of his computer where it goes on. Only for the server. */
export const behind = (docs: Context['docs'], id: string): Pick<Stored, 'run' | 'job'> | undefined => docs.read('approvals', NO_APPROVALS).list.find((one) => one.id === id);

const KEEP = 100;
/** One agent cannot bury him in questions. */
const MAX_WAITING = 20;
/** Began and never told how it ended: the server went off half way. */
const STUCK = 5 * MINUTE;
/** A computer has until then to turn on, do it and say so. */
const STUCK_JOB = 36 * HOUR;
/** How much of what a command says is kept for whoever asked for it. */
const LONG = 3000;

const signature = ({ id, by, until, run, no }: Pick<Stored, 'id' | 'by' | 'until' | 'run' | 'no'>, account: string): string => sign('approval', canonical([account, id, by.id, until, run, no ?? null]));

const statusOf = ({ status, until, decidedAt, job }: Stored, now: Date): Approval['status'] =>
  status === 'pending' && until <= now.toISOString() ? 'expired' : status === 'running' && now.getTime() - Date.parse(decidedAt!) > (job ? STUCK_JOB : STUCK) ? 'failed' : status;

/** What he and whoever asked may see. What would be run stays here. */
export function view(one: Stored, now: Date): Approval {
  const { run: _, no: _1, sign: _2, job: _3, by, ...rest } = one;
  const status = statusOf(one, now);
  return { ...rest, by: by.name, status, ...(status === 'expired' ? { changedAt: one.until } : {}), ...(status === 'failed' && !rest.result ? { result: 'Se cortó a medias: no sé si llegó a hacerse.' } : {}) };
}

/** The newest first. `by`: only what that agent has asked for. */
export const readApprovals = (ctx: Pick<Context, 'docs' | 'now'>, by?: string): Approval[] =>
  ctx.docs.read('approvals', NO_APPROVALS).list.filter((one) => !by || one.by.id === by).toReversed().map((one) => view(one, ctx.now));

/** Leaves it for him and tells him. Asking twice for the same thing while it waits is the same question. */
export async function ask(ctx: Context, by: Asker, { question, detail, confirm, cancel, run, minutes }: Ask, no?: Run): Promise<Approval> {
  const id = newId();
  const until = new Date(ctx.now.getTime() + (minutes ?? 24 * 60) * MINUTE).toISOString();
  const base = { id, by, until, run, ...(no ? { no } : {}) };
  let kept: Stored = { ...base, at: ctx.now.toISOString(), question: question.slice(0, 300), ...(detail ? { detail: detail.slice(0, 2000) } : {}), confirm, cancel, status: 'pending', changedAt: ctx.now.toISOString(), sign: signature(base, ctx.store.accountId) };
  let fresh = true;
  await ctx.docs.update('approvals', NO_APPROVALS, (doc) => {
    const waiting = doc.list.filter((one) => one.by.id === by.id && statusOf(one, ctx.now) === 'pending');
    const before = waiting.find((one) => canonical(one.run) === canonical(run));
    fresh = !before;
    if (before) {
      kept = before;
      return doc;
    }
    if (waiting.length >= MAX_WAITING) throw capError(429, 'limit_exceeded', `Ya hay ${MAX_WAITING} cosas esperando el sí de Eneko. Espera a que las mire.`);
    return { list: [...doc.list, kept].slice(-KEEP) };
  });
  if (fresh)
    await ctx.notify({
      id: `approval-${id}`,
      title: `${by.name} te pide permiso`,
      text: [kept.question, kept.detail].filter(Boolean).join('\n').slice(0, 900),
      buttons: [{ label: confirm, act: { action: 'approval', id, ok: true } }, { label: cancel, act: { action: 'approval', id, ok: false } }],
      sensitive: true,
    });
  return view(kept, ctx.now);
}

/** His answer. It is used up before it runs, so a second tap finds nothing. */
export async function decide(ctx: Context, id: string, ok: boolean): Promise<Approval> {
  let mine: Stored | undefined;
  let found: Stored | undefined;
  await ctx.docs.update('approvals', NO_APPROVALS, (doc) => {
    mine = undefined;
    return {
      list: doc.list.map((one) => {
        if (one.id !== id) return one;
        found = one;
        if (statusOf(one, ctx.now) !== 'pending' || !same(one.sign, signature(one, ctx.store.accountId))) return one;
        return (mine = { ...one, status: ok ? 'running' : 'denied', decidedAt: ctx.now.toISOString(), changedAt: ctx.now.toISOString() });
      }),
    };
  });
  if (!mine) throw new ToolError(!found ? 'Eso ya no está en la lista.' : statusOf(found, ctx.now) === 'expired' ? 'Se ha pasado el plazo: que te lo pida otra vez.' : 'A eso ya le habías contestado.');
  const { run, no, by } = mine;
  if (!ok) {
    if (no) await runApproved(no, ctx);
    return view(mine, ctx.now);
  }
  const outcome = await runApproved(run, { ...ctx, behalf: by.name });
  const bad = failed(outcome);
  // It needs something else from him: that is another question, and this one has already been answered.
  if (outcome.ask) await ask(ctx, by, outcome.ask);
  const result = (bad ? (outcome.result as { error: string }).error : outcome.done || plain(outcome.cards ?? [], ctx) || (outcome.ask ? 'Falta otro paso: te lo he preguntado aparte.' : 'Hecho.')).slice(0, 500);
  const done: Stored = { ...mine, ...(outcome.job && !bad ? { job: outcome.job } : { status: bad ? 'failed' : 'done' }), result, changedAt: new Date().toISOString() };
  await ctx.docs.update('approvals', NO_APPROVALS, (doc) => ({ list: doc.list.map((one) => (one.id === id ? done : one)) }));
  if (bad) throw new ToolError(result);
  return view(done, ctx.now);
}

/** What went on in one of his computers has ended: whoever asked for it reads how in its request. */
export async function finishApproval(ctx: Pick<Context, 'docs'>, over: Array<{ id: string; ok: boolean; output: string }>): Promise<void> {
  const endOf = ({ job }: Stored) => (job ? over.find(({ id }) => id === job) : undefined);
  if (!ctx.docs.read('approvals', NO_APPROVALS).list.some(endOf)) return;
  await ctx.docs.update('approvals', NO_APPROVALS, (doc) => ({
    list: doc.list.map((one) => {
      const end = endOf(one);
      return end ? { ...one, status: end.ok ? ('done' as const) : ('failed' as const), result: end.output.slice(0, LONG), changedAt: new Date().toISOString() } : one;
    }),
  }));
}

/** Whoever asked no longer wants it. */
export async function withdraw(ctx: Context, id: string, by: string): Promise<Approval> {
  let mine: Stored | undefined;
  await ctx.docs.update('approvals', NO_APPROVALS, (doc) => {
    mine = undefined;
    return { list: doc.list.map((one) => (one.id === id && one.by.id === by && statusOf(one, ctx.now) === 'pending' ? (mine = { ...one, status: 'denied', decidedAt: ctx.now.toISOString(), changedAt: ctx.now.toISOString(), withdrawn: true, result: 'Lo ha retirado quien lo pidió.' }) : one)) };
  });
  if (!mine) throw capError(404, 'approval_not_found', 'Esa petición no existe o ya está contestada.');
  if (mine.no) await runApproved(mine.no, ctx);
  return view(mine, ctx.now);
}
