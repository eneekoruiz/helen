import {
  done,
  manual,
  missing,
  na,
  type CheckOutcome,
  type Context,
} from "./checklistContext.js";

/** What GitHub says about the repository. Every field stays undefined when it could not be read. */
export interface GithubFacts {
  repo?: {
    full_name: string;
    description: string | null;
    topics?: string[];
    homepage: string | null;
    private: boolean;
    default_branch: string;
  };
  customPreview?: boolean;
  protected?: boolean;
  runs?: Array<{
    name: string;
    conclusion: string;
    head_sha: string;
    event: string;
  }>;
  dependabot?: Array<{ security_advisory?: { severity?: string } }>;
  secretAlerts?: unknown[];
}

/** `gh api` arguments for a GET with query parameters. */
const get = (route: string, ...query: string[]): string[] => [
  "api",
  "--method",
  "GET",
  route,
  ...query.flatMap((pair) => ["-f", pair]),
];

export function readGithub(ctx: Context): GithubFacts {
  const json = <T>(args: string[]): T | undefined => {
    const result = ctx.exec("gh", args, ctx.dir);
    if (!result.ok) return undefined;
    try {
      return JSON.parse(result.stdout) as T;
    } catch {
      return undefined;
    }
  };
  if (!ctx.git) return {};
  const repo = json<NonNullable<GithubFacts["repo"]>>([
    "api",
    "repos/{owner}/{repo}",
  ]);
  if (!repo?.full_name) return {};
  const base = `repos/${repo.full_name}`;
  const branch = encodeURIComponent(repo.default_branch);
  const protectedFlag = json<{ protected?: boolean }>([
    "api",
    `${base}/branches/${branch}`,
  ])?.protected;
  const rules = json<unknown[]>(["api", `${base}/rules/branches/${branch}`]);
  return {
    repo,
    // Only GraphQL exposes it; `gh repo view` is the documented way to ask.
    customPreview: json<{ usesCustomOpenGraphImage?: boolean }>([
      "repo",
      "view",
      "--json",
      "usesCustomOpenGraphImage",
    ])?.usesCustomOpenGraphImage,
    protected: rules?.length ? true : protectedFlag,
    runs: json<{ workflow_runs?: GithubFacts["runs"] }>([
      ...get(
        `${base}/actions/runs`,
        `branch=${repo.default_branch}`,
        "status=completed",
        "per_page=50",
      ),
    ])?.workflow_runs,
    dependabot: json([
      ...get(`${base}/dependabot/alerts`, "state=open", "per_page=100"),
    ]),
    secretAlerts: json([
      ...get(`${base}/secret-scanning/alerts`, "state=open", "per_page=100"),
    ]),
  };
}

const NO_GITHUB =
  "No he podido preguntar a GitHub (instala `gh`, ejecuta `gh auth login` y revisa que haya remoto).";

export function repoAbout(facts: GithubFacts): CheckOutcome {
  if (!facts.repo) return manual(NO_GITHUB);
  const topics = facts.repo.topics?.length ?? 0;
  return facts.repo.description && topics >= 3
    ? done(`GitHub: «${facts.repo.description}», ${topics} temas`)
    : missing(
        `GitHub: ${facts.repo.description ? `${topics} temas` : "sin descripción"}`,
        '`gh repo edit --description "…" --add-topic uno --add-topic dos --add-topic tres`',
      );
}

export async function repoWebsite(
  ctx: Context,
  facts: GithubFacts,
): Promise<CheckOutcome> {
  if (!facts.repo) return manual(NO_GITHUB);
  const url = facts.repo.homepage;
  if (!url)
    return missing(
      "El campo Website está vacío",
      "`gh repo edit --homepage https://…`",
    );
  const page = await ctx.get(url);
  if (!page)
    return manual(`Website es ${url}, pero no he podido abrirla desde aquí.`);
  return page.status < 400
    ? done(`${url} responde ${page.status}`)
    : missing(
        `${url} responde ${page.status}`,
        "Corrige la dirección o el despliegue.",
      );
}

export function socialPreview(facts: GithubFacts): CheckOutcome {
  if (!facts.repo) return manual(NO_GITHUB);
  if (facts.repo.private)
    return na("Repositorio privado: la imagen no se comparte");
  if (facts.customPreview === undefined)
    return manual(
      "GitHub no me ha dicho si hay imagen propia. Míralo en Settings → General → Social preview.",
    );
  return facts.customPreview
    ? done("GitHub usa una imagen propia en el repositorio")
    : missing(
        "GitHub enseña la tarjeta automática",
        `Prepara un PNG o JPG de 1280×640 (menos de 1 MB) y súbelo a mano en https://github.com/${facts.repo.full_name}/settings → Social preview → Upload. GitHub no tiene API para esto.`,
      );
}

export function branchProtection(facts: GithubFacts): CheckOutcome {
  if (facts.protected === undefined) return manual(NO_GITHUB);
  return facts.protected
    ? done("La rama principal tiene protección o reglas")
    : missing(
        "La rama principal no está protegida",
        "Settings → Rules: exige PR y CI en verde. Lo decide el dueño.",
      );
}

export function continuousIntegration(
  ctx: Context,
  facts: GithubFacts,
  files: string[],
  bodies: string[],
): CheckOutcome {
  const testing = files.filter((_, i) =>
    /\b(test|build|lint|typecheck|check)\b/i.test(bodies[i]!),
  );
  if (!testing.length)
    return missing(
      "Ningún workflow compila ni prueba",
      "Añade .github/workflows/ci.yml con instalar, compilar y probar.",
    );
  if (!facts.runs)
    return manual(
      `Hay workflow (${testing.join(", ")}), pero no he podido ver cómo acabó.`,
      testing,
    );
  const latest = new Map<string, NonNullable<GithubFacts["runs"]>[number]>();
  for (const run of facts.runs)
    if (
      !latest.has(run.name) &&
      !["skipped", "cancelled", "neutral"].includes(run.conclusion) &&
      // Dependabot's own update jobs are not the project's CI.
      run.event !== "dynamic"
    )
      latest.set(run.name, run);
  if (!latest.size)
    return manual(
      "Los workflows aún no han terminado ninguna ejecución.",
      testing,
    );
  const red = [...latest.values()].filter(
    (run) => run.conclusion !== "success",
  );
  if (red.length)
    return missing(
      `En rojo: ${red.map((run) => run.name).join(", ")}`,
      "Mira `gh run view --log-failed` y arréglalo.",
      testing,
    );
  const head = ctx.exec("git", ["rev-parse", "HEAD"], ctx.dir).stdout.trim();
  return [...latest.values()].some((run) => run.head_sha === head)
    ? done(`CI en verde en ${head.slice(0, 7)}`, testing)
    : manual(
        `El CI de la rama principal está verde, pero no ha corrido sobre tu commit ${head.slice(0, 7)}.`,
        testing,
      );
}

/** Open alerts on GitHub add to the local result; an unread API never turns it into a pass. */
export function withAlerts(
  outcome: CheckOutcome,
  open: unknown[] | undefined,
  what: string,
): CheckOutcome {
  if (open?.length)
    return missing(
      `GitHub tiene ${open.length} alertas abiertas de ${what}`,
      "Resuélvelas en la pestaña Security del repositorio.",
    );
  if (outcome.status !== "done") return outcome;
  return {
    ...outcome,
    evidence: `${outcome.evidence}; ${open ? "GitHub sin alertas abiertas" : "alertas de GitHub no consultadas"}`,
  };
}
