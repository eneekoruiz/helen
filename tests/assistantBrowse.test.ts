import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  type BrowseSystem,
  claudeArgs,
  codexArgs,
  createBrowseRunner,
  instructions,
  playwrightServer,
  readAnswer,
} from "../src/assistant/browse.js";
import type { JobDeps } from "../src/assistant/cloudLink.js";
import { AssistantConfigSchema } from "../src/assistant/home.js";
import { shimTarget } from "../src/assistant/program.js";

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "helen-browse-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const deps = (runAgentTasks = true): JobDeps => ({
  home,
  now: new Date("2026-11-10T08:00:00Z"),
  log: () => undefined,
  config: AssistantConfigSchema.parse({
    owner: "Eneko",
    device: { id: "abcdefgh", name: "Portátil" },
    cloud: { url: "https://helen.example", runAgentTasks },
  }),
});
const job = {
  id: "b1",
  kind: "browse",
  errand: "e",
  goal: "Llena el carro",
  recipe: "mercadona",
  items: ["leche"],
};

it("gives the agent the browser and nothing else", () => {
  const args = claudeArgs("mcp.json", "reglas");
  expect(args[args.indexOf("--tools") + 1]).toBe("");
  expect(args).toContain("--strict-mcp-config");
  expect(args).toContain("--setting-sources=");
  const allowed = args[args.indexOf("--allowedTools") + 1]!;
  expect(
    allowed.split(",").every((t) => t.startsWith("mcp__playwright__")),
  ).toBe(true);
  expect(allowed).not.toContain("evaluate");
  expect(allowed).not.toContain("upload");
  const codex = codexArgs({ command: "node", args: ["x"] }, "s", "a");
  expect(codex).toContain("features.shell_tool=false");
  expect(codex).toContain('web_search="disabled"');
  expect(codex[codex.indexOf("--sandbox") + 1]).toBe("read-only");
  expect(codex.at(-1)).toBe("-");
});

it("sends the errand by stdin, keeps the basket and shows where it stopped", async () => {
  const shown: string[] = [];
  let input = "";
  const system: BrowseSystem = {
    find: (name) => ({ file: name, args: [] }),
    show: (_profile, url) => shown.push(url),
    agent: async (_program, args, text) => {
      input = text;
      expect(args.join(" ")).not.toContain("leche");
      return {
        code: 0,
        timedOut: false,
        stdout: JSON.stringify({
          type: "result",
          structured_output: {
            ok: true,
            summary: "Carro preparado.",
            needs: "pagar",
            url: "https://tienda.mercadona.es/cart",
            basket: {
              added: [{ name: "leche", product: "Leche entera", price: null }],
              missing: [],
              total: 61.5,
            },
          },
        }),
      };
    },
  };
  const result = await createBrowseRunner(system)(job, deps());
  expect(input).toContain("- leche");
  expect(result).toMatchObject({
    ok: true,
    message: "Carro preparado. Te toca: pagar.",
    basket: {
      added: [{ name: "leche", product: "Leche entera" }],
      total: 61.5,
    },
  });
  expect(shown).toEqual(["https://tienda.mercadona.es/cart"]);
});

it("does not believe an answer that is not the agreed JSON", async () => {
  expect(readAnswer('{"type":"result","result":"ya está"}')).toBeUndefined();
  const run = createBrowseRunner({
    find: (name) => ({ file: name, args: [] }),
    agent: async () => ({ code: 1, stdout: "", timedOut: true }),
  });
  expect(await run(job, deps())).toMatchObject({ ok: false });
});

it("refuses in watch-only mode and with an unsafe address", async () => {
  const run = createBrowseRunner({ find: () => undefined });
  expect((await run(job, deps(false))).message).toContain("solo mirar");
  expect((await run({ ...job, url: "file:///c:/x" }, deps())).ok).toBe(false);
  expect((await run(job, deps())).message).toContain("Claude Code ni Codex");
});

it("keeps the rules that stop it before paying", () => {
  const rules = instructions("mercadona");
  expect(rules).toContain("Pay, check out");
  expect(rules).toContain("Mis habituales");
  const server = playwrightServer("/tmp/helen");
  const guard = server.args[server.args.indexOf("--init-script") + 1]!;
  expect(fs.readFileSync(guard, "utf8")).toContain("tramitar");
});

it("reads what an npm shim would run", () => {
  expect(
    shimTarget(
      "/npm/claude.cmd",
      '"%_prog%"  "%dp0%\\node_modules\\pkg\\cli.js" %*',
    ),
  ).toBe(path.join("/npm", "node_modules", "pkg", "cli.js"));
});
