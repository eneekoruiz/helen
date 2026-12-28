/** The record of ideas to make her better, his and hers. Nothing here asks the model. See docs/FALLOS.md. */
import type { Suggestion, SuggestionStatus } from '../lib/suggestions.ts';
import { newId } from './crypto.ts';
import { clean } from './failures.ts';
import { ToolError, type Docs } from './tool.ts';
import { fold } from './when.ts';

export interface SuggestionsDoc {
  list: Suggestion[];
  /** The number of the next one. */
  next: number;
}
export const NO_SUGGESTIONS: SuggestionsDoc = { list: [], next: 1 };

const MOST = 100;

export const readSuggestions = (docs: Docs): SuggestionsDoc => docs.read('suggestions', NO_SUGGESTIONS);
export const pendingCount = (doc: SuggestionsDoc): number => doc.list.filter(({ status }) => status === 'pendiente').length;

const same = (text: string): string => fold(text).replace(/\s+/g, ' ').trim().replace(/[.¡!¿?]+$/, '');

/** Room for one more: the oldest that are over go first, then the oldest of hers. An idea of his that is still pending never goes by itself. */
function prune(list: Suggestion[]): Suggestion[] {
  const kept = [...list];
  const oldest = (is: (one: Suggestion) => boolean) => kept.filter(is).sort((a, b) => a.since.localeCompare(b.since))[0];
  while (kept.length > MOST) {
    const out = oldest(({ status }) => status !== 'pendiente') ?? oldest(({ from }) => from !== 'eneko');
    if (!out) break;
    kept.splice(kept.indexOf(out), 1);
  }
  return kept;
}

/** Writes it down, or counts it again when the same one is already pending. */
export async function suggest(ctx: { docs: Docs; now: Date }, { text, from }: { text: string; from: Suggestion['from'] }): Promise<Suggestion> {
  const said = clean(text.trim(), 400);
  if (!said || said.startsWith('(quitado')) throw new ToolError('Eso no lo apunto como sugerencia: dime la idea sin contraseñas ni números de tarjeta.');
  const at = ctx.now.toISOString();
  let found: Suggestion | undefined;
  await ctx.docs.update('suggestions', NO_SUGGESTIONS, (doc) => {
    const old = doc.list.find((one) => one.status === 'pendiente' && same(one.text) === same(said));
    if (old) {
      found = { ...old, last: at, count: old.count + 1 };
      return { ...doc, list: doc.list.map((one) => (one === old ? found! : one)) };
    }
    found = { id: newId(), n: doc.next, text: said, from, status: 'pendiente', at, last: at, since: at, count: 1 };
    return { next: doc.next + 1, list: prune([...doc.list, found]) };
  });
  return found!;
}

export async function setSuggestionStatus(ctx: { docs: Docs; now: Date }, id: string, status: SuggestionStatus): Promise<SuggestionsDoc> {
  return ctx.docs.update('suggestions', NO_SUGGESTIONS, (doc) => ({
    ...doc,
    list: doc.list.map((one) => (one.id === id && one.status !== status ? { ...one, status, since: ctx.now.toISOString() } : one)),
  }));
}

export const forgetSuggestion = async (docs: Docs, id?: string): Promise<SuggestionsDoc> =>
  docs.update('suggestions', NO_SUGGESTIONS, (doc) => ({ ...doc, list: id ? doc.list.filter((one) => one.id !== id) : [] }));
