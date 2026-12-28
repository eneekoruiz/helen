import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getAntigravityBrainDir,
  listRecentCodexSessions,
} from "./codexBridge.js";
import { describeTool } from "./agentPermissions.js";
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
  /** What there is behind a turn that is not going on. */
  why?: SessionWhy;
  /** What it asks him, or what went wrong. */
  ask?: string;
  /** The answers it offers, when it asks him to choose. */
  options?: string[];
  /** Its own list of things to do. */
  left?: { done: number; total: number; next?: string };
  /** With `quota`: when it can go on. */
  resetsAt?: string;
  /** With `permission`: the question he can answer from the web. */
  permission?: string;
  /** Working, and what it has been on for a while: a long command, or a permission nobody has told about. */
  doing?: string;
  /** Beginning of the last answer. */
  last: string;
  updatedAt: string;
}
/**
 * permission: it wants to do something and needs his yes. question: it asks him. done: it finished. half: it stopped
 * with things to do. quota: its limit is over. failed: an error. stopped: he stopped it.
 */
export type SessionWhy =
  "permission" | "question" | "done" | "half" | "quota" | "failed" | "stopped";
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
/** Changing a file takes no time: if it has not happened yet, it is waiting for his permission. */
const INSTANT = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const INSTANT_MS = 30_000;
/** From here on it is worth saying what it is on. */
const LONG_MS = 90_000;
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

type Ending = Pick<
  AgentSession,
  "state" | "why" | "ask" | "options" | "left" | "resetsAt" | "doing"
>;

