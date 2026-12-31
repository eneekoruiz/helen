import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  claudeSettings,
  hasPermissionHook,
  permissionCommand,
  setPermissionHook,
} from "./agentPermissions.js";
import { cloudToken, saveCloudAuth } from "./cloudAuth.js";
import { connectCloud, type CloudOptions } from "./cloudLink.js";
import {
  PC_ACTIONS,
  readConfig,
  writeConfig,
  type AssistantConfig,
} from "./home.js";
import { oye } from "./oye.js";
import { powershell, renameDevice, run, type Run } from "./pcDevice.js";
import { findSyncthing, syncShare } from "./pcShare.js";
import { recordatoriosStatus } from "./recordatorios.js";

/** `helen conectar`: everything one computer needs, in one go. Running it again changes the answers. */

export const DEFAULT_WEB = process.env.HELEN_URL ?? "https://tu-helen.example.com";

/** The questions, so that the terminal prompts can be replaced in tests. `undefined` means he cancelled. */
export interface Ui {
  text(message: string, initial?: string): Promise<string | undefined>;
  password(message: string): Promise<string | undefined>;
  confirm(message: string, initial: boolean): Promise<boolean | undefined>;
  select(
    message: string,
    options: Array<{ value: string; label: string }>,
    initial?: string,
  ): Promise<string | undefined>;
  note(message: string): void;
}

export interface SetupFlags {
  todo?: boolean;
  soloMirar?: boolean;
  nombre?: string;
  siempre?: boolean;
  /** Ask nothing: take the proposals. */
  si?: boolean;
  /** The one the web gives: with it his password is not needed. */
  codigo?: string;
}

export interface SetupDeps {
  home: string;
  ui: Ui;
  platform?: NodeJS.Platform;
  exec?: Run;
  cloud?: Omit<CloudOptions, "home">;
  /** Folders where ai-ecosystem and the projects may be. */
  places?: string[];
  node?: string;
  cli?: string;
  /** The settings of Claude Code. */
  claude?: string;
  /** Whether something answers on the local port. */
  listening?: (port: number) => Promise<boolean>;
}

export class Cancelled extends Error {
  constructor() {
    super("Cancelado. No se ha perdido nada: repite helen conectar.");
  }
}
const answered = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Cancelled();
  return value;
};

// ------------------------------------------------------------------------------------------- his account

/** The web gives this computer his session in exchange for the code. */
async function pair(deps: SetupDeps, web: string, code: string): Promise<void> {
  const { home } = deps;
  const response = await (deps.cloud?.fetcher ?? fetch)(
    new URL("/api/pc/pair", web),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: code.trim() }),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    },
  ).catch(() => undefined);
  if (!response) throw new Error(`No consigo llegar a ${web}.`);
  if (response.status === 404)
    throw new Error(
      "Ese código no vale o ha caducado. Pide otro en la web, en Control, en Ordenadores.",
    );
  const { token } = z
    .object({ token: z.string().min(1).max(16_000) })
    .parse(await response.json());
  // Helen's own session, kept privately on this computer. Recordatorios is
  // not touched: it is an integration for tasks, never the identity.
  saveCloudAuth(home, { url: web, token });
}

const LoginReply = z.object({
  token: z.string().min(1).max(16_000).optional(),
  needsCode: z.boolean().optional(),
  message: z.string().max(300).optional(),
});

