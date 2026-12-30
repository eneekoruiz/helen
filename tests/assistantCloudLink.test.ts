import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  askHelen,
  connectCloud,
  createCloudLink,
  type CloudOptions,
} from "../src/assistant/cloudLink.js";
import { cloudToken, saveCloudAuth } from "../src/assistant/cloudAuth.js";
import { readConfig, writeConfig } from "../src/assistant/home.js";
import { syncPause } from "../src/assistant/recordatorios.js";

const NOW = new Date("2026-11-10T08:00:00Z");
const ENV = { HELEN_RECORDATORIOS_TOKEN: "token-de-prueba" };
let home: string;
let eco: string;
let project: string;
let sent: Array<{ url: string; body: any }>;
let jobs: unknown[];
let engine: string[][];

const fetcher = (async (url: unknown, init: { body?: string } = {}) => {
  sent.push({ url: String(url), body: JSON.parse(init.body ?? "null") });
  return new Response(JSON.stringify({ ok: true, jobs, next: 20 }), {
    headers: { "Content-Type": "application/json" },
  });
}) as typeof fetch;

const options = (): CloudOptions => ({
  home,
  fetcher,
  env: ENV,
  now: () => NOW,
  sources: { claude: eco, codex: eco, antigravity: eco },
  exec: async (_file, args) => {
    engine.push(args);
    return { code: 0, stdout: "", stderr: "" };
  },
  system: {
    battery: async () => undefined,
    gh: async () => ({ code: 1, stdout: "" }),
    roots: [project],
    shared: path.join(home, "compartido"),
  },
});

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-cloud-"));
  eco = fs.mkdtempSync(path.join(os.tmpdir(), "helen-eco-"));
  project = fs.mkdtempSync(path.join(os.tmpdir(), "helen-project-"));
  fs.writeFileSync(path.join(eco, "orca-queue.ps1"), "# engine");
  fs.writeFileSync(path.join(eco, "orca_nightly_queue.json"), '{"tasks":[]}');
  sent = [];
  jobs = [];
  engine = [];
  writeConfig(
    {
      owner: "Eneko",
      timezone: "Europe/Madrid",
      locale: "es-ES",
      recordatorios: { url: "https://recordatorios.example" },
      automation: { ecosystemDir: eco, projects: { tfg: project } },
    },
    home,
  );
});
afterEach(() => {
  for (const dir of [home, eco, project])
    fs.rmSync(dir, { recursive: true, force: true });
});

const connect = (extra: Partial<{ runAgentTasks: boolean; files: boolean }>) =>
  connectCloud(
    home,
    "https://helen.example/algo",
    { runAgentTasks: false, control: [], ...extra },
    options(),
  );

it("connects with the owner's session and reports who this computer is", async () => {
  await connect({});
  expect(sent[0]!.url).toBe("https://helen.example/api/pc");
  const { cloud, device } = readConfig(home);
  expect(cloud!.url).toBe("https://helen.example");
  expect(sent[0]!.body.device).toEqual({
    id: device!.id,
    name: device!.name,
    kind: "sobremesa",
  });
  expect(sent[0]!.body.projects).toEqual(["tfg"]);
});

it("stops asking Recordatorios every few seconds once the web looks after it", async () => {
  const pause = (quiet?: number) => syncPause(home, readConfig(home), quiet);
  expect(pause()).toBe(5000);
  // The longer nothing changes, the less it asks, up to a quarter of an hour.
  expect([1, 2, 6, 7, 8, 5000].map(pause)).toEqual([
    10_000, 20_000, 320_000, 640_000, 900_000, 900_000,
  ]);
  await connect({});
  expect(pause()).toBe(3_600_000);
});

it("runs a job once, even after a restart, and tells the result", async () => {
  await connect({ runAgentTasks: true });
  jobs = [
    {
      id: "j1",
      kind: "queue",
      agent: "claude",
      goal: "Revisa el informe",
      project: "tfg",
      runAt: NOW.toISOString(),
    },
  ];
  const link = createCloudLink(options());
  expect(await link.pass()).toBe(20);
  await link.settled();
  expect(engine).toHaveLength(1);
  expect(engine[0]).toEqual(
    expect.arrayContaining(["-Goal", "Revisa el informe", "-ProjectPath"]),
  );
  const again = createCloudLink(options());
  await again.pass();
  await again.settled();
  expect(engine).toHaveLength(1);
  expect(sent.at(-1)!.body.results[0]).toMatchObject({ job: "j1", ok: true });
});

