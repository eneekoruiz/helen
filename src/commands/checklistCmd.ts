import { Command } from "commander";
import { markItem, runChecklist } from "../core/checklist.js";
import { formatBrief, formatChecklist } from "../core/checklistReport.js";
import { isJsonMode, printJsonAndExit } from "../core/jsonOutput.js";

interface Flags {
  json?: boolean;
  tipo?: string;
  url?: string;
  area?: string;
  soloObligatorio?: boolean;
  marcar?: string;
  prueba?: string;
  exigir?: boolean;
  encargo?: boolean;
}

export function registerChecklistCommands(program: Command): void {
  program
    .command("checklist [folder]")
    .description(
      "Qué le falta al proyecto para darlo por terminado, comprobado en sus archivos y en GitHub",
    )
    .option(
      "--tipo <tipo>",
      "web, app, portfolio, cli, libreria, api, academico o datos",
    )
    .option("--url <url>", "Mira también la web publicada")
    .option("--area <area>", "Solo un área: github, social, seguridad…")
    .option("--solo-obligatorio", "Solo lo obligatorio")
    .option("--marcar <id>", "Apunta que has comprobado un punto a mano")
    .option("--prueba <texto>", "Qué miraste y qué viste (con --marcar)")
    .option("--exigir", "Sale con código 1 si falta algo obligatorio")
    .option("--encargo", "Escribe el encargo para pasárselo a una IA")
    .option("--json", "Output machine-readable JSON envelope")
    .action(async (folder: string | undefined, flags: Flags) => {
      const json = isJsonMode() || Boolean(flags.json);
      const dir = folder ?? process.cwd();
      try {
        const options = {
          type: flags.tipo,
          url: flags.url,
          area: flags.area,
          requiredOnly: flags.soloObligatorio,
        };
        if (flags.marcar !== undefined || flags.prueba !== undefined) {
          if (!flags.marcar || !flags.prueba)
            throw new Error("--marcar y --prueba van juntos.");
          const mark = await markItem(dir, flags.marcar, flags.prueba, options);
          if (json)
            printJsonAndExit("checklist", { id: flags.marcar, ...mark });
          else console.log(`Apuntado: ${flags.marcar}`);
          return;
        }
        const report = await runChecklist(dir, options);
        const failed = Boolean(flags.exigir) && report.missingRequired > 0;
        const brief = flags.encargo ? formatBrief(report) : undefined;
        if (json)
          printJsonAndExit(
            "checklist",
            { ...report, ...(brief ? { brief } : {}) },
            { ok: !failed, exitCode: failed ? 1 : 0 },
          );
        console.log(brief ?? formatChecklist(report));
        if (failed) process.exitCode = 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (json)
          printJsonAndExit(
            "checklist",
            {},
            { ok: false, errors: [message], exitCode: 1 },
          );
        console.error(message);
        process.exitCode = 1;
      }
    });
}