async function signIn(
  deps: SetupDeps,
  flags: SetupFlags,
  web: string,
): Promise<void> {
  const { home, ui } = deps;
  if (flags.si)
    throw new Error(
      "Para entrar hace falta un código de la web (--codigo) o tu contraseña: repite helen conectar sin --si.",
    );
  const code = answered(
    await ui.text(
      "Código de la web (Control, Ordenadores, Añadir). Vacío, entras con tu correo",
      "",
    ),
  ).trim();
  if (code) return pair(deps, web, code);
  ui.note("Entra con tu cuenta de Helen.");
  for (let attempt = 1; ; attempt += 1) {
    const email = answered(await ui.text("Correo")).trim();
    const password = answered(await ui.password("Contraseña"));
    const enter = async (second?: string) => {
      const response = await (deps.cloud?.fetcher ?? fetch)(
        new URL("/api/pc/login", web),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, password, code: second }),
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
        },
      );
      const said = LoginReply.safeParse(
        await response.json().catch(() => undefined),
      );
      return { status: response.status, ...(said.success ? said.data : {}) };
    };
    try {
      let reply = await enter();
      if (reply.needsCode)
        reply = await enter(
          answered(await ui.text("Código de dos pasos")).trim(),
        );
      if (reply.token) {
        saveCloudAuth(home, { url: web, token: reply.token });
        return;
      }
      ui.note(
        reply.status === 404
          ? "Esa web de Helen todavía no tiene la conexión con el PC sin Recordatorios: actualízala."
          : (reply.message ??
              "No he podido entrar. Revisa el correo y la contraseña de Helen."),
      );
    } catch (error) {
      if (error instanceof Cancelled) throw error;
      ui.note("No he podido entrar. Revisa la conexión.");
    }
    if (attempt >= 3) throw new Error("No he podido entrar en Helen.");
  }
}

// ------------------------------------------------------------------------------------------ his folders

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

/** Where repositories usually live: next to this one and in the usual folders. */
export function usualPlaces(
  userHome: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const helen = fileURLToPath(new URL("../../", import.meta.url));
  const bases = [userHome, env.OneDrive].filter((dir): dir is string => !!dir);
  const names = [
    "Documents/GitHub",
    "Documentos/GitHub",
    "GitHub",
    "source/repos",
    "Projects",
    "proyectos",
    "repos",
    "dev",
    "code",
  ];
  return [
    ...new Set(
      [
        // An installed package sits in node_modules, which is nobody's projects folder.
        ...(helen.includes("node_modules") ? [] : [path.join(helen, "..")]),
        userHome,
        ...bases.flatMap((base) => names.map((name) => path.join(base, name))),
      ].map((dir) => path.resolve(dir)),
    ),
  ].filter(isDir);
}

export function findEcosystems(places: string[]): string[] {
  return [
    ...new Set(places.map((place) => path.join(place, "ai-ecosystem"))),
  ].filter((dir) => fs.existsSync(path.join(dir, "orca-queue.ps1")));
}

/** Folders that hold at least two repositories. His user folder counts only for ai-ecosystem. */
export function findProjectFolders(
  places: string[],
  userHome: string = os.homedir(),
): string[] {
  return places.filter((place) => {
    if (path.resolve(place) === path.resolve(userHome)) return false;
    try {
      return (
        fs
          .readdirSync(place, { withFileTypes: true })
          .filter(
            (entry) =>
              entry.isDirectory() &&
              fs.existsSync(path.join(place, entry.name, ".git")),
          ).length >= 2
      );
    } catch {
      return false;
    }
  });
}

async function choose(
  deps: SetupDeps,
  flags: SetupFlags,
  found: string[],
  current: string | undefined,
  what: string,
  valid: (dir: string) => boolean,
): Promise<string | undefined> {
  if (current && valid(current)) return current;
  if (found.length === 1 || (flags.si && found.length)) return found[0];
  if (flags.si) return undefined;
  if (found.length)
    return answered(
      await deps.ui.select(
        `Hay varias carpetas de ${what}. ¿Cuál?`,
        found.map((dir) => ({ value: dir, label: dir })),
      ),
    );
  const typed = answered(
    await deps.ui.text(`No encuentro ${what}. Ruta (vacío para saltarlo)`, ""),
  )
    .trim()
    .replace(/^"|"$/g, "");
  if (!typed) return undefined;
  if (valid(typed)) return path.resolve(typed);
  deps.ui.note("Esa carpeta no vale; lo dejo sin configurar.");
  return undefined;
}

async function folders(
  deps: SetupDeps,
  flags: SetupFlags,
): Promise<AssistantConfig["automation"]> {
  const current = readConfig(deps.home).automation;
  const places = deps.places ?? usualPlaces();
  const ecosystemDir = await choose(
    deps,
    flags,
    findEcosystems(places),
    current?.ecosystemDir,
    "ai-ecosystem",
    (dir) => fs.existsSync(path.join(dir, "orca-queue.ps1")),
  );
  if (!ecosystemDir) return current;
  const projectsRoot = await choose(
    deps,
    flags,
    findProjectFolders(places),
    current?.projectsRoot,
    "proyectos",
    isDir,
  );
  const automation = {
    ...current,
    projects: current?.projects ?? {},
    ecosystemDir,
    ...(projectsRoot ? { projectsRoot } : {}),
  };
  writeConfig({ ...readConfig(deps.home), automation }, deps.home);
  return automation;
}