it("gives a job to OpenCode without holding the queue, and stops it when he says", async () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "helen-bin-"));
  const program = path.join(bin, "opencode.cjs");
  // Reads what it is asked and goes on for as long as it is left.
  fs.writeFileSync(
    program,
    "process.stdin.on('data',(t)=>console.log('hago: '+t));setInterval(()=>{},1000);",
  );
  if (process.platform === "win32")
    fs.writeFileSync(
      path.join(bin, "opencode.cmd"),
      `@"${process.execPath}" "%~dp0\\opencode.cjs" %*\r\n`,
    );
  else
    fs.writeFileSync(
      path.join(bin, "opencode"),
      `#!/bin/sh\nexec "${process.execPath}" "${program}" "$@"\n`,
      { mode: 0o755 },
    );
  await connect({ runAgentTasks: true });
  const queue = (id: string, agent: string) => ({
    id,
    kind: "queue",
    agent,
    goal: "Revisa el informe",
    project: "tfg",
    runAt: NOW.toISOString(),
  });
  jobs = [queue("o1", "opencode"), queue("j1", "claude")];
  const env = {
    ...ENV,
    ...process.env,
    PATH: bin + path.delimiter + (process.env.PATH ?? process.env.Path),
  };
  const link = createCloudLink({ ...options(), env });
  await link.pass();
  // Long before OpenCode ends, the other one is in its queue and told.
  await expect.poll(() => engine.length, { timeout: 5000 }).toBe(1);
  jobs = [{ id: "c1", kind: "cancel", taskId: "o1" }];
  await link.pass();
  await link.settled();
  jobs = [];
  await link.pass();
  const results = sent.at(-1)!.body.results;
  expect(results).toContainEqual({ job: "c1", ok: true, taskId: "o1" });
  expect(results.find((one: any) => one.job === "o1")).toMatchObject({
    ok: false,
    output: expect.stringMatching(/Parado, como has pedido\.$/),
  });
  expect(engine).toHaveLength(1);
  fs.rmSync(bin, { recursive: true, force: true });
}, 20_000);

it("says that OpenCode is not there instead of trying", async () => {
  await connect({ runAgentTasks: true });
  jobs = [
    {
      id: "o2",
      kind: "queue",
      agent: "opencode",
      goal: "Revisa el informe",
      project: "tfg",
      runAt: NOW.toISOString(),
    },
  ];
  const link = createCloudLink({
    ...options(),
    env: { ...ENV, PATH: eco },
  });
  await link.pass();
  await link.settled();
  jobs = [];
  await link.pass();
  expect(sent.at(-1)!.body.results[0].message).toMatch(/no está instalado/);
});

it("runs a command only where he allowed it, tells all it said with its lines and stops it when he says", async () => {
  const terminal = (id: string, code: string) => ({
    id,
    kind: "terminal",
    command: `& "${process.execPath}" -e '${code}'`.slice(
      process.platform === "win32" ? 0 : 2,
    ),
  });
  const run = async (id: string) => {
    jobs = [terminal(id, "console.log(1);console.log(2)")];
    const link = createCloudLink({ ...options(), env: undefined });
    await link.pass();
    await link.settled();
    jobs = [];
    await link.pass();
    return sent.at(-1)!.body.results.find((one: any) => one.job === id);
  };
  process.env.HELEN_RECORDATORIOS_TOKEN = ENV.HELEN_RECORDATORIOS_TOKEN;
  try {
    await connect({});
    expect(await run("t1")).toMatchObject({ ok: false });
    writeConfig(
      {
        ...readConfig(home),
        cloud: { ...readConfig(home).cloud!, control: ["terminal"] },
      },
      home,
    );
    expect(await run("t2")).toMatchObject({ ok: true, output: "1\n2" });
    const link = createCloudLink({ ...options(), env: undefined });
    jobs = [terminal("t3", "setInterval(()=>{},1000)")];
    await link.pass();
    jobs = [{ id: "c3", kind: "cancel", taskId: "t3" }];
    await link.pass();
    await link.settled();
    jobs = [];
    await link.pass();
    const results = sent.at(-1)!.body.results;
    expect(results).toContainEqual({ job: "c3", ok: true, taskId: "t3" });
    expect(results).toContainEqual(
      expect.objectContaining({
        job: "t3",
        ok: false,
        output: "Parado, como has pedido.",
      }),
    );
  } finally {
    delete process.env.HELEN_RECORDATORIOS_TOKEN;
  }
}, 20_000);

it("keeps the session that comes back, and with it talks and asks without Recordatorios", async () => {
  await connect({});
  const seen: string[] = [];
  let give: string | null = "helen-owner.primera";
  const answering = (async (_url: unknown, init: RequestInit = {}) => {
    seen.push(new Headers(init.headers).get("authorization")!.slice(7));
    return new Response(
      JSON.stringify({ ok: true, jobs: [], next: 20, text: "Hola" }),
      {
        headers: {
          "Content-Type": "application/json",
          ...(give ? { "X-Refreshed-Token": give } : {}),
        },
      },
    );
  }) as typeof fetch;
  const link = createCloudLink({ ...options(), fetcher: answering });
  await link.pass();
  // From here on Recordatorios is not needed to be recognised.
  const { recordatorios: _, ...alone } = readConfig(home);
  writeConfig(alone, home);
  give = "helen-owner.segunda";
  await link.pass();
  give = null;
  const ask = () =>
    askHelen(
      "qué hora es",
      { home, channel: "cli", model: null },
      { env: {}, fetcher: answering },
    );
  expect(await ask()).toMatchObject({ text: "Hola", via: "cloud" });
  expect(seen).toEqual([
    ENV.HELEN_RECORDATORIOS_TOKEN,
    "helen-owner.primera",
    "helen-owner.segunda",
  ]);
  // Without any session she answers from here, as always.
  saveCloudAuth(home, { url: "https://otra.example", token: "x" });
  expect(cloudToken(home, "https://helen.example")).toBeUndefined();
  expect((await ask()).via).toBe("local");
});

