/** His Google Drive. */
import type { Attachment } from '../../lib/contract.ts';
import type { Context } from '../context.ts';

/** Puts a file away in the folder "Helen/<folder>" and says where it is. Null when Drive is not connected. */
export async function keepFile(_ctx: Context, _folder: string, _file: Attachment): Promise<{ id: string; url: string } | null> {
  return null;
}
