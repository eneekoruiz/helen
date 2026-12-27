/**
 * The night shift (point 47), safely: Helen never applies code to herself. Once a night, between three and five:
 * - she writes down in each open failure what is known of it: the cause, where to look and what proves it is mended;
 * - if he has said so in «Fallos», the worst one goes to one of his AIs with quota to spare, on a computer that is on, as
 *   his button does: a branch and a PR that nobody merges. Only that counts as an attempt, and after three she stops.
 */
import { code, type Failure } from '../lib/failures.ts';
import type { Context } from './context.ts';
import { chooseAgent } from './devices.ts';
import { NO_FAILURES, hand, openOnes, readFailures } from './failures.ts';
import { FACTORY } from './settings.ts';
import { isOff } from './switches.ts';
import { NO_SUGGESTIONS } from './suggestions.ts';
import { dayOf, wall } from './time.ts';

const MOST = 3;
/** The same thing tried again and again does not mend anything. */
const TRIES = 3;

/** A diagnosis from what is already known, without asking the model: cause, where to look and what test proves it. */
export function diagnose(failure: Failure): string {
  const where = failure.tool ? `la herramienta ${failure.tool}` : failure.kind === 'latido' ? 'algo que hace sola' : 'la conversación';
  const cause = failure.why || failure.error?.message || 'causa aún sin saber: hay que reproducirlo primero';
  const proof = failure.test ? `probar en seco «${failure.test.said}» y que pida ${failure.test.want.map(({ tool }) => tool).join(' + ') || 'alguna herramienta'}` : 'escribir una prueba en web/tests que lo reproduzca con datos inventados';
  const tries = failure.night?.tries ?? 0;
  const stuck = tries >= TRIES ? ` Se lo he pasado ${tries} noches a tus IA y sigue abierto: ya no insisto, hay que mirar el diseño o decidirlo tú.` : '';
  return `${code(failure)} (${failure.count} ${failure.count === 1 ? 'vez' : 'veces'}): falla ${where}; ${cause}. Para arreglarlo: reproducirlo, ${proof} y abrir una PR sin fusionar.${stuck}`;
}

/** Part of the heartbeat. Nothing here asks the model. */
export async function nightShift(ctx: Context): Promise<void> {
  const { hh } = wall(ctx.now, ctx.timeZone);
  if (hh < 3 || hh >= 5 || isOff(ctx, 'noche')) return;
  const day = dayOf(ctx.now, ctx.timeZone);
  if (readFailures(ctx.docs).nightShift === day) return;
  let open: Failure[] = [];
  await ctx.docs.update('failures', NO_FAILURES, (doc) => {
    open = doc.nightShift === day ? [] : openOnes(doc.list).filter(({ status }) => status === 'abierto' || status === 'vuelto').sort((a, b) => b.count - a.count).slice(0, MOST);
    const at = ctx.now.toISOString();
    const seen = new Map(open.map((one) => [one.id, { ...one, night: { ...one.night, at, diagnosis: diagnose(one) } }]));
    return { ...doc, nightShift: day, list: doc.list.map((one) => seen.get(one.id) ?? one) };
  });
  // An older version left these among his ideas, one more every night.
  const copies = /^Encargo para Helen \(programadora\): Diagnóstico de F-/;
  if (ctx.docs.read('suggestions', NO_SUGGESTIONS).list.some(({ from, text }) => from === 'ellen' && copies.test(text)))
    await ctx.docs.update('suggestions', NO_SUGGESTIONS, (doc) => ({ ...doc, list: doc.list.filter(({ from, text }) => from !== 'ellen' || !copies.test(text)) }));
  await repair(ctx, open);
}

async function repair(ctx: Context, open: Failure[]): Promise<void> {
  const { nights, project } = readFailures(ctx.docs);
  const one = open.find(({ night }) => (night?.tries ?? 0) < TRIES);
  const devices = ctx.pc.state().filter(({ online }) => online);
  if (!nights || !project || !one || !devices.length) return;
  const { agent, runAt } = chooseAgent('dificil', devices, ctx.now, ctx.docs.read('settings', FACTORY).policy, ctx.timeZone);
  // Only what is left over: by day he needs it.
  if (runAt === 'quota') return;
  await hand(ctx, one.id, agent);
  await ctx.docs.update('failures', NO_FAILURES, (doc) => ({ ...doc, list: doc.list.map((item) => (item.id === one.id && item.night ? { ...item, night: { ...item.night, tries: (item.night.tries ?? 0) + 1 } } : item)) }));
}
