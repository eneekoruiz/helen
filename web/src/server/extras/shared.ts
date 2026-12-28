/** What the extra tools have in common. */
import type { Card } from '../../lib/contract.ts';
import { NO_CHAT } from '../docs.ts';
import type { ToolContext } from '../tool.ts';
import { fold } from '../when.ts';

/**
 * Whether a tool is worth its tokens now: he is talking about it, in this message or the two before. Without words of
 * his (a photo alone, a scheduled run) it is not.
 */
export function mentions(ctx: ToolContext, words: RegExp): boolean {
  if (ctx.live) return true;
  if (!ctx.said) return false;
  const before = ctx.docs.read('chat', NO_CHAT).turns.filter((turn) => turn.role === 'user').slice(-2);
  return words.test(fold([...before.map((turn) => turn.text), ctx.said].join(' ')));
}

/** For `asks`: she has been reading what others write, and he has not asked for this in his own words. An agent's are never his. */
export const notHis = (ctx: ToolContext, words: RegExp): boolean => ctx.others.read && (Boolean(ctx.agent) || !words.test(fold(ctx.said)));

/** Text that came from a web page or another person, safe to repeat: one line, no links, short. */
export const plain = (text: string, max = 200): string =>
  text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** For the answer of a tool: the page as something to tap, not as an address read aloud. */
export const link = (label: string, href?: string): { cards?: Card[] } => (href ? { cards: [{ kind: 'link', label, href }] } : {});
