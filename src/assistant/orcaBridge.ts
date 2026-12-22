import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findSecrets, redact } from "../core/secrets.js";
import type { AssistantConfig, ChannelName } from "./home.js";
import { fold, tokens } from "./text.js";

/**
 * Bridge to the ai-ecosystem queue (Orca). HELEN only READS the queue and quota files; every change goes
 * through `orca-queue.ps1` with validated arguments, so the engine keeps its own locking and rules.
 */

export type OrcaAgent = "claude" | "codex" | "agy";
export interface OrcaTask {
  id: string;
  status: string;
  agent: string;
  goal: string;
  projectPath?: string;
  targetIso?: string;
  scheduledTime?: string;
  waitingReason?: string;
  conversationId?: string;
  finishedAt?: string;
}
export interface OrcaReset {
  platform: string;
  title: string;
  at: Date;
}
export interface OrcaState {
  tasks: OrcaTask[];
  resets: OrcaReset[];
  warnings: string[];
}
export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  /** The engine was still running when HELEN stopped waiting for it. */
  timedOut?: boolean;
}
export type OrcaExec = (file: string, args: string[]) => Promise<ExecResult>;

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ANSWER_BYTES = 64 * 1024;
/** What the runner accepts, minus a leading dash: "-Clear" as an id would reach PowerShell as a switch. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const GENERATED_ID = /^task-[0-9a-f]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A task this late did not start: Windows never fired its alarm. */
const OVERDUE_MS = 10 * 60_000;
/** The engine gives a provider four hours; after that a "running" task is a leftover. */
const STALE_RUN_MS = 5 * 3_600_000;
const RECENT_MS = 48 * 3_600_000;

export const AGENT_LABEL: Record<string, string> = {
  claude: "Claude",
  codex: "Codex",
  agy: "Antigravity",
  antigravity: "Antigravity",
};

export type TaskState = "waiting" | "blocked" | "running" | "done" | "failed";
const STATUS: Record<string, { state: TaskState; es: string; en: string }> = {
  PENDING: { state: "waiting", es: "pendiente", en: "pending" },
  WAITING_QUOTA: {
    state: "waiting",
    es: "espera cuota",
    en: "waiting for quota",
  },
  WAITING_AUTH: {
    state: "blocked",
    es: "espera que inicies sesión",
    en: "waiting for you to sign in",
  },
  WAITING_RUNTIME: {
    state: "blocked",
    es: "Orca no responde",
    en: "Orca is not responding",
  },
  WAITING_UNSUPPORTED: {
    state: "blocked",
    es: "no se puede lanzar sola",
    en: "cannot be launched unattended",
  },
  SUBMITTED_UNCONFIRMED: {
    state: "blocked",
    es: "enviada, sin confirmar",
    en: "sent, not confirmed",
  },
  DISPATCHING: { state: "running", es: "arrancando", en: "starting" },
  DISPATCHED: { state: "running", es: "en curso", en: "running" },
  COMPLETED: { state: "done", es: "terminada", en: "finished" },
  FAILED: { state: "failed", es: "falló", en: "failed" },
};
const CANCELLABLE = [
  "PENDING",
  "WAITING_AUTH",
  "WAITING_QUOTA",
  "WAITING_RUNTIME",
  "WAITING_UNSUPPORTED",
  "FAILED",
];

// ------------------------------------------------------------------------------------- broken accents

const C1 = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
function repairRun(run: string): string {
  const bytes: number[] = [];
  for (const ch of run) {
    const code = ch.charCodeAt(0);
    const byte = code < 256 ? code : 0x80 + C1.indexOf(ch);
    if (byte < 0x80) return run;
    bytes.push(byte);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(bytes),
    );
  } catch {
    return run;
  }
}

/** Undoes UTF-8 that some tool read as Windows-1252, once or several times over. Display only. */
export function repairText(text: string): string {
  let current = text;
  for (let level = 0; level < 5; level += 1) {
    const next = current.replace(
      /[\u00c2\u00c3\u00e2\u00f0]\P{ASCII}+/gu,
      repairRun,
    );
    if (next === current) break;
    current = next;
  }
  return current;
}

// ------------------------------------------------------------------------------- settings and projects

export interface AutomationSettings {
  dir: string;
  projectPath?: string;
  projects: Record<string, string>;
  projectsRoot?: string;
  canQueue: boolean;
}
export interface Project {
  name: string;
  path: string;
}

