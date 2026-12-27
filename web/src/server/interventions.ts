/** Every word that reaches one of his AI conversations from outside its computer: when, where, who thought of it and what was said. */
import type { Intervention } from '../lib/contract.ts';
import { newId } from './crypto.ts';
import type { Docs, ToolContext } from './tool.ts';

export interface InterventionsDoc {
  list: Intervention[];
}
export const NO_INTERVENTIONS: InterventionsDoc = { list: [] };
const KEEP = 200;

/** `behalf`: the agent whose idea it was, when it comes from something of its that he has approved. */
export async function intervened(ctx: Pick<ToolContext, 'docs' | 'now' | 'behalf'>, what: Omit<Intervention, 'id' | 'at' | 'by'>): Promise<void> {
  const line: Intervention = { id: newId(), at: ctx.now.toISOString(), by: ctx.behalf ?? 'Tú', ...what, ...(what.text ? { text: what.text.slice(0, 2000) } : {}) };
  await ctx.docs.update('interventions', NO_INTERVENTIONS, (doc) => ({ list: [...doc.list, line].slice(-KEEP) }), true);
}

/** The newest first. */
export const readInterventions = (docs: Docs): Intervention[] => docs.read('interventions', NO_INTERVENTIONS).list.toReversed();
