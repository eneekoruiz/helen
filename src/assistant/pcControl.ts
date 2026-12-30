import { spawn } from "node:child_process";
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AssistantConfig, PcAction } from "./home.js";
import { powershell, run, type Run } from "./pcDevice.js";
import { sendToTelegram } from "./pcFiles.js";
import { fold } from "./text.js";

/** The closed list of things Helen may do on this computer. Each one is code here; `arg` is only ever data. */

export interface ControlDeps {
  config: AssistantConfig;
  exec?: Run;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  fetcher?: typeof fetch;
  /** Starts something that must outlive the answer (sleep, the notice on screen). */
  later?: (file: string, args: string[], env?: Record<string, string>) => void;
  send?: (packet: Buffer, address: string) => Promise<void>;
}
export interface ControlResult {
  ok: boolean;
  message?: string;
}

const detach: NonNullable<ControlDeps["later"]> = (file, args, env) => {
  const child = spawn(file, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, ...env },
  });
  child.on("error", () => undefined);
  child.unref();
};

const broadcastPacket: NonNullable<ControlDeps["send"]> = (packet, address) =>
  new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    const done = (error?: Error | null): void => {
      socket.close();
      if (error) reject(error);
      else resolve();
    };
    socket.once("error", done);
    socket.bind(() => {
      socket.setBroadcast(true);
      socket.send(packet, 9, address, done);
    });
  });

const MAC = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/i;
const PRIVATE_IP =
  /\b(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01])|255\.255)(?:\.\d{1,3}){2,3}\b/;

/** Six times 0xFF and then the card's address sixteen times. */
export function magicPacket(mac: string): Buffer {
  const bytes = Buffer.from(mac.replace(/[:-]/g, ""), "hex");
  if (bytes.length !== 6) throw new Error("Invalid MAC");
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(bytes)]);
}

/** Virtual key codes, pressed the way the keyboard's own keys do. */
const KEYS = `Add-Type -Name K -Namespace H -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, int f, int e);';
function Press($k, $n) { for ($i = 0; $i -lt $n; $i++) { [H.K]::keybd_event($k, 0, 0, 0); [H.K]::keybd_event($k, 0, 2, 0) } };`;

const SCREENSHOT = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
Add-Type -Name D -Namespace H -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'; [H.D]::SetProcessDPIAware() | Out-Null;
$b = [Windows.Forms.SystemInformation]::VirtualScreen;
$img = New-Object Drawing.Bitmap $b.Width, $b.Height;
[Drawing.Graphics]::FromImage($img).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size);
$img.Save($env:HELEN_ARG, [Drawing.Imaging.ImageFormat]::Png)`;

const NOTIFY = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
$n = New-Object Windows.Forms.NotifyIcon;
$n.Icon = [Drawing.SystemIcons]::Information; $n.Visible = $true;
$n.ShowBalloonTip(10000, 'Helen', $env:HELEN_ARG, 'Info'); Start-Sleep 11; $n.Dispose()`;

/** The most of the processor Windows may use. Without the last point there is no turbo, which is what makes it roar. */
const POWER: Record<string, string> = {
  pleno: "100",
  equilibrado: "99",
  silencioso: "50",
};

export interface PcPower {
  cpuMax: number;
  mode?: "pleno" | "equilibrado" | "silencioso";
}

/**
 * The pace read back from Windows itself: the receipt that «told» was applied.
 * `powercfg /query` prints the current AC index in hex, in any language.
 */
export async function readPower(
  exec: Run = run,
  platform: NodeJS.Platform = process.platform,
): Promise<PcPower | undefined> {
  if (platform !== "win32") return undefined;
  const { code, stdout } = await exec("powercfg.exe", [
    "/query",
    "SCHEME_CURRENT",
    "SUB_PROCESSOR",
    "PROCTHROTTLEMAX",
  ]);
  if (code !== 0) return undefined;
  const hex = [...stdout.matchAll(/0x([0-9a-fA-F]{8})/g)].map((m) =>
    parseInt(m[1]!, 16),
  );
  // Possible values come first (0..100); the current AC/DC indexes are the last ones.
  const cpuMax = hex.filter((n) => n >= 1 && n <= 100).at(-1);
  if (cpuMax === undefined) return undefined;
  const mode = (Object.entries(POWER).find(
    ([, v]) => Number(v) === cpuMax,
  )?.[0] ?? undefined) as PcPower["mode"];
  return { cpuMax, ...(mode ? { mode } : {}) };
}

const fail = (message: string): ControlResult => ({ ok: false, message });
const done = (message?: string): ControlResult => ({
  ok: true,
  ...(message ? { message } : {}),
});

/** The Start menu entry closest to what he said: exact, then beginning, then contained. */
export function matchApp(
  apps: Array<{ Name: string; AppID: string }>,
  wanted: string,
): { Name: string; AppID: string } | undefined {
  const said = fold(wanted).trim();
  if (said.length < 2) return undefined;
  const named = apps.map((app) => ({ app, name: fold(app.Name) }));
  return (
    named.find((item) => item.name === said) ??
    named
      .filter((item) => item.name.startsWith(said))
      .sort((a, b) => a.name.length - b.name.length)[0] ??
    named
      .filter((item) => ` ${item.name} `.includes(` ${said} `))
      .sort((a, b) => a.name.length - b.name.length)[0]
  )?.app;
}