/** `automation`, or what the older `observer` block already knows, within the channels and permissions it grants. */
export function automationSettings(
  config: AssistantConfig,
  channel: ChannelName,
): AutomationSettings | undefined {
  if (config.automation)
    return {
      dir: config.automation.ecosystemDir,
      projectPath: config.automation.projectPath,
      projects: config.automation.projects,
      projectsRoot: config.automation.projectsRoot,
      canQueue: true,
    };
  const observer = config.observer;
  if (
    !observer?.allowedChannels.includes(channel) ||
    !observer.permissions.includes("system:read")
  )
    return undefined;
  return {
    dir: path.join(observer.profileRoot, "ai-ecosystem"),
    projectPath: observer.projectRoot,
    projects: {},
    canQueue: observer.permissions.includes("automation:queue"),
  };
}

/** Last folder of a Windows or POSIX path; a Claude worktree counts as its project. */
export const projectName = (dir: string): string =>
  dir
    .split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0]!
    .split(/[\\/]/)
    .filter(Boolean)
    .at(-1) ?? "";

export function listProjects(settings: AutomationSettings): Project[] {
  const found = new Map<string, Project>();
  const add = (name: string, dir: string): void => {
    if (name && !found.has(fold(name)))
      found.set(fold(name), { name, path: dir });
  };
  for (const [name, dir] of Object.entries(settings.projects)) add(name, dir);
  if (settings.projectPath)
    add(projectName(settings.projectPath), settings.projectPath);
  if (settings.projectsRoot)
    try {
      for (const entry of fs.readdirSync(settings.projectsRoot, {
        withFileTypes: true,
      }))
        // Links report isDirectory() === false, so nothing outside the folder is offered.
        if (entry.isDirectory() && !/^[._$]/.test(entry.name))
          add(entry.name, path.join(settings.projectsRoot, entry.name));
    } catch {
      // A drive that is not mounted: the named projects still work.
    }
  return [...found.values()];
}

