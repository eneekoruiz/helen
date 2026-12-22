import fs from "node:fs";
import path from "node:path";
import { writePrivate } from "./home.js";
import { run, type Run } from "./pcDevice.js";

/**
 * The owner's repositories as `gh` sees them: CI of the main branch, open pull requests and security alerts
 * of those pushed in the last 30 days. Refreshed every 15 minutes, never while a report waits.
 */
export interface RepoState {
  name: string;
  url: string;
  ci: "ok" | "failing" | "running" | "none";
  since?: string;
  prs: number;
  alerts?: number;
  project?: string;
}

const OPEN = "state=open";
const EVERY_MS = 15 * 60_000;
const FULL_NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

type Json = Record<string, any>;

async function api(exec: Run, endpoint: string): Promise<any> {
  const { code, stdout } = await exec("gh", ["api", endpoint]);
  if (code !== 0) return undefined;
  try {
    return JSON.parse(stdout);
  } catch {
    return undefined;
  }
}

/** Newest run of each workflow; a failing one is dated from the first failure of its streak. */
export function ciState(runs: Json[]): Pick<RepoState, "ci" | "since"> {
  const workflows = new Map<unknown, Json[]>();
  for (const item of runs)
    workflows.set(item.workflow_id, [
      ...(workflows.get(item.workflow_id) ?? []),
      item,
    ]);
  let running = false;
  let ok = false;
  const failing: string[] = [];
  for (const list of workflows.values()) {
    if (list[0]!.status !== "completed") running = true;
    const done = list.filter((item) => item.status === "completed");
    const bad = (item: Json): boolean =>
      ["failure", "timed_out", "startup_failure"].includes(item.conclusion);
    if (!done.length) continue;
    if (!bad(done[0]!)) {
      ok = true;
      continue;
    }
    const streak = done.findIndex((item) => !bad(item));
    failing.push(
      String(done[(streak < 0 ? done.length : streak) - 1]!.created_at),
    );
  }
  if (failing.length) return { ci: "failing", since: failing.sort()[0] };
  return { ci: running ? "running" : ok ? "ok" : "none" };
}

/** "owner/name" of the GitHub remote of a local folder, read from its git config. */
function remoteOf(dir: string): string | undefined {
  try {
    const config = fs.readFileSync(path.join(dir, ".git", "config"), "utf8");
    return /url\s*=.*github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/m
      .exec(config)?.[1]
      ?.toLowerCase();
  } catch {
    return undefined;
  }
}

export async function fetchRepos(
  projects: Array<{ name: string; path: string }>,
  now: Date,
  exec: Run = run,
): Promise<RepoState[] | undefined> {
  const list = await api(
    exec,
    `user/repos?${new URLSearchParams({ affiliation: "owner", sort: "pushed", per_page: "50" })}`,
  );
  // Not signed in, or gh is not installed: say nothing rather than "no repositories".
  if (!Array.isArray(list)) return undefined;
  const local = new Map(
    projects.map((project) => [remoteOf(project.path), project.name]),
  );
  const recent = (list as Json[])
    .filter(
      (repo) =>
        !repo.archived &&
        FULL_NAME.test(repo.full_name) &&
        now.getTime() - Date.parse(repo.pushed_at) < 30 * 86_400_000,
    )
    .slice(0, 20);
  const states: RepoState[] = [];
  for (const repo of recent) {
    const base = `repos/${repo.full_name}`;
    const [runs, pulls, alerts] = await Promise.all([
      api(
        exec,
        `${base}/actions/runs?${new URLSearchParams({ branch: repo.default_branch, per_page: "30" })}`,
      ),
      api(exec, `${base}/pulls?${OPEN}&per_page=50`),
      api(exec, `${base}/dependabot/alerts?${OPEN}&per_page=100`),
    ]);
    const project = local.get(String(repo.full_name).toLowerCase());
    states.push({
      name: String(repo.name),
      url: String(repo.html_url),
      ...ciState(runs?.workflow_runs ?? []),
      prs: Array.isArray(pulls) ? pulls.length : 0,
      ...(Array.isArray(alerts) ? { alerts: alerts.length } : {}),
      ...(project ? { project } : {}),
    });
  }
  return states;
}

/** The last known state at once; a stale one is refreshed behind the caller's back. */
export function repoWatch(
  home: string,
  exec: Run = run,
): (
  projects: Array<{ name: string; path: string }>,
  now: Date,
) => RepoState[] | undefined {
  const file = path.join(home, "cloud-repos.json");
  let cache: { at: number; repos?: RepoState[] } = { at: 0 };
  try {
    cache = JSON.parse(fs.readFileSync(file, "utf8")) as typeof cache;
  } catch {
    // First time on this computer.
  }
  let busy = false;
  return (projects, now) => {
    if (!busy && now.getTime() - cache.at >= EVERY_MS) {
      busy = true;
      void fetchRepos(projects, now, exec)
        .then((repos) => {
          cache = { at: now.getTime(), repos: repos ?? cache.repos };
          writePrivate(file, JSON.stringify(cache));
        })
        .catch(() => undefined)
        .finally(() => (busy = false));
    }
    return cache.repos;
  };
}
