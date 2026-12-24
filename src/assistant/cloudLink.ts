import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { helenVersion } from "../core/version.js";
import {
  answerPermission,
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
import { externalJobs, inbox, pcTools } from "./cloudExtras.js";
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
import { runPcAction, type ControlDeps } from "./pcControl.js";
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
import type { WhatsAppOverview } from "./whatsappPeople.js";

/**
 * The link with Helen on the web. This computer tells her how the AI tasks and conversations are going and
 * does the work she asks for, always within what the local config allows. It only calls out, so nothing on
 * this computer listens to the internet. Shapes follow web/src/lib/contract.ts.
 */

export type PcTool = "whatsapp" | "browse";
export interface PcMessage {
  id: string;
  /** E.164. */
  from: string;
  text: string;
  at: string;
  /** He wrote it from his phone, in that same chat. */
  mine?: true;
}
export interface JobResult {
  ok: boolean;
  taskId?: string;
  message?: string;
  basket?: unknown;
}
export interface JobDeps {
  home: string;
  config: AssistantConfig;
  now: Date;
  log: (message: string) => void;
  signal?: AbortSignal;
}
export type ExternalJob = (
  job: { id: string; kind: string } & Record<string, unknown>,
  deps: JobDeps,
) => Promise<JobResult>;
export interface MessageSource {
  /** Replies not told yet, only from these numbers. */
  pending(watch: string[], home: string): PcMessage[] | Promise<PcMessage[]>;
  /** The cloud has them: never tell them again. */
  reported(ids: string[], home: string): void | Promise<void>;
  /** Changes when there is something new to tell. */
  stamp?(home: string): number;
  /** Everybody he can write to. */
  people?(home: string): Array<{ phone: string; name: string }>;
  /** Who he talks with and who waits for an answer: who, how many and since when, never what they say. */
  overview?(home: string, now: Date): WhatsAppOverview | undefined;
  /** He wants to be told who he has left without an answer, or he does not. */
  look?(on: boolean, home: string): void;
}

interface AgentTask {
  id: string;
  agent: "claude" | "codex" | "antigravity";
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
  tools: PcTool[];
  results?: Array<JobResult & { job: string }>;
  messages?: PcMessage[];
  whatsapp?: WhatsAppOverview;
  /** Only when it is not what was told last time. */
  people?: Array<{ phone: string; name: string }>;
}

const JobId = z.string().regex(/^[\w:.-]{1,120}$/);
const JobSchema = z.discriminatedUnion("kind", [
  z.object({
    id: JobId,
    kind: z.literal("queue"),
    agent: z.enum(["claude", "codex", "antigravity"]),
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
    kind: z.literal("file"),
    query: z.string().min(2).max(200),
    to: z.enum(["telegram", "shared"]),
  }),
]);
type Job = z.infer<typeof JobSchema>;
const ReplySchema = z.object({
  jobs: z.array(z.unknown()).max(50).default([]),
  next: z.number().catch(60),
  watch: z
    .array(z.string().regex(/^\+\d{6,15}$/))
    .max(50)
    .default([]),
  peers: z
    .array(z.object({ name: z.string().max(80), share: z.string().max(80) }))
    .max(20)
    .catch([]),
  /** He has removed this computer from the web. */
  leave: z.literal(true).optional(),
  /** Whether to count who waits for an answer of his by WhatsApp. */
  look: z.boolean().optional().catch(undefined),
});

/** What was asked and how it ended, on disk: a restart must never run the same job twice. */
const LedgerSchema = z.object({
  watch: z.array(z.string()).default([]),
  /** Which list of people the cloud has. */
  people: z.string().optional(),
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
  jobs?: Record<string, ExternalJob>;
  tools?: (deps: JobDeps) => PcTool[] | Promise<PcTool[]>;
  messages?: MessageSource;
  /** Replaced in tests: processes, files and the network. */
  system?: Omit<ControlDeps, "config" | "fetcher" | "env"> & {
    battery?: () => Promise<Battery | undefined>;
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
    tools: [],
  };
}

// ---------------------------------------------------------------------------------------------- the jobs

const refuse = (message: string): JobResult => ({ ok: false, message });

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
  if (job.kind === "do")
    return runPcAction(job.action, job.arg, {
      ...options.system,
      config: deps.config,
      env: options.env,
      fetcher: options.fetcher,
    });
  return runFileJob(job, deps, options);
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
  const handlers = options.jobs ?? externalJobs;
  const tools = options.tools ?? pcTools;
  const messages = options.messages ?? inbox;
  const ledger = readLedger(home);
  const running = new Map<string, Promise<void>>();
  let engine: Promise<unknown> = Promise.resolve();
  const cpu = cpuMeter();
  const repos = repoWatch(home, options.system?.gh);
  let battery: { at: number; value?: Battery } | undefined;
  let share: string | undefined;
  let peers: Array<{ name: string; share: string }> = [];

  /** Everything about the computer itself; none of it may stop the report. */
  async function machine(
    config: AssistantConfig,
  ): Promise<
    Pick<PcReport, "load" | "repos" | "lan" | "share"> & { device: Device }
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
  });

  function accept(raw: unknown, config: AssistantConfig): void {
    const head = z.looseObject({ id: JobId, kind: z.string().max(40) });
    const known = head.safeParse(raw);
    if (!known.success) return;
    const { id, kind } = known.data;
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
    const external = Object.hasOwn(handlers, kind) ? handlers[kind] : undefined;
    if (!external && (kind === "whatsapp" || kind === "browse")) {
      finish(
        id,
        refuse(
          kind === "browse"
            ? "Este PC todavía no puede manejar el navegador por ti."
            : "Este PC todavía no puede mandar WhatsApp por ti.",
        ),
      );
      return;
    }
    const parsed = external ? undefined : JobSchema.safeParse(raw);
    if (parsed && !parsed.success) {
      finish(id, refuse("Este PC no sabe hacer ese tipo de trabajo."));
      return;
    }
    // Written down before starting: what ran is never run again after a restart.
    ledger.jobs[id] = { at: clock().toISOString(), reported: false };
    save();
    const perform = (): Promise<JobResult> =>
      runJob(parsed!.data!, deps(config), options);
    // The queue engine takes one change at a time.
    const work = external
      ? external(known.data, deps(config))
      : kind === "queue" || kind === "cancel"
        ? ((engine = engine.then(perform, perform)) as Promise<JobResult>)
        : Promise.resolve().then(perform);
    running.set(
      id,
      Promise.resolve(work)
        .catch((error: unknown) => {
          log(`Nube: el trabajo ${id} falló: ${clip(String(error), 200)}`);
          return refuse("Falló al hacerlo en el PC.");
        })
        .then((result) => finish(id, result))
        .finally(() => running.delete(id)),
    );
  }

  const link: ReturnType<typeof createCloudLink> = {
    async pass() {
      const config = readConfig(home);
      if (!config.cloud) return 15;
      if (!config.recordatorios)
        throw new Error("Conecta primero Recordatorios.");
      const token = recordatoriosToken(home, config.recordatorios, options.env);
      const results = Object.entries(ledger.jobs)
        .filter(([, entry]) => entry.result && !entry.reported)
        .slice(0, 50)
        .map(([job, entry]) => ({ job, ...entry.result! }));
      const news = (await messages.pending(ledger.watch, home)).filter(
        (message) => ledger.watch.includes(message.from),
      );
      const everybody = messages.people?.(home) ?? [];
      const list = createHash("sha256")
        .update(JSON.stringify([config.cloud.url, everybody]))
        .digest("hex")
        .slice(0, 16);
      const whatsapp = messages.overview?.(home, clock());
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
        tools: await tools(deps(config)),
        ...(results.length ? { results } : {}),
        ...(news.length ? { messages: news } : {}),
        ...(whatsapp ? { whatsapp } : {}),
        ...(everybody.length && list !== ledger.people
          ? { people: everybody.map(({ phone, name }) => ({ phone, name })) }
          : {}),
      };
      const { result } = await recordatoriosRawRequest(
        config.cloud.url,
        token,
        "/api/pc",
        report,
        { fetcher: options.fetcher, signal: options.signal },
      );
      const reply = ReplySchema.parse(result);
      if (reply.leave) {
        disconnectCloud(home);
        ledger.problem = "Lo has quitado desde la web.";
        save();
        return 15;
      }
      for (const { job } of results) ledger.jobs[job]!.reported = true;
      if (news.length)
        await messages.reported(
          news.map((item) => item.id),
          home,
        );
      ledger.watch = reply.watch;
      if (everybody.length) ledger.people = list;
      if (reply.look !== undefined) messages.look?.(reply.look, home);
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

/** What went wrong, for the log and `cloud status`. */
export function cloudProblem(error: unknown): string {
  if (error instanceof RecordatoriosHttpError) {
    if (error.status === 401 || error.status === 403)
      return "La nube no acepta tu sesión de Recordatorios: vuelve a conectarla.";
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
    // Sleep in short steps: a change in the queue, a finished job, an answer or somebody asking for permission is told at once.
    const until = Date.now() + seconds * 1000;
    const stamp = queueStamp();
    const asks = permissionStamp(options.home);
    const mail = options.messages ?? inbox;
    const heard = mail.stamp?.(options.home);
    while (
      !options.signal?.aborted &&
      !wake.signal.aborted &&
      Date.now() < until &&
      queueStamp() === stamp &&
      permissionStamp(options.home) === asks &&
      mail.stamp?.(options.home) === heard
    )
      await delay(Math.min(3000, Math.max(50, until - Date.now())), undefined, {
        signal: options.signal
          ? AbortSignal.any([options.signal, wake.signal])
          : wake.signal,
      }).catch(() => undefined);
    if (wake.signal.aborted) wake = new AbortController();
  }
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
  if (!config.recordatorios)
    throw new Error(
      "Conecta primero Recordatorios: es la cuenta con la que este PC se identifica.",
    );
  const cloud = {
    files: false,
    share: config.cloud?.share ?? false,
    ...permissions,
    url: new URL(url).origin,
  };
  const identity = ensureDevice(home);
  const token = recordatoriosToken(home, config.recordatorios, options.env);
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
 * One assistant everywhere: the terminal and WhatsApp talk to the cloud, with the same conversation as the
 * web, and fall back to the local brain only when the cloud certainly did nothing.
 */
export async function askHelen(
  text: string,
  options: BrainOptions & { channel: "cli" | "whatsapp" },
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
  if (!config.cloud || !config.recordatorios) return here();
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
    const { result } = await recordatoriosRawRequest(
      config.cloud.url,
      recordatoriosToken(options.home, config.recordatorios, cloud.env),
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
