import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { helenVersion } from "../core/version.js";
import {
  answerPermission,
  claudeSettings,
  hasPermissionHook,
  pendingPermissions,
  permissionStamp,
  type PermissionAsk,
} from "./agentPermissions.js";
import {
  readAgentActivity,
  type AgentActivity,
  type AgentQuota,
  type AgentSession,
  type SessionSources,
} from "./agentSessions.js";
import { handleMessage, type BrainOptions } from "./brain.js";
import { clearCloudAuth, cloudToken, renewCloudAuth } from "./cloudAuth.js";
import { CLIP, runTerminal } from "./pcTerminal.js";
import { findProgram } from "./program.js";
import {
  PC_ACTIONS,
  readConfig,
  withHomeLock,
  writeConfig,
  writePrivate,
  type AssistantConfig,
  type PcAction,
} from "./home.js";
import { understand } from "./intents.js";
import {
  automationSettings,
  cancelOrcaTask,
  clip,
  describeTask,
  listProjects,
  mentionedProject,
  projectName,
  queueOrcaTask,
  quotaDue,
  readOrcaState,
  readTaskAnswer,
  type OrcaExec,
  type OrcaTask,
} from "./orcaBridge.js";
import { prepareAntigravity } from "./pcAgy.js";
import {
  readPower,
  runPcAction,
  type ControlDeps,
  type PcPower,
} from "./pcControl.js";
import {
  cpuMeter,
  ensureDevice,
  lanAddress,
  memoryUsed,
  readBattery,
  type Battery,
  type Device,
  type DeviceLoad,
  type Run,
} from "./pcDevice.js";
import {
  copyToShared,
  findFiles,
  searchRoots,
  sendToTelegram,
} from "./pcFiles.js";
import { repoWatch, type RepoState } from "./pcRepos.js";
import { findSyncthing, syncShare } from "./pcShare.js";
import {
  recordatoriosRawRequest,
  RecordatoriosHttpError,
  recordatoriosToken,
} from "./recordatorios.js";

/**
 * The link with Helen on the web. This computer tells her how the AI tasks and conversations are going and
 * does the work she asks for, always within what the local config allows. It only calls out, so nothing on
 * this computer listens to the internet. Shapes follow web/src/lib/contract.ts.
 */

interface JobResult {
  ok: boolean;
  taskId?: string;
  message?: string;
  /** What a command or an AI has said, with its lines. `message` is the short one. */
  output?: string;
}
interface JobDeps {
  home: string;
  config: AssistantConfig;
  now: Date;
  log: (message: string) => void;
  signal?: AbortSignal;
  /** The jobs that run here themselves, and how each one is stopped. */
  stops: Map<string, AbortController>;
}

interface AgentTask {
  id: string;
  agent: "claude" | "codex" | "antigravity" | "opencode";
  goal: string;
  project: string;
  status: "waiting" | "blocked" | "running" | "done" | "failed";
  runAt: string | null;
  reason?: string;
  answer?: string;
  finishedAt?: string;
}
export interface PcReport {
  device: Device;
  version: string;
  load?: DeviceLoad;
  repos?: RepoState[];
  share?: string;
  lan?: { mac: string; broadcast: string };
  tasks: AgentTask[];
  sessions: Array<Omit<AgentSession, "cwd">>;
  quotas: AgentQuota[];
  projects: string[];
  can: PcAction[];
  /** When Claude Code asks for permission here, the question gets to him. */
  asks: boolean;
  /** The pace read back from this machine: the receipt that it was applied. */
  power?: { cpuMax: number; mode?: "pleno" | "equilibrado" | "silencioso" };
  results?: Array<JobResult & { job: string }>;
}

const JobId = z.string().regex(/^[\w:.-]{1,120}$/);
const JobSchema = z.discriminatedUnion("kind", [
  z.object({
    id: JobId,
    kind: z.literal("queue"),
    agent: z.enum(["claude", "codex", "antigravity", "opencode"]),
    goal: z.string().min(1).max(2000),
    project: z.string().max(260).optional(),
    runAt: z.string().max(40),
    resume: z.string().max(80).optional(),
  }),
  z.object({
    id: JobId,
    kind: z.literal("permission"),
    request: z.string().max(80),
    allow: z.boolean(),
  }),
  z.object({
    id: JobId,
    kind: z.literal("cancel"),
    taskId: z.string().max(120),
  }),
  z.object({
    id: JobId,
    kind: z.literal("do"),
    action: z.enum(PC_ACTIONS),
    arg: z.string().max(2000).optional(),
  }),
  z.object({
    id: JobId,
    kind: z.literal("terminal"),
    command: z.string().min(1).max(2000),
    project: z.string().max(260).optional(),
  }),
  z.object({
    id: JobId,
    kind: z.literal("file"),
    query: z.string().min(2).max(200),
    to: z.enum(["telegram", "shared"]),
  }),
]);
type Job = z.infer<typeof JobSchema>;
const ReplySchema = z.object({
  jobs: z.array(z.unknown()).max(50).default([]),
  next: z.number().catch(60),
  peers: z
    .array(z.object({ name: z.string().max(80), share: z.string().max(80) }))
    .max(20)
    .catch([]),
  /** He has removed this computer from the web. */
  leave: z.literal(true).optional(),
});

