/** What her page does for the app of the phone (`window.HelenApp`): the key to write to her server, and which places to look out for. */
import type { Spot, Timer } from '../contract';
import { api } from './api';

/** Made with him inside. The app keeps it where a page cannot read it. */
async function giveKey(app: HelenApp): Promise<void> {
  const { token } = await api<{ token: string }>('/api/devices', { name: app.phone === 'ios' ? 'App del iPhone' : 'App de Android' });
  await app.setKey(token);
}

export type What = Parameters<HelenApp['turn']>[0];

/** What the page tells for the app, or does not leave the phone: it needs no key of its own. */
const ITS_OWN: ReadonlySet<What> = new Set<What>(['timers', 'health', 'reminders', 'home']);
/** Without a key nobody would hear the rest. */
export async function turn(app: HelenApp, what: What, on: boolean): Promise<HelenAppStatus> {
  if (on && !ITS_OWN.has(what) && !(await app.status()).key) await giveKey(app);
  return app.turn(what, on);
}

export interface Step {
  spots: Spot[];
  timers: Timer[];
  /** When he wants to be told that he has been sitting too long. */
  still?: Parameters<NonNullable<HelenApp['still']>>[0];
}
/** His places, his timers and his notices as they are now, and another key if the one it had has been taken away. */
export async function keepInStep(app: HelenApp, { spots, timers, still }: Step): Promise<void> {
  if (still) await app.still?.(still);
  if (app.phone === 'ios') await app.ring(timers.map(({ id, label, endsAt }) => ({ id, label, at: Date.parse(endsAt) })));
  // Home is the house, not the neighbourhood: the phone watches it at 60 m
  // even if an older, wider radius is still saved.
  await app.watch(spots.flatMap(({ id, name, type, lat, lon, radius }) => (lat === undefined || lon === undefined ? [] : [{ id, name, lat, lon, radius: type === 'casa' ? Math.min(radius || 60, 60) : radius }])));
  const { key, places, steps, moves, siri, car } = await app.status();
  if (!key && [places, steps, moves, siri, car].some((one) => one?.on)) await giveKey(app);
}

/** He signs out: the app tells nothing else, and its key opens nothing. */
export async function leaveApp(app: HelenApp): Promise<void> {
  const { key } = await app.status();
  if (key) await api('/api/devices', { id: key }, 'DELETE').catch(() => undefined);
  await app.leave();
}
