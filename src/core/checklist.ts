import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  defaultExec,
  defaultGet,
  done,
  listFiles,
  manual,
  missing,
  read,
  type CheckOutcome,
  type CheckStatus,
  type Context,
  type Exec,
  type Get,
} from "./checklistContext.js";
import * as github from "./checklistGithub.js";
import * as repo from "./checklistRepo.js";
import * as web from "./checklistWeb.js";
import { metaContent } from "./checklistWeb.js";
import { isSafeProjectPath } from "./fs.js";
import { findSecrets } from "./secrets.js";

export const PROJECT_TYPES = [
  "web",
  "app",
  "portfolio",
  "cli",
  "libreria",
  "api",
  "academico",
  "datos",
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];
export type Level = "obligatorio" | "recomendado" | "segun-caso";

export interface CatalogItem {
  id: string;
  area: string;
  level: Level;
  levelFor?: Partial<Record<ProjectType, Level>>;
  types: string[];
  text: string;
  why: string;
  how: string;
  when?: string;
  auto?: boolean;
  prompts: string[];
}

export interface Catalog {
  types: Record<ProjectType, string>;
  areas: Record<string, string>;
  items: CatalogItem[];
}

export function loadCatalog(): Catalog {
  const file = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "docs",
    "checklist",
    "checklist.json",
  );
  return JSON.parse(fs.readFileSync(file, "utf8")) as Catalog;
}

export function detectType(dir: string, files: string[]): ProjectType {
  const has = (pattern: RegExp) => files.some((file) => pattern.test(file));
  let pkg: Record<string, any> = {};
  try {
    pkg = JSON.parse(read(dir, "package.json") ?? "{}");
  } catch {
    // An unreadable manifest says nothing about the type.
  }
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const uses = (...names: string[]) => names.some((n) => deps.includes(n));
  const python = ["pyproject.toml", "requirements.txt"]
    .map((file) => read(dir, file) ?? "")
    .join("\n");
  const site =
    uses("next", "vite", "astro", "react", "vue", "svelte", "nuxt") ||
    has(/^(public\/|src\/)?index\.html$/);

  if (pkg.bin || /^\[(project|tool\.poetry)\.scripts\]/m.test(python))
    return "cli";
  if (has(/^pubspec\.yaml$/) || uses("react-native", "expo", "electron"))
    return "app";
  if (site) {
    if (/portfolio|portafolio/i.test(`${pkg.name} ${pkg.description}`))
      return "portfolio";
    return uses(
      "@supabase/supabase-js",
      "firebase",
      "@prisma/client",
      "next-auth",
      "@clerk/nextjs",
      "drizzle-orm",
      "mongoose",
    )
      ? "app"
      : "web";
  }
  if (
    uses("express", "fastify", "hono", "koa", "@nestjs/core") ||
    /\b(fastapi|django|flask)\b/i.test(python)
  )
    return "api";
  if (has(/\.tex$/)) return "academico";
  if (
    has(/\.ipynb$/) ||
    /\b(torch|tensorflow|scikit-learn|pandas)\b/i.test(python)
  )
    return "datos";
  return "libreria";
}

const hash = (data: Buffer | string): string =>
  createHash("sha256").update(data).digest("hex").slice(0, 16);

function fileHash(dir: string, file: string): string | null {
  try {
    const absolute = path.resolve(dir, file);
    const { size } = fs.statSync(absolute);
    return size > 5 * 1024 * 1024
      ? `size:${size}`
      : hash(fs.readFileSync(absolute));
  } catch {
    return null;
  }
}

const treeHash = (ctx: Context): string =>
  hash(ctx.files.map((f) => `${f}\0${fileHash(ctx.dir, f)}`).join("\n"));

