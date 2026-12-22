import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { writePrivate } from "./home.js";
import type { ExternalJob, JobDeps, JobResult } from "./cloudLink.js";
import { findProgram, killTree, type Program } from "./program.js";

/**
 * An errand in the browser, done by Claude Code or Codex with the Playwright MCP and nothing else: no
 * terminal, no files, no other servers. The rules travel as the system prompt and the errand by stdin.
 */

export const PLAYWRIGHT_MCP = "@playwright/mcp@0.0.88";
const TIMEOUT_MS = 10 * 60_000;
const MAX_OUTPUT = 4 * 1024 * 1024;

/** What the agent may use. No script evaluation, no file upload, no accepting of dialogs. */
export const BROWSER_TOOLS = [
  "browser_navigate",
  "browser_navigate_back",
  "browser_snapshot",
  "browser_click",
  "browser_type",
  "browser_fill_form",
  "browser_select_option",
  "browser_press_key",
  "browser_hover",
  "browser_wait_for",
  "browser_tabs",
];
const DENIED_TOOLS = [
  "browser_evaluate",
  "browser_run_code",
  "browser_run_code_unsafe",
  "browser_file_upload",
  "browser_drop",
  "browser_handle_dialog",
];

const JobSchema = z.object({
  id: z.string(),
  errand: z.string().max(200).optional(),
  goal: z.string().min(3).max(2000),
  url: z
    .url()
    .max(2000)
    .refine((value) => value.startsWith("https://"))
    .optional(),
  recipe: z.literal("mercadona").optional(),
  items: z.array(z.string().min(1).max(120)).max(100).optional(),
});
type BrowseJob = z.infer<typeof JobSchema>;

const AnswerSchema = z.object({
  ok: z.boolean(),
  summary: z.string().min(1).max(4000),
  needs: z.string().max(300).nullish(),
  url: z.string().max(2000).nullish(),
  basket: z
    .object({
      added: z
        .array(
          z.object({
            name: z.string().max(200),
            product: z.string().max(300),
            price: z.number().nullish(),
          }),
        )
        .max(200),
      missing: z.array(z.string().max(300)).max(200),
      total: z.number().nullish(),
    })
    .nullish(),
});
type Answer = z.infer<typeof AnswerSchema>;

/** Every field required and closed, which both programs accept. */
const nullable = (type: string) => ({ type: [type, "null"] });
const closed = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const ANSWER_JSON_SCHEMA = closed({
  ok: { type: "boolean" },
  summary: { type: "string" },
  needs: nullable("string"),
  url: nullable("string"),
  basket: {
    anyOf: [
      closed({
        added: {
          type: "array",
          items: closed({
            name: { type: "string" },
            product: { type: "string" },
            price: nullable("number"),
          }),
        },
        missing: { type: "array", items: { type: "string" } },
        total: nullable("number"),
      }),
      { type: "null" },
    ],
  },
});

const template = (name: string): string =>
  fileURLToPath(new URL(`../../templates/navegador/${name}`, import.meta.url));

export function instructions(recipe?: string): string {
  return ["encargo.md", ...(recipe ? [`${recipe}.md`] : [])]
    .map((name) => fs.readFileSync(template(name), "utf8"))
    .join("\n");
}

export function errandText(job: BrowseJob): string {
  return [
    `Encargo: ${job.goal}`,
    ...(job.url ? [`Dirección: ${job.url}`] : []),
    ...(job.items?.length
      ? ["Lista:", ...job.items.map((item) => `- ${item}`)]
      : []),
  ].join("\n");
}

/** The Playwright server, started with node so that no `.cmd` or shell is involved on Windows. */
export function playwrightServer(
  browseDir: string,
  platform: NodeJS.Platform = process.platform,
  node: string = process.execPath,
): { command: string; args: string[] } {
  const npx = path.join(
    path.dirname(node),
    "node_modules",
    "npm",
    "bin",
    "npx-cli.js",
  );
  const args = [
    "-y",
    PLAYWRIGHT_MCP,
    "--user-data-dir",
    path.join(browseDir, "perfil"),
    "--output-dir",
    path.join(browseDir, "salida"),
    // The rule that matters most does not depend on the model: the buttons that pay do nothing in this browser.
    "--init-script",
    template("sin-pagar.js"),
    "--browser",
    platform === "win32" ? "msedge" : "chrome",
  ];
  return fs.existsSync(npx)
    ? { command: node, args: [npx, ...args] }
    : { command: "npx", args };
}

