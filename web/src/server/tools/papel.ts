/**
 * A paper of his that runs out or that has to be kept: a warranty, an invoice, his ID, a contract. She notes when it
 * ends, in the list of Recordatorios for that, and opens his manager with it already filled in: that is where the photo
 * and the numbers of the document go, not here.
 */
import { randomUUID } from 'node:crypto';
import { VAULT_APP } from '../../lib/contract.ts';
import { capital } from '../../lib/diet.ts';
import { euros } from '../../lib/money.ts';
import { own, type Context } from '../context.ts';
import { mentions } from '../extras/shared.ts';
import type { Raw } from '../recordatorios.ts';
import { likeness } from '../tasks.ts';
import { addMonths, dayOf, sayDay, startOfDay } from '../time.ts';
import { ToolError, type HelenTool, type ToolOutcome } from '../tool.ts';
import { understandWhen } from '../when.ts';
import { card, tell } from './tareas.ts';

type Kind = 'factura' | 'documento' | 'contrato';
interface Args {
  que: string;
  tipo: Kind;
  caduca?: string;
  comprado?: string;
  garantia_meses?: number;
  devolver_hasta?: string;
  tienda?: string;
  importe?: number;
}

const EXPIRIES: Raw = { id: 'caducidades', name: 'Caducidades', color: '#F4A261', icon: 'card', listType: 'caducidades' };
/** What the law gives to something new bought in Spain since 2022. */
const WARRANTY = 36;
const DAY = 24 * 60;
/** The app rings for these by itself. A document takes weeks to renew. */
const ALERTS = { documento: [[30 * DAY, '1 mes antes'], [15 * DAY, '15 días antes']], contrato: [[30 * DAY, '1 mes antes'], [3 * DAY, '3 días antes']], factura: [[15 * DAY, '15 días antes']] } as const;