const markSchema = z.object({
  proof: z.string(),
  at: z.string(),
  commit: z.string().nullable(),
  /** Hashes of the files the check looked at; without any, `tree` covers the whole project. */
  files: z.record(z.string(), z.string()).optional(),
  tree: z.string().optional(),
});
export type Mark = z.infer<typeof markSchema>;
const marksSchema = z.object({
  version: z.literal(1),
  marks: z.record(z.string(), markSchema),
});

function marksFile(dir: string): string {
  const file = path.join(dir, ".helen", "checklist.json");
  if (!isSafeProjectPath(dir, file))
    throw new Error(".helen/checklist.json must remain inside the project");
  return file;
}

export function readMarks(dir: string): Record<string, Mark> {
  const file = marksFile(dir);
  if (!fs.existsSync(file)) return {};
  try {
    return marksSchema.parse(JSON.parse(fs.readFileSync(file, "utf8"))).marks;
  } catch {
    throw new Error(
      `${file} is not a valid checklist record. Fix or delete it.`,
    );
  }
}

function markIsCurrent(ctx: Context, mark: Mark): boolean {
  if (mark.files)
    return Object.entries(mark.files).every(
      ([file, value]) => fileHash(ctx.dir, file) === value,
    );
  return mark.tree === treeHash(ctx);
}

export interface ChecklistItem {
  id: string;
  area: string;
  level: Level;
  text: string;
  why: string;
  how: string;
  when?: string;
  prompt?: string;
  status: CheckStatus;
  evidence: string;
  fix?: string;
  files?: string[];
  /** A manual proof exists but the files changed since. */
  expired?: boolean;
}

export interface ChecklistReport {
  dir: string;
  type: ProjectType;
  typeName: string;
  detected: boolean;
  items: ChecklistItem[];
  missingRequired: number;
  pendingRequired: number;
  /** Nothing obligatory is missing or waiting for someone to look. */
  clean: boolean;
}

export interface ChecklistOptions {
  type?: string;
  url?: string;
  area?: string;
  requiredOnly?: boolean;
  exec?: Exec;
  get?: Get;
}

async function buildContext(
  dir: string,
  options: ChecklistOptions,
): Promise<{ ctx: Context; type: ProjectType; detected: boolean }> {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory())
    throw new Error(`Not a directory: ${dir}`);
  // git reports real paths; a symlinked folder would not match them.
  const absolute = fs.realpathSync.native(path.resolve(dir));
  const exec = options.exec ?? defaultExec;
  const get = options.get ?? defaultGet;
  const top = exec("git", ["rev-parse", "--show-toplevel"], absolute);
  const files = listFiles(absolute, exec);
  if (
    options.type &&
    !(PROJECT_TYPES as readonly string[]).includes(options.type)
  )
    throw new Error(
      `Unknown type "${options.type}". Use one of: ${PROJECT_TYPES.join(", ")}`,
    );
  const type =
    (options.type as ProjectType | undefined) ?? detectType(absolute, files);
  const ctx: Context = {
    dir: absolute,
    repoRoot: top.ok ? path.resolve(top.stdout.trim()) : absolute,
    git: top.ok,
    type,
    files,
    exec,
    get,
  };
  if (options.url) {
    if (!/^https?:\/\//i.test(options.url))
      throw new Error("--url must start with http:// or https://");
    const page = await get(options.url);
    const base = page?.url ?? options.url;
    const at = (relative: string) => get(new URL(relative, base).href);
    const image = page && metaContent(page.body.toString("utf8"), "og:image");
    ctx.live = {
      page,
      robots: page ? await at("/robots.txt") : null,
      sitemap: page ? await at("/sitemap.xml") : null,
      notFound: page ? await at("/helen-checklist-404-probe") : null,
      ogImage: image ? await at(image) : null,
    };
  }
  return { ctx, type, detected: !options.type };
}

