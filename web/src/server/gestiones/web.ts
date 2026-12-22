/** The groceries and other websites, done by the browser of one of his computers. She never pays. */
import { z } from 'zod';
import type { Card, PcReport } from '../../lib/contract.ts';
import { ToolError, type HelenTool, type ToolContext } from '../tool.ts';
import { handBack, tell } from './close.ts';
import { addErrand, changeErrand, errandCard, newErrand, readErrands, type Gestion } from './store.ts';

const SHOP = 'https://tienda.mercadona.es/';
const canBrowse = (ctx: ToolContext): boolean => ctx.pc.state().some((pc) => pc.tools.includes('browse'));
const shopping = (ctx: ToolContext): string[] =>
  ctx.tasks
    .all()
    .filter((task) => !task.done && ctx.tasks.kind(task.listId) === 'shopping')
    .map((task) => task.title)
    .slice(0, 60);
const NO_BROWSER = 'Ningún ordenador tiene el navegador preparado.';

async function browse(ctx: ToolContext, errand: Gestion, job: { goal: string; url?: string; recipe?: 'mercadona'; items?: string[] }) {
  await addErrand(ctx.docs, errand);
  const id = await ctx.pc.enqueue({ kind: 'browse', errand: errand.id, ...job });
  const saved = await changeErrand(ctx.docs, errand.id, ctx.now, (e) => ({ jobs: [...e.jobs, id] }));
  const on = ctx.pc.state().some((pc) => pc.online && pc.tools.includes('browse'));
  return {
    result: { encargado: errand.title, empieza: on ? 'ya' : 'cuando se encienda un ordenador que pueda', te_aviso: 'cuando acabe; no paga ni envía nada' },
    cards: [errandCard(saved!)],
  };
}

const groceryTool: HelenTool<{ articulos?: string[] }> = {
  name: 'llenar_carro',
  description: 'Llena el carro de Mercadona online. Revisa y paga él.',
  status: 'Preparando la compra',
  parameters: {
    type: 'object',
    properties: { articulos: { type: 'array', maxItems: 60, items: { type: 'string' }, description: 'Solo lo que vende un supermercado. Sin esto, te da su lista' } },
  },
  async run({ articulos = [] }, ctx) {
    const items = articulos.map((name) => name.trim().slice(0, 120)).filter(Boolean);
    if (!items.length) {
      const list = shopping(ctx);
      if (!list.length) throw new ToolError('La lista de la compra está vacía.');
      return { result: { su_lista: list, ahora: 'Vuelve a llamar con lo que de verdad vende un supermercado. Si no hay nada, díselo.' } };
    }
    if (!canBrowse(ctx)) {
      const card: Card = { kind: 'link', label: 'Abrir Mercadona', href: SHOP, hint: items.join(', ') };
      return { result: { no_puedo_llenarlo: NO_BROWSER, lista: items }, cards: [card] };
    }
    return {
      result: { falta_su_si: true, articulos: items },
      ask: {
        question: `¿Lleno el carro de Mercadona con ${items.length === 1 ? 'una cosa' : `${items.length} cosas`}?`,
        detail: `${items.join(', ')}. No pago nada: lo revisas y pagas tú.`,
        confirm: 'Sí, llénalo',
        cancel: 'No',
        run: { tool: 'llenar_carro_ok', args: { items } },
      },
    };
  },
};

const groceryOkTool: HelenTool<{ items: string[] }> = {
  name: 'llenar_carro_ok',
  description: 'Llena el carro que él aprobó.',
  approvedOnly: true,
  status: 'Encargando la compra',
  parameters: { type: 'object', properties: { items: { type: 'array', minItems: 1, items: { type: 'string' } } }, required: ['items'] },
  run: ({ items }, ctx) =>
    browse(ctx, newErrand({ kind: 'compra', via: 'navegador', title: 'Compra en Mercadona', detail: 'Llenando el carro.', items, link: SHOP }, ctx.now), {
      goal: 'Llena el carro de Mercadona con estos artículos. No pases de la cesta: no pagues ni confirmes el pedido.',
      url: SHOP,
      recipe: 'mercadona',
      items,
    }),
};

interface WebArgs {
  objetivo: string;
  web?: string;
}

const address = (text: string | undefined): string | undefined => {
  if (!text) return undefined;
  const url = URL.parse(/^[a-z]+:/i.test(text) ? text : `https://${text}`);
  if (!url || url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password) throw new ToolError(`«${text}» no es una web que pueda abrir.`);
  return url.href;
};

