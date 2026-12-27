import { createContext, type Context } from '../../src/server/context.ts';
import { RemoteStore } from '../../src/server/recordatorios.ts';
import type { Notice } from '../../src/server/tool.ts';
import { runApproved, runTool } from '../../src/server/tools/index.ts';
import { NOW, say, token, type World } from '../fakes.ts';

export const notices: Notice[] = [];

export async function open(now = NOW): Promise<Context> {
  const store = new RemoteStore(token());
  await store.load();
  const ctx = createContext(store, { now, timeZone: 'Europe/Madrid' });
  ctx.notify = async (notice) => (notices.push(notice), true);
  return ctx;
}

export async function run(name: string, args: object = {}, ctx?: Context): Promise<any> {
  const outcome = await runTool(name, args, ctx ?? (await open()));
  return { ...(outcome.result as object), cards: outcome.cards ?? [], ask: outcome.ask };
}

/** What happens when he taps the button. */
export async function yes(ask: { run: { tool: string; args: unknown } }, ctx?: Context): Promise<any> {
  const outcome = await runApproved(JSON.parse(JSON.stringify(ask.run)), ctx ?? (await open()));
  return { ...(outcome.result as object), cards: outcome.cards ?? [] };
}

export function doc(world: World, name: string, helen: object): void {
  const id = `user_preferences_helen_${name}`;
  world.lists.set(id, { id, name: id, version: 1, helen });
}

export function computer(world: World, tools: string[] = ['browse'], at = NOW): void {
  doc(world, 'pc', { devices: { casa: { report: { device: { id: 'casa', name: 'PC de casa', kind: 'sobremesa' }, version: '1', tools }, at: at.toISOString() } }, jobs: [] });
}

export const contacts = (world: World): void =>
  doc(world, 'contacts', {
    contacts: [
      { id: 'c1', name: 'Iker', role: 'peluquero', phone: '+34600111222' },
      { id: 'c2', name: 'Clínica Sol', role: 'dentista', phone: '+34943000111' },
    ],
  });

export const jobs = (world: World): any[] => [...(world.doc('pc')?.jobs ?? []), ...(world.doc('iniciativa')?.helenQueue ?? []).filter((one: any) => one.status === 'pendiente').map((one: any) => ({ ...one, kind: 'whatsapp', text: one.what }))];
export const errand = (world: World): any => world.doc('errands').errands.at(-1);
export const model = (value: object) => say(JSON.stringify(value));
