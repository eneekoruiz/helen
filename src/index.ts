import {
  printPromptList,
  resolvePromptEntry,
  readPrompt,
} from "./core/prompts.js";
import { registerPromptsCommands } from "./commands/promptsCmd.js";
import { registerSkillsCommands } from "./commands/skillsCmd.js";
import { registerJobsCommands } from "./commands/jobsCmd.js";
import { registerWorkCommands } from "./commands/workCmd.js";
import { registerEccCommands } from "./commands/eccCmd.js";
import { registerChecklistCommands } from "./commands/checklistCmd.js";
export {
  recordOutcome,
  readOutcomes,
  summarizeOutcomes,
} from "./core/outcomes.js";
export type { Outcome, OutcomeInput } from "./core/outcomes.js";
export {
  buildCodeMap,
  buildTaskContext,
  formatTaskContext,
  checkCodeMapFreshness,
} from "./core/codeMap.js";
export type * from "./core/codeMapTypes.js";
export {
  readWorkspace,
  workspaceAction,
  readyTasks,
  getFeature,
  captureFeatureGate,
  retrieveLearnings,
  defaultCreativeKit,
} from "./core/workspace.js";
export type {
  Workspace,
  Feature,
  Task,
  Learning,
  CreativeKit,
} from "./core/workspaceTypes.js";
export { prepareWorkBrief, recommendAgent } from "./core/workBrief.js";
export {
  inspectCapabilities,
  recordCapabilityObservation,
} from "./core/capabilities.js";
import { Command, InvalidArgumentError } from "commander";
import * as p from "@clack/prompts";
import path from "node:path";
import { logger } from "./core/logger.js";
import { detectProject } from "./core/projectDetector.js";
import { runDoctor, printDoctorResults } from "./core/doctor.js";
import {
  runModules as executeModules,
  printSummary,
} from "./core/moduleRunner.js";
import {
  getAllModuleIds,
  getModule,
  getAllModules,
} from "./modules/registry.js";
import {
  showMainMenu,
  showModuleSelector,
  showExplainSelector,
  printModuleExplanation,
  printModuleList,
} from "./menu/mainMenu.js";
import { generateModuleDocs } from "./core/docs.js";

import { ejectModule } from "./core/moduleRunner.js";
import {
  detectPhase,
  readPlaybooks,
  suggestedGoals,
  validatePlaybooks,
} from "./core/apply.js";
import { validateCatalog } from "./core/catalog.js";
import { registerProgressCommands } from "./commands/progressCmd.js";
import { registerApplyCommand } from "./commands/applyCmd.js";
import { registerTeamCommands } from "./commands/teamCmd.js";
import { registerLoopCommands } from "./commands/loopCmd.js";
import { registerDesignCommands } from "./commands/designCmd.js";
import { registerAssistantCommands } from "./commands/assistantCmd.js";
import { runAgentDoctor } from "./core/agentDoctor.js";
import { readGuide } from "./core/guide.js";
import {
  setupProject,
  uninstallProject,
  detectInstalledAgents,
  type SetupAgent,
} from "./core/setup.js";
import { lintPrompts } from "./core/promptLint.js";
import { validateSkills } from "./core/skills.js";
import {
  readConfig,
  updateConfig,
  getConfigValue,
  setConfigValue,
} from "./core/config.js";
import { scaffoldProject } from "./core/scaffold.js";
import { generateEntity } from "./core/generator.js";
import type { HelenContext } from "./core/context.js";
import { getInstallCommand } from "./core/packageManager.js";
import { runRollback } from "./core/rollback.js";
import { validateAllEvals } from "./core/evals.js";
import { validateAllRubrics } from "./core/rubrics.js";
import { validateDirectionData } from "./core/direction.js";
import {
  isJsonMode,
  setJsonMode,
  printJsonAndExit,
  clearJsonBuffers,
} from "./core/jsonOutput.js";
import { runInitProject } from "./core/initProject.js";
import { helenVersion } from "./core/version.js";
import {
  runProjectOperation,
  listOperations,
  recoverOperation,
} from "./core/operations.js";
import { withPreview, previewToJSON, renderPreview } from "./core/preview.js";

const VERSION = helenVersion();

interface ModuleRunResult {
  failed?: boolean;
  moduleId: string;
  created: string[];
  modified: string[];
}

function buildContext(
  cwd: string,
  opts: {
    dryRun?: boolean;
    preview?: boolean;
    force?: boolean;
    securityLevel?: string;
  },
): HelenContext {
  const project = detectProject(cwd);
  return {
    cwd,
    project,
    dryRun: Boolean(opts.dryRun || opts.preview),
    preview: opts.preview ?? false,
    force: opts.force ?? false,
    verbose: false,
    settings: opts.securityLevel ? { securityLevel: opts.securityLevel } : {},
  };
}

