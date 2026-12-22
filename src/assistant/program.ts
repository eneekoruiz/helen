import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** Finding and stopping command-line programs without ever going through a shell. */
export interface Program {
  file: string;
  /** Arguments that come before the caller's, e.g. the script node has to run. */
  args: string[];
}

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/** What an npm `.cmd` shim would run: its target, so that it can be started without cmd.exe. */
export function shimTarget(shim: string, content: string): string | undefined {
  const found = [...content.matchAll(/"%(?:~)?dp0%?\\?([^"%]+)"/g)]
    .map((match) => match[1]!)
    .filter((target) => !/^node\.exe$/i.test(target));
  const target = found.at(-1);
  return target
    ? path.join(path.dirname(shim), ...target.split("\\"))
    : undefined;
}

export function findProgram(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Program | undefined {
  const dirs = (env.PATH ?? env.Path ?? "")
    .split(path.delimiter)
    .filter(Boolean);
  for (const dir of dirs) {
    if (platform !== "win32") {
      const file = path.join(dir, name);
      if (isFile(file)) return { file, args: [] };
      continue;
    }
    const exe = path.join(dir, `${name}.exe`);
    if (isFile(exe)) return { file: exe, args: [] };
    const shim = path.join(dir, `${name}.cmd`);
    if (!isFile(shim)) continue;
    const target = shimTarget(shim, fs.readFileSync(shim, "utf8"));
    if (!target || !isFile(target)) continue;
    return /\.exe$/i.test(target)
      ? { file: target, args: [] }
      : { file: process.execPath, args: [target] };
  }
  return undefined;
}

/** The program and everything it started. */
export function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      windowsHide: true,
    }).on("error", () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}