/** What was asked and how it ended, on disk: a restart must never run the same job twice. */
const LedgerSchema = z.object({
  lastOk: z.string().optional(),
  problem: z.string().optional(),
  jobs: z
    .record(
      z.string(),
      z.object({
        at: z.string(),
        reported: z.boolean(),
        result: z
          .object({
            ok: z.boolean(),
            taskId: z.string().optional(),
            message: z.string().optional(),
            output: z.string().optional(),
            basket: z.unknown().optional(),
          })
          .optional(),
      }),
    )
    .default({}),
});
type Ledger = z.infer<typeof LedgerSchema>;
const ledgerFile = (home: string): string => path.join(home, "cloud-link.json");
function readLedger(home: string): Ledger {
  try {
    return LedgerSchema.parse(
      JSON.parse(fs.readFileSync(ledgerFile(home), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return LedgerSchema.parse({});
    throw new Error(
      "cloud-link.json no se puede leer; bórralo si aceptas que un trabajo reciente pueda repetirse.",
    );
  }
}

const DAY = 86_400_000;
/** A job for an hour that passed while the computer was off still runs within the same half day. */
const LATE_MS = 12 * 3_600_000;

export interface CloudOptions {
  home: string;
  log?: (message: string) => void;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  exec?: OrcaExec;
  sources?: SessionSources;
  /** Replaced in tests: processes, files and the network. */
  system?: Omit<ControlDeps, "config" | "fetcher" | "env"> & {
    battery?: () => Promise<Battery | undefined>;
    power?: () => Promise<PcPower | undefined>;
    gh?: Run;
    roots?: string[];
    shared?: string;
  };
}

// ------------------------------------------------------------------------------------------- the report

function taskReport(dir: string, task: OrcaTask, now: Date): AgentTask {
  const view = describeTask(task, now, "es");
  const runAt = task.targetIso ? new Date(task.targetIso) : undefined;
  const finished = task.finishedAt ? new Date(task.finishedAt) : undefined;
  const reason =
    view.state === "waiting" && task.status === "PENDING"
      ? undefined
      : view.state === "failed"
        ? clip(task.waitingReason ?? "Terminó con error.", 160)
        : [view.label, view.hint].filter(Boolean).join(": ");
  const answer =
    view.state === "done" ? readTaskAnswer(dir, task.id) : undefined;
  return {
    id: task.id,
    agent:
      task.agent === "codex"
        ? "codex"
        : task.agent === "agy"
          ? "antigravity"
          : "claude",
    goal: clip(task.goal, 300),
    project: projectName(task.projectPath ?? ""),
    status: view.state,
    runAt: runAt && !Number.isNaN(runAt.getTime()) ? runAt.toISOString() : null,
    ...(reason && view.state !== "done" && view.state !== "running"
      ? { reason }
      : {}),
    ...(answer ? { answer } : {}),
    ...(finished && !Number.isNaN(finished.getTime())
      ? { finishedAt: finished.toISOString() }
      : {}),
  };
}

export function buildReport(
  config: AssistantConfig,
  device: Device,
  now: Date,
  sources?: SessionSources,
  asks: PermissionAsk[] = [],
): PcReport {
  const settings = automationSettings(config, "web");
  const recent = (task: OrcaTask): boolean => {
    const { state } = describeTask(task, now);
    if (state !== "done" && state !== "failed") return true;
    const at = Date.parse(task.finishedAt ?? task.targetIso ?? "");
    return now.getTime() - at < (state === "done" ? 2 : 7) * DAY;
  };
  const activity = readAgentActivity({ now, sources });
  return {
    device,
    version: helenVersion(),
    tasks: settings
      ? readOrcaState(settings.dir)
          .tasks.filter(recent)
          .slice(-40)
          .map((task) => taskReport(settings.dir, task, now))
      : [],
    sessions: activity.sessions
      .slice(0, 20)
      .map(({ cwd: _cwd, ...session }) => {
        const ask = asks.find((one) => one.session === session.id);
        if (!ask) return session;
        const { options: _options, resetsAt: _resetsAt, ...rest } = session;
        return {
          ...rest,
          state: "waiting" as const,
          why: "permission" as const,
          ask: ask.what,
          permission: ask.id,
          updatedAt: ask.at,
        };
      }),
    quotas: activity.quotas,
    projects: settings
      ? listProjects(settings)
          .slice(0, 60)
          .map((project) => project.name)
      : [],
    can: config.cloud?.control ?? [],
    asks: hasPermissionHook(claudeSettings()),
  };
}

// ---------------------------------------------------------------------------------------------- the jobs

const refuse = (message: string): JobResult => ({ ok: false, message });
/** What a program has said, or `empty` when it has said nothing. */
const said = (
  { ok, output }: { ok: boolean; output: string },
  empty: string,
): JobResult => ({
  ok,
  message: output || empty,
  ...(output ? { output } : {}),
});
/** An AI takes its time. Past this it is not going anywhere. */
const AGENT_LIMIT = 45 * 60_000;

const REASON: Record<string, string> = {
  engine: "No encuentro orca-queue.ps1 en este PC.",
  engine_old:
    "El ai-ecosystem de este PC es antiguo; actualízalo con git pull.",
  not_found: "Esa tarea ya no está en la cola.",
  not_cancellable: "Esa tarea ya está en curso o terminada.",
  invalid: "Ese identificador no es válido.",
  goal_length: "El objetivo debe tener entre 3 y 2000 caracteres.",
  goal_chars: "El objetivo no puede empezar por «-», «/» ni «@».",
  goal_secret: "El objetivo lleva una contraseña o una clave; quítala.",
  too_far: "Solo se programa con 7 días de antelación.",
  project: "Falta decir en qué proyecto.",
  project_missing: "La carpeta de ese proyecto no existe en este PC.",
  conversation: "Esa conversación no se puede continuar.",
  timeout: "El motor tardó demasiado; mira la cola antes de repetir.",
  failed: "El motor de la cola no pudo hacerlo.",
};

async function runQueueJob(
  job: Extract<Job, { kind: "queue" }>,
  deps: JobDeps,
  options: CloudOptions,
): Promise<JobResult> {
  const settings = automationSettings(deps.config, "web");
  if (!deps.config.cloud?.runAgentTasks)
    return refuse("Este PC no deja lanzar tareas de IA desde la nube.");
  if (!settings?.canQueue)
    return refuse("En este PC no está configurada la cola de tareas de IA.");
  const { now } = deps;
  const projects = listProjects(settings);
  let project = job.project
    ? mentionedProject(projects, job.project)
    : projects.find((item) => item.path === settings.projectPath);
  let activity: AgentActivity | undefined;
  if (job.resume || job.runAt === "quota")
    activity = readAgentActivity({ now, sources: options.sources, limit: 20 });
  if (job.resume) {
    const session = activity!.sessions.find(
      (item) => item.id === job.resume && item.agent === job.agent,
    );
    // A conversation only continues from its own folder, and that folder has to be a known project.
    const folder = projects.find(
      (item) =>
        session?.cwd &&
        path.relative(path.resolve(item.path), path.resolve(session.cwd)) ===
          "",
    );
    if (!session) return refuse("No encuentro esa conversación en este PC.");
    if (!folder)
      return refuse("Esa conversación no está en un proyecto conocido.");
    project = folder;
  }
  if (!project)
    return refuse(
      job.project
        ? `No conozco el proyecto «${clip(job.project, 60)}» en este PC.`
        : REASON.project!,
    );
  if (job.agent === "opencode") {
    // OpenCode has no orca queue: it runs here, in the project, and the
    // answer comes back as the job result. No tunnel, no open port: this
    // computer called out and took the work.
    if (!findProgram("opencode", options.env))
      return refuse(
        "OpenCode no está instalado en este ordenador: npm i -g opencode-ai.",
      );
    const out = await runTerminal(
      "opencode run",
      project.path,
      {
        env: options.env,
        limitMs: AGENT_LIMIT,
        signal: stopOf(job.id, deps, options),
      },
      job.goal,
    );
    return said(
      out,
      out.ok ? "OpenCode ha terminado." : "OpenCode no ha podido hacerlo.",
    );
  }
  if (job.agent === "antigravity")
    return refuse(
      await prepareAntigravity(
        deps.home,
        job.goal,
        project.path,
        now,
        options.system?.exec,
        options.system?.platform,
      ),
    );
  let due: Date;
  if (job.runAt === "quota")
    due =
      quotaDue(readOrcaState(settings.dir), activity!.quotas, job.agent, now) ??
      now;
  else {
    due = new Date(job.runAt);
    if (Number.isNaN(due.getTime())) return refuse("La hora no es válida.");
    if (now.getTime() - due.getTime() > LATE_MS)
      return refuse("El PC estaba apagado a esa hora y ya ha pasado.");
  }
  const outcome = await queueOrcaTask(
    settings.dir,
    {
      agent: job.agent,
      due: new Date(Math.max(due.getTime(), now.getTime() + 60_000)),
      goal: job.goal.replace(/\s+/g, " "),
      projectPath: project.path,
      ...(job.resume ? { conversationId: job.resume } : {}),
    },
    now,
    options.exec,
  );
  if (!outcome.ok) return refuse(REASON[outcome.reason] ?? REASON.failed!);
  return {
    ok: true,
    ...(outcome.id ? { taskId: outcome.id } : {}),
    ...(outcome.alarm === false
      ? {
          message:
            "Guardada, pero Windows no ha puesto el despertador: puede no salir sola.",
        }
      : {}),
  };
}

async function runJob(
  job: Job,
  deps: JobDeps,
  options: CloudOptions,
): Promise<JobResult> {
  if (job.kind === "queue") return runQueueJob(job, deps, options);
  if (job.kind === "permission") {
    if (!deps.config.cloud?.runAgentTasks)
      return refuse("Este PC no deja contestar a las IA desde la nube.");
    return answerPermission(deps.home, job.request, job.allow, deps.now)
      ? { ok: true }
      : refuse("Ese permiso ya no está pendiente en el ordenador.");
  }
  if (job.kind === "cancel") {
    const settings = automationSettings(deps.config, "web");
    const running = deps.stops.get(job.taskId);
    if (running) {
      running.abort();
      return { ok: true, taskId: job.taskId };
    }
    if (!deps.config.cloud?.runAgentTasks || !settings?.canQueue)
      return refuse("Este PC no deja tocar la cola desde la nube.");
    const outcome = await cancelOrcaTask(
      settings.dir,
      job.taskId,
      options.exec,
    );
    return outcome.ok
      ? { ok: true, taskId: job.taskId }
      : refuse(REASON[outcome.reason] ?? REASON.failed!);
  }
  if (job.kind === "terminal") {
    if (!deps.config.cloud?.control.includes("terminal"))
      return refuse(
        "Este PC no deja usar su terminal desde la nube: al conectarlo hay que contestar «Todo».",
      );
    const settings = automationSettings(deps.config, "web");
    const projects = settings ? listProjects(settings) : [];
    const project = job.project
      ? mentionedProject(projects, job.project)
      : undefined;
    if (job.project && !project)
      return refuse(
        `No conozco el proyecto «${clip(job.project, 60)}» en este PC.`,
      );
    const out = await runTerminal(job.command, project?.path, {
      env: options.env,
      signal: stopOf(job.id, deps, options),
    });
    return said(out, out.ok ? "Hecho, sin salida." : "El comando ha fallado.");
  }
  if (job.kind === "do")
    return runPcAction(job.action, job.arg, {
      ...options.system,
      config: deps.config,
      env: options.env,
      fetcher: options.fetcher,
    });
  return runFileJob(job, deps, options);
}

/** He can stop what runs here, and so can closing the program. */
function stopOf(
  id: string,
  { stops }: JobDeps,
  { signal }: CloudOptions,
): AbortSignal | undefined {
  const mine = stops.get(id)?.signal;
  return mine && signal ? AbortSignal.any([mine, signal]) : (mine ?? signal);
}

async function runFileJob(
  job: Extract<Job, { kind: "file" }>,
  deps: JobDeps,
  options: CloudOptions,
): Promise<JobResult> {
  if (!deps.config.cloud?.files)
    return refuse("Este PC no deja buscar archivos desde la nube.");
  const settings = automationSettings(deps.config, "web");
  const roots =
    options.system?.roots ??
    searchRoots(
      settings ? listProjects(settings).map((project) => project.path) : [],
    );
  const [best, ...others] = findFiles(roots, job.query);
  if (!best) return refuse(`No encuentro «${clip(job.query, 60)}» en este PC.`);
  const name = path.basename(best.file);
  const also = others.length
    ? ` También hay: ${others.map((item) => path.basename(item.file)).join(", ")}.`
    : "";
  if (job.to === "shared") {
    copyToShared(best.file, options.system?.shared);
    return {
      ok: true,
      message: `«${name}» está en la carpeta compartida.${also}`,
    };
  }
  const problem = await sendToTelegram(deps.config, best.file, name, {
    env: options.env,
    fetcher: options.fetcher,
  });
  return problem
    ? refuse(problem)
    : { ok: true, message: `Te he mandado «${name}» por Telegram.${also}` };
}

// ---------------------------------------------------------------------------------------------- the loop

/** One connection: `pass` reports once and starts whatever the cloud asks for; it never waits for the work. */
export function createCloudLink(options: CloudOptions): {
  pass(): Promise<number>;
  /** Keeps what went wrong where `cloud status` can read it. */
  fail(reason: string): void;
  /** Resolves when the work in progress is done (tests and shutdown). */
  settled(): Promise<void>;
  /** Called when a result is ready, so the loop reports it at once. */
  onResult?: () => void;
} {
  const { home } = options;
  const log = options.log ?? (() => undefined);
  const clock = options.now ?? (() => new Date());
  const ledger = readLedger(home);
  const running = new Map<string, Promise<void>>();
  const stops = new Map<string, AbortController>();
  /** One thing at a time in each of them. */
  const lines: Record<string, Promise<unknown>> = {};
  const cpu = cpuMeter();
  const repos = repoWatch(home, options.system?.gh);
  let battery: { at: number; value?: Battery } | undefined;
  let power: { at: number; value?: PcPower } | undefined;
  let share: string | undefined;
  let peers: Array<{ name: string; share: string }> = [];

  /** Everything about the computer itself; none of it may stop the report. */
  async function machine(config: AssistantConfig): Promise<
    Pick<PcReport, "load" | "repos" | "lan" | "share" | "power"> & {
      device: Device;
    }
  > {
    const identity = ensureDevice(home);
    const at = clock().getTime();
    if (!battery || at - battery.at > 120_000)
      battery = {
        at,
        value: await (options.system?.battery ?? readBattery)().catch(
          () => undefined,
        ),
      };
    if (!power || at - power.at > 60_000)
      power = {
        at,
        value: await (
          options.system?.power ??
          (() => readPower(options.system?.exec, options.system?.platform))
        )().catch(() => undefined),
      };
    const settings = automationSettings(config, "web");
    const seen = repos(settings ? listProjects(settings) : [], clock());
    if (config.cloud?.share) {
      const sync = findSyncthing(options.env);
      if (sync)
        share = await syncShare(
          sync,
          peers,
          options.system?.shared,
          options.fetcher,
        ).catch(() => share);
    } else share = undefined;
    const lan = lanAddress();
    return {
      device: {
        id: identity.id,
        name: identity.name,
        kind: battery.value ? "portatil" : "sobremesa",
        ...(identity.always ? { always: true } : {}),
      },
      load: {
        cpu: cpu(),
        memory: memoryUsed(),
        ...(battery.value ? { battery: battery.value } : {}),
      },
      ...(seen ? { repos: seen } : {}),
      ...(power.value ? { power: power.value } : {}),
      ...(lan ? { lan } : {}),
      ...(share ? { share } : {}),
    };
  }

  const save = (): void => {
    const ids = Object.keys(ledger.jobs);
    for (const id of ids.slice(0, Math.max(0, ids.length - 300)))
      if (ledger.jobs[id]!.reported) delete ledger.jobs[id];
    withHomeLock(home, () =>
      writePrivate(ledgerFile(home), JSON.stringify(ledger)),
    );
  };
  const finish = (id: string, result: JobResult): void => {
    ledger.jobs[id] = {
      at: clock().toISOString(),
      reported: false,
      result: {
        ...result,
        ...(result.message ? { message: clip(result.message, 400) } : {}),
        ...(result.output ? { output: result.output.slice(-CLIP - 200) } : {}),
      },
    };
    save();
    link.onResult?.();
  };
  const deps = (config: AssistantConfig): JobDeps => ({
    home,
    config,
    now: clock(),
    log,
    signal: options.signal,
    stops,
  });

  function accept(raw: unknown, config: AssistantConfig): void {
    const head = z.looseObject({ id: JobId, kind: z.string().max(40) });
    const known = head.safeParse(raw);
    if (!known.success) return;
    const { id } = known.data;
    if (running.has(id)) return;
    const before = ledger.jobs[id];
    if (before?.result) {
      // The cloud did not get the answer: tell it again, never do it again.
      before.reported = false;
      return;
    }
    if (before) {
      finish(
        id,
        refuse(
          "Se cortó a medias y no sé si llegó a hacerse; compruébalo antes de repetirlo.",
        ),
      );
      return;
    }
    const parsed = JobSchema.safeParse(raw);
    if (!parsed.success) {
      finish(id, refuse("Este PC no sabe hacer ese tipo de trabajo."));
      return;
    }
    // Written down before starting: what ran is never run again after a restart.
    ledger.jobs[id] = { at: clock().toISOString(), reported: false };
    save();
    const job = parsed.data;
    const perform = (): Promise<JobResult> =>
      runJob(job, deps(config), options);
    const line = lineOf(job, stops);
    if (line === "opencode" || job.kind === "terminal")
      stops.set(id, new AbortController());
    const work = line
      ? ((lines[line] = (lines[line] ?? Promise.resolve()).then(
          perform,
          perform,
        )) as Promise<JobResult>)
      : Promise.resolve().then(perform);
    running.set(
      id,
      Promise.resolve(work)
        .catch((error: unknown) => {
          log(`Nube: el trabajo ${id} falló: ${clip(String(error), 200)}`);
          return refuse("Falló al hacerlo en el PC.");
        })
        .then((result) => finish(id, result))
        .finally(() => {
          running.delete(id);
          stops.delete(id);
        }),
    );
  }

  const link: ReturnType<typeof createCloudLink> = {
    async pass() {
      const config = readConfig(home);
      if (!config.cloud) return 15;
      const token = tokenFor(home, config, options.env);
      const results = Object.entries(ledger.jobs)
        .filter(([, entry]) => entry.result && !entry.reported)
        .slice(0, 50)
        .map(([job, entry]) => ({ job, ...entry.result! }));
      const { device, ...about } = await machine(config);
      const report: PcReport = {
        ...buildReport(
          config,
          device,
          clock(),
          options.sources,
          pendingPermissions(home, clock()),
        ),
        ...about,
        ...(results.length ? { results } : {}),
      };
      const { result, refreshed } = await recordatoriosRawRequest(
        config.cloud.url,
        token,
        "/api/pc",
        report,
        { fetcher: options.fetcher, signal: options.signal },
      );
      const reply = ReplySchema.parse(result);
      if (!reply.leave)
        renewCloudAuth(home, config.cloud.url, token, refreshed);
      if (reply.leave) {
        disconnectCloud(home);
        ledger.problem = "Lo has quitado desde la web.";
        save();
        return 15;
      }
      for (const { job } of results) ledger.jobs[job]!.reported = true;
      peers = reply.peers;
      ledger.lastOk = clock().toISOString();
      delete ledger.problem;
      for (const job of reply.jobs) accept(job, config);
      save();
      return Math.min(300, Math.max(3, reply.next));
    },
    fail(reason) {
      ledger.problem = reason;
      save();
    },
    async settled() {
      while (running.size) await Promise.allSettled(running.values());
    },
  };
  return link;
}

/** What has to wait its turn: the queue engine takes one change at a time, and two AIs in one project would step on each other. */
function lineOf(
  job: Job,
  stops: ReadonlyMap<string, unknown>,
): "queue" | "opencode" | null {
  if (job.kind === "queue")
    return job.agent === "opencode" ? "opencode" : "queue";
  return job.kind === "cancel" && !stops.has(job.taskId) ? "queue" : null;
}

/** What went wrong, for the log and `cloud status`. */
export function cloudProblem(error: unknown): string {
  if (error instanceof RecordatoriosHttpError) {
    if (error.status === 401 || error.status === 403)
      return "La nube no acepta la sesión de este ordenador: repite helen conectar.";
    if (error.status === 404)
      return "Esa web todavía no tiene la conexión con el PC.";
    return `La nube respondió con un error (HTTP ${error.status}).`;
  }
  if (error instanceof z.ZodError) return "La nube respondió algo inesperado.";
  const message = error instanceof Error ? error.message : String(error);
  return /Recordatorios|cloud-link\.json/.test(message)
    ? message
    : "No llego a la nube ahora mismo.";
}

/** Report until stopped. Losing the network only slows it down. */
export async function runCloudLink(options: CloudOptions): Promise<void> {
  const log = options.log ?? (() => undefined);
  let wake = new AbortController();
  let failures = 0;
  let problem = "";
  let link: ReturnType<typeof createCloudLink>;
  try {
    link = createCloudLink(options);
  } catch (error) {
    log(`Nube: ${cloudProblem(error)}`);
    return;
  }
  link.onResult = () => wake.abort();
  const queueStamp = (): number => {
    try {
      const settings = automationSettings(readConfig(options.home), "web");
      return settings
        ? fs.statSync(path.join(settings.dir, "orca_nightly_queue.json"))
            .mtimeMs
        : 0;
    } catch {
      return 0;
    }
  };
  while (!options.signal?.aborted) {
    let seconds: number;
    try {
      seconds = await link.pass();
      if (problem) log("Nube: conectada otra vez.");
      problem = "";
      failures = 0;
    } catch (error) {
      if (options.signal?.aborted) break;
      failures += 1;
      seconds = Math.min(300, 5 * 2 ** Math.min(failures, 6));
      const reason = cloudProblem(error);
      if (reason !== problem) {
        log(`Nube: ${reason}`);
        link.fail(reason);
      }
      problem = reason;
    }
    // Sleep in short steps: a change in the queue, a finished job or somebody asking for permission is told at once.
    const until = Date.now() + seconds * 1000;
    const stamp = queueStamp();
    const asks = permissionStamp(options.home);
    while (
      !options.signal?.aborted &&
      !wake.signal.aborted &&
      Date.now() < until &&
      queueStamp() === stamp &&
      permissionStamp(options.home) === asks
    )
      await delay(Math.min(3000, Math.max(50, until - Date.now())), undefined, {
        signal: options.signal
          ? AbortSignal.any([options.signal, wake.signal])
          : wake.signal,
      }).catch(() => undefined);
    if (wake.signal.aborted) wake = new AbortController();
  }
}

/** Helen's own session first; a Recordatorios session only as the old way in. */
function tokenFor(
  home: string,
  config: AssistantConfig,
  env?: NodeJS.ProcessEnv,
): string {
  const own = config.cloud ? cloudToken(home, config.cloud.url) : undefined;
  if (own) return own;
  if (!config.recordatorios)
    throw new Error(
      "Conecta primero este PC con tu cuenta de Helen: helen conectar.",
    );
  return recordatoriosToken(home, config.recordatorios, env);
}

// --------------------------------------------------------------------------------- connect and disconnect

export async function connectCloud(
  home: string,
  url: string,
  permissions: {
    runAgentTasks: boolean;
    control: PcAction[];
    files?: boolean;
  },
  options: Omit<CloudOptions, "home"> = {},
): Promise<AssistantConfig> {
  const config = readConfig(home);
  if (!cloudToken(home, url) && !config.recordatorios)
    throw new Error(
      "Conecta primero este PC con tu cuenta de Helen: helen conectar.",
    );
  const cloud = {
    files: false,
    share: config.cloud?.share ?? false,
    ...permissions,
    url: new URL(url).origin,
  };
  const identity = ensureDevice(home);
  const token = tokenFor(home, { ...config, cloud }, options.env);
  // Nothing is saved until the other side answers with this owner's session.
  try {
    ReplySchema.parse(
      (
        await recordatoriosRawRequest(
          cloud.url,
          token,
          "/api/pc",
          {
            ...buildReport(
              { ...config, cloud },
              {
                id: identity.id,
                name: identity.name,
                kind: (await (options.system?.battery ?? readBattery)())
                  ? "portatil"
                  : "sobremesa",
              },
              new Date(),
              options.sources,
            ),
            // If he had removed it from the web, this is him bringing it back.
            hello: true,
          },
          { fetcher: options.fetcher, signal: options.signal },
        )
      ).result,
    );
  } catch (error) {
    throw new Error(cloudProblem(error));
  }
  return writeConfig({ ...readConfig(home), cloud }, home);
}

/** `todo`, `nada` or a comma list of actions. Takes effect on the next report, without restarting. */
export function setCloudControl(
  home: string,
  wanted: string,
): NonNullable<AssistantConfig["cloud"]> {
  const config = readConfig(home);
  if (!config.cloud) throw new Error("Primero: helen conectar.");
  const word = wanted.trim().toLowerCase();
  let change: Partial<NonNullable<AssistantConfig["cloud"]>>;
  if (word === "todo")
    change = { runAgentTasks: true, files: true, control: [...PC_ACTIONS] };
  else if (word === "nada")
    change = { runAgentTasks: false, files: false, control: [] };
  else
    change = {
      control: word
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          const action = PC_ACTIONS.find((known) => known === item);
          if (!action) throw new Error(`No conozco «${item}».`);
          return action;
        }),
    };
  return writeConfig({ ...config, cloud: { ...config.cloud, ...change } }, home)
    .cloud!;
}

export function disconnectCloud(home: string): void {
  clearCloudAuth(home);
  const { cloud: _cloud, ...rest } = readConfig(home);
  writeConfig(rest, home);
}

export function cloudStatus(home: string): {
  connected: boolean;
  device?: AssistantConfig["device"];
  files?: boolean;
  share?: boolean;
  problem?: string;
  url?: string;
  runAgentTasks?: boolean;
  control?: PcAction[];
  lastReport?: string;
} {
  const { cloud, device } = readConfig(home);
  if (!cloud) return { connected: false, ...(device ? { device } : {}) };
  const { lastOk, problem } = readLedger(home);
  return {
    connected: true,
    ...cloud,
    device,
    lastReport: lastOk,
    ...(problem ? { problem } : {}),
  };
}

// ------------------------------------------------------------------------------------ asking her anything

const AnswerSchema = z.object({
  text: z.string().max(20_000),
  speech: z.string().max(20_000).optional(),
  ask: z
    .object({
      id: z.string().max(200),
      question: z.string().max(2000),
      detail: z.string().max(8000).optional(),
    })
    .optional(),
  cards: z.array(z.unknown()).max(50).optional(),
});
const PendingSchema = z.record(
  z.string(),
  z.object({ id: z.string(), expires: z.number() }),
);

/** True when the request never left, or the cloud refused it before doing anything. */
function safeToAnswerHere(error: unknown): boolean {
  if (error instanceof RecordatoriosHttpError)
    return [401, 403, 404, 405, 429, 503].includes(error.status);
  const code = (error as { cause?: { code?: string } })?.cause?.code ?? "";
  return (
    /^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ENETDOWN|UND_ERR_CONNECT_TIMEOUT)$/.test(
      code,
    ) || /Conecta |Recordatorios authorization/.test(String(error))
  );
}

