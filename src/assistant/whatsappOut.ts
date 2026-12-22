import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { ExternalJob, MessageSource, PcMessage } from "./cloudLink.js";
import { readConfig, writeConfig, writePrivate } from "./home.js";

/**
 * WhatsApp through the owner's linked account. The adapter (scripts/whatsapp-helen.mjs) holds the session;
 * the rest of Helen only talks to it through small files in her home: an outbox, the replies of the watched
 * numbers, and nothing about any other chat.
 */

export const DAILY_LIMIT = 20;
const SEND_WAIT_MS = 60_000;
const ALIVE_MS = 90_000;
const E164 = /^\+[1-9]\d{6,14}$/;

const outbox = (home: string): string => path.join(home, "whatsapp-outbox");
const inboxDir = (home: string): string => path.join(home, "whatsapp-inbox");
const file = (home: string, name: string): string =>
  path.join(home, `whatsapp-${name}.json`);

function readJson<T>(target: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(target, "utf8")) as T;
  } catch {
    return fallback;
  }
}
const names = (dir: string): string[] => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};
const hash = (value: string): string =>
  crypto.createHash("sha256").update(value).digest("hex");

/** The same job always gets the same message id, so WhatsApp itself sees a repeat as a repeat. */
export const messageId = (jobId: string): string =>
  `3EB0${hash(jobId).slice(0, 18).toUpperCase()}`;

// ------------------------------------------------------------------------------------------- what was sent

export interface Sent {
  status: "sending" | "sent" | "failed" | "unknown";
  at: string;
  message?: string;
}
export const sentLog = (home: string): Record<string, Sent> =>
  readJson(file(home, "sent"), {});

function record(home: string, id: string, entry: Sent): void {
  const all = Object.entries({ ...sentLog(home), [id]: entry });
  writePrivate(
    file(home, "sent"),
    JSON.stringify(Object.fromEntries(all.slice(-500))),
  );
}

// ----------------------------------------------------------------------------------- the adapter's side

export interface Transport {
  /** The chat id of a number that has WhatsApp. */
  resolve(phone: string): Promise<string | undefined>;
  send(jid: string, text: string, id: string): Promise<void>;
}

const Order = z.object({
  id: z.string().min(1).max(120),
  to: z.string().regex(E164),
  text: z.string().min(1).max(4000),
});

/**
 * Send what is waiting, one at a time. An order is written down as "sending" before it leaves; whatever was
 * cut half way is reported as unknown and never sent again.
 */
export async function pumpOutbox(
  home: string,
  transport: Transport,
  now: () => Date = () => new Date(),
): Promise<void> {
  for (const name of names(outbox(home)).sort()) {
    if (!name.endsWith(".json")) continue;
    const target = path.join(outbox(home), name);
    const order = Order.safeParse(readJson<unknown>(target, null));
    if (!order.success) {
      fs.rmSync(target, { force: true });
      continue;
    }
    const { id, to, text } = order.data;
    const before = sentLog(home)[id];
    const done = (status: Sent["status"], message?: string): void => {
      record(home, id, {
        status,
        at: now().toISOString(),
        ...(message ? { message } : {}),
      });
    };
    if (before) {
      if (before.status === "sending")
        done("unknown", "Se cortó mientras se enviaba.");
      fs.rmSync(target, { force: true });
      continue;
    }
    const today = now().toISOString().slice(0, 10);
    const count = Object.values(sentLog(home)).filter(
      (item) => item.status !== "failed" && item.at.startsWith(today),
    ).length;
    if (count >= DAILY_LIMIT) {
      done("failed", `He llegado al tope de ${DAILY_LIMIT} mensajes de hoy.`);
    } else {
      done("sending");
      try {
        const jid = await transport.resolve(to);
        if (!jid) done("failed", "Ese número no tiene WhatsApp.");
        else {
          await transport.send(jid, text, messageId(id));
          done("sent");
        }
      } catch {
        done("unknown", "WhatsApp no ha confirmado el envío.");
      }
    }
    fs.rmSync(target, { force: true });
  }
}

export const watched = (home: string): string[] =>
  readJson<string[]>(file(home, "watch"), []).filter((n) => E164.test(n));

export function setWatch(home: string, numbers: string[]): void {
  const next = JSON.stringify([
    ...new Set(numbers.filter((n) => E164.test(n))),
  ]);
  if (next !== JSON.stringify(watched(home)))
    writePrivate(file(home, "watch"), next);
}

