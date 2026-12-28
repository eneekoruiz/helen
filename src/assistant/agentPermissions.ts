import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { writePrivate } from "./home.js";
import { clip } from "./orcaBridge.js";

/**
 * Claude Code asks the owner for permission at this computer. Its hook leaves the question here, where Helen on the web
 * can see it, and waits for his answer while the dialog stays on the screen: whoever answers first decides.
 */
export interface PermissionAsk {
  id: string;
  /** The conversation that asks. */
  session: string;
  /** "Ejecutar: npm install". */
  what: string;
  at: string;
}

const dirOf = (home: string): string => path.join(home, "permissions");
const ID = /^[0-9a-f-]{36}$/;
/** The hook marks its question as alive this often; without a mark, nobody is waiting for the answer any more. */
const BEAT_MS = 10_000;
const DEAD_MS = 45_000;
/** Claude Code cuts the hook after this many seconds. */
export const HOOK_SECONDS = 3600;
/** A helper of a conversation does not show its dialog until the hook gives up, so there it gives up soon. */
const HELPER_MS = 2 * 60_000;

type Json = Record<string, unknown>;
const record = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** What a tool is about to do, in his words and without keys or passwords. */
export function describeTool(tool: string, input: unknown): string {
  const given = record(input);
  const file = text(given.file_path) || text(given.notebook_path);
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  const said =
    tool === "Bash" || tool === "PowerShell"
      ? `Ejecutar: ${text(given.command)}`
      : tool === "Write"
        ? `Escribir ${file}`
        : file && tool !== "Read"
          ? `Cambiar ${file}`
          : tool === "Read"
            ? `Leer ${file}`
            : tool === "WebFetch"
              ? `Abrir ${text(given.url)}`
              : tool === "WebSearch"
                ? `Buscar en internet: ${text(given.query)}`
                : mcp
                  ? `Usar ${mcp[1]!.replace(/_/g, " ")}: ${mcp[2]!.replace(/_/g, " ")}`
                  : `Usar ${tool}`;
  // `clip` also covers whatever looks like a key.
  return clip(said, 400);
}

/** Whether the conversation already has the result of what was asked: it was answered at the computer. */
function answeredThere(file: string, tool: string, input: string): boolean {
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(file, "r");
    const { size } = fs.fstatSync(descriptor);
    const buffer = Buffer.alloc(Math.min(size, 256 * 1024));
    fs.readSync(descriptor, buffer, 0, buffer.length, size - buffer.length);
    let asked = "";
    let answered = false;
    for (const line of buffer.toString("utf8").split("\n")) {
      if (!line.includes("tool_")) continue;
      let content: unknown;
      try {
        content = record(record(JSON.parse(line)).message).content;
      } catch {
        continue;
      }
      for (const block of Array.isArray(content) ? content.map(record) : [])
        if (
          block.type === "tool_use" &&
          block.name === tool &&
          JSON.stringify(block.input) === input
        ) {
          asked = text(block.id);
          answered = false;
        } else if (
          block.type === "tool_result" &&
          asked &&
          block.tool_use_id === asked
        )
          answered = true;
    }
    return answered;
  } catch {
    return false;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

/** The hook itself: what Claude Code reads from its output. Empty means that the dialog of the computer decides. */
export async function permissionHook(
  home: string,
  raw: unknown,
  options: {
    now?: () => number;
    sleep?: (ms: number) => Promise<unknown>;
  } = {},
): Promise<string> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? delay;
  const input = record(raw);
  const tool = text(input.tool_name);
  const session = text(input.session_id);
  if (input.hook_event_name !== "PermissionRequest" || !tool || !session)
    return "";
  const id = randomUUID();
  const file = path.join(dirOf(home), `${id}.json`);
  const answer = path.join(dirOf(home), `${id}.answer`);
  const began = now();
  const until =
    began + (input.agent_id ? HELPER_MS : (HOOK_SECONDS - 60) * 1000);
  const ask: PermissionAsk = {
    id,
    session,
    what: describeTool(tool, input.tool_input),
    at: new Date(began).toISOString(),
  };
  const wanted = JSON.stringify(input.tool_input);
  fs.mkdirSync(dirOf(home), { recursive: true, mode: 0o700 });
  writePrivate(file, JSON.stringify(ask));
  try {
    let beat = began;
    while (now() < until) {
      await sleep(1000);
      if (fs.existsSync(answer)) {
        const allow = fs.readFileSync(answer, "utf8").trim() === "allow";
        return JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PermissionRequest",
            decision: allow
              ? { behavior: "allow" }
              : {
                  behavior: "deny",
                  message:
                    "El dueño ha dicho que no desde el móvil. No lo intentes de otra manera: sigue sin eso o pregúntale.",
                },
          },
        });
      }
      if (now() - beat < BEAT_MS) continue;
      beat = now();
      if (answeredThere(text(input.transcript_path), tool, wanted)) return "";
      fs.utimesSync(file, beat / 1000, beat / 1000);
    }
    return "";
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(answer, { force: true });
  }
}