function dependencies(ctx: Context): CheckOutcome {
  if (!ctx.files.includes("package-lock.json"))
    return manual(
      "Solo sé auditar proyectos con package-lock.json: pasa la auditoría de tu gestor y apunta la salida.",
    );
  const audit = ctx.exec("npm", ["audit", "--omit=dev", "--json"], ctx.dir);
  let counts: Record<string, number> | undefined;
  try {
    counts = JSON.parse(audit.stdout).metadata?.vulnerabilities;
  } catch {
    counts = undefined;
  }
  if (!counts)
    return manual("`npm audit` no ha respondido (¿sin red?).", [
      "package-lock.json",
    ]);
  const serious = (counts.high ?? 0) + (counts.critical ?? 0);
  return serious
    ? missing(
        `npm audit: ${serious} fallos altos o críticos en producción`,
        "`npm audit fix` y, si no basta, actualiza el paquete afectado.",
        ["package-lock.json"],
      )
    : done("npm audit: ningún fallo alto ni crítico en producción", [
        "package-lock.json",
      ]);
}

type Checker = (
  ctx: Context,
  facts: github.GithubFacts,
) => CheckOutcome | Promise<CheckOutcome>;

export const CHECKERS: Record<string, Checker> = {
  readme: repo.readme,
  "readme-image": repo.readmeImage,
  "repo-about": (_, facts) => github.repoAbout(facts),
  "repo-website": github.repoWebsite,
  "social-preview": (_, facts) => github.socialPreview(facts),
  license: repo.license,
  community: repo.community,
  "branch-protection": (_, facts) => github.branchProtection(facts),
  "page-title": web.pageTitle,
  "social-card": web.socialCard,
  favicon: web.favicon,
  indexable: web.indexable,
  "robots-sitemap": web.robotsSitemap,
  canonical: web.canonical,
  "no-placeholders": web.noPlaceholders,
  citations: repo.citations,
  figures: repo.figures,
  "no-template-look": web.templateLook,
  "page-basics": web.pageBasics,
  "alt-text": web.altText,
  "reduced-motion": web.reducedMotion,
  gates: repo.gates,
  tests: repo.tests,
  ci: (ctx, facts) => {
    const files = repo.workflows(ctx);
    return github.continuousIntegration(
      ctx,
      facts,
      files,
      files.map((file) => repo.text(ctx, file)),
    );
  },
  lockfile: repo.lockfile,
  "clean-repo": repo.cleanRepo,
  updates: repo.updates,
  notebooks: repo.notebooks,
  latex: repo.latex,
  "image-weight": web.imageWeight,
  secrets: (ctx, facts) =>
    github.withAlerts(repo.secrets(ctx), facts.secretAlerts, "secretos"),
  "secrets-history": repo.secretsHistory,
  "env-example": repo.envExample,
  dependencies: (ctx, facts) =>
    github.withAlerts(
      dependencies(ctx),
      facts.dependabot?.filter((alert) =>
        /high|critical/.test(alert.security_advisory?.severity ?? ""),
      ),
      "dependencias graves",
    ),
  "security-headers": web.securityHeaders,
  live: web.isLive,
  "not-found": web.notFound,
  pushed: repo.pushed,
  "package-ready": repo.packageReady,
  changelog: repo.changelog,
  "ai-context": repo.aiContext,
};

const applies = (item: CatalogItem, type: ProjectType): boolean =>
  item.types.includes("*") || item.types.includes(type);

