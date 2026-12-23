/** The spreadsheets Helen keeps in his Drive: one for each thing, always whole and always up to date. */
import type { Sheet } from '../lib/xlsx.ts';
import type { Context } from './context.ts';

export interface Book {
  /** Folder inside "Helen": "Finanzas". */
  folder: string;
  /** "Cuentas". */
  name: string;
  sheets: Sheet[];
  /** Kept up to date without him asking. */
  always?: true;
}

/** Each module adds here what it has to keep right now; nothing when there is nothing yet. */
export const BOOKS: Array<(ctx: Context) => Book[]> = [];