async function handleAutoInstall(
  results: ModuleRunResult[],
  ctx: HelenContext,
  isInteractive: boolean,
): Promise<void> {
  if (ctx.dryRun) return;
  const packageJsonModified = results.some(
    (r) => !r.failed && r.modified.includes("package.json"),
  );
  if (!packageJsonModified) return;

  const pm = ctx.project.packageManager;
  const installCmd = getInstallCommand(pm);

  if (isInteractive) {
    const shouldInstall = await p.confirm({
      message: `Dependencies have changed in package.json. Would you like to run "${installCmd}" automatically?`,
      initialValue: true,
    });

    if (p.isCancel(shouldInstall) || !shouldInstall) {
      return;
    }

    const spinner = p.spinner();
    spinner.start(`Installing dependencies via ${pm}...`);
    try {
      const { execSync } = await import("node:child_process");
      execSync(installCmd, { cwd: ctx.cwd, stdio: "ignore" });
      spinner.stop(`Dependencies installed successfully via ${pm}!`);
    } catch (err) {
      spinner.stop(
        `Failed to install dependencies: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  } else {
    logger.info(
      `Installing dependencies via ${pm === "unknown" ? "npm" : pm}...`,
    );
    const { execSync } = await import("node:child_process");
    execSync(installCmd, { cwd: ctx.cwd, stdio: "ignore" });
    logger.success("Dependencies installed successfully.");
  }
}

function persistResults(results: ModuleRunResult[], ctx: HelenContext): void {
  if ((ctx.dryRun && !ctx.preview) || results.length === 0) return;
  const createdFiles = results.flatMap((r) => r.created);
  const existing = readConfig(ctx.cwd, { recoverCorrupt: false });
  // Legacy installations have no per-module history. Keep their conservative
  // fallback rather than replacing unknown ownership with an empty update.
  const trackedResults = results.filter(
    (result) =>
      !existing?.installedModules.includes(result.moduleId) ||
      existing.moduleFiles?.[result.moduleId],
  );
  updateConfig(
    ctx.cwd,
    {
      projectName: ctx.project.name,
      framework: ctx.project.framework,
      packageManager: ctx.project.packageManager,
      installedModules: results
        .filter((result) => !result.failed)
        .map((r) => r.moduleId),
      createdFiles: createdFiles,
      moduleFiles: Object.fromEntries(
        trackedResults.map((result) => [
          result.moduleId,
          { created: result.created, modified: result.modified },
        ]),
      ),
    },
    { dryRun: ctx.dryRun },
  );
}

async function runModules(ids: string[], ctx: HelenContext) {
  const action = async () => {
    const results = await executeModules(ids, ctx);
    persistResults(results, ctx);
    return results;
  };
  let results;
  if (ctx.dryRun) {
    const preview = await withPreview(action);
    results = preview.result;
    if (ctx.preview) ctx.plannedChanges = preview.changes;
  } else {
    const outcome = await runProjectOperation(
      ctx.cwd,
      `modules:${ids.join(",")}`,
      action,
      (result) =>
        result.length === ids.length &&
        result.every((module) => !module.failed),
    );
    results = outcome.value;
    if (outcome.operation) {
      logger.error(
        `Partial changes are recorded. Recover before retrying: ${outcome.operation.recoveryCommand}`,
      );
      for (const result of results.filter((module) => module.failed)) {
        result.operationId = outcome.operation.id;
        result.diagnostics = [
          ...(result.diagnostics ?? []),
          {
            code: "OPERATION_INCOMPLETE",
            stage: "recovery",
            message: "Partial changes are recorded for recovery.",
            recoveryCommand: outcome.operation.recoveryCommand,
          },
        ];
      }
    }
  }
  if (results.filter((result) => !result.failed).length !== ids.length)
    process.exitCode = 1;
  return results;
}

function moduleOutput(results: ModuleRunResult[], ctx: HelenContext) {
  return {
    results,
    ...(ctx.preview
      ? { changes: previewToJSON(ctx.plannedChanges ?? [], ctx.cwd) }
      : {}),
  };
}

function canRenderAnimation(command: string): boolean {
  if (!isJsonMode()) return true;
  printJsonAndExit(
    command,
    {},
    {
      ok: false,
      errors: [
        "Terminal animations cannot run in --json mode. Run this command without --json.",
      ],
      exitCode: 1,
    },
  );
  return false;
}

export function runLint(): number {
  const promptIssues = lintPrompts().map(
    (issue) => `${issue.file}: ${issue.message}`,
  );
  const playbookIssues = validatePlaybooks().map(
    (issue) => `playbooks.json: ${issue}`,
  );
  const skillIssues = validateSkills().map((issue) => `skills: ${issue}`);
  const evalIssues = validateAllEvals().map((issue) => `evals: ${issue}`);
  const rubricIssues = [
    ...validateAllRubrics(),
    ...validateDirectionData(),
  ].map((issue) => `design data: ${issue}`);
  const catalog = validateCatalog();
  const catalogErrors = catalog
    .filter((issue) => issue.level === "error")
    .map((issue) => `catalog ${issue.id}: ${issue.message}`);
  const catalogWarns = catalog
    .filter((issue) => issue.level === "warn")
    .map((issue) => `catalog ${issue.id}: ${issue.message}`);

  const allErrors = [
    ...promptIssues,
    ...playbookIssues,
    ...skillIssues,
    ...evalIssues,
    ...rubricIssues,
    ...catalogErrors,
  ];
  const allWarnings = [...catalogWarns];

  if (isJsonMode()) {
    const exitCode = allErrors.length > 0 ? 1 : allWarnings.length > 0 ? 2 : 0;
    printJsonAndExit(
      "lint",
      {
        valid: allErrors.length === 0,
        errors: allErrors,
        warnings: allWarnings,
      },
      {
        ok: allErrors.length === 0,
        warnings: allWarnings,
        errors: allErrors,
        exitCode,
      },
    );
    return exitCode;
  }

  for (const issue of catalogWarns) logger.warn(`catalog: ${issue}`);
  for (const error of allErrors) logger.error(error);
  if (allErrors.length > 0) return 1;
  logger.success(
    "HELEN library is valid (prompts, indexes, playbooks, skills, catalog, evals, rubrics).",
  );
  return allWarnings.length > 0 ? 2 : 0;
}

export function createProgram(): Command {
  const program = new Command();

  program
    .name("helen")
    .description("HELEN — AI Agent Operating System & Project Scaffolding CLI")
    .version(VERSION)
    .option("--json", "Output machine-readable JSON envelope", false)
    .option(
      "--welcome <identity>",
      "Optional interactive startup: helen, signature, off",
      (value) => {
        if (!["helen", "signature", "off"].includes(value))
          throw new InvalidArgumentError("Choose helen, signature, or off.");
        return value;
      },
    )
    .option("--no-animation", "Disable optional startup animation")
    .hook("preAction", (thisCommand) => {
      clearJsonBuffers();
      setJsonMode(Boolean(thisCommand.opts().json));
    });

  // Default: interactive menu
  program.action(async () => {
    if (isJsonMode()) {
      printJsonAndExit(
        "root",
        {},
        {
          ok: false,
          errors: [
            "Interactive menu cannot be run in --json mode. Specify a command (e.g., helen status --json, helen apply --json).",
          ],
          exitCode: 1,
        },
      );
      return;
    }
    const { runStartupWelcome } = await import("./core/cinematicArt.js");
    await runStartupWelcome(program.opts());
    logger.banner();
    const cwd = process.cwd();
    const project = detectProject(cwd);
    logger.info(
      `Project: ${project.name} | Framework: ${project.framework} | PM: ${project.packageManager}`,
    );
    logger.blank();

    let running = true;
    while (running) {
      const action = await showMainMenu();
      if (p.isCancel(action) || action === "exit") {
        p.outro("Bye!");
        running = false;
        break;
      }

      switch (action) {
        case "add": {
          const selected = await showModuleSelector();
          if (p.isCancel(selected)) break;

          let securityLevel: string | undefined = undefined;
          if ((selected as string[]).includes("security")) {
            const level = await p.select({
              message: "Choose a cybersecurity level for your boilerplate:",
              options: [
                {
                  value: "simple",
                  label: "Simple",
                  hint: "Standard Zod env, basic HTML escaping",
                },
                {
                  value: "strict",
                  label: "Strict (Robust)",
                  hint: "Fail-fast Zod, strict sanitizers, Web Crypto AES-GCM ciphers, SHA-256 hashing, strict CSP setup",
                },
              ],
            });
            if (p.isCancel(level)) break;
            securityLevel = level as string;
          }

          const dryRunOpt = await p.confirm({
            message: "Dry-run mode? (preview without writing)",
            initialValue: false,
          });
          if (p.isCancel(dryRunOpt)) break;
          const ctx = buildContext(cwd, {
            dryRun: dryRunOpt as boolean,
            securityLevel,
          });
          const results = await runModules(selected as string[], ctx);
          printSummary(results, ctx);
          await handleAutoInstall(results, ctx, true);
          break;
        }
        case "rollback": {
          const confirm = await p.confirm({
            message:
              "Are you sure you want to rollback all modifications and remove HELEN-created files?",
            initialValue: false,
          });
          if (p.isCancel(confirm) || !confirm) break;

          const dryRunOpt = await p.confirm({
            message: "Dry-run mode? (preview rollback without making changes)",
            initialValue: false,
          });
          if (p.isCancel(dryRunOpt)) break;

          const rollbackOptions = { dryRun: Boolean(dryRunOpt) };
          const rollbackResult = rollbackOptions.dryRun
            ? await runRollback(cwd, rollbackOptions)
            : (
                await runProjectOperation(
                  cwd,
                  "rollback",
                  () => runRollback(cwd, rollbackOptions),
                  (result) => result.skipped.length === 0,
                )
              ).value;
          if (
            rollbackResult.restored.length === 0 &&
            rollbackResult.removed.length === 0
          ) {
            logger.info("No backups or created files found to rollback.");
          } else {
            logger.success(
              `Rollback completed: restored ${rollbackResult.restored.length} files, removed ${rollbackResult.removed.length} files.`,
            );
          }
          break;
        }
        case "easter-egg": {
          const { runEasterEgg } = await import("./core/easterEgg.js");
          await runEasterEgg();
          break;
        }
        case "signature": {
          const { runEnekoRuizArt } = await import("./core/cinematicArt.js");
          await runEnekoRuizArt();
          break;
        }
        case "modules":
          printModuleList();
          break;
        case "doctor": {
          printDoctorResults(
            [...runDoctor(cwd), ...runAgentDoctor(cwd)],
            project,
          );
          break;
        }
        case "explain": {
          const moduleId = await showExplainSelector();
          if (p.isCancel(moduleId)) break;
          const mod = getModule(moduleId as string);
          if (mod) printModuleExplanation(mod);
          break;
        }
        case "docs":
          printModuleList();
          break;
        case "prompts":
          printPromptList();
          break;
        case "apply": {
          const detection = detectPhase(cwd);
          console.log(
            `Detected phase: ${detection.phase} (estimate). Suggested goals: ${suggestedGoals(detection.phase).join(", ")}`,
          );
          console.log("Run: helen apply <goal>");
          break;
        }
        case "guide":
          console.log(readGuide());
          break;
      }
    }
  });

  // helen init-project [name]
  program
    .command("init-project [name]")
    .description(
      "One command to ready a project: adopts or creates folder, runs setup, adds guardrails, and starts tracking apply <goal>",
    )
    .option(
      "--agents <agents...>",
      "Agents to configure: claude, codex, antigravity",
      ["claude", "codex", "antigravity"],
    )
    .option(
      "--goal <goal>",
      "Initial goal to plan and track (default: strategy for new project, or phase recommendation)",
    )
    .option("--yes", "Skip confirmation prompts", false)
    .option("--no-git", "Do not create a git repository or activate the hooks")
    .option("--dry-run", "Preview actions without modifying disk", false)
    .option("--force", "Explicitly restart or replace the tracked plan", false)
    .action(
      async (
        name?: string,
        opts?: {
          agents: string[];
          goal?: string;
          yes?: boolean;
          dryRun?: boolean;
          force?: boolean;
          git?: boolean;
        },
      ) => {
        try {
          const result = await runInitProject({
            name,
            cwd: process.cwd(),
            agents: opts?.agents,
            goal: opts?.goal,
            yes: opts?.yes,
            dryRun: opts?.dryRun,
            force: opts?.force,
            git: opts?.git,
          });

          if (isJsonMode()) {
            printJsonAndExit("init-project", result);
            return;
          }

          logger.section(
            `Initialized Project: ${path.basename(result.projectDir)}`,
          );
          for (const action of result.actionsTaken) {
            logger.step(action);
          }
          logger.blank();
          logger.success(
            `Ready! Plan "${result.chosenGoal}" active (${result.planResult.stepsCount} steps).`,
          );
          console.log("\nNext steps:");
          for (const step of result.nextSteps) {
            console.log(`  ${step}`);
          }
        } catch (err) {
          if (isJsonMode()) {
            printJsonAndExit(
              "init-project",
              {},
              {
                ok: false,
                errors: [err instanceof Error ? err.message : String(err)],
                exitCode: 1,
              },
            );
            return;
          }
          logger.error(err instanceof Error ? err.message : String(err));
          process.exitCode = 1;
        }
      },
    );

  // helen init
  program
    .command("init")
    .description("Initialize all modules (or use --dry-run to preview)")
    .option("--dry-run", "Preview changes without writing files", false)
    .option(
      "--preview",
      "Show file diffs and dependency changes without writing",
      false,
    )
    .option("--force", "Overwrite existing files", false)
    .option(
      "--security-level <level>",
      "Cybersecurity level (simple or strict)",
      "simple",
    )
    .option(
      "--install",
      "Automatically install dependencies after changes",
      false,
    )
    .action(
      async (opts: {
        dryRun: boolean;
        preview: boolean;
        force: boolean;
        securityLevel: string;
        install: boolean;
      }) => {
        const cwd = process.cwd();
        const ctx = buildContext(cwd, opts);
        if (opts.dryRun && !isJsonMode()) {
          logger.warn("DRY-RUN mode: previewing changes without writing files");
        }
        const results = await runModules(getAllModuleIds(), ctx);
        if (opts.install) await handleAutoInstall(results, ctx, false);
        if (isJsonMode()) {
          printJsonAndExit("init", moduleOutput(results, ctx));
          return;
        }
        logger.banner();
        logger.info(`Installing all modules...`);
        printSummary(results, ctx);
        if (!opts.install) {
          const packageJsonModified = results.some((r) =>
            r.modified.includes("package.json"),
          );
          if (packageJsonModified && !opts.dryRun) {
            logger.blank();
            logger.info(
              `Remember to run "${getInstallCommand(ctx.project.packageManager)}" to install new dependencies.`,
            );
          }
        }
      },
    );

  // helen create <name>
  program
    .command("create <name>")
    .description("Scaffold a new project from scratch")
    .option("--next", "Use Next.js instead of Vite", false)
    .action(async (name: string, opts: { next: boolean }) => {
      const cwd = process.cwd();
      const success = await scaffoldProject({
        name,
        type: opts.next ? "next-ts" : "vite-react-ts",
        cwd,
      });

      if (isJsonMode()) {
        printJsonAndExit(
          "create",
          { name, success, type: opts.next ? "next-ts" : "vite-react-ts" },
          { ok: success },
        );
        return;
      }
      logger.banner();
      if (success) {
        p.outro(`Next steps: cd ${name} && helen init`);
      }
    });

  // helen generate <type> <name>
  program
    .command("generate <type> <name>")
    .alias("g")
    .description("Generate project entities (component, hook, page, entity)")
    .option("--dry-run", "Preview without writing", false)
    .option("--preview", "Show the generated file diff without writing", false)
    .action(
      async (
        type: "component" | "hook" | "page" | "entity",
        name: string,
        opts: { dryRun: boolean; preview: boolean },
      ) => {
        const cwd = process.cwd();
        const dryRun = Boolean(opts.dryRun || opts.preview);
        const action = () => generateEntity({ type, name, cwd, dryRun });
        const preview = dryRun ? await withPreview(action) : undefined;
        const generated = preview
          ? preview.result
          : (
              await runProjectOperation(
                cwd,
                `generate:${type}`,
                action,
                (value) => value,
              )
            ).value;
        const changes = preview?.changes ?? [];
        if (isJsonMode()) {
          printJsonAndExit(
            "generate",
            {
              type,
              name,
              dryRun,
              generated,
              ...(opts.preview ? { changes: previewToJSON(changes, cwd) } : {}),
            },
            { ok: generated, exitCode: generated ? 0 : 1 },
          );
        } else {
          if (!generated) process.exitCode = 1;
          if (opts.preview) console.log(renderPreview(changes, cwd));
        }
      },
    );

  // helen modules
  program
    .command("modules")
    .description("List all available modules")
    .action(() => {
      if (isJsonMode()) {
        printJsonAndExit("modules", {
          modules: getAllModules().map((m) => m.meta),
        });
        return;
      }
      printModuleList();
    });

  // helen explain <target>
  program
    .command("explain <target>")
    .description(
      "Show detailed documentation for a module or prompt (including token budget & cost)",
    )
    .action(async (target: string) => {
      const mod = getModule(target);
      if (mod) {
        if (isJsonMode()) {
          printJsonAndExit("explain", { module: mod.meta });
          return;
        }
        printModuleExplanation(mod);
        return;
      }

      try {
        const entry = resolvePromptEntry(target);
        const raw = readPrompt(target);
        const { estimateTokens, calculateCost } =
          await import("./core/tokenBudget.js");
        const tokens = estimateTokens(raw);
        const cost = calculateCost(tokens);
        if (isJsonMode()) {
          printJsonAndExit("explain", {
            targetType: "prompt",
            id: entry.id,
            title: entry.title,
            phase: entry.phase,
            summary: entry.summary,
            tokens,
            estimatedCostUsd: cost.claudeSonnet,
            costs: cost,
          });
          return;
        }
        logger.section(`Prompt: ${entry.title}`);
        logger.info(`ID: ${entry.id} (${entry.kind})`);
        if (entry.phase) logger.info(`Phase: ${entry.phase}`);
        logger.info(`Summary: ${entry.summary}`);
        logger.info(
          `Tokens: ~${tokens.toLocaleString()} (~$${cost.claudeSonnet.toFixed(4)} with Claude 3.5 Sonnet)`,
        );
        return;
      } catch {
        // Not a prompt either
      }

      if (isJsonMode()) {
        printJsonAndExit(
          "explain",
          {},
          {
            ok: false,
            errors: [
              `Target "${target}" not found as a module or prompt. Available modules: ${getAllModuleIds().join(", ")}`,
            ],
            exitCode: 1,
          },
        );
        return;
      }
      logger.error(`Target "${target}" not found as a module or prompt.`);
      logger.info(`Available modules: ${getAllModuleIds().join(", ")}`);
      process.exitCode = 1;
    });

  // helen add <modules...>
  program
    .command("add <modules...>")
    .description("Add one or more modules to the project")
    .option("--dry-run", "Preview changes without writing files", false)
    .option(
      "--preview",
      "Show file diffs and dependency changes without writing",
      false,
    )
    .option("--force", "Overwrite existing files", false)
    .option(
      "--security-level <level>",
      "Cybersecurity level (simple or strict)",
      "simple",
    )
    .option(
      "--install",
      "Automatically install dependencies after changes",
      false,
    )
    .action(
      async (
        moduleIds: string[],
        opts: {
          dryRun: boolean;
          preview: boolean;
          force: boolean;
          securityLevel: string;
          install: boolean;
        },
      ) => {
        const cwd = process.cwd();
        const ctx = buildContext(cwd, opts);
        const results = await runModules(moduleIds, ctx);
        if (opts.install) await handleAutoInstall(results, ctx, false);

        if (isJsonMode()) {
          printJsonAndExit("add", moduleOutput(results, ctx));
          return;
        }

        logger.banner();
        if (opts.dryRun) {
          logger.warn("DRY-RUN mode: previewing changes without writing files");
        }
        logger.info(`Installing ${moduleIds.length} module(s)...`);
        printSummary(results, ctx);
        if (!opts.install) {
          const packageJsonModified = results.some((r) =>
            r.modified.includes("package.json"),
          );
          if (packageJsonModified && !opts.dryRun) {
            logger.blank();
            logger.info(
              `Remember to run "${getInstallCommand(ctx.project.packageManager)}" to install new dependencies.`,
            );
          }
        }
      },
    );

  // helen update
  program
    .command("update")
    .description("Update all installed modules to latest templates")
    .option("--dry-run", "Preview changes without writing files", false)
    .option(
      "--preview",
      "Show file diffs and dependency changes without writing",
      false,
    )
    .option(
      "--install",
      "Automatically install dependencies after changes",
      false,
    )
    .action(
      async (opts: { dryRun: boolean; preview: boolean; install: boolean }) => {
        const cwd = process.cwd();
        const config = readConfig(cwd);
        if (!config || config.installedModules.length === 0) {
          if (isJsonMode()) {
            printJsonAndExit(
              "update",
              {},
              {
                ok: false,
                warnings: [
                  'No modules detected in .helenrc. Use "helen init" or "helen add" first.',
                ],
                exitCode: 2,
              },
            );
            return;
          }
          logger.warn(
            'No modules detected in .helenrc. Use "helen init" or "helen add" first.',
          );
          return;
        }
        const ctx = buildContext(cwd, { ...opts, force: true });
        const results = await runModules(config.installedModules, ctx);
        if (opts.install) await handleAutoInstall(results, ctx, false);

        if (isJsonMode()) {
          printJsonAndExit("update", moduleOutput(results, ctx));
          return;
        }

        logger.banner();
        logger.info(`Updating ${config.installedModules.length} modules...`);
        printSummary(results, ctx);
        if (!opts.install) {
          const packageJsonModified = results.some((r) =>
            r.modified.includes("package.json"),
          );
          if (packageJsonModified && !opts.dryRun) {
            logger.blank();
            logger.info(
              `Remember to run "${getInstallCommand(ctx.project.packageManager)}" to install new dependencies.`,
            );
          }
        }
      },
    );

  // helen eject <module>
  program
    .command("eject <module>")
    .description("Remove a module and its files")
    .option("--dry-run", "Preview removal without deleting files", false)
    .action(async (moduleId: string, opts: { dryRun: boolean }) => {
      const cwd = process.cwd();
      const ctx = buildContext(cwd, opts);
      const ejected = ctx.dryRun
        ? await ejectModule(moduleId, ctx)
        : (
            await runProjectOperation(
              cwd,
              `eject:${moduleId}`,
              () => ejectModule(moduleId, ctx),
              (value) => value,
            )
          ).value;
      if (!ejected) process.exitCode = 1;
      if (isJsonMode()) {
        printJsonAndExit(
          "eject",
          { moduleId, dryRun: opts.dryRun, ejected },
          { ok: ejected, exitCode: ejected ? 0 : 1 },
        );
      }
    });

  // helen generate-docs
  program
    .command("generate-docs")
    .description("Generate markdown documentation for all modules")
    .action(async () => {
      const cwd = process.cwd();
      await generateModuleDocs(cwd);
      if (isJsonMode()) {
        printJsonAndExit("generate-docs", { success: true });
      }
    });

  // helen rollback
  program
    .command("rollback")
    .alias("restore")
    .description(
      "Rollback all HELEN-created changes and restore original files from backups",
    )
    .option(
      "--dry-run",
      "Preview the rollback actions without applying them",
      false,
    )
    .action(async (opts: { dryRun: boolean }) => {
      const cwd = process.cwd();
      const rollbackResult = opts.dryRun
        ? await runRollback(cwd, opts)
        : (
            await runProjectOperation(
              cwd,
              "rollback",
              () => runRollback(cwd, opts),
              (result) => result.skipped.length === 0,
            )
          ).value;
      if (isJsonMode()) {
        printJsonAndExit("rollback", rollbackResult);
        return;
      }
      logger.banner();
      if (opts.dryRun) {
        logger.warn(
          "DRY-RUN mode: previewing rollback actions without modifying files.",
        );
      }
      if (
        rollbackResult.restored.length === 0 &&
        rollbackResult.removed.length === 0
      ) {
        logger.info("No backups or created files found to rollback.");
      } else {
        logger.success(
          `Rollback completed: restored ${rollbackResult.restored.length} files, removed ${rollbackResult.removed.length} files.`,
        );
      }
    });

  // helen doctor
  program
    .command("doctor")
    .description("Check project health")
    .option(
      "--fix",
      "Automatically repair safe issues (hooks, dependabot, skills, .helenrc)",
      false,
    )
    .action(async (opts: { fix?: boolean }) => {
      try {
        const cwd = process.cwd();
        const project = detectProject(cwd);
        let fixReport = null;
        if (opts.fix) {
          const { repairDoctorIssues } = await import("./core/doctorFix.js");
          fixReport = repairDoctorIssues(cwd);
        }
        const issues = [...runDoctor(cwd), ...runAgentDoctor(cwd)];
        if (isJsonMode()) {
          const errorCount =
            issues.filter((i) => i.status === "error").length +
            (fixReport?.errors.length ?? 0);
          const warnCount = issues.filter((i) => i.status === "warn").length;
          const exitCode = errorCount > 0 ? 1 : warnCount > 0 ? 2 : 0;
          printJsonAndExit(
            "doctor",
            { project, issues, fixReport },
            {
              ok: errorCount === 0,
              errors: issues
                .filter((i) => i.status === "error")
                .map((i) => `${i.label}: ${i.message}`),
              warnings: issues
                .filter((i) => i.status === "warn")
                .map((i) => `${i.label}: ${i.message}`),
              exitCode,
            },
          );
          return;
        }
        if (fixReport && fixReport.fixed.length > 0) {
          logger.section("Auto-Fix Remediation Applied");
          for (const item of fixReport.fixed) {
            logger.success(`Fixed: ${item}`);
          }
          logger.blank();
        }
        for (const item of fixReport?.skipped ?? []) logger.info(item);
        for (const item of fixReport?.errors ?? []) logger.error(item);
        if (fixReport?.errors.length) process.exitCode = 1;
        printDoctorResults(issues, project);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (isJsonMode())
          printJsonAndExit(
            "doctor",
            {},
            { ok: false, errors: [message], exitCode: 1 },
          );
        else {
          logger.error(message);
          process.exitCode = 1;
        }
      }
    });

  // helen dry-run
  program
    .command("dry-run")
    .description("Preview all modules without writing anything")
    .action(async () => {
      const cwd = process.cwd();
      const ctx = buildContext(cwd, { dryRun: true });
      const results = await runModules(getAllModuleIds(), ctx);
      if (isJsonMode()) {
        printJsonAndExit("dry-run", { results });
        return;
      }
      logger.banner();
      logger.info("DRY-RUN: previewing all modules...");
      printSummary(results, ctx);
    });

  // helen docs
  program
    .command("docs")
    .description("Show documentation for all modules")
    .action(() => {
      const modules = getAllModules();
      if (isJsonMode()) {
        printJsonAndExit("docs", { modules: modules.map((m) => m.meta) });
        return;
      }
      for (const mod of modules) {
        printModuleExplanation(mod);
        console.log("─".repeat(70));
      }
    });

  // helen prompts
  registerPromptsCommands(program);
  registerProgressCommands(program);

  // helen setup
  program
    .command("setup")
    .description(
      "One command: install HELEN skills for your agents and add HELEN instructions to AGENTS.md / CLAUDE.md",
    )
    .option(
      "--agents <agents...>",
      "claude, codex, antigravity (auto-detected if omitted)",
    )
    .option(
      "--global",
      "Install skills globally to user agent directories (~/.claude, ~/.gemini)",
      false,
    )
    .option("--flows", "Also install every executable flow as a skill", false)
    .option(
      "--preset <preset>",
      "Optional project MCP and tracking helpers: efficient",
    )
    .option("--dry-run", "Preview without writing files", false)
    .option("--force", "Overwrite existing skill files", false)
    .action(
      (opts: {
        agents?: string[];
        flows: boolean;
        dryRun: boolean;
        force: boolean;
        global: boolean;
        preset?: string;
      }) => {
        try {
          const targetAgents =
            opts.agents && opts.agents.length > 0
              ? opts.agents
              : detectInstalledAgents();
          const invalid = targetAgents.filter(
            (agent) => !["claude", "codex", "antigravity"].includes(agent),
          );
          if (invalid.length > 0)
            throw new Error(
              `Unknown agent(s): ${invalid.join(", ")}. Valid: claude, codex, antigravity`,
            );
          if (opts.preset && opts.preset !== "efficient")
            throw new Error("Unknown preset. Valid: efficient");
          const result = setupProject({
            cwd: process.cwd(),
            agents: targetAgents as SetupAgent[],
            flows: opts.flows,
            dryRun: opts.dryRun,
            force: opts.force,
            global: opts.global,
            preset: opts.preset as "efficient" | undefined,
          });
          if (isJsonMode()) {
            printJsonAndExit("setup", {
              agents: targetAgents,
              global: opts.global,
              flows: opts.flows,
              skillsCreated: result.skills.created,
              skillsSkipped: result.skills.skipped,
              instructions: result.instructionFiles,
              ...(result.preset ? { preset: result.preset } : {}),
            });
            return;
          }
          logger.success(
            `Skills: ${result.skills.created.length} created, ${result.skills.skipped.length} already there. Instructions: ${result.instructionFiles.join(", ")}.`,
          );
          if (result.preset) {
            console.log(
              `Preset: ${result.preset.created.length} created or updated, ${result.preset.skipped.length} preserved.`,
            );
            for (const notice of result.preset.notices) logger.warn(notice);
          }
          console.log(
            '\nNext: tell your AI "Use HELEN: analyze where the project is and what to apply", or run: helen apply',
          );
        } catch (err) {
          if (isJsonMode()) {
            printJsonAndExit(
              "setup",
              {},
              {
                ok: false,
                errors: [err instanceof Error ? err.message : String(err)],
                exitCode: 1,
              },
            );
            return;
          }
          logger.error(err instanceof Error ? err.message : String(err));
          process.exitCode = 1;
        }
      },
    );

  // helen lint
  program
    .command("lint")
    .description(
      "Validate the whole HELEN library: prompts, indexes, playbooks, skills, catalog and evals",
    )
    .action(() => {
      process.exitCode = runLint();
    });

  // helen guide
  program
    .command("guide")
    .description(
      "Print the user guide: what prompts, skills, catalog and playbooks are and how to use them",
    )
    .action(() => {
      const guideText = readGuide();
      if (isJsonMode()) {
        printJsonAndExit("guide", { guide: guideText });
        return;
      }
      console.log(guideText);
    });

  registerApplyCommand(program);
  registerTeamCommands(program);
  registerLoopCommands(program);
  registerDesignCommands(program);
  registerAssistantCommands(program);

  // helen skills
  registerSkillsCommands(program);
  registerJobsCommands(program);
  registerWorkCommands(program);
  registerEccCommands(program);
  registerChecklistCommands(program);
  const scripts = program
    .command("scripts")
    .description("Manage and run utility scripts");

  scripts
    .command("easter-egg")
    .description("Run Helen's cinematic terminal art sequence")
    .action(async () => {
      if (!canRenderAnimation("scripts:easter-egg")) return;
      const { runEasterEgg } = await import("./core/easterEgg.js");
      await runEasterEgg();
    });

  scripts
    .command("signature")
    .description("Run the ENEKO RUIZ cinematic signature sequence")
    .action(async () => {
      if (!canRenderAnimation("scripts:signature")) return;
      const { runEnekoRuizArt } = await import("./core/cinematicArt.js");
      await runEnekoRuizArt();
    });

  // helen easter-egg (convenience alias)
  program
    .command("easter-egg")
    .description("Run Helen's cinematic terminal art sequence")
    .action(async () => {
      if (!canRenderAnimation("easter-egg")) return;
      const { runEasterEgg } = await import("./core/easterEgg.js");
      await runEasterEgg();
    });

  // helen signature
  program
    .command("signature")
    .description("Run the ENEKO RUIZ cinematic signature sequence")
    .action(async () => {
      if (!canRenderAnimation("signature")) return;
      const { runEnekoRuizArt } = await import("./core/cinematicArt.js");
      await runEnekoRuizArt();
    });

  // helen report
  program
    .command("report")
    .description(
      "Generate a local HTML dashboard with project health and progress",
    )
    .option(
      "--open",
      "Open the generated report in your default browser",
      false,
    )
    .action(async (opts: { open?: boolean }) => {
      const cwd = process.cwd();
      const { writeReport, openInBrowser } = await import("./core/report.js");
      const { data, filePath } = writeReport(cwd);
      if (isJsonMode()) {
        printJsonAndExit("report", data);
        return;
      }
      logger.section("HELEN Project Report");
      logger.success(`Dashboard generated: ${filePath}`);
      logger.info(
        `Phase: ${data.phase.current} (${data.phase.progressPercentage}% done)`,
      );
      logger.info(
        `Health: ${data.health.passed}/${data.health.total} checks passing`,
      );
      if (opts.open) {
        openInBrowser(filePath);
      } else {
        logger.info(`To view in browser, run with --open or open: ${filePath}`);
      }
    });

  // helen token-budget
  program
    .command("token-budget [target]")
    .description(
      "Estimate token usage and costs across AI models for prompts and playbooks",
    )
    .action(async (target?: string) => {
      const { computeTokenBudget, printTokenBudget } =
        await import("./core/tokenBudget.js");
      const summary = computeTokenBudget(target);
      const warnings =
        summary.totalPrompts === 0
          ? [`No prompts match "${target ?? "all"}". Run: helen prompts list`]
          : [];
      if (isJsonMode()) {
        printJsonAndExit("token-budget", summary, { warnings });
        return;
      }
      for (const warning of warnings) logger.warn(warning);
      printTokenBudget(summary);
    });

  // helen mcp
  program
    .command("mcp")
    .description(
      "Start the HELEN Model Context Protocol (MCP) server over stdio",
    )
    .option(
      "--root <dir...>",
      "Extra project directories clients may address with cwd (default: the directory the server starts in; also HELEN_MCP_ROOTS)",
    )
    .action(async (opts: { root?: string[] }) => {
      const { startMcpServer, serverPolicy } = await import("./core/mcp.js");
      startMcpServer(
        process.stdin,
        process.stdout,
        serverPolicy({ roots: opts.root }),
      );
    });

  // helen config
  program
    .command("config [key] [value]")
    .description("Inspect or update configuration settings in .helenrc")
    .action(async (key?: string, value?: string) => {
      try {
        const cwd = process.cwd();
        const conf = readConfig(cwd) || {};

        if (!key) {
          if (isJsonMode()) {
            printJsonAndExit("config", { config: conf });
            return;
          }
          console.log(JSON.stringify(conf, null, 2));
          return;
        }

        if (value === undefined) {
          const val = getConfigValue(cwd, key);
          if (isJsonMode()) {
            printJsonAndExit("config", { key, value: val });
            return;
          }
          console.log(val !== undefined ? val : `(not set)`);
          return;
        }

        setConfigValue(cwd, key, value);
        if (isJsonMode()) {
          printJsonAndExit("config", { key, value, updated: true });
          return;
        }
        logger.success(`Updated ${key} = ${value}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (isJsonMode())
          printJsonAndExit(
            "config",
            {},
            { ok: false, errors: [message], exitCode: 1 },
          );
        else {
          logger.error(message);
          process.exitCode = 1;
        }
      }
    });

  // helen completion
  program
    .command("completion [shell]")
    .description(
      "Generate shell autocompletion script (bash, zsh, fish, powershell)",
    )
    .action((shell = "bash") => {
      if (!["bash", "zsh", "fish", "powershell"].includes(shell))
        throw new Error(
          `Unknown shell "${shell}". Supported shells: bash, zsh, fish, powershell`,
        );
      const cmds = program.commands.map((c) => c.name()).join(" ");
      const goals = Object.keys(readPlaybooks().goals).join(" ");
      let script = "";
      if (shell === "bash") {
        script = `_helen_completions() {\n  local cur="\${COMP_WORDS[COMP_CWORD]}"\n  local prev="\${COMP_WORDS[COMP_CWORD-1]}"\n  if [[ "$prev" == "helen" ]]; then\n    COMPREPLY=( $(compgen -W "${cmds}" -- "$cur") )\n  elif [[ "$prev" == "apply" ]]; then\n    COMPREPLY=( $(compgen -W "${goals}" -- "$cur") )\n  fi\n}\ncomplete -F _helen_completions helen`;
      } else if (shell === "zsh") {
        script = `#compdef helen\n_arguments "1: :(${cmds})" "*: :(${goals})"`;
      } else if (shell === "fish") {
        script = `complete -c helen -n "__fish_use_subcommand" -a "${cmds}"\ncomplete -c helen -n "__fish_seen_subcommand_from apply" -a "${goals}"`;
      } else {
        script = `Register-ArgumentCompleter -Native -CommandName helen -ScriptBlock {\n  param($wordToComplete, $commandAst, $cursorPosition)\n  '${cmds}' -split ' ' | Where-Object { $_ -like "$wordToComplete*" }\n}`;
      }
      if (isJsonMode()) {
        printJsonAndExit("completion", { shell, script });
        return;
      }
      console.log(script);
    });

  // helen uninstall
  program
    .command("uninstall")
    .description(
      "Remove verified HELEN files and managed blocks, preserving custom skills and MCP settings",
    )
    .option("--dry-run", "Preview changes without modifying filesystem", false)
    .action(async (opts: { dryRun: boolean }) => {
      try {
        const res = uninstallProject({
          cwd: process.cwd(),
          dryRun: opts.dryRun,
        });
        if (isJsonMode()) {
          printJsonAndExit("uninstall", res);
          return;
        }
        logger.success(
          `Removed instructions from: ${res.cleanedInstructions.join(", ") || "none"}`,
        );
        logger.success(`Removed skills: ${res.removedSkills.length}`);
        if (res.preservedSkills?.length)
          logger.info(
            `Preserved custom or edited skills: ${res.preservedSkills.join(", ")}`,
          );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (isJsonMode())
          printJsonAndExit(
            "uninstall",
            {},
            { ok: false, errors: [message], exitCode: 1 },
          );
        else {
          logger.error(message);
          process.exitCode = 1;
        }
      }
    });

  program
    .command("recover [id]")
    .description(
      "List unfinished operations or undo one safely using its recorded files",
    )
    .option(
      "--dry-run",
      "Validate recovery and list files without changing them",
      false,
    )
    .action((id: string | undefined, opts: { dryRun: boolean }) => {
      const cwd = process.cwd();
      if (id) {
        const operation = recoverOperation(cwd, id, opts.dryRun);
        if (isJsonMode())
          printJsonAndExit("recover", { operation, dryRun: opts.dryRun });
        else
          logger.success(
            `${opts.dryRun ? "Recovery validated" : "Recovered"} ${id}: ${operation.files.length} file(s).`,
          );
      } else {
        const operations = listOperations(cwd);
        if (isJsonMode()) printJsonAndExit("recover", { operations });
        else if (!operations.length) logger.info("No unfinished operations.");
        else
          for (const operation of operations)
            logger.warn(
              `${operation.kind}: ${operation.files.length} file(s). Run: ${operation.recoveryCommand}`,
            );
      }
    });
  return program;
}
