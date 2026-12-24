/** What her page does for the app of the phone (`window.HelenApp`): the key to write to her server, and which places to look out for. */
import type { Spot, Timer } from '../contract';
import { api } from './api';

/** Made with him inside. The app keeps it where a page cannot read it. */
async function giveKey(app: HelenApp): Promise<void> {
  const { token } = await api<{ token: string }>('/api/devices', { name: app.phone === 'ios' ? 'App del iPhone' : 'App de Android' });
  await app.setKey(token);
}

export type What = Parameters<HelenApp['turn']>[0];

/** Without a key nobody would hear it. The timers are the only thing that stays in the phone. */
export async function turn(app: HelenApp, what: What, on: boolean): Promise<HelenAppStatus> {
  if (on && what !== 'timers' && !(await app.status()).key) await giveKey(app);
  return app.turn(what, on);
}

/** His places and his timers as they are now, and another key if the one it had has been taken away. */
export async function keepInStep(app: HelenApp, { spots, timers }: { spots: Spot[]; timers: Timer[] }): Promise<void> {
  if (app.phone === 'ios') await app.ring(timers.map(({ id, label, endsAt }) => ({ id, label, at: Date.parse(endsAt) })));
  await app.watch(spots.flatMap(({ id, name, lat, lon, radius }) => (lat === undefined || lon === undefined ? [] : [{ id, name, lat, lon, radius }])));
  const { key, places, steps, siri, car } = await app.status();
  if (!key && [places, steps, siri, car].some((one) => one?.on)) await giveKey(app);
}

/** He signs out: the app tells nothing else, and its key opens nothing. */
export async function leaveApp(app: HelenApp): Promise<void> {
  const { key } = await app.status();
  if (key) await api('/api/devices', { id: key }, 'DELETE').catch(() => undefined);
  await app.leave();
}