// -------------------------------------------------------------------------------------- starting by itself

const TASK = "HELEN assistant";

const answers = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const request = http.get(
      { host: "127.0.0.1", port, path: "/", timeout: 1000 },
      (response) => {
        response.resume();
        resolve(true);
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(false));
  });

/**
 * A logon task of this user that runs `helen assistant serve` with no window, and (re)starts it now.
 * conhost --headless also hides it when Windows Terminal is the default console.
 */
export async function installService(deps: SetupDeps): Promise<boolean> {
  const node = deps.node ?? process.execPath;
  const cli = deps.cli ?? fileURLToPath(new URL("../cli.js", import.meta.url));
  const script = `$a = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument $env:HELEN_ARG;
$t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME;
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1);
Register-ScheduledTask -TaskName '${TASK}' -Action $a -Trigger $t -Settings $s -Force | Out-Null;
Stop-ScheduledTask -TaskName '${TASK}'; Start-Sleep 1; Start-ScheduledTask -TaskName '${TASK}'`;
  // Windows paths cannot contain quotes, so quoting them is enough.
  const { code } = await (deps.exec ?? run)(...powershell(script), {
    HELEN_ARG: `--headless "${node}" "${cli}" assistant serve`,
  });
  if (code !== 0) return false;
  const listening = deps.listening ?? answers;
  const { port } = readConfig(deps.home).server;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (await listening(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

// ------------------------------------------------------------------------------ the permissions of Claude

const settingsOf = (deps: SetupDeps): string => deps.claude ?? claudeSettings();

/** What Claude Code asks on this computer reaches his phone, and he answers from there. The dialog stays here too. */
async function askFromPhone(
  deps: SetupDeps,
  flags: SetupFlags,
  allowed: boolean,
): Promise<void> {
  const settings = settingsOf(deps);
  const has = hasPermissionHook(settings);
  const there = fs.existsSync(path.dirname(settings));
  const wanted =
    allowed &&
    there &&
    (flags.todo ||
      (flags.si
        ? has
        : answered(
            await deps.ui.confirm(
              "Cuando Claude Code pida permiso aquí, ¿te aviso al móvil y contestas desde ahí?",
              true,
            ),
          )));
  if (!wanted && !has) return;
  const cli = deps.cli ?? fileURLToPath(new URL("../cli.js", import.meta.url));
  setPermissionHook(
    settings,
    wanted ? permissionCommand(deps.node ?? process.execPath, cli) : null,
  );
}

// ----------------------------------------------------------------------------------------- all of it

export async function setupComputer(
  url: string | undefined,
  flags: SetupFlags,
  deps: SetupDeps,
): Promise<string[]> {
  if (flags.todo && flags.soloMirar)
    throw new Error("Elige --todo o --solo-mirar, no los dos.");
  const { home, ui } = deps;
  const platform = deps.platform ?? process.platform;
  const exec = deps.exec ?? run;
  const before = readConfig(home);
  const web = new URL(url ?? before.cloud?.url ?? DEFAULT_WEB).origin;

  if (flags.codigo) await pair(deps, web, flags.codigo);
  else if (
    !cloudToken(home, web) &&
    !recordatoriosStatus(home, before.recordatorios).connected
  )
    await signIn(deps, flags, web);

  const known = before.device;
  const name = (
    flags.nombre ??
    (flags.si
      ? (known?.name ?? os.hostname())
      : answered(
          await ui.text(
            "¿Cómo llamo a este equipo?",
            known?.name ?? os.hostname(),
          ),
        ))
  ).trim();
  const always =
    flags.siempre ??
    (flags.si
      ? (known?.always ?? false)
      : answered(
          await ui.confirm(
            "¿Lo dejas siempre encendido?",
            known?.always ?? false,
          ),
        ));
  // What it already allows is kept unless he answers otherwise; a first run without questions only looks.
  const allowed = before.cloud?.runAgentTasks ?? false;
  const all = flags.todo
    ? true
    : flags.soloMirar
      ? false
      : flags.si
        ? allowed
        : answered(
            await ui.select(
              "¿Qué dejas que haga Helen en este equipo?",
              [
                { value: "todo", label: "Todo lo de la lista" },
                { value: "mirar", label: "Solo mirar" },
              ],
              allowed || !before.cloud ? "todo" : "mirar",
            ),
          ) === "todo";
  renameDevice(home, name || os.hostname(), always);
  const automation = await folders(deps, flags);

  const keep = flags.si && !flags.todo && !flags.soloMirar && before.cloud;
  const permissions = keep
    ? {
        runAgentTasks: keep.runAgentTasks,
        files: keep.files,
        control: keep.control,
      }
    : {
        runAgentTasks: all,
        files: all,
        control: all ? [...PC_ACTIONS] : [],
      };
  try {
    await connectCloud(home, web, permissions, deps.cloud);
  } catch (error) {
    if (!/sesión/.test(String(error))) throw error;
    // The saved session expired: sign in again, once.
    await signIn(deps, flags, web);
    await connectCloud(home, web, permissions, deps.cloud);
  }

  const missing: string[] = [];
  const sync = findSyncthing(deps.cloud?.env);
  if (sync && all)
    try {
      await syncShare(sync, [], undefined, deps.cloud?.fetcher);
      const config = readConfig(home);
      writeConfig(
        { ...config, cloud: { ...config.cloud!, share: true } },
        home,
      );
    } catch {
      missing.push("abrir Syncthing y repetir helen conectar");
    }
  else if (!sync)
    missing.push("Syncthing (winget install Syncthing.Syncthing)");
  if ((await exec("gh", ["auth", "status"])).code !== 0)
    missing.push("gh con sesión (winget install GitHub.cli; gh auth login)");
  if (!automation) missing.push("ai-ecosystem (la cola de tareas de IA)");
  for (const [bin, hint] of [
    ["claude", "Claude Code (npm i -g @anthropic-ai/claude-code)"],
    ["codex", "Codex (npm i -g @openai/codex)"],
    ["opencode", "OpenCode (npm i -g opencode-ai)"],
  ] as const)
    if (
      (await exec(platform === "win32" ? "where" : "which", [bin])).code !== 0
    )
      missing.push(hint);

  if (permissions.runAgentTasks || hasPermissionHook(settingsOf(deps)))
    try {
      await askFromPhone(deps, flags, permissions.runAgentTasks);
    } catch {
      missing.push(
        "arreglar ~/.claude/settings.json (no es JSON) y repetir helen conectar",
      );
    }

  let service: string;
  if (platform !== "win32")
    service =
      "Para que arranque solo: helen assistant service. Ahora: helen assistant serve.";
  else if (await installService(deps))
    service = "Arranca solo al iniciar sesión y ya está en marcha.";
  else {
    service = "No he podido dejarlo en marcha.";
    missing.push(
      "cerrar otro «helen assistant serve» abierto y repetir helen conectar",
    );
  }

  if (platform === "win32" && !flags.si)
    if (
      answered(
        await ui.confirm(
          "¿Activo «Oye Helen» para hablarle sin tocar nada?",
          false,
        ),
      )
    )
      try {
        ui.note(await oye("install", { url: web, platform, exec }));
      } catch (error) {
        missing.push(`«Oye Helen» (${(error as Error).message})`);
      }

  return [
    `Conectado a ${web} como «${name || os.hostname()}»${always ? " (siempre encendido)" : ""}.`,
    `Helen puede: ${permissions.runAgentTasks || permissions.control.length ? "todo lo de la lista" : "solo mirar"}.`,
    automation
      ? `Cola de IA: ${automation.ecosystemDir}${automation.projectsRoot ? ` · proyectos: ${automation.projectsRoot}` : ""}`
      : "Sin cola de tareas de IA.",
    service,
    ...(missing.length ? [`Falta: ${missing.join("; ")}.`] : []),
  ];
}