const words = (text: string): string[] =>
  fold(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The project a sentence talks about: its whole name, or the first word of a long one ("rka" for RKA_P3_Overleaf). */
export function mentionedProject(
  projects: Project[],
  text: string,
): Project | undefined {
  const said = ` ${words(text).join(" ")} `;
  const position = (name: string): number => said.lastIndexOf(` ${name} `);
  const candidates = projects
    .map((project) => {
      const parts = words(project.name);
      const whole = parts.join(" ");
      const head = parts[0] ?? "";
      const name =
        position(whole) >= 0
          ? whole
          : parts.length > 1 && head.length >= 3 && position(head) >= 0
            ? head
            : "";
      return { project, name, whole: name === whole };
    })
    .filter((entry) => entry.name);
  const explicit = (name: string): number =>
    new RegExp(
      ` (?:en|proyecto|repo|repositorio|carpeta|project)(?: el| la| the)? ${name} `,
    ).test(said)
      ? 1
      : 0;
  candidates.sort(
    (a, b) =>
      explicit(b.name) - explicit(a.name) ||
      Number(b.whole) - Number(a.whole) ||
      b.name.length - a.name.length ||
      position(b.name) - position(a.name),
  );
  return candidates[0]?.project;
}

// ------------------------------------------------------------------------------------- reading the queue

const queueFile = (dir: string): string =>
  process.env.ORCA_QUEUE_PATH || path.join(dir, "orca_nightly_queue.json");

/** A regular file, not a link, small enough to read. */
function readJsonFile(file: string): unknown | undefined {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return undefined;
    // Windows PowerShell writes a BOM; JSON.parse rejects it.
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;

export function readOrcaState(dir: string): OrcaState {
  const warnings: string[] = [];
  const tasks: OrcaTask[] = [];
  const resets: OrcaReset[] = [];
  const queue = readJsonFile(queueFile(dir)) as { tasks?: unknown } | undefined;
  if (!queue || !Array.isArray(queue.tasks)) warnings.push("queue");
  else
    for (const raw of queue.tasks as Array<Record<string, unknown>>) {
      const id = str(raw?.id);
      const status = str(raw?.status);
      if (!id || !status) continue;
      const receipt = raw.providerReceipt as
        | Record<string, unknown>
        | undefined;
      tasks.push({
        id,
        status,
        agent: str(raw.agent) ?? "claude",
        goal: str(raw.goal) ?? "",
        projectPath: str(raw.projectPath),
        targetIso: str(raw.targetIso),
        scheduledTime: str(raw.scheduledTime),
        waitingReason: str(raw.waitingReason),
        conversationId: str(raw.conversationId),
        finishedAt: str(receipt?.finishedAt),
      });
    }
  const quota = readJsonFile(path.join(dir, "quota_resets.json"));
  if (!Array.isArray(quota)) warnings.push("quota");
  else
    for (const raw of quota as Array<Record<string, unknown>>) {
      const iso = str(raw?.resetIso);
      const at = iso ? new Date(iso) : undefined;
      if (!at || Number.isNaN(at.getTime())) continue;
      resets.push({
        platform: (str(raw.platform) ?? "").toLowerCase(),
        title: str(raw.title) ?? "",
        at,
      });
    }
  return { tasks, resets, warnings };
}

const instant = (iso?: string): number => (iso ? Date.parse(iso) : NaN);

/** What a task is doing, in words the owner can act on. */
export function describeTask(
  task: OrcaTask,
  now: Date,
  lang: "es" | "en" = "es",
): { state: TaskState; label: string; hint?: string; overdue?: boolean } {
  const es = lang === "es";
  const known = STATUS[task.status];
  if (!known) return { state: "blocked", label: clip(task.status, 40) };
  const late = now.getTime() - instant(task.targetIso);
  if (task.status === "PENDING" && late > OVERDUE_MS)
    return {
      state: "blocked",
      label: es ? "no arrancó a su hora" : "did not start on time",
      overdue: true,
    };
  const base = { state: known.state, label: es ? known.es : known.en };
  if (task.status === "WAITING_AUTH")
    return {
      ...base,
      hint: task.agent === "codex" ? "codex login" : "claude login",
    };
  if (known.state === "running" && late > STALE_RUN_MS)
    return {
      ...base,
      hint: es
        ? "lleva más de 5 horas; puede haberse cortado"
        : "running for over 5 hours; it may have been cut",
    };
  return base;
}

/** The beginning of what the agent answered, from the engine's own receipt folder. */
export function readTaskAnswer(
  dir: string,
  id: string,
  max = 600,
): string | undefined {
  if (!SAFE_ID.test(id)) return undefined;
  const file = path.join(`${queueFile(dir)}.jobs`, `${id}.md.response.txt`);
  let descriptor: number | undefined;
  try {
    if (!fs.lstatSync(file).isFile()) return undefined;
    descriptor = fs.openSync(file, "r");
    const buffer = Buffer.alloc(MAX_ANSWER_BYTES);
    const bytes = fs.readSync(descriptor, buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, bytes).toString("utf8");
    return clip(text.replace(/^\uFEFF/, ""), max) || undefined;
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

/**
 * When to start something "as soon as the quota returns": a couple of minutes after the reset. Undefined when
 * nothing says this agent has run out, so it can start now.
 */
export function quotaDue(
  state: OrcaState,
  quotas: Array<{
    agent: string;
    usedPercent: number | null;
    resetsAt: string | null;
  }>,
  agent: string,
  now: Date,
): Date | undefined {
  // The agent's own meter is fresher than the hand-kept list, and every exhausted window has to come back.
  const measured = quotas.filter(
    (quota) => quota.agent === agent && quota.usedPercent !== null,
  );
  const resets = measured.length
    ? measured
        .filter((quota) => quota.usedPercent! >= 95 && quota.resetsAt)
        .map((quota) => Date.parse(quota.resetsAt!))
    : state.resets
        .filter((reset) => reset.platform === agent)
        .map((reset) => reset.at.getTime())
        .sort((a, b) => a - b)
        .filter((at) => at > now.getTime())
        .slice(0, 1);
  const last = Math.max(0, ...resets);
  return last > now.getTime() ? new Date(last + 2 * 60_000) : undefined;
}

// --------------------------------------------------------------------------------------------- summary

/** "hoy 19:00", "ayer 08:05", "mié, 11 nov 19:50". */
export function shortWhen(
  date: Date,
  now: Date,
  timezone: string,
  locale: string,
): string {
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(d);
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
  const days = Math.round(
    (Date.parse(day(date)) - Date.parse(day(now))) / 86_400_000,
  );
  const es = locale.startsWith("es");
  if (days === 0) return `${es ? "hoy" : "today"} ${time}`;
  if (days === 1) return `${es ? "mañana" : "tomorrow"} ${time}`;
  if (days === -1) return `${es ? "ayer" : "yesterday"} ${time}`;
  const label = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
  return `${label} ${time}`;
}

/** What the owner types to name a task: eight characters of a generated id, or a handwritten one in full. */
export const shortId = (id: string): string =>
  GENERATED_ID.test(id) ? id.slice(5, 13) : id.replace(/^task-(?=.)/, "");

/** One readable line: accents repaired, credentials hidden, cut to size. */
export const clip = (text: string, max: number): string => {
  const one = redact(repairText(text)).replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

export interface SummaryOptions {
  dir: string;
  lang: "es" | "en";
  now: Date;
  timezone: string;
  locale: string;
  /** The owner's verified channel. Without it nothing is read. */
  owner: boolean;
  /** Goals may be sensitive: shown only on channels allowed to show private text. */
  showGoals: boolean;
  provider?: string;
}

/** One answer to "what is pending, on which provider, and when does quota return". */
export function summarizeOrcaWork(options: SummaryOptions): {
  text: string;
  speech: string;
  /** Tasks the owner can still cancel, for buttons. */
  cancellable: OrcaTask[];
} {
  const { now, lang } = options;
  const es = lang === "es";
  const only = (text: string) => ({ text, speech: text, cancellable: [] });
  if (!options.owner)
    return only(
      es
        ? "Consulta la cola de automatizaciones desde el canal verificado del propietario."
        : "View the automation queue from the owner's verified channel.",
    );
  const state = readOrcaState(options.dir);
  if (state.warnings.includes("queue"))
    return only(
      es
        ? "No puedo leer la cola de Orca. Revisa la ruta en automation.ecosystemDir."
        : "I cannot read the Orca queue. Check automation.ecosystemDir.",
    );
  const wanted = options.provider === "antigravity" ? "agy" : options.provider;
  const at = (iso?: string): string | undefined =>
    Number.isNaN(instant(iso))
      ? undefined
      : shortWhen(new Date(iso!), now, options.timezone, options.locale);
  const mine = state.tasks
    .filter((task) => !wanted || task.agent === wanted)
    .map((task) => ({ task, view: describeTask(task, now, lang) }));
  const open = mine.filter(
    ({ view }) => view.state !== "done" && view.state !== "failed",
  );
  const failed = mine.filter(({ view }) => view.state === "failed");
  const recent = mine
    .filter(({ task, view }) => {
      const ended = instant(task.finishedAt ?? task.targetIso);
      return view.state === "done" && now.getTime() - ended <= RECENT_MS;
    })
    .sort((a, b) =>
      (b.task.finishedAt ?? "").localeCompare(a.task.finishedAt ?? ""),
    )
    .slice(0, 5);
  const project = (task: OrcaTask): string =>
    options.showGoals && task.projectPath
      ? ` · ${clip(projectName(task.projectPath), 40)}`
      : "";
  const lines: string[] = [
    es
      ? `Automatizaciones: ${open.length} abiertas${failed.length ? `, ${failed.length} fallidas` : ""}.`
      : `Automations: ${open.length} open${failed.length ? `, ${failed.length} failed` : ""}.`,
  ];
  for (const agent of new Set([...open, ...failed].map((e) => e.task.agent))) {
    lines.push("", AGENT_LABEL[agent] ?? clip(agent, 20));
    const rows = [...open, ...failed]
      .filter(({ task }) => task.agent === agent)
      .sort((a, b) =>
        (a.task.targetIso ?? "").localeCompare(b.task.targetIso ?? ""),
      );
    for (const { task, view } of rows) {
      const goal = options.showGoals ? ` — ${clip(task.goal, 70)}` : "";
      const reason =
        view.hint ??
        (options.showGoals && task.waitingReason
          ? clip(task.waitingReason, 50)
          : "");
      lines.push(
        `• ${at(task.targetIso) ?? task.scheduledTime ?? "—"} · ${view.label}${project(task)}${goal}${reason ? ` (${reason})` : ""} [${clip(shortId(task.id), 100)}]`,
      );
    }
  }
  if (recent.length) {
    lines.push("", es ? "Terminadas hace poco" : "Recently finished");
    for (const { task } of recent) {
      const answer = options.showGoals
        ? readTaskAnswer(options.dir, task.id, 160)
        : undefined;
      lines.push(
        `• ${AGENT_LABEL[task.agent] ?? clip(task.agent, 20)}${project(task)} · ${at(task.finishedAt ?? task.targetIso)}${
          answer
            ? `: ${answer}`
            : options.showGoals
              ? ` — ${clip(task.goal, 70)}`
              : ""
        }`,
      );
    }
  }
  const upcoming = state.resets
    .filter((r) => r.at.getTime() > now.getTime())
    .filter((r) => !wanted || r.platform === wanted)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  if (upcoming.length) {
    lines.push("", es ? "Cuota:" : "Quota:");
    for (const reset of upcoming.slice(0, 5)) {
      const name =
        AGENT_LABEL[reset.platform] ?? (clip(reset.platform, 20) || "?");
      lines.push(
        `• ${name} ${es ? "vuelve" : "returns"} ${shortWhen(reset.at, now, options.timezone, options.locale)}`,
      );
    }
  }
  if (!open.length && !failed.length && !upcoming.length && !recent.length)
    lines.push(es ? "No hay nada pendiente." : "Nothing pending.");
  const blocked = open.filter(({ view }) => view.state === "blocked").length;
  const speech = es
    ? `Hay ${open.length} automatizaciones abiertas${blocked ? `; ${blocked} te necesitan` : ""}.`
    : `${open.length} automations are open${blocked ? `; ${blocked} need you` : ""}.`;
  return {
    text: lines.join("\n"),
    speech,
    cancellable: [...open, ...failed]
      .map(({ task }) => task)
      .filter((task) => isCancellable(task)),
  };
}

// --------------------------------------------------------------------------------- changes, by the engine

export const defaultOrcaExec: OrcaExec = (file, args) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        // Before queueing, the engine asks the provider for its quota, and that is slow.
        timeout: 90_000,
        maxBuffer: 1024 * 1024,
        shell: false,
      },
      (error, stdout, stderr) => {
        const code =
          error && typeof (error as { code?: unknown }).code === "number"
            ? ((error as { code: number }).code as number)
            : error
              ? 1
              : 0;
        resolve({
          code,
          stdout: String(stdout),
          stderr: String(stderr),
          timedOut: Boolean(error?.killed),
        });
      },
    );
  });

function engine(dir: string): { shell: string; script: string } | undefined {
  const script = path.join(dir, "orca-queue.ps1");
  try {
    if (!fs.lstatSync(script).isFile()) return undefined;
  } catch {
    return undefined;
  }
  return {
    shell: process.platform === "win32" ? "powershell.exe" : "pwsh",
    script,
  };
}
const BASE = [
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
];

const isCancellable = (task: OrcaTask): boolean =>
  CANCELLABLE.includes(task.status) && SAFE_ID.test(task.id);

/** Words that name the kind of thing, not which one ("la tarea de claude del tfg"). */
const GENERIC = new Set(
  tokens(
    "tarea tareas automatización programada programadas cola orca ia task automation queued",
  ),
);

/**
 * Resolve what the owner wrote (an id, its first characters, or words of the goal, project or agent) to
 * exactly one cancellable task.
 */
export function resolveTaskId(
  dir: string,
  input: string,
):
  | { id: string }
  | {
      error: "not_found" | "ambiguous" | "invalid" | "not_cancellable";
      candidates?: OrcaTask[];
    } {
  const wanted = input.trim().toLowerCase();
  const bare = wanted.replace(/^task-/, "");
  const said = tokens(input).filter((word) => !GENERIC.has(word));
  if (bare.length < 3 && !said.length) return { error: "invalid" };
  const all = readOrcaState(dir).tasks;
  const pick = (matches: OrcaTask[]) => {
    const open = matches.filter(isCancellable);
    if (open.length === 1) return { id: open[0]!.id };
    if (open.length > 1)
      return { error: "ambiguous" as const, candidates: open };
    return matches.length ? { error: "not_cancellable" as const } : undefined;
  };
  const byId = SAFE_ID.test(bare)
    ? (pick(all.filter((t) => t.id.toLowerCase() === wanted)) ??
      pick(all.filter((t) => t.id.toLowerCase() === `task-${bare}`)) ??
      (bare.length >= 6
        ? pick(
            all.filter((t) =>
              t.id
                .toLowerCase()
                .replace(/^task-/, "")
                .startsWith(bare),
            ),
          )
        : undefined))
    : undefined;
  if (byId) return byId;
  if (!said.length) return { error: "not_found" };
  return (
    pick(
      all.filter((task) => {
        const about = new Set(
          tokens(
            `${task.id} ${repairText(task.goal)} ${projectName(task.projectPath ?? "")} ${AGENT_LABEL[task.agent] ?? task.agent}`.replace(
              /[_-]/g,
              " ",
            ),
          ),
        );
        return isCancellable(task) && said.every((word) => about.has(word));
      }),
    ) ?? { error: "not_found" }
  );
}

export type OrcaOutcome =
  | {
      ok: true;
      message: string;
      id?: string;
      /** False when Windows could not set the alarm that starts the task. */
      alarm?: boolean;
    }
  | { ok: false; reason: string };

export async function cancelOrcaTask(
  dir: string,
  id: string,
  exec: OrcaExec = defaultOrcaExec,
): Promise<OrcaOutcome> {
  if (!SAFE_ID.test(id)) return { ok: false, reason: "invalid" };
  const tool = engine(dir);
  if (!tool) return { ok: false, reason: "engine" };
  const run = await exec(tool.shell, [
    ...BASE,
    tool.script,
    "-Cancel",
    id,
    "-Json",
  ]);
  if (run.code === 0) return { ok: true, message: "cancelled" };
  // Engines from before December 2026 only cancel ids they generated themselves.
  if (run.code === 2) return { ok: false, reason: "engine_old" };
  if (run.code === 3) return { ok: false, reason: "not_found" };
  if (run.code === 4) return { ok: false, reason: "not_cancellable" };
  return { ok: false, reason: run.timedOut ? "timeout" : "failed" };
}

export interface QueueRequest {
  agent: "claude" | "codex";
  due: Date;
  goal: string;
  projectPath: string;
  conversationId?: string;
}
export const MAX_QUEUE_HOURS = 7 * 24;

/** The goal travels as one argument, never through a shell; still, it may not look like a switch. */
export function validateQueueRequest(
  request: QueueRequest,
  now: Date,
): string | undefined {
  const goal = request.goal.trim();
  if (goal.length < 3 || goal.length > 2000) return "goal_length";
  // "@codex C:\other | goal" makes the engine change agent and project behind the owner's back.
  if (/^[-/@]/.test(goal) || [...goal].some((ch) => ch.charCodeAt(0) < 32))
    return "goal_chars";
  if (findSecrets(goal).length) return "goal_secret";
  if (request.agent !== "claude" && request.agent !== "codex") return "agent";
  if (request.conversationId && !UUID.test(request.conversationId))
    return "conversation";
  const ms = request.due.getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return "past";
  if (ms > MAX_QUEUE_HOURS * 3_600_000) return "too_far";
  if (
    !path.isAbsolute(request.projectPath) &&
    !/^[A-Za-z]:[\\/]/.test(request.projectPath)
  )
    return "project";
  return undefined;
}

export async function queueOrcaTask(
  dir: string,
  request: QueueRequest,
  now: Date,
  exec: OrcaExec = defaultOrcaExec,
): Promise<OrcaOutcome> {
  const invalid = validateQueueRequest(request, now);
  if (invalid) return { ok: false, reason: invalid };
  const tool = engine(dir);
  if (!tool) return { ok: false, reason: "engine" };
  if (process.platform === "win32" && !fs.existsSync(request.projectPath))
    return { ok: false, reason: "project_missing" };
  const goal = request.goal.trim();
  const minutes = Math.max(
    1,
    Math.ceil((request.due.getTime() - now.getTime()) / 60_000),
  );
  const args = [
    ...BASE,
    tool.script,
    "-Goal",
    goal,
    "-Agent",
    request.agent,
    "-ProjectPath",
    request.projectPath,
    "-In",
    `${minutes}m`,
    "-ExecutionBackend",
    "provider-cli",
  ];
  if (request.conversationId)
    args.push("-ConversationId", request.conversationId);
  const before = new Set(readOrcaState(dir).tasks.map((task) => task.id));
  const run = await exec(tool.shell, args);
  const output = `${run.stdout}\n${run.stderr}`;
  // The queue file is the truth: a slow engine may have saved the task before it was cut off.
  const id =
    readOrcaState(dir).tasks.find(
      (task) => !before.has(task.id) && task.goal === goal,
    )?.id ?? /\bID:\s+(task-[0-9a-f]{32})\b/.exec(output)?.[1];
  if (run.code !== 0 && !id)
    return { ok: false, reason: run.timedOut ? "timeout" : "failed" };
  return {
    ok: true,
    message: "queued",
    ...(id ? { id } : {}),
    alarm: !/no registro el despertador|guardada sin alarma/i.test(output),
  };
}
