/**
 * The home computer goes off when he gets home. Eneko, 2027-01-01, for now:
 * «al llegar a casa en adelante» it is shut down, replacing the quiet pace
 * on arrival; on leaving it is not turned on (no verified way: Wake-on-LAN
 * is not on record for it). This is his standing consent for exactly this
 * action, so it does not ask each time — a manual «apagar» still does.
 *
 * Safeguards, all of them: only a precise home arrival (the purifier's
 * fence: 60 m in, 120 m out, accuracy never widening — `report` in
 * spots.ts decides, and the signal's word alone never counts); once per
 * arrival; never a computer guessed among several; never over work in
 * progress that can be seen (it waits, says so, and goes off when free
 * while he is still home); and ordered is not off — off is verified by
 * the computer disconnecting, and if it is still on line past the wait,
 * that is said once.
 */
import type { PcState } from '../lib/contract.ts';
import type { Context } from './context.ts';
import { NO_PC, type HomeOff } from './docs.ts';
import { presence } from './spots.ts';
import { MINUTE } from './time.ts';

/** His standing consent, on record: who, when and for what. Nothing else is covered by it. */
export const HOME_PC_OFF_CONSENT = {
  by: 'Eneko',
  at: '2027-01-01',
  what: 'apagar el PC de casa al llegar a casa de verdad (geovalla precisa), por ahora; al salir no encender',
} as const;

/** Ordered, then this long still on line with no shutdown waiting: it did not go off, and he is told. */
const VERIFY_WAIT = 10 * MINUTE;

const busy = (ctx: Context, pc: PcState): boolean =>
  pc.tasks.some((task) => ['requested', 'waiting', 'running'].includes(task.status)) ||
  pc.sessions.some((session) => session.state === 'working') ||
  ctx.docs.read('pc', NO_PC).jobs.some((job) => job.device === pc.id && !(job.kind === 'do' && job.action === 'shutdown'));

/** Which computer is the home one: the one named so, or the only one there is. Several unnamed: none is guessed. */
function homePc(states: PcState[]): PcState | 'ambiguo' | undefined {
  const named = states.filter((pc) => /\bcasa\b/i.test(pc.name));
  if (named.length === 1) return named[0];
  if (named.length > 1) return 'ambiguo';
  return states.length === 1 ? states[0] : states.length ? 'ambiguo' : undefined;
}

async function keep(ctx: Context, homeOff: HomeOff): Promise<void> {
  await ctx.docs.update('pc', NO_PC, (doc) => ({ ...doc, homeOff }));
}

/** Orders it, or records why not. Returns what to tell him, if anything. */
async function act(ctx: Context, arrival: string): Promise<string | undefined> {
  const states = ctx.pc.state();
  const target = homePc(states);
  const at = ctx.now.toISOString();
  if (!target) return undefined;
  if (target === 'ambiguo') {
    await keep(ctx, { arrival, at, status: 'ambiguo' });
    await ctx.notify({
      id: `pc-casa-ambiguo-${arrival}`,
      title: 'No sé cuál es el PC de casa',
      text: `Has llegado a casa y hay ${states.length} ordenadores (${states.map(({ name }) => name).join(', ')}), ninguno con «casa» en el nombre: no apago ninguno adivinado. Renombra el de casa y a la próxima llegada se apaga solo.`,
    });
    return 'No he apagado ningún ordenador: no consta cuál es el de casa.';
  }
  const base = { arrival, at, device: target.id, name: target.name };
  if (!target.online) {
    await keep(ctx, { ...base, status: 'ya_desconectado' });
    return `${target.name} ya estaba desconectado: no he encargado nada.`;
  }
  if (!target.can.includes('shutdown')) {
    await keep(ctx, { ...base, status: 'sin_permiso' });
    await ctx.notify({
      id: `pc-casa-sin-permiso-${arrival}`,
      title: `No puedo apagar ${target.name}`,
      text: 'Has llegado a casa, pero ese ordenador no deja apagarlo desde Helen: al conectarlo hay que contestar «Todo» con «helen conectar». Consta como no apagado.',
      loud: true,
    });
    return `${target.name} no deja apagarlo desde Helen: consta como no apagado.`;
  }
  if (busy(ctx, target)) {
    await keep(ctx, { ...base, status: 'esperando_trabajo' });
    await ctx.notify({
      id: `pc-casa-trabajo-${arrival}`,
      title: `${target.name} tiene trabajo en curso`,
      text: 'Has llegado a casa y no lo apago con agentes o encargos en curso. Cuando quede libre, si sigues en casa, se apaga solo y te lo confirmo al desconectarse.',
    });
    return `${target.name} tiene trabajo en curso: no lo apago todavía; cuando quede libre en casa, se apaga solo.`;
  }
  // Claimed before ordering, so two precise fixes at once order it once.
  // If ordering throws, the record stays «encargado» and the heartbeat
  // says «sin_verificar» — never a silent «off».
  await keep(ctx, { ...base, status: 'encargado' });
  await ctx.pc.control(target.id, 'shutdown');
  return `Apagar ${target.name}: encargado al llegar a casa. Se confirma cuando se desconecte, no antes.`;
}

