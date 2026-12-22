import type { ChecklistItem, ChecklistReport } from "./checklist.js";

const ORDER = { obligatorio: 0, recomendado: 1, "segun-caso": 2 };
const byLevel = (a: ChecklistItem, b: ChecklistItem): number =>
  ORDER[a.level] - ORDER[b.level];
const tag = (item: ChecklistItem): string =>
  item.level === "obligatorio"
    ? "OBLIGATORIO"
    : item.level === "recomendado"
      ? "recomendado"
      : "según el caso";
const of = (report: ChecklistReport, status: ChecklistItem["status"]) =>
  report.items.filter((item) => item.status === status).sort(byLevel);

export function verdict(report: ChecklistReport): string {
  if (report.clean) return "Nada obligatorio pendiente.";
  return `NO está terminado: ${report.missingRequired} obligatorios faltan y ${report.pendingRequired} están sin comprobar.`;
}

export function formatChecklist(report: ChecklistReport): string {
  const lines = [
    `Checklist de ${report.typeName}${report.detected ? " (detectado; cámbialo con --tipo)" : ""} — ${report.dir}`,
    verdict(report),
  ];
  const section = (
    title: string,
    items: ChecklistItem[],
    line: (item: ChecklistItem) => string[],
  ) => {
    if (items.length)
      lines.push("", `${title} (${items.length})`, ...items.flatMap(line));
  };
  section("FALTA", of(report, "missing"), (item) => [
    `  ✗ ${item.id} [${tag(item)}] ${item.evidence}`,
    `      Arreglo: ${item.fix}`,
  ]);
  section("COMPRUÉBALO TÚ", of(report, "manual"), (item) => [
    `  ? ${item.id} [${tag(item)}] ${item.text}${item.when ? ` (si: ${item.when})` : ""}`,
    `      Cómo: ${item.how}`,
    ...(item.expired
      ? ["      La prueba apuntada caducó: los archivos cambiaron."]
      : []),
  ]);
  section("HECHO", of(report, "done"), (item) => [
    `  ✓ ${item.id} — ${item.evidence}`,
  ]);
  const skipped = of(report, "na");
  if (skipped.length)
    lines.push("", `No aplica: ${skipped.map((i) => i.id).join(", ")}`);
  lines.push(
    "",
    'Apuntar una comprobación: helen checklist --marcar <id> --prueba "qué miraste y qué viste"',
    "Encargo para una IA: helen checklist --encargo",
  );
  return lines.join("\n");
}

/** A self-contained task for Claude, Codex, Antigravity or any agent with a terminal. */
export function formatBrief(report: ChecklistReport): string {
  const where = report.dir;
  const open = (status: "missing" | "manual", required: boolean) =>
    of(report, status).filter(
      (item) => (item.level === "obligatorio") === required,
    );
  const fix = (item: ChecklistItem) =>
    [
      `- [ ] \`${item.id}\`: ${item.text}`,
      `  - Ahora: ${item.evidence}`,
      `  - Arreglo: ${item.fix}`,
      item.prompt ? `  - Prompt: \`helen prompts show ${item.prompt}\`` : "",
      `  - Prueba: \`helen checklist --area ${item.area}\` debe dar \`${item.id}\` como hecho.`,
    ].filter(Boolean);
  const check = (item: ChecklistItem) =>
    [
      `- [ ] \`${item.id}\`: ${item.text}${item.when ? ` Solo si: ${item.when}` : ""}`,
      `  - Cómo: ${item.how}`,
      item.prompt ? `  - Prompt: \`helen prompts show ${item.prompt}\`` : "",
      `  - Prueba: \`helen checklist --marcar ${item.id} --prueba "orden o acción, y resultado"\``,
    ].filter(Boolean);
  const lines = [
    `# Encargo: terminar este proyecto (${report.typeName})`,
    "",
    `Carpeta: ${where}`,
    verdict(report),
    "",
    "## Reglas",
    "",
    "1. No des nada por hecho sin prueba: una orden y su salida, una captura o una respuesta real.",
    "2. No inventes contenido, cifras, licencias ni resultados. Si falta un dato o la decisión es del dueño, pregúntala y sigue con lo demás.",
    "3. No publiques, despliegues, borres ni gastes dinero sin un sí explícito.",
    "4. `--marcar` es para lo que has comprobado de verdad, no para quitar puntos de la lista.",
    "5. Al acabar, vuelve a ejecutar `helen checklist --exigir` y repite hasta que no quede nada obligatorio en «Falta» ni en «Compruébalo tú».",
  ];
  let number = 0;
  const section = (
    title: string,
    items: ChecklistItem[],
    render: (item: ChecklistItem) => string[],
  ) => {
    if (items.length)
      lines.push("", `## ${++number}. ${title}`, "", ...items.flatMap(render));
  };
  section("Falta y es obligatorio", open("missing", true), fix);
  section("Obligatorio sin comprobar", open("manual", true), check);
  section("Falta y conviene", open("missing", false), fix);
  section("Revisa si aplica", open("manual", false), check);
  if (!number) lines.push("", "No queda nada abierto.");
  lines.push(
    "",
    "## Respuesta",
    "",
    "Una línea por punto: hecho (con la prueba), pendiente (con el motivo) o no aplica (con el motivo).",
  );
  return lines.join("\n");
}
