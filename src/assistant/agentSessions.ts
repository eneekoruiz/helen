import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getAntigravityBrainDir,
  listRecentCodexSessions,
} from "./codexBridge.js";
import { AGENT_LABEL, clip, projectName, shortWhen } from "./orcaBridge.js";

/**
 * What the owner's AI conversations on this computer are doing: Claude Code, Codex and Antigravity, from the
 * transcripts each one already writes. Read only, a bounded slice of the newest files, never through a link.
 */
export type SessionAgent = "claude" | "codex" | "antigravity";
export interface AgentSession {
  id: string;
  agent: SessionAgent;
  project: string;
  /** Folder it runs in: resuming a conversation only works from there. */
  cwd?: string;
  /** What the owner asked last. */
  goal: string;
  /** working: writing right now. waiting: finished its turn. stopped: cut half way. */
  state: "working" | "waiting" | "stopped";
  /** Beginning of the last answer. */
  last: string;
  updatedAt: string;
}
export interface AgentQuota {
  agent: SessionAgent;
  window: string;
  usedPercent: number | null;
  resetsAt: string | null;
}
export interface SessionSources {
  claude: string;
  codex: string;
  antigravity: string;
}

const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 512 * 1024;
const MAX_LINE = 256 * 1024;
const MAX_AGE_MS = 14 * 86_400_000;
/** Writing stops while a long command runs, so a turn without an end counts as alive for a while. */
const ALIVE_MS = 15 * 60_000;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function sessionSources(
  env: NodeJS.ProcessEnv = process.env,
): SessionSources {
  return {
    claude: path.join(
      env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"),
      "projects",
    ),
    codex: path.join(
      env.CODEX_HOME || path.join(os.homedir(), ".codex"),
      "sessions",
    ),
    antigravity: getAntigravityBrainDir(),
  };
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

function entries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

interface Transcript {
  file: string;
  updated: number;
}

/** Regular .jsonl files of one folder; a link is neither a file nor a directory here. */
function transcripts(dir: string, since: number): Transcript[] {
  const found: Transcript[] = [];
  for (const entry of entries(dir)) {
    if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
    if (!UUID.test(entry.name)) continue;
    const file = path.join(dir, entry.name);
    try {
      const updated = fs.lstatSync(file).mtimeMs;
      if (updated >= since) found.push({ file, updated });
    } catch {
      // Moved while we looked.
    }
  }
  return found;
}

const newest = (files: Transcript[], limit: number): Transcript[] =>
  files.sort((a, b) => b.updated - a.updated).slice(0, limit);

/** Parsed lines from the beginning and the end of a file, skipping whatever a slice cut in two. */
function readLines(file: string): { head: Json[]; tail: Json[] } {
  const parse = (chunk: string): Json[] =>
    chunk.split("\n").flatMap((line) => {
      if (!line.trim() || line.length > MAX_LINE) return [];
      try {
        return [record(JSON.parse(line))];
      } catch {
        return [];
      }
    });
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(
      file,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
    );
    const { size } = fs.fstatSync(descriptor);
    const slice = (length: number, position: number): string => {
      const buffer = Buffer.alloc(length);
      const bytes = fs.readSync(descriptor!, buffer, 0, length, position);
      return buffer.subarray(0, bytes).toString("utf8");
    };
    const start = Math.max(0, size - TAIL_BYTES);
    const tail = parse(slice(Math.min(size, TAIL_BYTES), start));
    return {
      head: start ? parse(slice(HEAD_BYTES, 0)) : tail,
      tail,
    };
  } catch {
    return { head: [], tail: [] };
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

// ------------------------------------------------------------------------------------------ Claude Code

/** The words of a message, without what the program adds to it (commands, reminders, tool results). */
function plainText(content: unknown): string {
  const raw =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .map(record)
            .filter((block) => block.type === "text")
            .map((block) => text(block.text))
            .join("\n")
        : "";
  if (/^\s*(?:<command-|<local-command|Caveat: )/.test(raw)) return "";
  return raw
    .replace(/<([a-z][a-z_-]*)>[\s\S]*?<\/\1>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "resets 7pm" or "...|1766430000": when Claude says its limit goes away. */
function claudeReset(message: string, at: Date): Date | undefined {
  const epoch = /\|(\d{10})\b/.exec(message);
  if (epoch) return new Date(Number(epoch[1]) * 1000);
  const clock = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(
    message,
  );
  if (!clock) return undefined;
  const reset = new Date(at);
  reset.setHours(
    (Number(clock[1]) % 12) + (clock[3]!.toLowerCase() === "pm" ? 12 : 0),
    Number(clock[2] ?? 0),
    0,
    0,
  );
  if (reset <= at) reset.setDate(reset.getDate() + 1);
  return reset;
}

function claudeSession(
  { file, updated }: Transcript,
  now: Date,
): { session: AgentSession; limit?: Date } | undefined {
  const { head, tail } = readLines(file);
  let goal = "";
  let last = "";
  let limit: Date | undefined;
  let ending: "answer" | "open" | "cut" = "open";
  for (const line of tail) {
    if (line.isSidechain === true) continue;
    const message = record(line.message);
    const said = plainText(message.content);
    if (line.type === "user") {
      if (/^\[Request interrupted/.test(said)) ending = "cut";
      else {
        ending = "open";
        if (said && line.isMeta !== true) goal = said;
      }
    } else if (line.type === "assistant") {
      if (said) last = said;
      if (line.isApiErrorMessage === true) {
        ending = "cut";
        limit =
          claudeReset(said, new Date(text(line.timestamp) || updated)) ?? limit;
      } else ending = message.stop_reason === "end_turn" ? "answer" : "open";
    }
  }
  const field = (name: string): string =>
    text([...tail].reverse().find((line) => text(line[name]))?.[name]) ||
    text(head.find((line) => text(line[name]))?.[name]);
  if (!goal)
    goal =
      head
        .filter((line) => line.type === "user" && line.isMeta !== true)
        .map((line) => plainText(record(line.message).content))
        .find(Boolean) ?? "";
  if (!goal && !last) return undefined;
  const cwd = field("cwd") || undefined;
  return {
    session: {
      id: path.basename(file, ".jsonl"),
      agent: "claude",
      project: projectName(cwd ?? path.basename(path.dirname(file))),
      cwd,
      goal: clip(goal, 200),
      state:
        ending === "answer"
          ? "waiting"
          : ending === "open" && now.getTime() - updated < ALIVE_MS
            ? "working"
            : "stopped",
      last: clip(last, 400),
      updatedAt: new Date(updated).toISOString(),
    },
    ...(limit && limit > now ? { limit } : {}),
  };
}

// ------------------------------------------------------------------------------------------------ Codex

/** Sessions live in yyyy/MM/dd folders, newest day last. */
function codexTranscripts(root: string, since: number): Transcript[] {
  const found: Transcript[] = [];
  const numeric = (dir: string): string[] =>
    entries(dir)
      .filter((entry) => entry.isDirectory() && /^\d{2,4}$/.test(entry.name))
      .map((entry) => path.join(dir, entry.name))
      .sort()
      .reverse();
  let days = 0;
  for (const year of numeric(root))
    for (const month of numeric(year))
      for (const day of numeric(month)) {
        // A conversation resumed weeks later still lives in the folder of the day it began.
        if ((days += 1) > 45) return found;
        found.push(...transcripts(day, since));
      }
  return found;
}

const windowLabel = (minutes: number): string =>
  minutes === 10_080
    ? "semana"
    : minutes % 1440 === 0
      ? `${minutes / 1440} días`
      : `${Math.round(minutes / 60)} horas`;

function codexQuotas(payload: Json, at: number, now: Date): AgentQuota[] {
  const limits = record(payload.rate_limits);
  const name = text(limits.limit_id);
  if (name && name !== "codex") return [];
  return ["primary", "secondary"].flatMap((key) => {
    const window = record(limits[key]);
    const minutes = Number(window.window_minutes);
    if (typeof window.used_percent !== "number" || !(minutes > 0)) return [];
    const reset =
      typeof window.resets_at === "number"
        ? window.resets_at * 1000
        : typeof window.resets_in_seconds === "number"
          ? at + window.resets_in_seconds * 1000
          : undefined;
    // Past its reset the old percentage says nothing about the new window.
    const current = reset !== undefined && reset > now.getTime();
    return [
      {
        agent: "codex" as const,
        window: windowLabel(minutes),
        usedPercent: current ? Math.round(window.used_percent) : null,
        resetsAt: current ? new Date(reset).toISOString() : null,
      },
    ];
  });
}

function codexSession(
  { file, updated }: Transcript,
  now: Date,
): { session?: AgentSession; quotas: AgentQuota[]; quotaAt: number } {
  const { head, tail } = readLines(file);
  const meta = record(
    head.find((line) => line.type === "session_meta")?.payload,
  );
  let goal = "";
  let last = "";
  let quotas: AgentQuota[] = [];
  let quotaAt = 0;
  let ending: "answer" | "open" | "cut" = "open";
  for (const line of [...(head === tail ? [] : head), ...tail]) {
    if (line.type !== "event_msg") continue;
    const payload = record(line.payload);
    switch (payload.type) {
      case "user_message": {
        const said = plainText(payload.message);
        if (said && !said.startsWith("# AGENTS.md")) goal = said;
        ending = "open";
        break;
      }
      case "agent_message":
        last = text(payload.message) || last;
        break;
      case "task_started":
      case "turn_started":
        ending = "open";
        break;
      case "task_complete":
      case "turn_complete":
        last = text(payload.last_agent_message) || last;
        ending = "answer";
        break;
      case "turn_aborted":
        ending = "cut";
        break;
      case "token_count": {
        const at = Date.parse(text(line.timestamp)) || updated;
        const read = codexQuotas(payload, at, now);
        if (read.length) {
          quotas = read;
          quotaAt = at;
        }
      }
    }
  }
  const id = text(meta.id) || UUID.exec(path.basename(file))?.[0] || "";
  const cwd = text(meta.cwd) || undefined;
  // Helpers that another session started are not the owner's conversations.
  const helper = Boolean(record(meta.source).subagent);
  return {
    quotas,
    quotaAt,
    ...((goal || last) && !helper
      ? {
          session: {
            id,
            agent: "codex" as const,
            project: projectName(cwd ?? ""),
            cwd,
            goal: clip(goal, 200),
            state:
              ending === "answer"
                ? ("waiting" as const)
                : ending === "open" && now.getTime() - updated < ALIVE_MS
                  ? ("working" as const)
                  : ("stopped" as const),
            last: clip(last, 400),
            updatedAt: new Date(updated).toISOString(),
          },
        }
      : {}),
  };
}

// ------------------------------------------------------------------------------------------- everything

export interface AgentActivity {
  sessions: AgentSession[];
  quotas: AgentQuota[];
}

export function readAgentActivity(options: {
  now: Date;
  sources?: SessionSources;
  /** Newest conversations kept per agent. */
  limit?: number;
}): AgentActivity {
  const { now } = options;
  const sources = options.sources ?? sessionSources();
  const limit = options.limit ?? 8;
  const since = now.getTime() - MAX_AGE_MS;
  const sessions: AgentSession[] = [];
  const quotas: AgentQuota[] = [];

  const claude = newest(
    entries(sources.claude)
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) =>
        transcripts(path.join(sources.claude, entry.name), since),
      ),
    limit,
  );
  let claudeLimit: Date | undefined;
  for (const transcript of claude) {
    const read = claudeSession(transcript, now);
    if (!read) continue;
    sessions.push(read.session);
    // Only the newest conversation knows whether the limit is still in force.
    if (transcript === claude[0]) claudeLimit = read.limit;
  }
  if (claudeLimit)
    quotas.push({
      agent: "claude",
      window: "límite",
      usedPercent: 100,
      resetsAt: claudeLimit.toISOString(),
    });

  let quotaAt = 0;
  let codexQuota: AgentQuota[] = [];
  for (const transcript of newest(
    codexTranscripts(sources.codex, since),
    limit,
  )) {
    const read = codexSession(transcript, now);
    if (read.session) sessions.push(read.session);
    if (read.quotaAt > quotaAt) {
      quotaAt = read.quotaAt;
      codexQuota = read.quotas;
    }
  }
  quotas.push(...codexQuota);

  for (const session of listRecentCodexSessions(
    sources.antigravity,
    Math.min(limit, 5),
  )) {
    const updated = Date.parse(session.updatedAt);
    if (updated < since) continue;
    sessions.push({
      id: session.sessionId,
      agent: "antigravity",
      project: "",
      goal: clip(session.lastGoal, 200),
      state: now.getTime() - updated < ALIVE_MS ? "working" : "waiting",
      last: "",
      updatedAt: session.updatedAt,
    });
  }
  sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { sessions, quotas };
}

/** "Hace 5 minutos te toca a ti en helen": one line per conversation, the newest first. */
export function describeSessions(
  activity: AgentActivity,
  options: {
    now: Date;
    timezone: string;
    locale: string;
    lang: "es" | "en";
    agent?: string;
    project?: string;
  },
): { text: string; speech: string } {
  const es = options.lang === "es";
  const sessions = activity.sessions.filter(
    (session) =>
      (!options.agent || session.agent === options.agent) &&
      (!options.project ||
        session.project.toLowerCase() === options.project.toLowerCase()),
  );
  const about = [
    options.agent ? AGENT_LABEL[options.agent] : "",
    options.project ? `${es ? "en" : "in"} ${options.project}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (!sessions.length) {
    const none = es
      ? `No veo conversaciones${about ? ` de ${about}` : " con tus IAs"} en este ordenador en los últimos 14 días.`
      : `No ${about || "AI"} conversations on this computer in the last 14 days.`;
    return { text: none, speech: none };
  }
  const label = {
    working: es ? "trabajando ahora" : "working now",
    waiting: es ? "te toca a ti" : "your turn",
    stopped: es ? "se quedó a medias" : "cut half way",
  };
  // Asking about one thing deserves the whole answer; asking about everything, one line each.
  const detailed = sessions.length === 1 || Boolean(about);
  const shown = sessions.slice(0, detailed ? 3 : 8);
  const lines = shown.map((session) => {
    const head = `• ${AGENT_LABEL[session.agent]}${session.project ? ` · ${session.project}` : ""} — ${label[session.state]} (${shortWhen(new Date(session.updatedAt), options.now, options.timezone, options.locale)})`;
    const goal = session.goal
      ? `\n  ${es ? "Le pediste" : "You asked"}: ${clip(session.goal, detailed ? 200 : 90)}`
      : "";
    const last =
      detailed && session.last
        ? `\n  ${es ? "Lo último que dijo" : "Its last words"}: ${session.last}`
        : "";
    return `${head}${goal}${last}`;
  });
  const quotas = activity.quotas
    .filter((quota) => !options.agent || quota.agent === options.agent)
    .filter((quota) => quota.usedPercent !== null)
    .map(
      (quota) =>
        `${AGENT_LABEL[quota.agent]} (${quota.window}): ${quota.usedPercent}%${
          quota.resetsAt
            ? `, ${es ? "vuelve" : "resets"} ${shortWhen(new Date(quota.resetsAt), options.now, options.timezone, options.locale)}`
            : ""
        }`,
    );
  const count = (state: AgentSession["state"]): number =>
    sessions.filter((session) => session.state === state).length;
  const speech = es
    ? `${count("working")} trabajando, ${count("waiting")} esperándote y ${count("stopped")} a medias.`
    : `${count("working")} working, ${count("waiting")} waiting for you, ${count("stopped")} cut half way.`;
  return {
    text: [
      ...lines,
      ...(quotas.length
        ? ["", `${es ? "Cuota usada" : "Quota used"}: ${quotas.join("; ")}.`]
        : []),
    ].join("\n"),
    speech,
  };
}