it("refuses what the owner has not allowed on this computer", async () => {
  await connect({});
  jobs = [
    { id: "a", kind: "cancel", taskId: "task-x" },
    { id: "b", kind: "do", action: "shutdown" },
    { id: "c", kind: "file", query: "informe", to: "shared" },
    { id: "d", kind: "browse", errand: "e", goal: "compra" },
    { id: "e", kind: "shell", arg: "dir" },
  ];
  const link = createCloudLink(options());
  await link.pass();
  await link.settled();
  jobs = [];
  await link.pass();
  const results = sent.at(-1)!.body.results;
  expect(results).toHaveLength(5);
  expect(results.every((item: any) => !item.ok && item.message)).toBe(true);
  expect(engine).toHaveLength(0);
});

it("copies the file he names to the shared folder, never a secret one", async () => {
  fs.writeFileSync(path.join(project, "informe final.txt"), "hola");
  fs.writeFileSync(path.join(project, ".env"), "informe");
  fs.writeFileSync(path.join(project, "informe claves.txt"), "x");
  await connect({ files: true });
  jobs = [{ id: "f", kind: "file", query: "el informe final", to: "shared" }];
  const link = createCloudLink(options());
  await link.pass();
  await link.settled();
  expect(fs.readdirSync(path.join(home, "compartido"))).toEqual([
    "informe final.txt",
  ]);
});

it("asks the cloud, and answers here only when it surely did nothing", async () => {
  writeConfig(
    { ...readConfig(home), cloud: { url: "https://helen.example" } },
    home,
  );
  const ask = (status: number) =>
    askHelen(
      "qué hora es",
      { home, channel: "cli", model: null },
      {
        env: ENV,
        fetcher: (async () =>
          new Response(JSON.stringify({ text: "Desde la nube" }), {
            status,
            headers: { "Content-Type": "application/json" },
          })) as typeof fetch,
      },
    );
  expect(await ask(200)).toMatchObject({
    text: "Desde la nube",
    via: "cloud",
  });
  expect((await ask(503)).via).toBe("local");
  expect((await ask(500)).text).toMatch(/compruébalo/);
});

it("tells that Claude asks for permission, and takes his answer back only if he allowed it", async () => {
  const request = "0d2c5b7e-1111-4222-8333-444455556666";
  const session = "00893aaf-19fa-41d2-8238-13269b9b3ca0";
  const transcripts = path.join(eco, "-helen");
  fs.mkdirSync(transcripts);
  fs.writeFileSync(
    path.join(transcripts, `${session}.jsonl`),
    JSON.stringify({ type: "user", message: { content: "instala todo" } }),
  );
  const asks = path.join(home, "permissions");
  const ask = path.join(asks, `${request}.json`);
  const at = NOW.toISOString();
  const leave = () => {
    fs.mkdirSync(asks, { recursive: true });
    fs.writeFileSync(
      ask,
      JSON.stringify({ id: request, session, what: "Ejecutar: npm i", at }),
    );
    fs.utimesSync(ask, NOW, NOW);
    fs.utimesSync(path.join(transcripts, `${session}.jsonl`), NOW, NOW);
  };
  const answer = async (job: string) => {
    leave();
    jobs = [{ id: job, kind: "permission", request, allow: true }];
    const link = createCloudLink(options());
    await link.pass();
    expect(sent.at(-1)!.body.sessions[0]).toMatchObject({
      state: "waiting",
      why: "permission",
      ask: "Ejecutar: npm i",
      permission: request,
      updatedAt: at,
    });
    await link.settled();
    jobs = [];
    await link.pass();
    return sent.at(-1)!.body.results[0];
  };
  await connect({});
  expect(await answer("p1")).toMatchObject({ job: "p1", ok: false });
  expect(fs.existsSync(path.join(asks, `${request}.answer`))).toBe(false);
  await connect({ runAgentTasks: true });
  expect(await answer("p2")).toMatchObject({ job: "p2", ok: true });
  expect(fs.readFileSync(path.join(asks, `${request}.answer`), "utf8")).toBe(
    "allow",
  );
});

it("stops reporting when he removes it from the web, and says hello when he connects it again", async () => {
  await connect({});
  expect(sent.at(-1)!.body.hello).toBe(true);
  const link = createCloudLink({
    ...options(),
    fetcher: (async () =>
      new Response(
        JSON.stringify({ ok: true, jobs: [], next: 3600, leave: true }),
        { headers: { "content-type": "application/json" } },
      )) as typeof fetch,
  });
  await link.pass();
  expect(readConfig(home).cloud).toBeUndefined();
  expect(await link.pass()).toBe(15);
});
