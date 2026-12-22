import type {
  ExternalJob,
  JobDeps,
  MessageSource,
  PcTool,
} from "./cloudLink.js";

/**
 * What the cloud link delegates. Modules that send WhatsApp messages or drive the browser plug in here:
 * the link only knows how to hand them a job, bring their result back and pass on the replies.
 */

/** One handler per kind of job. A kind without a handler is answered "this computer cannot do that". */
export const externalJobs: Record<string, ExternalJob> = {};

/** What this computer can do right now; told to the cloud in every report. */
export async function pcTools(_deps: JobDeps): Promise<PcTool[]> {
  return [];
}

/** WhatsApp replies waiting to be told, only from the numbers the cloud asked to watch. */
export const inbox: MessageSource = {
  pending: () => [],
  reported: () => undefined,
};
