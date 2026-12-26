/** Facts about him: who said each one, when, how it was before, and whose word wins (points 6 and 25). */
import type { Fact } from '../lib/contract.ts';
import { fold } from './when.ts';

/** A real person's advice outranks Ellen's, only in what they actually said: nutricionista, then his mother, then anyone else. */
export function rankOf(by?: string): number {
  if (!by) return 4;
  if (/importado de|otra ia/.test(fold(by))) return 5;
  const who = fold(by);
  if (/nutricionista|dietista/.test(who)) return 0;
  if (/\bmadre\b|\bmama\b|\bama\b/.test(who)) return 1;
  if (/^(eneko|el|yo)$/.test(who.trim())) return 3;
  return 2;
}
export const byPrecedence = (facts: Fact[]): Fact[] => [...facts].sort((a, b) => rankOf(a.by) - rankOf(b.by) || b.at.localeCompare(a.at));

/** The new version of a fact, keeping the old one in its history instead of erasing the past. */
export function supersede(old: Fact | undefined, next: Omit<Fact, 'history'>): Fact {
  if (!old || (old.text === next.text && old.by === next.by)) return { ...next, ...(old?.history ? { history: old.history } : {}) };
  const history = [...(old.history ?? []), { text: old.text, at: old.at, ...(old.by ? { by: old.by } : {}) }].slice(-10);
  return { ...next, history };
}

/** One fact for the model: what, who said it and when, so old advice is not taken as today's. */
export function factLine(fact: Fact): string {
  const day = fact.at?.slice(0, 10);
  const who = fact.by ? `, lo dijo ${fact.by}` : '';
  const before = fact.history?.length ? `; antes: ${fact.history.map((old) => `«${old.text}» (${old.at.slice(0, 10)}${old.by ? `, ${old.by}` : ''})`).join(', ')}` : '';
  return `${fact.text} (${day}${who})${before}`.replace(/[<>{}]/g, '');
}
