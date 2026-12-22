/** What he spends: noted by voice or from the photo of a receipt, by month and category, with a cap he sets. */
import type { Expense } from '../../lib/contract.ts';
import { newId } from '../crypto.ts';
import { NO_EXPENSES } from '../docs.ts';
import { likeness } from '../tasks.ts';
import { dayOf, sayDay } from '../time.ts';
import { ToolError, understandWhen, type HelenTool, type ToolContext } from '../tool.ts';
import { mentions } from './shared.ts';
import { parsePrice } from './watch.ts';

export const CATEGORIES = ['comida', 'compra', 'transporte', 'ocio', 'casa', 'estudios', 'salud', 'otros'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export interface ExpensesDoc {
  expenses: Expense[];
  /** Euros a month he does not want to pass. */
  cap?: number;
  /** Month he has already been warned about. */
  warned?: string;
}
const read = (ctx: ToolContext): ExpensesDoc => ctx.docs.read<ExpensesDoc>('expenses', NO_EXPENSES);

const sum = (items: Expense[]) => items.reduce((cents, { amount }) => cents + Math.round(amount * 100), 0) / 100;

export function byCategory(items: Expense[]): Record<string, number> {
  const groups = new Map<string, Expense[]>();
  for (const item of items) groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  return Object.fromEntries([...groups].map(([name, list]) => [name, sum(list)]).sort((a, b) => (b[1] as number) - (a[1] as number)));
}

const amountOf = (value: unknown): number => {
  const amount = typeof value === 'number' ? value : parsePrice(String(value));
  if (amount === null || !(amount > 0) || amount > 100_000) throw new ToolError(`«${String(value)}» no es una cantidad. Pregúntale cuánto ha sido.`);
  return Math.round(amount * 100) / 100;
};

function dateOf(words: string | undefined, ctx: ToolContext): string {
  if (!words) return ctx.now.toISOString();
  const when = understandWhen(words, { now: ctx.now, timeZone: ctx.timeZone, past: true });
  if (!when || when.at > ctx.now) throw new ToolError(`No entiendo «${words}» como un día que ya ha pasado.`);
  return when.at.toISOString();
}

interface Item {
  importe: number | string;
  concepto?: string;
  categoria?: string;
  cuando?: string;
}
interface Args {
  hacer: 'apuntar' | 'ver' | 'corregir' | 'borrar' | 'tope';
  gastos?: Item[];
  cual?: string;
  mes?: string;
  tope?: number;
}

export const expensesTool: HelenTool<Args> = {
  name: 'gastos',
  description: 'Sus gastos: apuntar lo que ha pagado (también el total de un tique en foto), corregir o borrar uno, ver el mes por categorías y poner un tope mensual (0 lo quita).',
  status: 'Con tus gastos',
  // A photo of a receipt comes without words.
  when: (ctx) => !ctx.said || mentions(ctx, /gast|euro|€|pagad|he pagado|cost(?:o|ado)|tique|ticket|recibo|factura|tope|presupuesto|dinero/),
  parameters: {
    type: 'object',
    properties: {
      hacer: { type: 'string', enum: ['apuntar', 'ver', 'corregir', 'borrar', 'tope'] },
      gastos: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          properties: {
            importe: { type: ['number', 'string'], description: 'Euros: «12 con 50» es 12.5' },
            concepto: { type: 'string', maxLength: 80 },
            categoria: { type: 'string', enum: CATEGORIES },
            cuando: { type: 'string', description: 'Sus palabras, si no es ahora' },
          },
        },
      },
      cual: { type: 'string', description: 'Al corregir o borrar: palabras del concepto; sin él, el último' },
      mes: { type: 'string', enum: MONTHS },
      tope: { type: 'number', minimum: 0 },
    },
    required: ['hacer'],
  },
  async run({ hacer, gastos = [], cual, mes, tope }, ctx) {
    const { now, timeZone } = ctx;
    const today = dayOf(now, timeZone);
    let month = today.slice(0, 7);
    if (mes) {
      const number = String(MONTHS.indexOf(mes) + 1).padStart(2, '0');
      month = `${Number(today.slice(0, 4)) - (number > today.slice(5, 7) ? 1 : 0)}-${number}`;
    }
    let touched: Expense[] = [];

    if (hacer === 'apuntar') {
      if (!gastos.length) throw new ToolError('Falta cuánto ha sido.');
      touched = gastos.map(({ importe, concepto, categoria, cuando }) => ({
        id: newId(),
        at: dateOf(cuando, ctx),
        amount: amountOf(importe),
        what: concepto?.trim().slice(0, 80) || 'Gasto',
        category: categoria ?? 'otros',
      }));
      await ctx.docs.update<ExpensesDoc>('expenses', NO_EXPENSES, (doc) => ({ ...doc, expenses: [...doc.expenses, ...touched].slice(-1500) }));
    } else if (hacer === 'corregir' || hacer === 'borrar') {
      const all = read(ctx).expenses;
      const old = cual ? [...all].reverse().find((e) => likeness(e.what, cual) >= 0.6) : all.at(-1);
      if (!old) throw new ToolError(cual ? `No veo ningún gasto de «${cual}».` : 'No hay ningún gasto apuntado.');
      const { importe, concepto, categoria, cuando } = gastos[0] ?? ({} as Item);
      if (hacer === 'corregir' && !gastos.length) throw new ToolError('Falta qué hay que cambiar.');
      const fixed: Expense = {
        ...old,
        ...(importe === undefined ? {} : { amount: amountOf(importe) }),
        ...(concepto ? { what: concepto.slice(0, 80) } : {}),
        ...(categoria ? { category: categoria } : {}),
        ...(cuando ? { at: dateOf(cuando, ctx) } : {}),
      };
      await ctx.docs.update<ExpensesDoc>('expenses', NO_EXPENSES, (doc) => ({
        ...doc,
        expenses: hacer === 'borrar' ? doc.expenses.filter((e) => e.id !== old.id) : doc.expenses.map((e) => (e.id === old.id ? fixed : e)),
      }));
      touched = [hacer === 'borrar' ? old : fixed];
    } else if (hacer === 'tope') {
      if (tope === undefined) throw new ToolError('Falta la cantidad del tope.');
      await ctx.docs.update<ExpensesDoc>('expenses', NO_EXPENSES, ({ cap: _, warned: __, ...doc }) => ({ ...doc, ...(tope ? { cap: tope } : {}) }));
    }

    const doc = read(ctx);
    const items = doc.expenses.filter((e) => dayOf(e.at, timeZone).startsWith(month)).sort((a, b) => b.at.localeCompare(a.at));
    const total = sum(items);
    const over = doc.cap !== undefined && total > doc.cap && month === today.slice(0, 7);
    if (over && doc.warned !== month) {
      await ctx.docs.update<ExpensesDoc>('expenses', NO_EXPENSES, (old) => ({ ...old, warned: month }));
      await ctx.notify({ id: `gastos-${month}`, title: 'Te has pasado del tope', text: `Llevas ${total} € este mes; tu tope son ${doc.cap} €.`, sensitive: true });
    }
    const name = MONTHS[Number(month.slice(5)) - 1]!;
    return {
      result: {
        ...(hacer === 'apuntar' || hacer === 'corregir' || hacer === 'borrar'
          ? { [hacer === 'borrar' ? 'borrado' : 'apuntado']: touched.map((e) => ({ concepto: e.what, euros: e.amount, categoria: e.category, cuando: sayDay(dayOf(e.at, timeZone), today) })) }
          : {}),
        mes: name,
        total,
        por_categoria: byCategory(items),
        ...(doc.cap === undefined ? {} : { tope: doc.cap, ...(over ? { pasado_en: Math.round((total - doc.cap) * 100) / 100 } : {}) }),
      },
      cards: [{ kind: 'expenses', title: `Gastos de ${name}`, items: items.slice(0, 30), total }],
    };
  },
};