interface Incoming {
  key?: {
    id?: string;
    remoteJid?: string;
    remoteJidAlt?: string;
    senderPn?: string;
    fromMe?: boolean;
    participant?: string;
  };
  messageTimestamp?: unknown;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
  };
}

/**
 * Keeps a reply only when it comes from a number with an errand open, in a one to one chat. Anything else is
 * dropped before its content is even read.
 */
export function keepReply(home: string, msg: Incoming): boolean {
  const key = msg.key;
  if (!key?.id || key.fromMe || key.participant) return false;
  const watch = watched(home);
  // With the new hidden ids, the phone number comes in the alternative fields.
  const from = [key.remoteJid, key.remoteJidAlt, key.senderPn]
    .map((jid) => /^(\d{7,15})(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? "")?.[1])
    .map((digits) => (digits ? `+${digits}` : ""))
    .find((phone) => watch.includes(phone));
  if (!from) return false;
  const text =
    msg.message?.conversation ?? msg.message?.extendedTextMessage?.text;
  if (typeof text !== "string" || !text.trim()) return false;
  if (names(inboxDir(home)).length >= 200) return false;
  const seconds = Number(msg.messageTimestamp);
  writePrivate(
    path.join(inboxDir(home), `${hash(key.id).slice(0, 32)}.json`),
    JSON.stringify({
      id: key.id.slice(0, 100),
      from,
      text: text.slice(0, 2000),
      at: new Date(seconds > 0 ? seconds * 1000 : Date.now()).toISOString(),
    }),
  );
  return true;
}

export const inbox: MessageSource = {
  pending(watch, home) {
    setWatch(home, watch);
    return names(inboxDir(home))
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => {
        const target = path.join(inboxDir(home), name);
        const item = readJson<PcMessage | null>(target, null);
        // A number that is no longer watched is nobody's business any more.
        if (item && watch.includes(item.from)) return [item];
        fs.rmSync(target, { force: true });
        return [];
      })
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(0, 50);
  },
  reported(ids, home) {
    for (const id of ids)
      fs.rmSync(path.join(inboxDir(home), `${hash(id).slice(0, 32)}.json`), {
        force: true,
      });
  },
};

// ------------------------------------------------------------------------------------- Helen's side

export interface AdapterStatus {
  status?: string;
  pid?: number;
  seen?: string;
}
export const adapterStatus = (home: string): AdapterStatus =>
  readJson(file(home, "status"), {});

/** The adapter writes a heartbeat; a process id alone could belong to anything by now. */
export function adapterRunning(
  home: string,
  now: number = Date.now(),
): boolean {
  const { pid, seen } = adapterStatus(home);
  if (!pid || !seen || now - Date.parse(seen) > ALIVE_MS) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
export const connected = (home: string): boolean =>
  adapterRunning(home) && adapterStatus(home).status === "SOCKET_CONNECTED";

export const paired = (home: string): boolean =>
  readJson<{ me?: unknown }>(path.join(home, "whatsapp-auth", "creds.json"), {})
    .me !== undefined;

export const adapterScript = (): string =>
  fileURLToPath(new URL("../../scripts/whatsapp-helen.mjs", import.meta.url));

/** +34 600 11 22 33 -> the owner's own chat id. */
export function ownerJid(phone: string): string {
  const digits = phone.replace(/[\s().-]/g, "").replace(/^\+|^00/, "");
  if (!/^[1-9]\d{8,14}$/.test(digits))
    throw new Error(
      "Escribe tu número con el prefijo, por ejemplo +34600112233.",
    );
  return `${digits}@s.whatsapp.net`;
}

const enabledFile = (home: string): string => file(home, "enabled");
export const whatsappEnabled = (home: string): boolean =>
  fs.existsSync(enabledFile(home));

export interface AdapterDeps {
  /** Runs the adapter in this terminal until it is paired. */
  pair?: (env: NodeJS.ProcessEnv) => Promise<number>;
  background?: (env: NodeJS.ProcessEnv) => void;
}

const childEnv = (home: string, jid: string): NodeJS.ProcessEnv => ({
  ...process.env,
  HELEN_HOME: home,
  WHATSAPP_OWNER_JID: jid,
});

/** Starts the adapter behind, if he turned it on and it is paired and not running. */
export function ensureAdapter(home: string, deps: AdapterDeps = {}): boolean {
  const jid = readConfig(home).channels.whatsapp?.ownerJid;
  if (!jid || !whatsappEnabled(home) || !paired(home) || adapterRunning(home))
    return false;
  const background =
    deps.background ??
    ((env: NodeJS.ProcessEnv) => {
      const child = spawn(process.execPath, [adapterScript(), "--connect"], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        env,
      });
      child.on("error", () => undefined);
      child.unref();
    });
  background(childEnv(home, jid));
  return true;
}

