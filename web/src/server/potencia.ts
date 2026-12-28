/** How hard his computers may work: all of it while he is out, without being noticed when he is at home, and as quiet as they can while he sleeps. */
import { perfRules, type PerfMode, type PerfSwitch } from '../lib/bunker.ts';
import type { Context } from './context.ts';
import { NO_PC } from './docs.ts';
import { asleep } from './notices.ts';
import { FACTORY, readQuiet } from './settings.ts';
import { presence } from './spots.ts';
import { addDays, dayOf, instant } from './time.ts';

export function perfNow(ctx: Context): { manual: PerfSwitch; mode: PerfMode; why: string } {
  const manual = ctx.docs.read('settings', FACTORY).perf ?? 'auto';
  return { manual, ...perfRules(presence(ctx).where, asleep(ctx), manual) };
}

export async function setPerf(ctx: Context, manual: PerfSwitch): Promise<ReturnType<typeof perfNow>> {
  await ctx.docs.update('settings', FACTORY, ({ perf: _, ...doc }) => (manual === 'auto' ? doc : { ...doc, perf: manual }));
  await tickPerf(ctx);
  return perfNow(ctx);
}

const able = (ctx: Context) => ctx.pc.state().filter(({ online, can }) => online && can.includes('power'));

/** Part of the heartbeat. A computer is told once each time it changes; what is off is told when it comes back. */
export async function tickPerf(ctx: Context): Promise<void> {
  const { mode } = perfNow(ctx);
  const told = ctx.docs.read('pc', NO_PC).power ?? {};
  for (const { id } of able(ctx).filter((device) => told[device.id] !== mode)) {
    await ctx.docs.update('pc', NO_PC, (doc) => ({ ...doc, power: { ...doc.power, [id]: mode } }));
    await ctx.pc.control(id, 'power', mode);
  }
}

/** When his quiet hours begin or end, if that changes something. */
export function nextPerf(ctx: Context): number[] {
  if (perfNow(ctx).manual !== 'auto' || !able(ctx).length) return [];
  const { from, to } = readQuiet(ctx.docs);
  const today = dayOf(ctx.now, ctx.timeZone);
  return [today, addDays(today, 1)].flatMap((day) => [from, to].map((clock) => instant(day, Number(clock.slice(0, 2)), Number(clock.slice(3, 5)), ctx.timeZone).getTime()));
}
