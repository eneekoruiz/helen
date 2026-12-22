import { browseAgent, runBrowseJob } from "./browse.js";
import type { ExternalJob, JobDeps, PcTool } from "./cloudLink.js";
import { connected, sendWhatsAppJob } from "./whatsappOut.js";

/**
 * What the cloud link delegates: sending WhatsApp messages and driving the browser. The link only knows how
 * to hand them a job, bring their result back and pass on the replies.
 */

/** One handler per kind of job. A kind without a handler is answered "this computer cannot do that". */
export const externalJobs: Record<string, ExternalJob> = {
  browse: runBrowseJob,
  whatsapp: sendWhatsAppJob,
};

/** What this computer can do right now; told to the cloud in every report. */
export async function pcTools(deps: JobDeps): Promise<PcTool[]> {
  // In "only looking" mode neither is offered.
  if (!deps.config.cloud?.runAgentTasks) return [];
  return [
    ...(browseAgent() ? (["browse"] as const) : []),
    ...(connected(deps.home) ? (["whatsapp"] as const) : []),
  ];
}

export { inbox } from "./whatsappOut.js";
