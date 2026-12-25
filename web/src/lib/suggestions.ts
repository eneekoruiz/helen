/** Ideas to make her better, his and hers, and how each one is. */

export const STATUSES = ['pendiente', 'hecha', 'descartada'] as const;
export type SuggestionStatus = (typeof STATUSES)[number];
export const STATUS: Record<SuggestionStatus, string> = { pendiente: 'Pendiente', hecha: 'Hecha', descartada: 'Descartada' };

export interface Suggestion {
  id: string;
  /** S-12. */
  n: number;
  text: string;
  /** Whose idea it was. */
  from: 'eneko' | 'ellen';
  status: SuggestionStatus;
  /** First time and last one it was said. */
  at: string;
  last: string;
  /** Since when it has that status. */
  since: string;
  /** How many times it has been said while pending. */
  count: number;
}

export const code = ({ n }: Pick<Suggestion, 'n'>): string => `S-${n}`;
