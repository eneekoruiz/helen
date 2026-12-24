/** Keys for things without a screen to sign in, like the Siri shortcut. Shown once; his data only keeps their names. */
import type { Context } from './context.ts';
import { newId, same, sign } from './crypto.ts';
import { ToolError, type Docs } from './tool.ts';

export interface Key {
  id: string;
  name: string;
  createdAt: string;
}
export const NO_KEYS: { devices: Key[] } = { devices: [] };
/** `newId` always gives this many letters. */
const ID = 12;

export const listKeys = (docs: Docs): Key[] => docs.read('devices', NO_KEYS).devices;

export async function createKey(ctx: Context, name: string): Promise<string> {
  const key = { id: newId(), name, createdAt: ctx.now.toISOString() };
  await ctx.docs.update('devices', NO_KEYS, ({ devices }) => {
    if (devices.length >= 20) throw new ToolError('Ya hay 20 claves. Quita alguna que no uses.');
    return { devices: [...devices, key] };
  });
  return `hln_${key.id}${sign('device', key.id)}`;
}

export const removeKey = async (docs: Docs, id: string): Promise<void> => void (await docs.update('devices', NO_KEYS, ({ devices }) => ({ devices: devices.filter((key) => key.id !== id) })));

/** The id inside a key we made, whether or not it is still allowed. */
export function readKey(token: string): string | null {
  const [, id, signature] = new RegExp(`^hln_([\\w-]{${ID}})([\\w-]{43})$`).exec(token) ?? [];
  return id && same(signature, sign('device', id)) ? id : null;
}