/** The questions somebody is still waiting for. */
export function pendingPermissions(home: string, now: Date): PermissionAsk[] {
  let names: string[];
  try {
    names = fs.readdirSync(dirOf(home));
  } catch {
    return [];
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      const file = path.join(dirOf(home), name);
      try {
        if (now.getTime() - fs.lstatSync(file).mtimeMs > DEAD_MS) return [];
        const ask = record(JSON.parse(fs.readFileSync(file, "utf8")));
        return ID.test(text(ask.id)) ? [ask as unknown as PermissionAsk] : [];
      } catch {
        return [];
      }
    });
}

/** Something changes here when somebody asks or stops asking: the link tells it at once. */
export function permissionStamp(home: string): string {
  try {
    return fs
      .readdirSync(dirOf(home))
      .filter((name) => name.endsWith(".json"))
      .join();
  } catch {
    return "";
  }
}

/** His answer from the web. False when nobody was waiting for it. */
export function answerPermission(
  home: string,
  id: string,
  allow: boolean,
  now: Date,
): boolean {
  if (!pendingPermissions(home, now).some((ask) => ask.id === id)) return false;
  writePrivate(
    path.join(dirOf(home), `${id}.answer`),
    allow ? "allow" : "deny",
  );
  return true;
}

// --------------------------------------------------------------------------------------- in Claude Code

const OURS = "assistant permiso";

export const claudeSettings = (): string =>
  path.join(
    process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"),
    "settings.json",
  );

/** Puts the hook in Claude Code's settings, or takes it away, and leaves the rest as it was. */
export function setPermissionHook(
  settings: string,
  command: string | null,
): boolean {
  let before = "";
  try {
    before = fs.readFileSync(settings, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (!before.trim() && command === null) return false;
  const parsed: unknown = before.trim() ? JSON.parse(before) : {};
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("Los ajustes de Claude Code no se entienden.");
  const all = parsed as Json;
  const hooks = record(all.hooks);
  const groups = (
    Array.isArray(hooks.PermissionRequest) ? hooks.PermissionRequest : []
  )
    .map((group) => {
      const inner = record(group).hooks;
      return {
        ...record(group),
        hooks: (Array.isArray(inner) ? inner : []).filter(
          (hook) => !text(record(hook).command).includes(OURS),
        ),
      };
    })
    .filter((group) => group.hooks.length);
  if (command !== null)
    groups.push({
      hooks: [{ type: "command", command, timeout: HOOK_SECONDS }],
    });
  const { PermissionRequest: _, ...others } = hooks;
  const next = {
    ...all,
    hooks: {
      ...others,
      ...(groups.length ? { PermissionRequest: groups } : {}),
    },
  };
  if (!Object.keys(next.hooks).length) delete (next as Json).hooks;
  const after = `${JSON.stringify(next, null, 2)}\n`;
  if (after === before) return false;
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  // Whole or not at all: these are the settings of the program he works with, and they may live somewhere else.
  const target = before ? fs.realpathSync(settings) : settings;
  const draft = `${target}.${process.pid}.helen`;
  fs.writeFileSync(draft, after, {
    mode: before ? fs.statSync(target).mode : 0o600,
  });
  fs.renameSync(draft, target);
  return true;
}

export const hasPermissionHook = (settings: string): boolean => {
  try {
    return fs.readFileSync(settings, "utf8").includes(OURS);
  } catch {
    return false;
  }
};

/** Claude Code runs it in a shell, on Windows too: with these bars nothing has to be escaped. */
export const permissionCommand = (node: string, cli: string): string =>
  `"${node.replace(/\\/g, "/")}" "${cli.replace(/\\/g, "/")}" ${OURS}`;