export interface HelenAnswer {
  text: string;
  speech: string;
  /** Who answered: the shared assistant, or this computer on its own. */
  via: "cloud" | "local";
  intent?: string;
}

/**
 * One assistant everywhere: the terminal talks to the cloud, with the same conversation as the
 * web, and falls back to the local brain only when the cloud certainly did nothing.
 */
export async function askHelen(
  text: string,
  options: BrainOptions & { channel: "cli" },
  cloud: Pick<CloudOptions, "fetcher" | "env"> = {},
): Promise<HelenAnswer> {
  const config = options.config ?? readConfig(options.home);
  const here = async (): Promise<HelenAnswer> => {
    const reply = await handleMessage(text, options);
    return {
      text: reply.text,
      speech: reply.speech,
      intent: reply.intent,
      via: "local",
    };
  };
  if (!config.cloud) return here();
  const file = path.join(options.home, "cloud-ask.json");
  const key = `${options.channel}:${options.conversation ?? "default"}`;
  let pending: z.infer<typeof PendingSchema> = {};
  try {
    pending = PendingSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    // No question waiting for an answer.
  }
  const intent = understand(text).intent.name;
  const question =
    pending[key] && pending[key].expires > Date.now()
      ? pending[key]
      : undefined;
  const remember = (id?: string): void => {
    const { [key]: _old, ...rest } = pending;
    writePrivate(
      file,
      JSON.stringify(
        id
          ? { ...rest, [key]: { id, expires: Date.now() + 10 * 60_000 } }
          : rest,
      ),
    );
  };
  try {
    const token = tokenFor(options.home, config, cloud.env);
    const { result, refreshed } = await recordatoriosRawRequest(
      config.cloud.url,
      token,
      "/api/ask",
      {
        text: text.slice(0, 4000),
        channel: options.channel,
        timeZone: config.timezone,
        ...(question && (intent === "yes" || intent === "no")
          ? { confirm: { id: question.id, ok: intent === "yes" } }
          : {}),
      },
      { fetcher: cloud.fetcher, signal: options.signal, timeoutMs: 75_000 },
    );
    renewCloudAuth(options.home, config.cloud.url, token, refreshed);
    const answer = AnswerSchema.parse(result);
    if (question || answer.ask) remember(answer.ask?.id);
    const links = (answer.cards ?? []).flatMap((card) => {
      const link = z
        .object({
          kind: z.literal("link"),
          label: z.string(),
          href: z.string(),
        })
        .safeParse(card);
      return link.success && /^(?:https?|mailto|tel):/.test(link.data.href)
        ? [`${link.data.label}: ${link.data.href}`]
        : [];
    });
    return {
      text: [
        answer.text,
        ...links,
        ...(answer.ask
          ? [
              answer.ask.detail,
              answer.text.includes(answer.ask.question)
                ? "(sí/no)"
                : `${answer.ask.question} (sí/no)`,
            ]
          : []),
      ]
        .filter(Boolean)
        .join("\n"),
      speech: answer.speech ?? answer.text,
      via: "cloud",
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (safeToAnswerHere(error)) return here();
    const unsure =
      "La nube no me ha contestado a tiempo. Puede que lo haya hecho: compruébalo antes de repetirlo.";
    return { text: unsure, speech: unsure, via: "cloud" };
  }
}