/** What it asks him in its last words, if it ends asking: the question may have its options below or a line after it. */
export function lastQuestion(said: string): string | undefined {
  const lines = said
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  let options = 0;
  for (const line of lines.reverse()) {
    if (/^(?:[-*•]|\d+[.)]|[a-d]\))\s/i.test(line) && !line.includes("?")) {
      if ((options += 1) > 8) return undefined;
      continue;
    }
    const found = [...line.matchAll(/[^.!?¿]*¿[^?]*\?|[^.!?¿]+\?/g)].at(-1);
    if (!found) return undefined;
    // "¿Lo subo? Dímelo y sigo." asks; a question in the middle of an explanation does not.
    if (line.length - (found.index + found[0].length) > 120) return undefined;
    return found[0].replace(/\*\*|`/g, "").trim();
  }
  return undefined;
}

/** Things to do, however each program writes them down. */
class Plan {
  private items = new Map<string, { title: string; status: string }>();
  /** One left over from something he asked before says nothing about how this went. */
  private current = false;
  newTurn(): void {
    this.current = false;
  }
  replace(items: Array<{ title: string; status: string }>): void {
    this.items = new Map(items.map((item, i) => [String(i), item]));
    this.current = true;
  }
  set(id: string, change: { title?: string; status?: string }): void {
    this.current = true;
    if (change.status === "deleted") {
      this.items.delete(id);
      return;
    }
    const known = this.items.get(id) ?? { title: "", status: "pending" };
    this.items.set(id, {
      title: change.title || known.title,
      status: change.status || known.status,
    });
  }
  left(): AgentSession["left"] {
    const all = [...this.items.values()];
    const open = all.filter(({ status }) => status !== "completed");
    if (!all.length || !this.current) return undefined;
    const next = open.find(({ status }) => status === "in_progress") ?? open[0];
    return {
      done: all.length - open.length,
      total: all.length,
      ...(next?.title ? { next: clip(next.title, 120) } : {}),
    };
  }
}

/** A question with its options, as both programs ask it. */
function chosen(input: Json): Pick<AgentSession, "ask" | "options"> {
  const questions = (
    Array.isArray(input.questions) ? input.questions : [input]
  ).map(record);
  const [first] = questions;
  const options = (Array.isArray(first?.options) ? first.options : [])
    .map((option) => text(record(option).label) || text(option))
    .filter(Boolean)
    .map((label) => clip(label, 80));
  return {
    ask: clip(
      questions
        .map((one) => text(one.question))
        .filter(Boolean)
        .join(" / "),
      400,
    ),
    // Only one question can be answered with one tap.
    ...(questions.length === 1 && first?.multiSelect !== true && options.length
      ? { options: options.slice(0, 6) }
      : {}),
  };
}

/** How a turn that ended well leaves things. */
function finished(said: string, left: AgentSession["left"]): Ending {
  const ask = lastQuestion(said);
  const open = left && left.done < left.total;
  return {
    state: "waiting",
    why: ask ? "question" : open ? "half" : "done",
    ...(ask ? { ask: clip(ask, 400) } : {}),
    ...(open ? { left } : {}),
  };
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

const blocks = (content: unknown): Json[] =>
  Array.isArray(content) ? content.map(record) : [];
const wordsOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : blocks(content)
        .filter((block) => block.type === "text")
        .map((block) => text(block.text))
        .join("\n");

/** The words of a message, without what the program adds to it (commands, reminders, tool results). */
function plainText(content: unknown): string {
  const raw = wordsOf(content);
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
  let whole = "";
  let limit: Date | undefined;
  let error = "";
  let ending: "answer" | "open" | "cut" = "open";
  const plan = new Plan();
  /** What it has asked its tools to do and has no result yet. */
  const pending = new Map<string, { tool: string; input: Json }>();
  /** The titles of the new things to do, until the result says their number. */
  const titles = new Map<string, string>();
  for (const line of tail) {
    if (line.isSidechain === true) continue;
    const message = record(line.message);
    const said = plainText(message.content);
    if (line.type === "user") {
      for (const block of blocks(message.content)) {
        if (block.type !== "tool_result") continue;
        const id = text(block.tool_use_id);
        pending.delete(id);
        const made = /#(\d+)/.exec(wordsOf(block.content))?.[1];
        if (made && titles.has(id)) plan.set(made, { title: titles.get(id) });
      }
      if (/^\[Request interrupted/.test(said)) {
        ending = "cut";
        error = "";
        limit = undefined;
        pending.clear();
      } else {
        ending = "open";
        if (said && line.isMeta !== true) {
          goal = said;
          pending.clear();
          plan.newTurn();
        }
      }
    } else if (line.type === "assistant") {
      if (said) last = said;
      for (const block of blocks(message.content)) {
        if (block.type !== "tool_use") continue;
        const [id, tool] = [text(block.id), text(block.name)];
        const input = record(block.input);
        pending.set(id, { tool, input });
        if (tool === "TodoWrite")
          plan.replace(
            blocks(input.todos).map((todo) => ({
              title: text(todo.content),
              status: text(todo.status),
            })),
          );
        else if (tool === "TaskCreate") titles.set(id, text(input.subject));
        else if (tool === "TaskUpdate")
          plan.set(text(input.taskId), {
            title: text(input.subject),
            status: text(input.status),
          });
      }
      if (line.isApiErrorMessage === true) {
        ending = "cut";
        error = said;
        limit = claudeReset(said, new Date(text(line.timestamp) || updated));
      } else {
        ending = message.stop_reason === "end_turn" ? "answer" : "open";
        if (said) whole = wordsOf(message.content);
      }
    }
  }
  const quiet = now.getTime() - updated;
  const waiting = [...pending.values()];
  const asks = waiting.find(({ tool }) => tool === "AskUserQuestion");
  const change = waiting.find(({ tool }) => INSTANT.has(tool));
  const left = plan.left();
  const how: Ending = asks
    ? { state: "waiting", why: "question", ...chosen(asks.input) }
    : waiting.some(({ tool }) => tool === "ExitPlanMode")
      ? {
          state: "waiting",
          why: "question",
          ask: "Tiene un plan hecho. ¿Empieza?",
          options: ["Adelante con el plan"],
        }
      : ending === "answer"
        ? finished(whole, left)
        : ending === "cut"
          ? {
              state: "stopped",
              ...(!error
                ? { why: "stopped" as const }
                : limit || /limit|quota/i.test(error)
                  ? {
                      why: "quota" as const,
                      ...(limit && limit > now
                        ? { resetsAt: limit.toISOString() }
                        : {}),
                    }
                  : { why: "failed" as const, ask: clip(error, 200) }),
              ...(left ? { left } : {}),
            }
          : change && quiet > INSTANT_MS
            ? {
                state: "waiting",
                why: "permission",
                ask: describeTool(change.tool, change.input),
              }
            : quiet < ALIVE_MS
              ? {
                  state: "working",
                  ...(left ? { left } : {}),
                  ...(waiting.length && quiet > LONG_MS
                    ? {
                        doing: describeTool(
                          waiting[0]!.tool,
                          waiting[0]!.input,
                        ),
                      }
                    : {}),
                }
              : { state: "stopped", why: "half", ...(left ? { left } : {}) };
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
      goal: clip(goal, 400),
      ...how,
      last: clip(last, 600),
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

const commandOf = (input: Json): string =>
  `Ejecutar: ${[input.cmd ?? input.command].flat().map(String).join(" ")}`;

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
  let error = "";
  let ending: "answer" | "open" | "cut" = "open";
  const plan = new Plan();
  const pending = new Map<string, { tool: string; input: Json }>();
  for (const line of [...(head === tail ? [] : head), ...tail]) {
    const payload = record(line.payload);
    if (line.type === "response_item") {
      const id = text(payload.call_id);
      if (/_output$/.test(text(payload.type))) pending.delete(id);
      if (payload.type !== "function_call") continue;
      let input: Json = {};
      try {
        input = record(JSON.parse(text(payload.arguments)));
      } catch {
        // Cut half way.
      }
      const tool = text(payload.name);
      if (tool === "update_plan")
        plan.replace(
          blocks(input.plan).map((step) => ({
            title: text(step.step),
            status: text(step.status),
          })),
        );
      else pending.set(id, { tool, input });
      continue;
    }
    if (line.type !== "event_msg") continue;
    switch (payload.type) {
      case "error":
        error = text(payload.message);
        ending = "cut";
        break;
      case "user_message": {
        const said = plainText(payload.message);
        if (said && !said.startsWith("# AGENTS.md")) goal = said;
        ending = "open";
        error = "";
        pending.clear();
        plan.newTurn();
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
        if (payload.reason === "interrupted") error = "";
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
  const waiting = [...pending.values()];
  const asks = waiting.find(({ tool }) => tool === "request_user_input");
  const wants = waiting.find(
    ({ input }) =>
      input.sandbox_permissions === "require_escalated" ||
      input.with_escalated_permissions === true,
  );
  const command = waiting.find(({ input }) => input.cmd ?? input.command);
  const quiet = now.getTime() - updated;
  const left = plan.left();
  const full = quotas.find(
    ({ usedPercent, resetsAt }) => usedPercent === 100 && resetsAt,
  );
  const how: Ending = asks
    ? { state: "waiting", why: "question", ...chosen(asks.input) }
    : ending === "answer"
      ? finished(last, left)
      : ending === "cut"
        ? {
            state: "stopped",
            ...(/usage limit|quota/i.test(error) || (error && full)
              ? {
                  why: "quota" as const,
                  ...(full ? { resetsAt: full.resetsAt! } : {}),
                }
              : error
                ? { why: "failed" as const, ask: clip(error, 200) }
                : { why: "stopped" as const }),
            ...(left ? { left } : {}),
          }
        : wants && quiet > INSTANT_MS
          ? {
              state: "waiting",
              why: "permission",
              ask: clip(
                text(wants.input.justification) || commandOf(wants.input),
                400,
              ),
            }
          : quiet < ALIVE_MS
            ? {
                state: "working",
                ...(left ? { left } : {}),
                ...(command && quiet > LONG_MS
                  ? { doing: clip(commandOf(command.input), 400) }
                  : {}),
              }
            : { state: "stopped", why: "half", ...(left ? { left } : {}) };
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
            goal: clip(goal, 400),
            ...how,
            last: clip(last, 600),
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
  const reason: Record<SessionWhy, string> = es
    ? {
        permission: "te pide permiso",
        question: "te pregunta",
        done: "ha terminado",
        half: "se quedó a medias",
        quota: "se quedó sin cupo",
        failed: "falló",
        stopped: "la paraste tú",
      }
    : {
        permission: "asks for permission",
        question: "asks you",
        done: "finished",
        half: "stopped half way",
        quota: "ran out of quota",
        failed: "failed",
        stopped: "you stopped it",
      };
  const how = (session: AgentSession): string =>
    session.why ? reason[session.why] : label[session.state];
  // Asking about one thing deserves the whole answer; asking about everything, one line each.
  const detailed = sessions.length === 1 || Boolean(about);
  const shown = sessions.slice(0, detailed ? 3 : 8);
  const lines = shown.map((session) => {
    const head = `• ${AGENT_LABEL[session.agent]}${session.project ? ` · ${session.project}` : ""} — ${how(session)} (${shortWhen(new Date(session.updatedAt), options.now, options.timezone, options.locale)})`;
    const goal = session.goal
      ? `\n  ${es ? "Le pediste" : "You asked"}: ${clip(session.goal, detailed ? 200 : 90)}`
      : "";
    const asks =
      session.ask && session.state === "waiting"
        ? `\n  ${session.ask}${session.options ? ` (${session.options.join(", ")})` : ""}`
        : "";
    const last =
      detailed && session.last && !asks
        ? `\n  ${es ? "Lo último que dijo" : "Its last words"}: ${session.last}`
        : "";
    return `${head}${goal}${asks}${last}`;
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
  const count = (is: (session: AgentSession) => boolean): number =>
    sessions.filter(is).length;
  const working = count(({ state }) => state === "working");
  const over = count(({ why }) => why === "done");
  const yours = count(
    ({ state, why }) => state === "waiting" && why !== "done",
  );
  const half = count(({ state }) => state === "stopped");
  const speech = es
    ? `${working} trabajando, ${yours} esperándote, ${over} ${over === 1 ? "terminada" : "terminadas"} y ${half} a medias.`
    : `${working} working, ${yours} waiting for you, ${over} finished, ${half} cut half way.`;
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
