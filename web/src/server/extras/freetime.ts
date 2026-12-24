/** "Tengo 40 minutos": what of his fits, the urgent first. Tasks have no length, so it is worked out by eye from what they say. */
import type { TaskItem } from '../../lib/contract.ts';
import { dayOf, MINUTE, startOfDay, addDays } from '../time.ts';
import type { HelenTool, ToolContext } from '../tool.ts';
import { fold } from '../when.ts';
import { join } from '../words.ts';
import { mentions } from './shared.ts';

export function minutesOf({ title, notes = '' }: Pick<TaskItem, 'title' | 'notes'>): number {
  const words = fold(`${title} ${notes}`);
  const said = /\b(\d{1,3}) ?(min|minutos|h|horas?)\b/.exec(words);
  if (said) return Number(said[1]) * (said[2]!.startsWith('h') ? 60 : 1);
  if (/\b(?:llamar|escribir|contestar|responder|pagar|enviar|mandar|pedir|reservar|avisar|apuntar|confirmar)/.test(words)) return 10;
  if (/\b(?:estudiar|preparar|practica|trabajo|proyecto|memoria|repasar|terminar|hacer la)/.test(words)) return 60;
  if (/\b(?:limpiar|comprar|recoger|ordenar|lavadora|fregar|devolver|llevar)/.test(words)) return 30;
  return 20;
}

/** Late, today, marked as urgent and then the rest; each one that still fits. */
export function fitting(ctx: Pick<ToolContext, 'tasks' | 'now' | 'timeZone'>, minutes: number): TaskItem[] {
  const tomorrow = startOfDay(addDays(dayOf(ctx.now, ctx.timeZone), 1), ctx.timeZone).getTime();
  const rank = (task: TaskItem) => (task.due && Date.parse(task.due) < tomorrow ? 0 : task.priority === 'high' ? 1 : task.due ? 3 : 2);
  let left = minutes;
  return ctx.tasks
    .all()
    .filter((task) => !task.done && ['plain', 'expiry'].includes(ctx.tasks.kind(task.listId)))
    .sort((a, b) => rank(a) - rank(b) || (a.due ?? '~').localeCompare(b.due ?? '~'))
    .filter((task) => {
      const takes = minutesOf(task);
      if (takes > left) return false;
      left -= takes;
      return true;
    })
    .slice(0, 6);
}

export const freeTimeTool: HelenTool<{ minutos?: number }> = {
  name: 'que_hago',
  description: '«Tengo 40 minutos», «¿qué hago ahora?»: qué de lo apuntado le da tiempo a hacer, lo urgente primero.',
  status: 'Mirando qué te cabe',
  readOnly: true,
  when: (ctx) => mentions(ctx, /tengo (?:\d+|un|una|media) ?(?:min|hora)|que hago|que puedo hacer|me da tiempo|rato libre|hueco ahora/),
  parameters: { type: 'object', properties: { minutos: { type: 'integer', minimum: 5, maximum: 600, description: 'Si los ha dicho' } } },
  async run({ minutos }, ctx) {
    const now = ctx.now.getTime();
    const events = (await ctx.calendar.between(ctx.now, new Date(now + 12 * 60 * MINUTE))).filter((event) => !event.allDay && Date.parse(event.start) > now);
    const next = events.sort((a, b) => a.start.localeCompare(b.start))[0];
    const until = next ? Math.floor((Date.parse(next.start) - now) / MINUTE) : Infinity;
    const minutes = minutos ?? Math.min(until, 60);
    const items = fitting(ctx, Math.min(minutes, until));
    const cut = next && until < minutes ? `Ojo, en ${until} minutos tienes ${next.title}. ` : '';
    const done = items.length
      ? `${cut}En ${Math.min(minutes, until)} minutos, a ojo, te caben: ${join(items.map((task) => task.title))}.`
      : `${cut}No veo nada apuntado que te quepa en ${Math.min(minutes, until)} minutos.`;
    return { result: { resumen: done }, ...(items.length ? { cards: [{ kind: 'tasks' as const, title: 'Te caben', action: 'found' as const, items }] } : {}), done };
  },
};