/** Numbers that say who he is, or what can be paid with: they stay in the photo. */
const bare = (text: string): string =>
  text
    .replace(/\b[XYZ]?[ -]?\d{7,8}[ -]?[A-Z]\b|\b[A-Z]{2,3}\d{6,7}\b|\b[A-Z]{2}\d{2}(?:[ -]?\d{4}){4,6}\b|(?:\d[ -]?){9,}/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The day he says, or the one written on the paper. It may be in the past. */
function day(words: string, ctx: Context, past = false): string {
  const when = understandWhen(words, { ...ctx, past });
  if (!when) throw new ToolError(`No se entiende la fecha «${words}». Pásala como «3 de marzo de 2031» o 2031-03-03.`);
  return dayOf(when.at, ctx.timeZone);
}

async function keep(args: Args, ctx: Context): Promise<ToolOutcome> {
  const { tipo, garantia_meses, importe } = args;
  const today = dayOf(ctx.now, ctx.timeZone);
  const [title, shop] = [capital(bare(args.que)).slice(0, 80), bare(args.tienda ?? '').slice(0, 80)];
  if (!title) throw new ToolError('Falta qué papel es. Pregúntaselo.');
  const bought = args.comprado && day(args.comprado, ctx, true);
  // An invoice without another date is kept for its warranty.
  const legal = tipo === 'factura' && !args.caduca && !garantia_meses;
  const until = args.caduca ? day(args.caduca, ctx) : tipo === 'factura' && bought ? addMonths(bought, garantia_meses ?? WARRANTY) : '';
  if (!until) throw new ToolError(tipo === 'factura' ? 'Falta cuándo lo compró o hasta cuándo es la garantía. Si no se ve en la foto, pregúntaselo.' : 'Falta cuándo caduca. Si no se ve en la foto, pregúntaselo: no te lo inventes.');
  if (until < today) return { result: { ya_caducado: `${title}, ${sayDay(until, today)}` }, done: `${title}: caducó ${sayDay(until, today)}, así que no lo apunto. Si lo has renovado, dime la fecha nueva.` };

  const list = ctx.tasks.lists().find(({ kind }) => kind === 'expiry')?.id ?? (await ctx.tasks.make(EXPIRIES));
  const known = ctx.tasks.all().find((task) => task.listId === list && !task.done && Math.min(likeness(task.title, title), likeness(title, task.title)) >= 1);
  const id = known?.id ?? randomUUID();
  const at = ctx.now.getTime();
  const about = [shop, importe ? euros(Math.round(importe * 100)) : '', bought ? `comprado ${sayDay(bought, today)}` : ''].filter(Boolean).join(', ');
  await ctx.tasks.write(({ tasks }) => [
    {
      ...(tasks.get(id) ?? { id, type: 'task', title, status: 'pending', priority: 'none', categoryId: list, created_at: ctx.now.toISOString() }),
      dueDate: startOfDay(until, ctx.timeZone).toISOString(),
      expirationType: tipo === 'documento' ? 'card' : 'other',
      alerts: ALERTS[tipo].map(([offsetMinutes, label]) => ({ id: `alert_${offsetMinutes}_${at}`, type: 'before', offsetMinutes, label })),
      completedAlerts: [],
      ...(about ? { description: capital(about) } : {}),
    },
  ]);
  const items = ctx.tasks.all().filter((task) => task.id === id);
  // To send something back there are only a few days: that is a thing to do, not an expiry.
  const back = args.devolver_hasta && day(args.devolver_hasta, ctx);
  if (back && back >= today) items.push(...(await ctx.tasks.add([{ title: `Último día para devolver: ${title.toLowerCase()}`, due: startOfDay(back, ctx.timeZone).toISOString(), allDay: true }])));

  const draft = new URLSearchParams({ tipo, titulo: title, ...(tipo === 'factura' ? { ...(shop ? { tienda: shop } : {}), ...(importe ? { importe: String(importe) } : {}), ...(bought ? { fecha: bought } : {}) } : {}), caduca: until });
  const [first] = ALERTS[tipo];
  const done = [
    `Apuntado en Caducidades: ${title}, ${tipo === 'factura' ? 'con garantía hasta' : 'hasta'} ${sayDay(until, today)}${legal ? ', los tres años que marca la ley' : ''}. Te aviso ${first[1].replace(/^1 /, 'un ')}.`,
    items[1] ? `Y ${sayDay(back!, today)} se acaba el plazo para devolverlo.` : '',
    ctx.files?.length ? 'La foto guárdala en tu gestor: te lo abro ya relleno.' : '',
  ];
  return {
    result: { apuntado: items.map((task) => tell(task, ctx)), foto: 'no se ha guardado: la guarda él en su gestor, con el botón' },
    cards: [card(known ? 'updated' : 'created', items), { kind: 'link', label: 'Guardarlo en mi gestor', href: `${VAULT_APP}/#/nueva?${draft}`, hint: 'Allí le añades la foto' }],
    done: done.filter(Boolean).join(' '),
  };
}

export const papelTools: HelenTool[] = [
  {
    name: 'papel',
    description:
      'Un papel suyo que caduca o que conviene guardar, con la foto o contándolo: garantía o factura de algo que ha comprado, DNI, pasaporte, carnet, ITV, seguro, contrato. Lo apunta en Caducidades con sus avisos y le abre su gestor para guardar la foto. No repitas los números del documento. Un tique de lo que ha gastado va en finanzas; si además tiene garantía, también aquí.',
    status: 'Apuntando el papel',
    when: (ctx) => Boolean(ctx.files?.length) || mentions(ctx, /garantia|\bfacturas?\b|\bdni\b|\bnie\b|pasaporte|\bcarne\b|\bcarnet|\bitv\b|\bseguros?\b|\bpoliza|\bcontratos?\b|\bcaduc|\bvence|tarjeta sanitaria|\bpapel(?:es)?\b|devolver|devolucion/),
    parameters: {
      type: 'object',
      properties: {
        que: { type: 'string', maxLength: 120, description: '«Lavadora Bosch», «DNI», «Seguro del coche». Sin números de documento' },
        tipo: { type: 'string', enum: ['factura', 'documento', 'contrato'], description: 'factura: algo comprado y su garantía. documento: DNI, carnet, ITV. contrato: seguro, alquiler, móvil' },
        caduca: { type: 'string', maxLength: 60, description: 'La fecha que pone o que dice. Nunca la supongas' },
        comprado: { type: 'string', maxLength: 60, description: 'En una factura, su fecha' },
        garantia_meses: { type: 'integer', minimum: 1, maximum: 360, description: 'Solo si lo pone o lo dice. Si no, se cuenta la de la ley' },
        devolver_hasta: { type: 'string', maxLength: 60, description: 'Si pone o dice hasta cuándo se puede devolver' },
        tienda: { type: 'string', maxLength: 80 },
        importe: { type: 'number', minimum: 0, maximum: 1_000_000 },
      },
      required: ['que', 'tipo'],
    },
    run: async (args: Args, context) => keep(args, own(context)),
  },
];
