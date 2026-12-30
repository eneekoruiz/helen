import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CHECKERS,
  detectType,
  loadCatalog,
  markItem,
  PROJECT_TYPES,
  runChecklist,
} from "../src/core/checklist.js";
import { defaultExec, type Exec } from "../src/core/checklistContext.js";
import { imageSize } from "../src/core/checklistImage.js";
import { formatBrief, formatChecklist } from "../src/core/checklistReport.js";
import { listPromptEntries, resolvePromptEntry } from "../src/core/prompts.js";
import { handleToolCall } from "../src/core/mcp.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string | Buffer>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "helen-checklist-"));
  created.push(dir);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  defaultExec("git", ["init", "-q"], dir);
  return dir;
}

function png(width: number, height: number): Buffer {
  const data = Buffer.alloc(24);
  data.writeUInt32BE(0x89504e47, 0);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

/** Real git, no GitHub and no network. */
const offline: Exec = (command, args, cwd) =>
  command === "git"
    ? defaultExec(command, args, cwd)
    : { ok: false, stdout: "" };

function github(answers: Record<string, unknown>): Exec {
  return (command, args, cwd) => {
    if (command !== "gh") return offline(command, args, cwd);
    const asked = args.join(" ");
    const key = Object.keys(answers).find((part) => asked.includes(part));
    return key
      ? { ok: true, stdout: JSON.stringify(answers[key]) }
      : { ok: false, stdout: "" };
  };
}

const layout = (image: string) =>
  `export const metadata = { title: "Bakery", description: "Bread", openGraph: { images: ["${image}"] } };
export default () => <html lang="es"><body /></html>;`;

const site = (image: string, width = 1200) => ({
  "package.json": '{"name":"bakery","dependencies":{"next":"16"}}',
  "app/layout.tsx": layout(image),
  "public/og.png": png(width, 630),
});

const status = async (dir: string, id: string, exec: Exec = offline) =>
  (await runChecklist(dir, { exec })).items.find((item) => item.id === id);

describe("catalogue", () => {
  const catalog = loadCatalog();
  it("has a checker for every point it promises to check, and no other", () => {
    expect(Object.keys(CHECKERS).sort()).toEqual(
      catalog.items
        .filter((item) => item.auto)
        .map((item) => item.id)
        .sort(),
    );
  });
  it("uses known types and areas, unique ids and existing prompts", () => {
    const ids = catalog.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Read once: from disk for each of them it takes a minute.
    const entries = listPromptEntries();
    for (const item of catalog.items) {
      expect(Object.keys(catalog.areas)).toContain(item.area);
      for (const type of item.types)
        expect(["*", ...PROJECT_TYPES]).toContain(type);
      for (const prompt of item.prompts)
        expect(
          resolvePromptEntry(prompt, undefined, entries),
          prompt,
        ).toBeTruthy();
    }
  });
});

describe("project type", () => {
  const cases: Array<[string, Record<string, string>]> = [
    ["web", { "index.html": "<html></html>" }],
    ["app", { "pubspec.yaml": "name: x" }],
    [
      "portfolio",
      {
        "package.json": '{"name":"my-portfolio","dependencies":{"astro":"5"}}',
      },
    ],
    ["cli", { "package.json": '{"bin":{"x":"x.js"}}' }],
    ["api", { "package.json": '{"dependencies":{"hono":"4"}}' }],
    ["libreria", { "package.json": '{"main":"index.js"}' }],
    ["academico", { "main.tex": "\\documentclass{article}" }],
    ["datos", { "analysis.ipynb": '{"cells":[]}' }],
  ];
  it.each(cases)("detects %s", (type, files) => {
    const dir = project(files);
    expect(detectType(dir, Object.keys(files))).toBe(type);
  });
});

describe("checks", () => {
  it("reads image sizes and rejects what is not an image", () => {
    expect(imageSize(png(1200, 630))).toEqual({ width: 1200, height: 630 });
    const jpeg = Buffer.from(
      "ffd8ffc0000b080276 04b0 01011100".replace(/ /g, ""),
      "hex",
    );
    expect(imageSize(jpeg)).toEqual({ width: 1200, height: 630 });
    expect(imageSize(Buffer.from("<svg/>"))).toBeNull();
  });

  it("requires a social image that exists and measures 1200x630", async () => {
    expect(
      (await status(project(site("/og.png")), "social-card"))?.status,
    ).toBe("done");
    const small = await status(project(site("/og.png", 600)), "social-card");
    expect(small).toMatchObject({ status: "missing", level: "obligatorio" });
    expect(small?.evidence).toContain("600×630");
    const lost = await status(project(site("/nope.png")), "social-card");
    expect(lost?.evidence).toContain("no existe");
  });

  it("flags tracked env files and keys without printing them", async () => {
    const key = `ghp_${"a1".repeat(20)}`;
    const dir = project({ "src/a.ts": `const t = "${key}";`, ".env": "A=1" });
    const found = await status(dir, "secrets");
    expect(found?.status).toBe("missing");
    expect(found?.evidence).toContain(".env");
    expect(JSON.stringify(found)).not.toContain(key);
  });

  it("finds broken README links and undocumented variables", async () => {
    const dir = project({
      "README.md": "# X\n\n[guide](docs/missing.md)\n",
      "src/a.js": "process.env.API_URL; process.env.NODE_ENV;",
      ".env.example": "OTHER=\n",
    });
    expect((await status(dir, "readme"))?.evidence).toContain(
      "docs/missing.md",
    );
    expect((await status(dir, "env-example"))?.evidence).toBe(
      "1 variables sin documentar: API_URL",
    );
  });

  it("reads the repository's README from a subfolder", async () => {
    const dir = project({
      "README.md": `# X\n\n${"What it is and who it is for. ".repeat(10)}\n\n## Usage\n`,
      "web/index.html": "<html></html>",
    });
    const report = await runChecklist(path.join(dir, "web"), { exec: offline });
    expect(report.items.find((i) => i.id === "readme")?.status).toBe("done");
  });

  it("never passes a GitHub point it could not read", async () => {
    const dir = project(site("/og.png"));
    for (const id of [
      "repo-about",
      "social-preview",
      "branch-protection",
      "repo-website",
    ])
      expect((await status(dir, id))?.status, id).toBe("manual");
  });

  it("reads the repository, its social preview and its alerts from GitHub", async () => {
    const exec = github({
      "rules/branches": [],
      "branches/main": { protected: false },
      "secret-scanning": [],
      dependabot: [{ security_advisory: { severity: "high" } }],
      "repo view": { usesCustomOpenGraphImage: false },
      "repos/{owner}/{repo}": {
        full_name: "o/r",
        description: "Bread",
        topics: ["a", "b", "c"],
        homepage: "",
        private: false,
        default_branch: "main",
      },
    });
    const dir = project(site("/og.png"));
    expect((await status(dir, "repo-about", exec))?.status).toBe("done");
    expect((await status(dir, "repo-website", exec))?.status).toBe("missing");
    expect((await status(dir, "branch-protection", exec))?.status).toBe(
      "missing",
    );
    expect((await status(dir, "dependencies", exec))?.status).toBe("missing");
    const preview = await status(dir, "social-preview", exec);
    expect(preview?.status).toBe("missing");
    expect(preview?.fix).toContain("https://github.com/o/r/settings");
  });

  it("checks the published page when given an address", async () => {
    const html =
      '<html lang="es"><head><title>Bakery</title><meta name="description" content="Bread"></head></html>';
    const report = await runChecklist(project(site("/og.png")), {
      exec: offline,
      url: "https://example.test",
      get: async (url) => ({
        url,
        status: 200,
        headers: {},
        body: Buffer.from(html),
      }),
    });
    const at = (id: string) => report.items.find((item) => item.id === id);
    expect(at("live")?.status).toBe("done");
    expect(at("page-title")?.status).toBe("done");
    expect(at("social-card")?.status).toBe("missing");
    expect(at("security-headers")?.status).toBe("missing");
  });
});

describe("report", () => {
  it("separates done, missing and to check, and filters", async () => {
    const dir = project(site("/og.png", 10));
    const report = await runChecklist(dir, { exec: offline });
    expect(new Set(report.items.map((i) => i.status))).toEqual(
      new Set(["done", "missing", "manual", "na"]),
    );
    expect(report.clean).toBe(false);
    const text = formatChecklist(report);
    expect(text.indexOf("FALTA")).toBeLessThan(text.indexOf("COMPRUÉBALO TÚ"));
    expect(text).toContain("HECHO");
    const brief = formatBrief(report);
    expect(brief).toContain("helen prompts show");
    expect(brief).toContain("--marcar");
    const narrow = await runChecklist(dir, {
      exec: offline,
      area: "social",
      requiredOnly: true,
    });
    expect(narrow.items.length).toBeGreaterThan(0);
    for (const item of narrow.items)
      expect(item).toMatchObject({ area: "social", level: "obligatorio" });
    await expect(runChecklist(dir, { type: "nave" })).rejects.toThrow(
      "Unknown type",
    );
  });

  it("keeps a manual proof until the code changes", async () => {
    const dir = project(site("/og.png"));
    const proof = "Abrí las tres pantallas a 390px y 1280px: sin cortes.";
    await markItem(dir, "screens", proof, { exec: offline });
    expect((await status(dir, "screens"))?.status).toBe("done");
    fs.appendFileSync(path.join(dir, "app/layout.tsx"), "\n// changed");
    expect(await status(dir, "screens")).toMatchObject({
      status: "manual",
      expired: true,
    });
  });

  it("refuses to mark what fails, what is already checked and empty proofs", async () => {
    const dir = project(site("/og.png", 10));
    const proof = "Lo miré en el navegador y se ve bien.";
    await expect(
      markItem(dir, "social-card", proof, { exec: offline }),
    ).rejects.toThrow("falta");
    await expect(
      markItem(dir, "page-title", proof, { exec: offline }),
    ).rejects.toThrow("no necesita");
    await expect(
      markItem(dir, "screens", "ok", { exec: offline }),
    ).rejects.toThrow("--prueba");
  });

  it("is exposed over MCP", async () => {
    const dir = project({ "index.html": "<html></html>" });
    const result = await handleToolCall("helen_checklist", {
      cwd: dir,
      area: "social",
    });
    expect(result.isError).not.toBe(true);
    expect(JSON.parse(result.content[0]!.text).type).toBe("web");
  });
});
