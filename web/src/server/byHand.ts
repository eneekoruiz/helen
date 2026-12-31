/** What he adds and changes with his hands in the forms of the web: the same as when he asks for it, field by field. */
import type { ByHand, When } from '../lib/contract.ts';
import { secretIn } from '../lib/secret.ts';
import type { Context } from './context.ts';
import { newId } from './crypto.ts';
import { env } from './env.ts';
import { MAX_FACTS, NO_MEMORY } from './docs.ts';
import { NO_PLACES, placeOf } from './extras/arrive.ts';
import { addIntent, liveIntents, NO_INTENTS } from './extras/intents.ts';
import { supersede } from './facts.ts';
import { ToolError, type ToolContext } from './tool.ts';

export async function saveTask({ tasks }: Context, { id, ...task }: ByHand['task']): Promise<void> {
  if (!id && !task.title) throw new ToolError('Una tarea necesita un título.');
  if (id) await tasks.change(id, task);
  else await tasks.add([{ ...task, title: task.title! }]);
}

export async function saveEvent({ calendar }: Context, { id, ...event }: ByHand['event']): Promise<void> {
  if (event.end && event.end <= event.start) throw new ToolError('Termina antes de empezar.');
  await (id ? calendar.change(id, event) : calendar.add(event));
}

export async function saveFact(ctx: Context, { id, text, by }: ByHand['fact']): Promise<void> {
  if (secretIn(text)) throw new ToolError('Las contraseñas y los números de tarjeta no se guardan aquí: van en tu gestor.');
  const who = by?.trim().slice(0, 60);
  await ctx.docs.update('memory', NO_MEMORY, ({ facts }) => {
    if (id && facts.some((fact) => fact.id === id))
      return {
        facts: facts.map((fact) => {
          if (fact.id !== id) return fact;
          // No `by` at all keeps who said it; an empty one from the form takes it away.
          const { by: _was, history: _h, ...rest } = fact;
          return supersede(fact, { ...rest, text, at: ctx.now.toISOString(), ...(by === undefined ? (fact.by ? { by: fact.by } : {}) : who ? { by: who } : {}) });
        }),
      };
    if (facts.length >= MAX_FACTS) throw new ToolError(`Ya hay ${MAX_FACTS} cosas. Borra alguna que ya no valga.`);
    // By hand and without a name, the owner said it.
    return { facts: [...facts, { id: newId(), text, at: ctx.now.toISOString(), by: who || env.name }] };
  });
}
export const deleteFact = async (ctx: Context, id: string): Promise<void> => void (await ctx.docs.update('memory', NO_MEMORY, ({ facts }) => ({ facts: facts.filter((fact) => fact.id !== id) })));

/** What she will say when something happens: on getting to a place, on talking about something, when an AI ends or when somebody writes. */
export const readWhens = (ctx: ToolContext): When[] => [
  ...ctx.docs.read('places', NO_PLACES).items.map(({ id, place, what, always }): When => ({ id, on: 'sitio', about: place, what, ...(always ? { always } : {}) })),
  ...liveIntents(ctx).map(({ id, on, about, remind, times }): When => ({ id, on, about, what: remind, ...(times > 1 ? { always: true as const } : {}) })),
];

export async function deleteWhen(ctx: Context, id: string): Promise<void> {
  await ctx.docs.update('places', NO_PLACES, ({ items }) => ({ items: items.filter((item) => item.id !== id) }));
  await ctx.docs.update('intents', NO_INTENTS, (doc) => ({ ...doc, intents: doc.intents.filter((intent) => intent.id !== id) }));
}

export async function saveWhen(ctx: Context, { id, on, about, what, always }: ByHand['when']): Promise<void> {
  if (on === 'sitio') {
    const place = placeOf(about);
    if (!place) throw new ToolError('Falta el sitio.');
    await ctx.docs.update('places', NO_PLACES, ({ items }) => {
      if (!id && items.length >= 50) throw new ToolError('Ya hay 50 recordatorios de sitios. Quita alguno.');
      return { items: [...items.filter((item) => item.id !== id), { id: newId(), place, what, ...(always ? { always } : {}) }] };
    });
  } else await addIntent(ctx, { on, about, remind: what, always });
  // Only once the new one is there: if it could not be saved, the old one stays.
  if (id) await deleteWhen(ctx, id);
}
