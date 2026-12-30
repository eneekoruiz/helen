import { spawn } from "node:child_process";
import os from "node:os";
import { redact } from "../core/secrets.js";
import { killTree } from "./program.js";

/**
 * The remote terminal: work Helen sends to this computer over the outbound
 * link it already keeps. No tunnel, no open port, no runner token in Vercel:
 * the computer calls out, takes the job, runs it and reports back.
 * Only when he answered «Todo» at `helen conectar` (control: terminal).
 * Secrets never reach the command's environment.
 */
interface Ended {
  code: number;
  output: string;
  /** It did not end by itself: it took too long, or he no longer wants it. */
  stopped?: "late" | "asked";
}
export interface TerminalOptions {
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  /** Past this it is stopped, with everything it started. */
  limitMs?: number;
  /** Replaced in tests. */
  terminalExec?: (
    command: string,
    cwd: string,
    env: NodeJS.ProcessEnv,
    input: string,
  ) => Promise<Ended>;
}

const SECRET =
  /KEY|TOKEN|SECRET|PASSWORD|AUTH|CREDENTIAL|PRIVATE|BEARER|SESSION|COOKIE/i;
const MINUTE = 60_000;
const LIMIT = 2 * MINUTE;
/** How much is kept of what it says: the end, which is where it tells how it went. */
export const CLIP = 3_000;
/** Without this, PowerShell writes the accents in the alphabet of the old consoles. */
const UTF8 =
  "try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch {}; $ProgressPreference = 'SilentlyContinue'";
// eslint-disable-next-line no-control-regex
const COLORS = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001B\\))/g;

export function cleanEnv(
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !SECRET.test(name)),
  );
}

function shellOf(command: string, reads: boolean): [string, string[]] {
  if (process.platform !== "win32") return ["/bin/sh", ["-c", command]];
  // PowerShell would keep what comes in for itself; cmd hands it on.
  if (reads) return ["cmd.exe", ["/d", "/c", command]];
  return [
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", `${UTF8}\n${command}`],
  ];
}

const start = (
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  input: string,
  limitMs: number,
  signal?: AbortSignal,
): Promise<Ended> =>
  new Promise((resolve) => {
    if (signal?.aborted)
      return resolve({ code: 1, output: "", stopped: "asked" });
    const child = spawn(...shellOf(command, Boolean(input)), {
      cwd,
      // cmd looks in the project first: one there with the same name is not the one of the computer.
      env: input ? { ...env, NoDefaultCurrentDirectoryInExePath: "1" } : env,
      windowsHide: true,
      // A group of its own, so that what it starts can be stopped with it.
      detached: process.platform !== "win32",
    });
    let output = "";
    let stopped: Ended["stopped"];
    const end = (code: number): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", asked);
      child.stdout.destroy();
      child.stderr.destroy();
      resolve({ code, output, ...(stopped ? { stopped } : {}) });
    };
    const stop = (why: Ended["stopped"]): void => {
      stopped ??= why;
      killTree(child);
      // Whatever escaped may keep the pipe open: it is not waited for.
      setTimeout(end, 3000, 1).unref();
    };
    const asked = (): void => stop("asked");
    const timer = setTimeout(stop, limitMs, "late");
    signal?.addEventListener("abort", asked, { once: true });
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding("utf8").on("data", (chunk: string) => {
        output = (output + chunk).slice(-2 * CLIP);
      });
    child.on("error", (error) => {
      output ||= error.message;
      end(1);
    });
    // Something it leaves running on purpose may keep the pipe open too.
    child.on("exit", (code) => setTimeout(end, 500, code ?? 1));
    child.on("close", (code) => end(code ?? 1));
    // It may end without reading it all.
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });

/**
 * `input` is what the program reads. A text that somebody else may have
 * written goes there and never inside the command, where it could be run.
 */
export async function runTerminal(
  command: string,
  cwd: string | undefined,
  options: TerminalOptions = {},
  input = "",
): Promise<{ ok: boolean; output: string }> {
  const { limitMs = LIMIT, signal } = options;
  const args = [
    command,
    cwd ?? os.homedir(),
    cleanEnv(options.env),
    input,
  ] as const;
  const { code, output, stopped } = await (options.terminalExec
    ? options.terminalExec(...args)
    : start(...args, limitMs, signal));
  const said = redact(output.replace(COLORS, "").replace(/\r\n?/g, "\n"));
  const text = said.trim();
  return {
    ok: code === 0 && !stopped,
    output: [
      text.length > CLIP ? `…${text.slice(1 - CLIP)}` : text,
      stopped === "late" &&
        `Lo he parado: llevaba ${Math.max(1, Math.round(limitMs / MINUTE))} min y no terminaba.`,
      stopped === "asked" && "Parado, como has pedido.",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
