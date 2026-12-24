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
  expect(syncPause(home, readConfig(home))).toBe(5000);
  await connect({});
  expect(syncPause(home, readConfig(home))).toBe(3_600_000);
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