async function evaluate(
  ctx: Context,
  items: CatalogItem[],
  marks: Record<string, Mark> = readMarks(ctx.dir),
): Promise<ChecklistItem[]> {
  const needsGithub = items.some((item) =>
    [
      "repo-about",
      "repo-website",
      "social-preview",
      "branch-protection",
      "ci",
      "secrets",
      "dependencies",
    ].includes(item.id),
  );
  const facts = needsGithub ? github.readGithub(ctx) : {};
  const results: ChecklistItem[] = [];
  for (const item of items) {
    const checker = CHECKERS[item.id];
    let outcome: CheckOutcome;
    try {
      outcome = checker
        ? await checker(ctx, facts)
        : manual("Esto no se puede comprobar leyendo archivos.");
    } catch (error) {
      outcome = manual(
        `No he podido comprobarlo: ${(error as Error).message.slice(0, 200)}`,
      );
    }
    let expired = false;
    const mark = marks[item.id];
    // A written proof only settles what no automatic check could decide.
    if (mark && outcome.status === "manual") {
      if (markIsCurrent(ctx, mark))
        outcome = done(
          `Apuntado el ${mark.at.slice(0, 10)}${mark.commit ? ` en ${mark.commit.slice(0, 7)}` : ""}: ${mark.proof}`,
          outcome.files,
        );
      else expired = true;
    }
    results.push({
      id: item.id,
      area: item.area,
      level: item.levelFor?.[ctx.type as ProjectType] ?? item.level,
      text: item.text,
      why: item.why,
      how: item.how,
      when: item.when,
      prompt: item.prompts[0],
      ...outcome,
      ...(expired ? { expired } : {}),
    });
  }
  return results;
}

export async function runChecklist(
  dir: string,
  options: ChecklistOptions = {},
): Promise<ChecklistReport> {
  const catalog = loadCatalog();
  if (options.area && !(options.area in catalog.areas))
    throw new Error(
      `Unknown area "${options.area}". Use one of: ${Object.keys(catalog.areas).join(", ")}`,
    );
  const { ctx, type, detected } = await buildContext(dir, options);
  const selected = catalog.items.filter(
    (item) =>
      applies(item, type) &&
      (!options.area || item.area === options.area) &&
      (!options.requiredOnly ||
        (item.levelFor?.[type] ?? item.level) === "obligatorio"),
  );
  const items = await evaluate(ctx, selected);
  const required = items.filter((item) => item.level === "obligatorio");
  const missingRequired = required.filter((i) => i.status === "missing").length;
  const pendingRequired = required.filter((i) => i.status === "manual").length;
  return {
    dir: ctx.dir,
    type,
    typeName: catalog.types[type],
    detected,
    items,
    missingRequired,
    pendingRequired,
    clean: missingRequired + pendingRequired === 0,
  };
}

/** Record that someone looked at a point no automatic check can decide, and what they saw. */
export async function markItem(
  dir: string,
  id: string,
  proof: string,
  options: ChecklistOptions = {},
): Promise<Mark> {
  const item = loadCatalog().items.find((entry) => entry.id === id);
  if (!item) throw new Error(`Unknown check: ${id}`);
  const text = proof.trim();
  if (text.length < 15 || text.length > 2000)
    throw new Error(
      "--prueba must say what you looked at and what you saw (15 to 2000 characters).",
    );
  if (findSecrets(text).length)
    throw new Error("--prueba looks like it contains a secret. Remove it.");
  const { ctx, type } = await buildContext(dir, options);
  if (!applies(item, type))
    throw new Error(`"${id}" does not apply to a project of type ${type}.`);
  const marks = readMarks(ctx.dir);
  const [result] = await evaluate(ctx, [item], {});
  if (result!.status === "missing")
    throw new Error(
      `No se puede marcar "${id}": la comprobación dice que falta (${result!.evidence}).`,
    );
  if (result!.status !== "manual")
    throw new Error(`"${id}" no necesita marca: ${result!.evidence}`);
  const head = ctx.exec("git", ["rev-parse", "HEAD"], ctx.dir);
  const files = (result!.files ?? []).filter((f) => fileHash(ctx.dir, f));
  const mark: Mark = {
    proof: text,
    at: new Date().toISOString(),
    commit: head.ok ? head.stdout.trim() : null,
    ...(files.length
      ? {
          files: Object.fromEntries(
            files.map((f) => [f, fileHash(ctx.dir, f)!]),
          ),
        }
      : { tree: treeHash(ctx) }),
  };
  const file = marksFile(ctx.dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `${JSON.stringify({ version: 1, marks: { ...marks, [id]: mark } }, null, 2)}\n`,
  );
  return mark;
}
