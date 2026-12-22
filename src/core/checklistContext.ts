import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isSafeProjectPath } from "./fs.js";

export type Exec = (
  command: "git" | "gh" | "npm",
  args: string[],
  cwd: string,
) => { ok: boolean; stdout: string };

export type CheckStatus = "done" | "missing" | "manual" | "na";

export interface CheckOutcome {
  status: CheckStatus;
  /** What was looked at (done, na) or why nobody could look (manual). */
  evidence: string;
  fix?: string;
  /** Files the verdict rests on, relative to the project. A manual mark expires when they change. */
  files?: string[];
}

export const done = (evidence: string, files?: string[]): CheckOutcome => ({
  status: "done",
  evidence,
  files,
});
export const missing = (
  evidence: string,
  fix: string,
  files?: string[],
): CheckOutcome => ({ status: "missing", evidence, fix, files });
export const manual = (evidence: string, files?: string[]): CheckOutcome => ({
  status: "manual",
  evidence,
  files,
});
export const na = (evidence: string): CheckOutcome => ({
  status: "na",
  evidence,
});

export interface LivePage {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

export type Get = (url: string) => Promise<LivePage | null>;

export interface Context {
  dir: string;
  /** Top of the git work tree, or dir when there is none. */
  repoRoot: string;
  type: string;
  /** Project files that git tracks or would add, relative to dir, with forward slashes. */
  files: string[];
  git: boolean;
  exec: Exec;
  get: Get;
  /** Present only when the caller gave a published address. */
  live?: {
    page: LivePage | null;
    robots: LivePage | null;
    sitemap: LivePage | null;
    notFound: LivePage | null;
    ogImage: LivePage | null;
  };
}

export const defaultExec: Exec = (command, args, cwd) => {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
    // npm is a .cmd file on Windows; every argument here is a fixed string.
    shell: command === "npm" && process.platform === "win32",
    env: { ...process.env, GH_PROMPT_DISABLED: "1", GIT_PAGER: "cat" },
  });
  return {
    // npm audit exits 1 when it finds something but still prints the report.
    ok: !result.error && (result.status === 0 || command === "npm"),
    stdout: result.stdout ?? "",
  };
};

const SKIPPED =
  /(^|\/)(node_modules|\.git|dist|build|coverage|\.next|\.helen|__pycache__|\.venv|venv|target)(\/|$)/;

function walk(root: string, dir = "", found: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const relative = dir ? `${dir}/${entry.name}` : entry.name;
    if (SKIPPED.test(relative) || entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walk(root, relative, found);
    else if (entry.isFile()) found.push(relative);
    if (found.length > 20_000) throw new Error("Too many files to check");
  }
  return found;
}

export function listFiles(dir: string, exec: Exec): string[] {
  const listed = exec(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    dir,
  );
  const files = listed.ok
    ? listed.stdout.split("\0").filter(Boolean)
    : walk(dir);
  return files.filter(
    (file) =>
      !/(^|\/)\.helen\//.test(file) && fs.existsSync(path.join(dir, file)),
  );
}

/** Text of a project file, or null when it is missing, outside the project, binary or over 1 MB. */
export function read(dir: string, file: string): string | null {
  const absolute = path.join(dir, file);
  try {
    if (!isSafeProjectPath(dir, absolute)) return null;
    const info = fs.statSync(absolute);
    if (!info.isFile() || info.size > 1024 * 1024) return null;
    const text = fs.readFileSync(absolute, "utf8");
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** GET an http(s) address; null when it cannot be reached. Bodies are cut at 5 MB. */
export const defaultGet: Get = async (url) => {
  try {
    if (!/^https?:/i.test(url)) return null;
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      chunks.push(chunk);
      size += chunk.length;
      if (size > 5 * 1024 * 1024) break;
    }
    return {
      url: response.url || url,
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.concat(chunks),
    };
  } catch {
    return null;
  }
};
