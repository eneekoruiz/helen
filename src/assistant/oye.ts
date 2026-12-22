import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { powershell, run, type Run } from "./pcDevice.js";

/** "Oye Helen" on Windows: a logon task that runs scripts/oye-helen.ps1. */
export type OyeAction = "install" | "start" | "stop" | "test" | "uninstall";

const TASK = "Helen Oye";

export const oyeScript = (): string =>
  fileURLToPath(new URL("../../scripts/oye-helen.ps1", import.meta.url));

/** Arguments of the listener. The web address is cut to its origin, which cannot carry quotes or spaces. */
export function listenerArgs(url: string, confidence: number): string[] {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost")
    throw new Error("La dirección tiene que ser https.");
  if (!(confidence >= 0.3 && confidence <= 0.95))
    throw new Error("El umbral va de 0.3 a 0.95.");
  return [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    oyeScript(),
    "-Url",
    parsed.origin,
    "-Confidence",
    String(confidence),
  ];
}

const SCRIPTS: Record<Exclude<OyeAction, "test">, string> = {
  install: `$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $env:HELEN_ARG;
$t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME;
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew;
Register-ScheduledTask -TaskName '${TASK}' -Action $a -Trigger $t -Settings $s -Force | Out-Null;
Start-ScheduledTask -TaskName '${TASK}'`,
  start: `Start-ScheduledTask -TaskName '${TASK}'`,
  stop: `Stop-ScheduledTask -TaskName '${TASK}'`,
  uninstall: `Stop-ScheduledTask -TaskName '${TASK}'; Unregister-ScheduledTask -TaskName '${TASK}' -Confirm:$false`,
};

export interface OyeOptions {
  url?: string;
  confidence?: number;
  platform?: NodeJS.Platform;
  exec?: Run;
}

export async function oye(
  action: OyeAction,
  options: OyeOptions = {},
): Promise<string> {
  if ((options.platform ?? process.platform) !== "win32")
    throw new Error("«Oye Helen» solo funciona en Windows.");
  const needsUrl = action === "install" || action === "test";
  if (needsUrl && !options.url)
    throw new Error("Conecta primero la nube, o di la web con --url.");
  const args = needsUrl
    ? listenerArgs(options.url!, options.confidence ?? 0.6)
    : [];
  if (action === "test") {
    const code = await new Promise<number>((resolve) => {
      const child = spawn("powershell.exe", [...args, "-Test"], {
        stdio: "inherit",
      });
      child.on("error", () => resolve(1));
      child.on("close", (status) => resolve(status ?? 1));
    });
    if (code !== 0) throw new Error("La prueba no ha terminado bien.");
    return "Prueba terminada.";
  }
  const line = args
    .map((arg) =>
      arg.includes(path.win32.sep) || arg.includes(" ") ? `"${arg}"` : arg,
    )
    .join(" ");
  const { code } = await (options.exec ?? run)(
    ...powershell(SCRIPTS[action]),
    action === "install"
      ? { HELEN_ARG: `-WindowStyle Hidden ${line}` }
      : undefined,
  );
  if (code !== 0)
    throw new Error(
      "Windows no ha podido hacerlo. ¿Está instalado? (helen assistant oye install)",
    );
  return {
    install: "Instalado: Helen te escucha desde que inicias sesión.",
    start: "Escuchando.",
    stop: "Ya no escucha.",
    uninstall: "Quitado.",
  }[action];
}
