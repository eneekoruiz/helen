import { browseAgent, runBrowseJob } from "./browse.js";
import type { ExternalJob, JobDeps, PcTool } from "./cloudLink.js";

/**
 * What the cloud link delegates: driving the browser. The link only knows how
 * to hand it a job and bring its result back. WhatsApp is not delegated here:
 * Helen de Muse carries it, and this computer never links an account.
 */

/** One handler per kind of job. A kind without a handler is answered "this computer cannot do that". */
export const externalJobs: Record<string, ExternalJob> = {
  browse: runBrowseJob,
};

/** What this computer can do right now; told to the cloud in every report. */
export async function pcTools(deps: JobDeps): Promise<PcTool[]> {
  // In "only looking" mode it is not offered.
  if (!deps.config.cloud?.runAgentTasks) return [];
  return browseAgent() ? ["browse"] : [];
}
