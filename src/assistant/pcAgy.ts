import fs from "node:fs";
import path from "node:path";
import { writePrivate } from "./home.js";
import { powershell, run, type Run } from "./pcDevice.js";

/**
 * The Orca queue cannot launch Antigravity without a window (orca-queue.ps1 leaves it blocked), so the
 * request is left ready for him: in a file and, on Windows, on the clipboard.
 */
export async function prepareAntigravity(
  home: string,
  goal: string,
  project: string | undefined,
  now: Date,
  exec: Run = run,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  const file = path.join(
    home,
    "encargos",
    `antigravity-${now.toISOString().replace(/[:.]/g, "-")}.md`,
  );
  const text = `${project ? `Proyecto: ${project}\n\n` : ""}${goal.trim()}\n`;
  writePrivate(file, text);
  const copied =
    platform === "win32" &&
    (
      await exec(...powershell("Set-Clipboard -Value $env:HELEN_ARG"), {
        HELEN_ARG: text,
      })
    ).code === 0;
  return `Antigravity no se puede lanzar solo desde la cola. Te dejo el encargo ${
    copied ? "en el portapapeles y " : ""
  }en ${fs.realpathSync(file)}: pégalo en Antigravity.`;
}