async function open(
  arg: string,
  exec: Run,
  platform: NodeJS.Platform,
): Promise<ControlResult> {
  if (/^[a-z][a-z0-9+.-]*:/i.test(arg)) {
    let url: URL;
    try {
      url = new URL(arg);
    } catch {
      return fail("Esa dirección no es válida.");
    }
    if (url.protocol !== "https:") return fail("Solo abro direcciones https.");
    const [file, args]: [string, string[]] =
      platform === "win32"
        ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url.href]]
        : [platform === "darwin" ? "open" : "xdg-open", [url.href]];
    return (await exec(file, args)).code === 0
      ? done()
      : fail("No se ha podido abrir.");
  }
  if (platform !== "win32") return fail("Abrir programas solo va en Windows.");
  const listed = await exec(
    ...powershell("Get-StartApps | ConvertTo-Json -Compress"),
  );
  let apps: Array<{ Name: string; AppID: string }>;
  try {
    apps = [JSON.parse(listed.stdout)].flat();
  } catch {
    return fail("No puedo leer el menú Inicio.");
  }
  const app = matchApp(apps, arg);
  if (!app)
    return fail(`No encuentro «${arg.slice(0, 60)}» en el menú Inicio.`);
  // explorer.exe answers 1 even when it works.
  await exec("explorer.exe", [`shell:AppsFolder\\${app.AppID}`]);
  return done(`Abierto: ${app.Name}.`);
}

export async function runPcAction(
  action: PcAction,
  arg: string | undefined,
  deps: ControlDeps,
): Promise<ControlResult> {
  if (!deps.config.cloud?.control.includes(action))
    return fail("Este PC no tiene permitido hacer eso.");
  const exec = deps.exec ?? run;
  const platform = deps.platform ?? process.platform;
  const later = deps.later ?? detach;
  const value = arg?.trim() ?? "";
  if (action === "wake") {
    const mac = MAC.exec(value)?.[0];
    if (!mac) return fail("Falta la dirección de la tarjeta de red.");
    const packet = magicPacket(mac);
    const send = deps.send ?? broadcastPacket;
    for (const address of new Set([
      PRIVATE_IP.exec(value)?.[0] ?? "255.255.255.255",
      "255.255.255.255",
    ]))
      await send(packet, address);
    return done("He mandado la señal de encendido.");
  }
  if (action === "open")
    return value ? open(value, exec, platform) : fail("Falta qué abrir.");
  if (platform !== "win32") return fail("Eso solo va en Windows.");
  const ps = async (
    script: string,
    env?: Record<string, string>,
  ): Promise<ControlResult> =>
    (await exec(...powershell(script), env)).code === 0
      ? done()
      : fail("Windows no ha podido hacerlo.");
  switch (action) {
    case "volume": {
      const word = fold(value);
      if (word === "sube") return ps(`${KEYS}Press 0xAF 5`);
      if (word === "baja") return ps(`${KEYS}Press 0xAE 5`);
      if (word === "silencio") return ps(`${KEYS}Press 0xAD 1`);
      if (!/^\d{1,3}$/.test(word) || Number(word) > 100)
        return fail("El volumen va de 0 a 100, sube, baja o silencio.");
      // Each press moves two points: down to zero, then up to the level.
      return ps(
        `${KEYS}Press 0xAE 50; Press 0xAF ${Math.round(Number(word) / 2)}`,
      );
    }
    case "media": {
      const key = { play: "0xB3", siguiente: "0xB0", anterior: "0xB1" }[
        fold(value)
      ];
      return key
        ? ps(`${KEYS}Press ${key} 1`)
        : fail("Solo sé play, siguiente y anterior.");
    }
    case "lock":
      return (await exec("rundll32.exe", ["user32.dll,LockWorkStation"]))
        .code === 0
        ? done()
        : fail("Windows no ha podido bloquear.");
    case "notify": {
      if (!value) return fail("Falta el texto.");
      later(...powershell(NOTIFY), { HELEN_ARG: value.slice(0, 250) });
      return done();
    }
    case "screenshot": {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "helen-shot-"));
      const file = path.join(dir, "pantalla.png");
      try {
        const shot = await ps(SCREENSHOT, { HELEN_ARG: file });
        if (!shot.ok || !fs.existsSync(file))
          return fail("No he podido capturar la pantalla.");
        const problem = await sendToTelegram(deps.config, file, "Tu pantalla", {
          env: deps.env,
          fetcher: deps.fetcher,
        });
        return problem ? fail(problem) : done("Te la he mandado por Telegram.");
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    case "sleep":
      // A few seconds late, so the answer gets out first.
      later(
        ...powershell(
          "Start-Sleep 20; Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)",
        ),
      );
      return done("Se suspende en unos segundos.");
    case "power": {
      const most = POWER[fold(value)];
      if (!most) return fail("Solo sé pleno, equilibrado y silencioso.");
      const set = ["SCHEME_CURRENT", "SUB_PROCESSOR", "PROCTHROTTLEMAX", most];
      for (const args of [
        ["/setacvalueindex", ...set],
        ["/setdcvalueindex", ...set],
        ["/setactive", "SCHEME_CURRENT"],
      ])
        if ((await exec("powercfg.exe", args)).code !== 0)
          return fail("Windows no deja cambiar cuánto usa del procesador.");
      // Read it back: the answer is the receipt, not the hope.
      const read = await readPower(exec, platform);
      if (read && read.cpuMax !== Number(most))
        return fail(
          `Windows dice que el máximo de procesador sigue en el ${read.cpuMax} % y no en el ${most} %.`,
        );
      return done(
        read
          ? `Confirmado en el PC: máximo de procesador al ${read.cpuMax} %.`
          : undefined,
      );
    }
    case "terminal":
      // The terminal is its own job kind, never a free-text action.
      return fail("La terminal va como encargo, no como acción.");
    case "shutdown":
      return (await exec("shutdown.exe", ["/s", "/t", "60"])).code === 0
        ? done("Se apaga en un minuto; para pararlo: shutdown /a.")
        : fail("Windows no ha podido apagar.");
  }
}
