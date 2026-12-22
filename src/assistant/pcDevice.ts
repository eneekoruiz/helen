import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readConfig, writeConfig, type AssistantConfig } from "./home.js";

/** Who this computer is and how busy it is. Shapes follow web/src/lib/contract.ts. */
export interface Device {
  id: string;
  name: string;
  kind: "sobremesa" | "portatil";
  always?: boolean;
}
export interface Battery {
  percent: number;
  charging: boolean;
}
export interface DeviceLoad {
  cpu: number;
  memory: number;
  battery?: Battery;
}

export type Run = (
  file: string,
  args: string[],
  env?: Record<string, string>,
) => Promise<{ code: number; stdout: string }>;

export const run: Run = (file, args, env) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        shell: false,
        timeout: 30_000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: "utf8",
        ...(env ? { env: { ...process.env, ...env } } : {}),
      },
      (error, stdout) => resolve({ code: error ? 1 : 0, stdout }),
    );
  });

/**
 * A fixed PowerShell script. Anything that came from outside travels in environment variables, which the
 * script reads as data: nothing is ever spliced into the code.
 */
export const powershell = (script: string): [string, string[]] => [
  "powershell.exe",
  [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    `$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;${script}`,
  ],
];

/** The id is created once on this computer and never changes. */
export function ensureDevice(
  home: string,
): NonNullable<AssistantConfig["device"]> {
  const config = readConfig(home);
  if (config.device) return config.device;
  const device = {
    id: crypto.randomUUID(),
    name: os.hostname().slice(0, 40) || "PC",
    always: false,
  };
  writeConfig({ ...config, device }, home);
  return device;
}

export function renameDevice(
  home: string,
  name: string,
  always?: boolean,
): NonNullable<AssistantConfig["device"]> {
  const device = ensureDevice(home);
  return writeConfig(
    {
      ...readConfig(home),
      device: {
        ...device,
        name: name.trim().slice(0, 40),
        always: always ?? device.always,
      },
    },
    home,
  ).device!;
}

export async function readBattery(
  exec: Run = run,
  platform: NodeJS.Platform = process.platform,
): Promise<Battery | undefined> {
  const clamp = (value: number): number => Math.min(100, Math.max(0, value));
  if (platform === "win32") {
    const { stdout } = await exec(
      ...powershell(
        "Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress",
      ),
    );
    try {
      const data = JSON.parse(stdout) as Record<string, unknown>;
      const percent = Number(data.EstimatedChargeRemaining);
      if (!Number.isFinite(percent)) return undefined;
      // 1 is "discharging"; every other status means it has mains power.
      return { percent: clamp(percent), charging: data.BatteryStatus !== 1 };
    } catch {
      return undefined;
    }
  }
  if (platform === "darwin") {
    const { stdout } = await exec("pmset", ["-g", "batt"]);
    const found = /(\d{1,3})%;\s*(\w+)/.exec(stdout);
    return found
      ? {
          percent: clamp(Number(found[1])),
          charging: found[2] !== "discharging",
        }
      : undefined;
  }
  const root = "/sys/class/power_supply";
  try {
    const name = fs.readdirSync(root).find((entry) => /^BAT/.test(entry));
    if (!name) return undefined;
    const read = (file: string): string =>
      fs.readFileSync(path.join(root, name, file), "utf8").trim();
    return {
      percent: clamp(Number(read("capacity"))),
      charging: read("status") !== "Discharging",
    };
  } catch {
    return undefined;
  }
}

/** CPU use since the previous call; Windows has no load average. */
export function cpuMeter(): () => number {
  const sample = (): { idle: number; total: number } =>
    os.cpus().reduce(
      (sum, { times }) => ({
        idle: sum.idle + times.idle,
        total:
          sum.total +
          times.user +
          times.nice +
          times.sys +
          times.idle +
          times.irq,
      }),
      { idle: 0, total: 0 },
    );
  let before = { idle: 0, total: 0 };
  return () => {
    const now = sample();
    const total = now.total - before.total;
    const busy = total > 0 ? 1 - (now.idle - before.idle) / total : 0;
    before = now;
    return Math.round(Math.min(1, Math.max(0, busy)) * 100);
  };
}

export const memoryUsed = (): number =>
  Math.round((1 - os.freemem() / os.totalmem()) * 100);

const VIRTUAL =
  /virtual|vethernet|vmware|vbox|hyper-v|wsl|docker|^br-|^veth|tailscale|zerotier|^zt|^tun|^utun|loopback/i;

/** The wired or wifi card another computer of the same network can wake. */
export function lanAddress(
  interfaces: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces(),
): { mac: string; broadcast: string } | undefined {
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const item of addresses ?? []) {
      if (item.family !== "IPv4" || item.internal) continue;
      if (/^(00:){5}00$/.test(item.mac) || /^169\.254\./.test(item.address))
        continue;
      const mask = item.netmask.split(".").map(Number);
      const broadcast = item.address
        .split(".")
        .map((part, i) => Number(part) | (~mask[i]! & 255))
        .join(".");
      return { mac: item.mac, broadcast };
    }
  }
  return undefined;
}
