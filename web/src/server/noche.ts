/**
 * The night shift (point 47), safely: Ellen never applies code to herself. At night, with quota to spare, she
 * prepares a diagnosis for each open failure and leaves the repair job for Helen, the external programmer, in
 * Sugerencias. Attempts are counted; after three nights without it closing, the diagnosis says so plainly.
 * Nothing is handed to a computer and nothing is merged from here: that still takes his tap (docs/FALLOS.md).
 */
import { code, type Failure } from '../lib/failures.ts';
import type { Context } from './context.ts';
import { NO_CHAT } from './docs.ts';
import { env } from './env.ts';
import { NO_FAILURES, openOnes, readFailures } from './failures.ts';
import { isOff } from './switches.ts';
import { suggest } from './suggestions.ts';
import { dayOf, wall } from './time.ts';
import { usedToday } from './think.ts';

const MOST = 3;

/** A diagnosis from what is already known, without asking the model: cause, where to look and what test proves it. */
export function diagnose(failure: Failure, attempts: number): string {
  const where = failure.tool ? `la herramienta ${failure.tool}` : failure.kind === 'latido' ? 'algo que hace sola' : 'la conversación';
  const cause = failure.why || failure.error?.message || 'causa aún sin saber: hay que reproducirlo primero';
  const proof = failure.test ? `probar en seco «${failure.test.said}» y que pida ${failure.test.want.map(({ tool }) => tool).join(' + ') || 'alguna herramienta'}` : 'escribir una prueba en web/tests que lo reproduzca con datos inventados';
  const stuck = attempts >= 3 ? ` Tras ${attempts} intentos sigue abierto: no insistir igual, revisar el diseño o preguntarle a Eneko.` : '';
  return `Diagnóstico de ${code(failure)} (${failure.count} ${failure.count === 1 ? 'vez' : 'veces'}): falla ${where}; ${cause}. Arreglo para Helen: reproducirlo, ${proof}, abrir PR sin fusionar.${stuck}`;
}

/** Part of the heartbeat: once a night, between three and five, only with budget left. */
export async function nightShift(ctx: Context): Promise<void> {
  const { hh } = wall(ctx.now, ctx.timeZone);
  if (hh < 3 || hh >= 5 || isOff(ctx, 'noche')) return;
  try {
    if (usedToday(ctx.docs.read('chat', NO_CHAT), ctx) > env.dailyTokens) return;
  } catch {
    return;
  }
  const day = dayOf(ctx.now, ctx.timeZone);
  if (readFailures(ctx.docs).nightShift === day) return;
  const open = openOnes(readFailures(ctx.docs).list).filter(({ status }) => status !== 'en_ello').slice(0, MOST);
  const at = ctx.now.toISOString();
  const prepared: Failure[] = [];
  await ctx.docs.update('failures', NO_FAILURES, (doc) => {
    if (doc.nightShift === day) return doc;
    const ids = new Set(open.map(({ id }) => id));
    return {
      ...doc,
      nightShift: day,
      list: doc.list.map((one) => {
        if (!ids.has(one.id)) return one;
        const attempts = (one.night?.attempts ?? 0) + 1;
        const next = { ...one, night: { at, attempts, diagnosis: diagnose(one, attempts) } };
        prepared.push(next);
        return next;
      }),
    };
  });
  // The job for Helen, where she and Eneko already look for work. Deduped by suggest() itself.
  for (const failure of prepared)
    await suggest(ctx, { text: `Encargo para Helen (programadora): ${failure.night!.diagnosis}`, from: 'ellen' }).catch(() => undefined);
}