export function claudeArgs(configFile: string, system: string): string[] {
  const names = (list: string[]): string =>
    list.map((tool) => `mcp__playwright__${tool}`).join(",");
  return [
    "-p",
    // No built-in tools at all: no terminal, no files, no web fetch.
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    configFile,
    // None of his settings, hooks, permission rules or memory files.
    "--setting-sources=",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--permission-mode",
    "dontAsk",
    "--allowedTools",
    names(BROWSER_TOOLS),
    "--disallowedTools",
    names(DENIED_TOOLS),
    "--system-prompt",
    system,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(ANSWER_JSON_SCHEMA),
  ];
}

export function codexArgs(
  server: { command: string; args: string[] },
  schemaFile: string,
  answerFile: string,
): string[] {
  const set = (key: string, value: unknown): string[] => [
    "-c",
    `${key}=${JSON.stringify(value)}`,
  ];
  return [
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    // A key this version does not know stops the run instead of being ignored.
    "--strict-config",
    "--skip-git-repo-check",
    "--ephemeral",
    "--sandbox",
    "read-only",
    ...set("approval_policy", "never"),
    ...set("web_search", "disabled"),
    ...set("features.shell_tool", false),
    ...set("features.unified_exec", false),
    ...set("features.view_image", false),
    ...set("features.apps", false),
    ...set("features.multi_agent", false),
    ...set("project_doc_max_bytes", 0),
    ...set("mcp_servers.playwright.command", server.command),
    ...set("mcp_servers.playwright.args", server.args),
    ...set("mcp_servers.playwright.enabled_tools", BROWSER_TOOLS),
    ...set("mcp_servers.playwright.default_tools_approval_mode", "approve"),
    "--output-schema",
    schemaFile,
    "--output-last-message",
    answerFile,
    "-",
  ];
}

export type Spawned = (
  program: Program,
  args: string[],
  input: string,
  options: { cwd: string; signal?: AbortSignal; timeoutMs: number },
) => Promise<{ code: number; stdout: string; timedOut: boolean }>;

const runAgent: Spawned = (program, args, input, options) =>
  new Promise((resolve) => {
    const child = spawn(program.file, [...program.args, ...args], {
      cwd: options.cwd,
      windowsHide: true,
      // Its own group, so that stopping it also stops the browser server it started.
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "ignore"],
    });
    let stdout = "";
    let timedOut = false;
    const stop = (): void => killTree(child);
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.timeoutMs);
    options.signal?.addEventListener("abort", stop, { once: true });
    const finish = (code: number): void => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", stop);
      resolve({ code, stdout, timedOut });
    };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk;
    });
    child.stdin.on("error", () => undefined);
    child.on("error", () => finish(1));
    child.on("close", (code) => finish(code ?? 1));
    child.stdin.end(input, "utf8");
  });

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The validated answer inside what either program printed. */
export function readAnswer(output: string): Answer | undefined {
  const whole = parse(output.trim()) as Record<string, unknown> | undefined;
  if (!whole) return undefined;
  const inner =
    whole.structured_output ??
    (typeof whole.result === "string" ? parse(whole.result) : undefined) ??
    whole;
  const answer = AnswerSchema.safeParse(inner);
  return answer.success ? answer.data : undefined;
}

export interface BrowseSystem {
  find?: (name: string) => Program | undefined;
  agent?: Spawned;
  /** Leaves a normal window of the same profile where the agent stopped. */
  show?: (profile: string, url: string) => void;
}

export function browseAgent(
  find: (name: string) => Program | undefined = findProgram,
): { name: "claude" | "codex"; program: Program } | undefined {
  for (const name of ["claude", "codex"] as const) {
    const program = find(name);
    if (program) return { name, program };
  }
  return undefined;
}

function showWindow(profile: string, url: string): void {
  if (process.platform !== "win32") return;
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
    .filter((dir): dir is string => !!dir)
    .map((dir) => path.join(dir, "Microsoft", "Edge", "Application"))
    .map((dir) => path.join(dir, "msedge.exe"))
    .find((file) => fs.existsSync(file));
  if (!edge) return;
  const child = spawn(
    edge,
    [`--user-data-dir=${profile}`, "--no-first-run", url],
    { detached: true, stdio: "ignore" },
  );
  child.on("error", () => undefined);
  child.unref();
}