export async function startWhatsApp(
  home: string,
  phone: string | undefined,
  deps: AdapterDeps = {},
): Promise<string> {
  const config = readConfig(home);
  const jid = phone ? ownerJid(phone) : config.channels.whatsapp?.ownerJid;
  if (!jid)
    throw new Error(
      "La primera vez: helen assistant whatsapp start --numero +34…",
    );
  writeConfig(
    {
      ...config,
      channels: { ...config.channels, whatsapp: { ownerJid: jid } },
      // The adapter only runs when WhatsApp is allowed to show private things.
      privacy: {
        ...config.privacy,
        showSensitiveOn: [
          ...new Set([...config.privacy.showSensitiveOn, "whatsapp" as const]),
        ],
      },
    },
    home,
  );
  if (!paired(home)) {
    const pair =
      deps.pair ??
      ((env: NodeJS.ProcessEnv) =>
        new Promise<number>((resolve) => {
          const child = spawn(
            process.execPath,
            [adapterScript(), "--connect", "--allow-pairing", "--pair-only"],
            { stdio: "inherit", env },
          );
          child.on("error", () => resolve(1));
          child.on("close", (code) => resolve(code ?? 1));
        }));
    if ((await pair(childEnv(home, jid))) !== 0 || !paired(home))
      throw new Error(
        "No se ha emparejado. Repite helen assistant whatsapp start.",
      );
  }
  writePrivate(enabledFile(home), "{}");
  ensureAdapter(home, deps);
  return "WhatsApp en marcha. Escríbete a ti mismo para hablar con Helen.";
}

export function stopWhatsApp(home: string): string {
  fs.rmSync(enabledFile(home), { force: true });
  if (adapterRunning(home))
    try {
      process.kill(adapterStatus(home).pid!);
    } catch {
      // It has just stopped by itself.
    }
  return "WhatsApp parado. La vinculación se conserva; para quitarla, ciérrala en el móvil (Dispositivos vinculados).";
}

export function whatsappStatus(home: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const sent = Object.values(sentLog(home)).filter(
    (item) => item.status === "sent" && item.at.startsWith(today),
  ).length;
  return [
    `Emparejado: ${paired(home) ? "sí" : "no"}.`,
    `En marcha: ${connected(home) ? "sí, conectado" : adapterRunning(home) ? "sí, sin conexión" : "no"}.`,
    `Enviados hoy: ${sent} de ${DAILY_LIMIT}.`,
  ].join("\n");
}

// --------------------------------------------------------------------------------------- the cloud's job

const Job = Order.extend({ id: z.string().min(1).max(120) });

export function createWhatsAppJob(
  options: { running?: (home: string) => boolean; waitMs?: number } = {},
): ExternalJob {
  return async (raw, deps) => {
    const refuse = (message: string) => ({ ok: false, message });
    const job = Job.safeParse(raw);
    if (!job.success) return refuse("Ese mensaje no es válido.");
    if (!deps.config.cloud?.runAgentTasks)
      return refuse("Este PC está en «solo mirar»: no manda mensajes.");
    const { home } = deps;
    const { id, to, text } = job.data;
    const outcome = (entry: Sent) =>
      entry.status === "sent"
        ? { ok: true, message: "Enviado." }
        : refuse(
            `${entry.message ?? "No sé si salió."}${entry.status === "failed" ? "" : " Míralo antes de repetirlo."}`,
          );
    const before = sentLog(home)[id];
    if (before) return outcome(before);
    if (!(options.running ?? connected)(home))
      return refuse(
        "WhatsApp no está en marcha en este PC: helen assistant whatsapp start.",
      );
    // Watched from before it leaves, so that a quick answer is not lost.
    setWatch(home, [...watched(home), to]);
    const target = path.join(outbox(home), `${hash(id).slice(0, 32)}.json`);
    writePrivate(target, JSON.stringify({ id, to, text }));
    const deadline = Date.now() + (options.waitMs ?? SEND_WAIT_MS);
    while (Date.now() < deadline && !deps.signal?.aborted) {
      const entry = sentLog(home)[id];
      if (entry && entry.status !== "sending") return outcome(entry);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!sentLog(home)[id]) {
      fs.rmSync(target, { force: true });
      return refuse("WhatsApp no lo ha recogido; no se ha enviado.");
    }
    return outcome(sentLog(home)[id]!);
  };
}

export const sendWhatsAppJob: ExternalJob = createWhatsAppJob();