const webTool: HelenTool<WebArgs> = {
  name: 'hacer_en_web',
  description: 'Algo que hay que hacer en una web con el navegador de su ordenador: mirar, rellenar, preparar. Nunca paga, envía, publica ni borra.',
  status: 'Preparando el encargo',
  parameters: {
    type: 'object',
    properties: { objetivo: { type: 'string', minLength: 8, maxLength: 600 }, web: { type: 'string', maxLength: 300 } },
    required: ['objetivo'],
  },
  async run({ objetivo, web }, ctx) {
    const url = address(web);
    if (!canBrowse(ctx)) {
      const card: Card[] = url ? [{ kind: 'link', label: 'Abrir la web', href: url }] : [];
      return { result: { no_puedo: NO_BROWSER }, cards: card };
    }
    return {
      result: { falta_su_si: true },
      ask: {
        question: '¿Lo hago en el navegador de tu ordenador?',
        detail: `${objetivo}${url ? ` (${url})` : ''}. Me paro antes de pagar, enviar, publicar o borrar.`,
        confirm: 'Sí, hazlo',
        cancel: 'No',
        run: { tool: 'hacer_en_web_ok', args: { objetivo, ...(url ? { web: url } : {}) } },
      },
    };
  },
};

const webOkTool: HelenTool<WebArgs> = {
  name: 'hacer_en_web_ok',
  description: 'Hace en la web lo que él aprobó.',
  approvedOnly: true,
  status: 'Encargándolo',
  parameters: { type: 'object', properties: { objetivo: { type: 'string' }, web: { type: 'string' } }, required: ['objetivo'] },
  run: ({ objetivo, web }, ctx) =>
    browse(ctx, newErrand({ kind: 'web', via: 'navegador', title: objetivo.slice(0, 80), detail: 'En el navegador.', ...(web ? { link: web } : {}) }, ctx.now), {
      goal: objetivo,
      ...(web ? { url: web } : {}),
    }),
};

export const webTools: HelenTool[] = [groceryTool, groceryOkTool, webTool, webOkTool];

const basketSchema = z.object({
  added: z.array(z.object({ name: z.string().max(200), product: z.string().max(300), price: z.number().optional() })).max(100),
  missing: z.array(z.string().max(200)).max(100),
  total: z.number().optional(),
});

const euros = (value: number) => `${value.toFixed(2).replace('.', ',')} €`;

/** Results of `whatsapp` and `browse` jobs. What a page or the PC says is shown to him, never obeyed. */
export async function handleErrandResult(results: NonNullable<PcReport['results']>, ctx: ToolContext): Promise<void> {
  for (const result of results) {
    const errand = readErrands(ctx.docs).find((e) => e.jobs.includes(result.job));
    if (!errand) continue;
    // Each job is answered once.
    const claimed = await changeErrand(ctx.docs, errand.id, ctx.now, (e) => (e.jobs.includes(result.job) ? { jobs: e.jobs.filter((job) => job !== result.job) } : null));
    const note = result.message?.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!claimed) {
      // The errand is already closed; a confirmation that did not go out still matters.
      if (!result.ok && errand.status === 'done') await tell(ctx, { ...errand, sent: errand.sent + 1 }, errand.title, 'Está apuntada, pero mi último mensaje no ha salido. Confírmaselo tú.');
      continue;
    }
    if (errand.via === 'whatsapp') {
      if (!result.ok) await handBack(ctx, errand.id, `No he podido enviar el WhatsApp${note ? `: ${note}` : ''}. Escríbeles tú.`);
      continue;
    }
    if (!result.ok) {
      const failed = await changeErrand(ctx.docs, errand.id, ctx.now, () => ({ status: 'failed', detail: note || 'No ha salido.' }));
      if (failed) await tell(ctx, failed, failed.title, failed.detail);
      continue;
    }
    const basket = basketSchema.safeParse(result.basket);
    if (errand.kind === 'compra' && basket.success) {
      const { added, missing, total } = basket.data;
      const detail = `Carro listo: ${added.length} productos${total === undefined ? '' : `, ${euros(total)}`}.${missing.length ? ` No he encontrado: ${missing.join(', ')}.` : ''} Revísalo y paga tú.`;
      await handBack(ctx, errand.id, detail, { basket: basket.data, link: SHOP });
    } else await handBack(ctx, errand.id, note ? `He parado aquí: ${note}` : 'Hecho hasta donde puedo. Míralo en el ordenador.');
  }
}