const refuse = (message: string): JobResult => ({ ok: false, message });

async function errand(
  job: BrowseJob,
  deps: JobDeps,
  system: BrowseSystem,
): Promise<JobResult> {
  const chosen = browseAgent(system.find);
  if (!chosen)
    return refuse(
      "En este PC no encuentro Claude Code ni Codex para usar el navegador.",
    );
  const dir = path.join(deps.home, "browse");
  // An empty working folder: nothing of his is around the agent.
  const work = path.join(dir, "vacio");
  fs.mkdirSync(work, { recursive: true, mode: 0o700 });
  const server = playwrightServer(dir);
  const rules = instructions(job.recipe);
  const agent = system.agent ?? runAgent;
  const limits = { cwd: work, signal: deps.signal, timeoutMs: TIMEOUT_MS };
  let output: string;
  let timedOut: boolean;
  if (chosen.name === "claude") {
    const config = path.join(dir, "mcp.json");
    writePrivate(
      config,
      JSON.stringify({ mcpServers: { playwright: server } }),
    );
    const run = await agent(
      chosen.program,
      claudeArgs(config, rules),
      errandText(job),
      limits,
    );
    ({ stdout: output, timedOut } = run);
  } else {
    const schema = path.join(dir, "respuesta.schema.json");
    const last = path.join(dir, "respuesta.json");
    writePrivate(schema, JSON.stringify(ANSWER_JSON_SCHEMA));
    fs.rmSync(last, { force: true });
    const run = await agent(
      chosen.program,
      codexArgs(server, schema, last),
      `${rules}\n\n---\n\n${errandText(job)}`,
      limits,
    );
    timedOut = run.timedOut;
    output = fs.existsSync(last) ? fs.readFileSync(last, "utf8") : "";
  }
  const name = deps.config.device?.name ?? "este PC";
  if (deps.signal?.aborted)
    return refuse("Se canceló a medias; mira la ventana antes de repetirlo.");
  const answer = readAnswer(output);
  if (!answer)
    return refuse(
      timedOut
        ? "Tardó más de 10 minutos y lo he parado; mira cómo ha quedado."
        : `No he podido hacerlo en ${name}: ¿ha iniciado sesión ${chosen.name}, o está abierta la ventana anterior del navegador?`,
    );
  const profile = path.join(dir, "perfil");
  const url = answer.url ?? job.url;
  // Only when something is left for him: an open window keeps the next errand from using the profile.
  // Only https, so it can never read as a switch.
  if ((answer.needs || answer.basket) && url?.startsWith("https://"))
    (system.show ?? showWindow)(profile, url);
  const login = answer.needs === "login";
  const basket = answer.basket
    ? {
        added: answer.basket.added.map(({ price, ...item }) => ({
          ...item,
          ...(price == null ? {} : { price }),
        })),
        missing: answer.basket.missing,
        ...(answer.basket.total == null ? {} : { total: answer.basket.total }),
      }
    : undefined;
  return {
    ok: answer.ok,
    message: login
      ? `Falta que inicies sesión en la ventana que he dejado abierta en ${name}; después pídemelo otra vez. ${answer.summary}`
      : [answer.summary, answer.needs ? `Te toca: ${answer.needs}.` : ""]
          .filter(Boolean)
          .join(" "),
    ...(basket ? { basket } : {}),
  };
}

/** One errand at a time: they share one browser profile. */
export function createBrowseRunner(system: BrowseSystem = {}): ExternalJob {
  let queue: Promise<unknown> = Promise.resolve();
  return (raw, deps) => {
    const job = JobSchema.safeParse(raw);
    if (!job.success)
      return Promise.resolve(refuse("Ese encargo no es válido."));
    if (!deps.config.cloud?.runAgentTasks)
      return Promise.resolve(
        refuse("Este PC está en «solo mirar»: no maneja el navegador."),
      );
    const next = queue.then(
      () =>
        deps.signal?.aborted
          ? refuse("Cancelado antes de empezar.")
          : errand(job.data, deps, system),
      () => refuse("Falló el encargo anterior."),
    );
    queue = next.catch(() => undefined);
    return next;
  };
}

export const runBrowseJob: ExternalJob = createBrowseRunner();