/**
 * A precise home arrival, fresh: the one moment this may act. `arrival` is
 * when the home visit began, so repeated fixes of the same stay act once.
 * Anything else — neighbourhood band, unknown, away, the signal's word
 * alone, leaving — never reaches here, and nothing is ever turned on.
 */
export async function homeArrivalPcOff(ctx: Context): Promise<string | undefined> {
  if (!ctx.pc) return undefined;
  const here = presence(ctx);
  if (here.where !== 'casa' || !here.since) return undefined;
  const kept = ctx.docs.read('pc', NO_PC).homeOff;
  if (kept?.arrival === here.since) return undefined;
  return act(ctx, here.since);
}

/**
 * Part of the heartbeat: what was waiting for work goes off when free
 * (still home, same arrival on record from the precise fence), and what
 * was ordered is verified by disconnection — or said, once, if it is
 * still on line past the wait.
 */
export async function tickHomePcOff(ctx: Context): Promise<void> {
  if (!ctx.pc) return;
  const kept = ctx.docs.read('pc', NO_PC).homeOff;
  if (!kept?.device) return;
  const pc = ctx.pc.state().find((one) => one.id === kept.device);
  if (!pc) return;
  if (kept.status === 'esperando_trabajo') {
    const here = presence(ctx);
    if (here.where !== 'casa' || here.since !== kept.arrival) return;
    if (pc.online && !busy(ctx, pc)) await act(ctx, kept.arrival);
    else if (!pc.online) await keep(ctx, { ...kept, status: 'ya_desconectado', at: ctx.now.toISOString() });
    return;
  }
  if (kept.status !== 'encargado') return;
  if (!pc.online) {
    await keep(ctx, { ...kept, status: 'verificado', at: ctx.now.toISOString() });
    await ctx.notify({
      id: `pc-casa-apagado-${kept.arrival}`,
      title: `${kept.name ?? pc.name} apagado`,
      text: 'Verificado por desconexión tras tu llegada a casa.',
    });
    return;
  }
  // Still on line past the wait, job answered or never picked up: either
  // way it did not go off. Ten minutes is far past report + shutdown /t 60.
  if (ctx.now.getTime() - Date.parse(kept.at) > VERIFY_WAIT) {
    await keep(ctx, { ...kept, status: 'sin_verificar', at: ctx.now.toISOString() });
    await ctx.notify({
      id: `pc-casa-sin-verificar-${kept.arrival}`,
      title: `${kept.name ?? pc.name} sigue en línea`,
      text: 'Se le encargó apagarse al llegar a casa y sigue en línea: no se ha apagado, o el programa del PC no ha ejecutado el apagado. Consta como sin verificar.',
      loud: true,
    });
  }
}
