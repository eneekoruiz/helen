import { spawn } from "node:child_process";
import os from "node:os";

/**
 * The remote terminal: work Helen sends to this computer over the outbound
 * link it already keeps. No tunnel, no open port, no runner token in Vercel:
 * the computer calls out, takes the job, runs it and reports back.
 * Only when he answered «Todo» at `helen conectar` (control: terminal).
 * Secrets never reach the command's environment.
 */
export interface TerminalOptions {
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  /** Replaced in tests. */
  terminalExec?: (
    command: string,
    cwd: string,
    env: NodeJS.ProcessEnv,
    input: string,
  ) => Promise<{ code: number; output: string }>;
}

const SECRET =
  /KEY|TOKEN|SECRET|PASSWORD|AUTH|CREDENTIAL|PRIVATE|BEARER|SESSION|COOKIE/i;
const LIMIT = 120_000;
const CLIP = 3_500;

export function cleanEnv(
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !SECRET.test(name)),
  );
}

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
  const where = cwd ?? os.homedir();
  const env = cleanEnv(options.env);
  const run =
    options.terminalExec ??
    ((cmd: string, dir: string, clean: NodeJS.ProcessEnv, given: string) =>
      new Promise<{ code: number; output: string }>((resolve) => {
        const shell =
          process.platform !== "win32"
            ? { file: "/bin/sh", args: ["-c", cmd] }
            : given
              ? // PowerShell would keep what comes in for itself; cmd hands it on.
                { file: "cmd.exe", args: ["/d", "/c", cmd] }
              : {
                  file: "powershell.exe",
                  args: ["-NoProfile", "-Command", cmd],
                };
        const child = spawn(shell.file, shell.args, {
          cwd: dir,
          // cmd looks in the project first: one there with the same name is not the one of the computer.
          env: given
            ? { ...clean, NoDefaultCurrentDirectoryInExePath: "1" }
            : clean,
          signal: options.signal,
          timeout: LIMIT,
          windowsHide: true,
        });
        let output = "";
        const take = (chunk: Buffer) => {
          if (output.length < CLIP * 2) output += chunk.toString("utf8");
        };
        child.stdout.on("data", take);
        child.stderr.on("data", take);
        child.on("error", (error) =>
          resolve({ code: 1, output: String(error.message ?? error) }),
        );
        child.on("close", (code) => resolve({ code: code ?? 1, output }));
        // It may end without reading it all.
        child.stdin.on("error", () => undefined);
        child.stdin.end(given);
      }));
  const { code, output } = await run(command, where, env, input);
  const text = output.trim().slice(-CLIP);
  return { ok: code === 0, output: text };
}
