import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  findEcosystems,
  findProjectFolders,
  setupComputer,
  type SetupDeps,
  type Ui,
} from "../src/assistant/connectSetup.js";
import { setCloudControl } from "../src/assistant/cloudLink.js";
import { readConfig } from "../src/assistant/home.js";

let home: string;
let repos: string;
let asked: string[];
let scripts: Array<Record<string, string> | undefined>;
/** His account asks for the code of his app too. */
let twoSteps: boolean;

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });
const fetcher = (async (url: unknown, init?: RequestInit) => {
  const where = String(url);
  if (where.endsWith("/api/pc/login"))
    return twoSteps && JSON.parse(String(init?.body)).code !== "123456"
      ? new Response(
          JSON.stringify({
            ok: false,
            message: "Tu cuenta pide un código de dos pasos.",
            needsCode: true,
          }),
          { status: 401 },
        )
      : json({ ok: true, token: "helen-owner.de-prueba" });
  if (where.endsWith("/api/pc/pair"))
    return JSON.parse(String(init?.body)).code === "ABCD-2345"
      ? json({ ok: true, token: "token-del-codigo" })
      : new Response("{}", { status: 404 });
  return json({ ok: true, jobs: [], next: 60 });
}) as typeof fetch;

const answers: Ui = {
  text: async (message, initial) => {
    asked.push(message);
    if (message === "Código de dos pasos") return "123456";
    return message === "Correo" ? "yo@example.com" : (initial ?? "");
  },
  password: async (message) => {
    asked.push(message);
    return "secreta";
  },
  confirm: async (message, initial) => {
    asked.push(message);
    return initial;
  },
  select: async (message, options, initial) => {
    asked.push(message);
    return initial ?? options[0]!.value;
  },
  note: () => undefined,
};

const deps = (): SetupDeps => ({
  home,
  ui: answers,
  platform: "win32",
  places: [repos],
  node: "C:\\node\\node.exe",
  cli: "C:\\helen\\dist\\cli.js",
  claude: path.join(home, "claude-code", "settings.json"),
  listening: async () => true,
  exec: async (file, _args, env) => {
    if (file === "gh") return { code: 1, stdout: "" };
    scripts.push(env);
    return { code: 0, stdout: "" };
  },
  cloud: {
    fetcher,
    env: {},
    system: { battery: async () => undefined },
  },
});

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-setup-"));
  repos = fs.mkdtempSync(path.join(os.tmpdir(), "helen-repos-"));
  for (const name of ["ai-ecosystem", "tfg"])
    fs.mkdirSync(path.join(repos, name, ".git"), { recursive: true });
  fs.writeFileSync(path.join(repos, "ai-ecosystem", "orca-queue.ps1"), "#");
  asked = [];
  scripts = [];
  twoSteps = false;
});
afterEach(() => {
  for (const dir of [home, repos])
    fs.rmSync(dir, { recursive: true, force: true });
});

it("finds ai-ecosystem and the projects folder", () => {
  expect(findEcosystems([repos])).toEqual([path.join(repos, "ai-ecosystem")]);
  expect(findProjectFolders([repos], home)).toEqual([repos]);
});

it("signs in, connects and leaves it running; repeating asks no password", async () => {
  const summary = await setupComputer(undefined, {}, deps());
  const config = readConfig(home);
  expect(config.cloud).toMatchObject({
    url: "https://mi-coach-nutricional.vercel.app",
    runAgentTasks: true,
    files: true,
  });
  expect(config.automation).toMatchObject({
    ecosystemDir: path.join(repos, "ai-ecosystem"),
    projectsRoot: repos,
  });
  expect(scripts.find((one) => one?.HELEN_ARG)!.HELEN_ARG).toBe(
    '--headless "C:\\node\\node.exe" "C:\\helen\\dist\\cli.js" assistant serve',
  );
  expect(summary.slice(0, 4)).toHaveLength(4);
  // Without Claude Code on this computer there is nothing to put.
  expect(asked.join()).not.toContain("Claude Code");
  expect(summary.join("\n")).toContain("gh con sesión");
  expect(summary.join("\n")).not.toContain("secreta");

  asked = [];
  await setupComputer(
    undefined,
    { si: true, soloMirar: true, nombre: "PC de casa", siempre: true },
    deps(),
  );
  expect(asked).toEqual([]);
  expect(readConfig(home).cloud).toMatchObject({
    runAgentTasks: false,
    files: false,
    control: [],
  });
  expect(readConfig(home).device).toMatchObject({
    name: "PC de casa",
    always: true,
  });
});

it("asks for the code of his app when his account wants it", async () => {
  twoSteps = true;
  await setupComputer(undefined, {}, deps());
  expect(asked).toEqual(
    expect.arrayContaining(["Correo", "Contraseña", "Código de dos pasos"]),
  );
  expect(readConfig(home).cloud?.runAgentTasks).toBe(true);
});

it("cannot ask for a password without questions", async () => {
  await expect(setupComputer(undefined, { si: true }, deps())).rejects.toThrow(
    "sin --si",
  );
});

it("changes what it allows without reconnecting", async () => {
  await setupComputer(undefined, { soloMirar: true }, deps());
  expect(setCloudControl(home, "todo").control).toContain("lock");
  expect(setCloudControl(home, "open,lock")).toMatchObject({
    control: ["open", "lock"],
    runAgentTasks: true,
  });
  expect(() => setCloudControl(home, "format")).toThrow("format");
});

it("lets him answer Claude from his phone, and stops when it may only look", async () => {
  const settings = path.join(home, "claude-code", "settings.json");
  fs.mkdirSync(path.dirname(settings));
  fs.writeFileSync(settings, '{"model":"opus"}');
  await setupComputer(undefined, {}, deps());
  expect(asked.join()).toContain("contestas desde ahí");
  expect(fs.readFileSync(settings, "utf8")).toContain("assistant permiso");
  await setupComputer(undefined, { si: true, soloMirar: true }, deps());
  expect(JSON.parse(fs.readFileSync(settings, "utf8"))).toEqual({
    model: "opus",
  });
});

it("joins with the code of the web, without his password", async () => {
  await expect(
    setupComputer(undefined, { si: true, codigo: "XXXX-XXXX" }, deps()),
  ).rejects.toThrow("no vale o ha caducado");
  expect(readConfig(home).cloud).toBeUndefined();
  await setupComputer(
    undefined,
    { si: true, todo: true, codigo: "ABCD-2345" },
    deps(),
  );
  expect(asked).toEqual([]);
  expect(readConfig(home).cloud?.runAgentTasks).toBe(true);
  // A new one replaces the session it had.
  await setupComputer(undefined, { si: true, codigo: "ABCD-2345" }, deps());
});
