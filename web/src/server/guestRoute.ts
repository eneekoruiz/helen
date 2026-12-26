/**
 * Family guests (73): POST /api/familia with their code. Only the menu, the
 * shopping list and adding to it — the code is checked against its hash, tries
 * are limited, and nothing else of his ever leaves through here. It uses the
 * channel account (like Telegram) because a guest has no session of his; if
 * that is not configured, it says so instead of opening anything.
 */
import { z } from 'zod';
import { createContext } from './context.ts';
import { guestAddShopping, guestView, requireGuest } from './hogar.ts';
import { clientIp, json, limit, readJson, requireSameOrigin, route } from './http.ts';
import { serviceStore } from './recordatorios.ts';
import { isOff } from './switches.ts';
import { ToolError } from './tool.ts';

const body = z.object({
  code: z.string().trim().min(4).max(40),
  do: z.enum(['ver', 'apuntar']),
  name: z.string().trim().min(1).max(120).optional(),
});

export const guestRoute = route(async (req) => {
  requireSameOrigin(req);
  limit(`familia ${clientIp(req)}`, 30, 600);
  const { code, do: what, name } = await readJson(req, body);
  const ctx = createContext(await serviceStore(), { channel: 'web' });
  if (isOff(ctx, 'casa_conectada')) throw new ToolError('El acceso de la familia está apagado ahora mismo.');
  const guest = requireGuest(ctx, code, what === 'apuntar' ? 'apuntar_compra' : 'ver_menu');
  if (what === 'apuntar') {
    if (!name) throw new ToolError('¿Qué apunto en la compra?');
    const added = await guestAddShopping(ctx, code, name);
    return json({ ok: true, guest: guest.name, added, ...guestView(ctx) });
  }
  return json({ ok: true, guest: guest.name, ...guestView(ctx) });
});
