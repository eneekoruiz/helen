import fs from "node:fs";
import path from "node:path";
import {
  done,
  manual,
  missing,
  na,
  read,
  type CheckOutcome,
  type Context,
} from "./checklistContext.js";
import { readProgress } from "./progress.js";
import { findSecrets } from "./secrets.js";
import { repositoryFingerprint } from "./workflowContext.js";

/** The first of these that exists, looking in the project and then at the top of the repository. */
function first(ctx: Context, names: string[]): string | null {
  for (const base of new Set([ctx.dir, ctx.repoRoot]))
    for (const name of names) {
      const file = path.join(base, name);
      if (fs.existsSync(file))
        return path.relative(ctx.dir, file).replaceAll("\\", "/");
    }
  return null;
}

/** Also reads the repository-level files a subfolder leans on (README, workflows, licence). */
export const text = (ctx: Context, file: string | null): string =>
  file
    ? (read(
        ctx.repoRoot,
        path.relative(ctx.repoRoot, path.resolve(ctx.dir, file)),
      ) ?? "")
    : "";

function packageJson(ctx: Context): Record<string, any> | null {
  try {
    return JSON.parse(text(ctx, "package.json"));
  } catch {
    return null;
  }
}

export function readme(ctx: Context): CheckOutcome {
  const file = first(ctx, ["README.md", "readme.md", "README.rst"]);
  if (!file)
    return missing(
      "No hay README",
      "Escribe README.md: qué es, cómo se usa y enlaces.",
    );
  const body = text(ctx, file);
  const problems: string[] = [];
  if (!/^#\s+\S|<h1[\s>]/m.test(body)) problems.push("sin título");
  if (
    /This is a \[Next\.js\]|# React \+ (TypeScript \+ )?Vite|Getting Started with Create React App/.test(
      body,
    )
  )
    problems.push("es el de la plantilla");
  if (
    body.replace(/<[^>]+>|!?\[[^\]]*\]\([^)]*\)|```[\s\S]*?```/g, "").length <
    200
  )
    problems.push("casi no explica nada");
  if (
    !/```|^#{2,}\s.*(usage|uso|install|instala|start|empez|arranc|run)/im.test(
      body,
    )
  )
    problems.push("no dice cómo se arranca o se usa");
  const prose = body.replace(/```[\s\S]*?```|`[^`\n]*`/g, "");
  const links = [
    ...prose.matchAll(/\]\(\s*<?([^)\s>]+)|(?:src|href)=["']([^"']+)["']/g),
  ]
    .map((match) => (match[1] ?? match[2])!)
    .filter((link) => !/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(link));
  const broken = links.filter((link) => {
    let target = link.split(/[?#]/)[0]!;
    try {
      target = decodeURIComponent(target);
    } catch {
      return true;
    }
    return !fs.existsSync(path.join(ctx.dir, path.dirname(file), target));
  });
  if (broken.length)
    problems.push(`enlaces rotos: ${broken.slice(0, 4).join(", ")}`);
  return problems.length
    ? missing(
        `${file}: ${problems.join("; ")}`,
        "Arregla esos puntos del README (`helen prompts show audit-documentation`).",
        [file],
      )
    : done(`${file} explica, dice cómo usarlo y sus enlaces locales existen`, [
        file,
      ]);
}

export function readmeImage(ctx: Context): CheckOutcome {
  const file = first(ctx, ["README.md", "readme.md"]);
  if (!file) return missing("No hay README", "Escribe el README primero.");
  const images = [
    ...text(ctx, file).matchAll(
      /!\[[^\]]*\]\(([^)]+)\)|<(?:img|video)\b[^>]*src=["']([^"']+)["']/g,
    ),
  ]
    .map((match) => (match[1] ?? match[2])!)
    .filter((src) => !/shields\.io|badge|\/workflows\//i.test(src));
  return images.length
    ? done(`${file} muestra ${images[0]}`, [file])
    : missing(
        "El README no enseña ninguna captura ni demo",
        "Añade una captura o un GIF de la versión actual.",
        [file],
      );
}

const LICENSES: Array<[string, RegExp]> = [
  [
    "MIT",
    /Permission is hereby granted, free of charge[\s\S]*THE SOFTWARE IS PROVIDED "AS IS"/,
  ],
  [
    "Apache-2.0",
    /Apache License\s+Version 2\.0[\s\S]*END OF TERMS AND CONDITIONS/,
  ],
  ["AGPL-3.0", /GNU AFFERO GENERAL PUBLIC LICENSE[\s\S]*END OF TERMS/],
  ["LGPL-3.0", /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/],
  ["GPL-3.0", /GNU GENERAL PUBLIC LICENSE\s+Version 3[\s\S]*END OF TERMS/],
  ["GPL-2.0", /GNU GENERAL PUBLIC LICENSE\s+Version 2[\s\S]*END OF TERMS/],
  ["MPL-2.0", /Mozilla Public License Version 2\.0/],
  [
    "ISC",
    /Permission to use, copy, modify, and\/or distribute[\s\S]*THE SOFTWARE IS PROVIDED "AS IS"/,
  ],
  [
    "BSD",
    /Redistribution and use in source and binary forms[\s\S]*THIS SOFTWARE IS PROVIDED/,
  ],
  ["Unlicense", /This is free and unencumbered software/],
];

export function license(ctx: Context): CheckOutcome {
  const file = first(ctx, ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING"]);
  if (!file)
    return missing(
      "No hay archivo LICENSE",
      "Elige una licencia (choosealicense.com) y pega su texto completo en LICENSE. La decisión es del autor.",
    );
  const body = text(ctx, file).replace(/\r/g, "");
  const found = LICENSES.find(([, pattern]) =>
    pattern.test(body.replace(/[“”]/g, '"')),
  )?.[0];
  if (!found)
    return manual(
      `${file} no coincide con el texto de ninguna licencia habitual: revisa que esté entero.`,
      [file],
    );
  const declared =
    packageJson(ctx)?.license ??
    /^license\s*=\s*(?:\{\s*text\s*=\s*)?"([^"]+)"/m.exec(
      text(ctx, first(ctx, ["pyproject.toml", "Cargo.toml"])),
    )?.[1];
  return typeof declared === "string" && !declared.startsWith(found)
    ? missing(
        `${file} es ${found} pero el manifiesto dice ${declared}`,
        "Haz que digan lo mismo.",
        [file],
      )
    : done(`${file}: texto completo de ${found}`, [file]);
}

export function community(ctx: Context): CheckOutcome {
  const at = (name: string) =>
    first(ctx, [name, `.github/${name}`, `docs/${name}`]);
  const found = ["CONTRIBUTING.md", "SECURITY.md"].map(at);
  return found.every(Boolean)
    ? done(found.join(" y "), found as string[])
    : missing(
        `Falta ${["CONTRIBUTING.md", "SECURITY.md"].filter((_, i) => !found[i]).join(" y ")}`,
        "Escríbelos: cómo proponer cambios y a dónde avisar de un fallo de seguridad.",
      );
}

export function gates(ctx: Context): CheckOutcome {
  let run;
  try {
    run = readProgress(ctx.dir)?.lastCheck;
    if (run?.ok && run.fingerprint === repositoryFingerprint(ctx.dir))
      return done(`\`helen check\` pasó el ${run.at} con este mismo código`);
  } catch (error) {
    return manual(
      `No puedo leer el último \`helen check\`: ${(error as Error).message}`,
    );
  }
  if (run && !run.ok)
    return missing(
      `El último \`helen check\` falló (${run.at})`,
      "Arregla los errores y ejecuta `helen check`.",
    );
  return packageJson(ctx)?.scripts
    ? missing(
        run
          ? "El código cambió después del último `helen check`"
          : "No consta ningún `helen check` sobre este código",
        "Ejecuta `helen check`.",
      )
    : manual(
        "Sin scripts de npm: ejecuta la compilación y los tests y apunta la salida con --marcar.",
      );
}

export function tests(ctx: Context): CheckOutcome {
  const files = ctx.files.filter((file) =>
    /(\.(test|spec)\.[cm]?[jt]sx?$)|((^|\/)test_\w+\.py$)|(_test\.(py|go|dart)$)|((^|\/)tests?\/.*\.(rs|java|kt|cs)$)/.test(
      file,
    ),
  );
  const pkg = packageJson(ctx);
  const runnable = pkg
    ? Boolean(pkg.scripts?.test) && !/no test specified/.test(pkg.scripts.test)
    : true;
  if (files.length && runnable) return done(`${files.length} archivos de test`);
  return missing(
    files.length ? "Hay tests pero no un script `test`" : "No hay tests",
    "Cubre el uso principal y lánzalo con `npm test` (o la orden única del proyecto).",
  );
}

export function workflows(ctx: Context): string[] {
  const dir = path.join(ctx.repoRoot, ".github", "workflows");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /\.(yml|yaml)$/.test(name))
    .map((name) =>
      path.relative(ctx.dir, path.join(dir, name)).replaceAll("\\", "/"),
    );
}

export function lockfile(ctx: Context): CheckOutcome {
  const pkg = packageJson(ctx);
  const python = first(ctx, ["pyproject.toml", "requirements.txt"]);
  const rust = first(ctx, ["Cargo.toml"]);
  if (!pkg && !python && !rust) return na("No hay manifiesto de dependencias");
  const npm = [
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
  ];
  const wanted = pkg
    ? npm
    : rust
      ? ["Cargo.lock"]
      : ["uv.lock", "poetry.lock", "pdm.lock"];
  const present = wanted
    .map((name) => first(ctx, [name]))
    .filter(Boolean) as string[];
  if (!present.length)
    return !pkg && !rust && /==/.test(text(ctx, python))
      ? done("Versiones fijadas en requirements.txt", [python!])
      : missing("No hay lockfile", "Instala una vez y sube el lockfile a git.");
  if (pkg && present.length > 1)
    return missing(
      `Hay varios gestores: ${present.join(", ")}`,
      "Quédate con un solo lockfile.",
      present,
    );
  const ignored =
    ctx.git && ctx.exec("git", ["check-ignore", "-q", present[0]!], ctx.dir).ok;
  return ignored
    ? missing(
        `${present[0]} está ignorado por git`,
        "Sácalo de .gitignore y súbelo.",
      )
    : done(present[0]!, present);
}

export function cleanRepo(ctx: Context): CheckOutcome {
  if (!ctx.git) return manual("No es un repositorio de git.");
  const junk = ctx.files.filter(
    (file) =>
      /(^|\/)(node_modules|\.next|__pycache__|\.pytest_cache|coverage)\/|\.(log|pyc|joblib|pth|pt|weights)$|(^|\/)(\.DS_Store|Thumbs\.db)$/.test(
        file,
      ) || fs.statSync(path.join(ctx.dir, file)).size > 5 * 1024 * 1024,
  );
  if (!first(ctx, [".gitignore"]))
    return missing(
      "No hay .gitignore",
      "Crea uno para dependencias, cachés y .env.",
    );
  return junk.length
    ? missing(
        `En git sobran o pesan demasiado: ${junk.slice(0, 5).join(", ")}${junk.length > 5 ? ` y ${junk.length - 5} más` : ""}`,
        "Añádelos a .gitignore y sácalos con `git rm --cached`.",
      )
    : done(`${ctx.files.length} archivos, ninguno generado ni de más de 5 MB`);
}

export function updates(ctx: Context): CheckOutcome {
  const file = first(ctx, [
    ".github/dependabot.yml",
    ".github/dependabot.yaml",
    "renovate.json",
    ".github/renovate.json",
  ]);
  if (!file)
    return missing(
      "No hay Dependabot ni Renovate",
      "Añade .github/dependabot.yml con `groups`.",
    );
  return /dependabot/.test(file) && !/^\s*groups:/m.test(text(ctx, file))
    ? missing(
        `${file} no agrupa las actualizaciones`,
        "Añade `groups` a cada ecosistema.",
        [file],
      )
    : done(file, [file]);
}

export function notebooks(ctx: Context): CheckOutcome {
  const books = ctx.files.filter((file) => file.endsWith(".ipynb"));
  if (!books.length) return na("No hay notebooks");
  const bad: string[] = [];
  const unread: string[] = [];
  for (const file of books) {
    let cells: any[];
    try {
      cells = JSON.parse(
        fs.readFileSync(path.join(ctx.dir, file), "utf8"),
      ).cells;
      if (!Array.isArray(cells)) throw new Error("no cells");
    } catch {
      unread.push(file);
      continue;
    }
    const code = cells.filter(
      (cell) =>
        cell.cell_type === "code" && [cell.source].flat().join("").trim(),
    );
    const ordered = code.every((cell, i) => cell.execution_count === i + 1);
    const failed = code.some((cell) =>
      (cell.outputs ?? []).some((o: any) => o.output_type === "error"),
    );
    if (failed) bad.push(`${file} (celdas con error)`);
    else if (!ordered) bad.push(`${file} (no ejecutado de arriba abajo)`);
  }
  if (bad.length)
    return missing(
      bad.slice(0, 4).join(", "),
      "Reinicia el kernel, ejecuta todo y guarda.",
      books,
    );
  return unread.length
    ? manual(`No he podido leer ${unread.join(", ")}`, books)
    : done(
        `${books.length} notebooks ejecutados en orden y sin errores`,
        books,
      );
}

function texSources(ctx: Context) {
  return ctx.files
    .filter((file) => /\.(tex|bib)$/.test(file))
    .map((file) => ({
      file,
      body: (read(ctx.dir, file) ?? "").replace(/(^|[^\\])%.*$/gm, "$1"),
    }));
}

const keys = (body: string, pattern: RegExp): string[] =>
  [...body.matchAll(pattern)].flatMap((m) =>
    m[1]!.split(",").map((k) => k.trim()),
  );

export function citations(ctx: Context): CheckOutcome {
  const sources = texSources(ctx);
  if (!sources.length) return manual("No es LaTeX: cruza las citas y di cómo.");
  const all = sources.map((s) => s.body).join("\n");
  const known = new Set([
    ...keys(all, /@\w+\s*\{\s*([^,\s]+)\s*,/g),
    ...keys(all, /\\bibitem(?:\[[^\]]*\])?\{([^}]+)\}/g),
  ]);
  const lost = keys(all, /\\\w*cite\w*(?:\[[^\]]*\])*\{([^}]+)\}/g).filter(
    (key) => key !== "*" && !known.has(key),
  );
  const files = sources.map((s) => s.file);
  return lost.length
    ? missing(
        `Citas sin fuente: ${[...new Set(lost)].slice(0, 6).join(", ")}`,
        "Añade la entrada al .bib o quita la cita. No inventes fuentes.",
        files,
      )
    : done("Cada \\cite tiene su entrada", files);
}

export function figures(ctx: Context): CheckOutcome {
  const sources = texSources(ctx).filter((s) => s.file.endsWith(".tex"));
  if (!sources.length) return manual("No es LaTeX: revísalo en el documento.");
  const all = sources.map((s) => s.body).join("\n");
  const floats =
    all.match(/\\begin\{(figure|table)\*?\}[\s\S]*?\\end\{\1\*?\}/g) ?? [];
  const referenced = new Set(keys(all, /\\(?:auto|c|C)?ref\{([^}]+)\}/g));
  const bad = floats.filter((float) => {
    const label = /\\label\{([^}]+)\}/.exec(float)?.[1];
    return !/\\caption/.test(float) || !label || !referenced.has(label);
  });
  const files = sources.map((s) => s.file);
  return bad.length
    ? missing(
        `${bad.length} figuras o tablas sin pie, sin etiqueta o sin citar en el texto`,
        "Pon \\caption y \\label y cítala con \\ref.",
        files,
      )
    : done(`${floats.length} figuras y tablas con pie y citadas`, files);
}

export function latex(ctx: Context): CheckOutcome {
  const sources = texSources(ctx).filter((s) => s.file.endsWith(".tex"));
  if (!sources.length) return na("No hay LaTeX");
  const all = sources.map((s) => s.body).join("\n");
  const labels = new Set(keys(all, /\\label\{([^}]+)\}/g));
  const lost = keys(all, /\\(?:eq|page|auto|c|C)?ref\{([^}]+)\}/g).filter(
    (key) => !labels.has(key),
  );
  const files = sources.map((s) => s.file);
  if (lost.length)
    return missing(
      `Referencias sin etiqueta: ${[...new Set(lost)].slice(0, 6).join(", ")}`,
      "Corrige cada \\ref y vuelve a compilar.",
      files,
    );
  // The log is usually ignored by git, so it is looked up on disk next to the main file.
  const main = sources.find((s) => /\\begin\{document\}/.test(s.body))?.file;
  const log = main && path.join(ctx.dir, main.replace(/\.tex$/, ".log"));
  const stamp = (file: string) => fs.statSync(file).mtimeMs;
  if (
    !log ||
    !fs.existsSync(log) ||
    files.some((f) => stamp(path.join(ctx.dir, f)) > stamp(log))
  )
    return manual(
      "Las referencias cuadran, pero no hay un .log más nuevo que los .tex: compila.",
      files,
    );
  return /^!|LaTeX Warning: .*undefined/m.test(fs.readFileSync(log, "latin1"))
    ? missing(
        "La última compilación dejó errores o referencias sin resolver",
        "Arregla lo que dice el .log.",
        files,
      )
    : done("Compila sin errores ni referencias sueltas", files);
}

const SECRET_KINDS = new Set([
  "private key",
  "AWS access key",
  "GitHub token",
  "Slack token",
  "API key",
  "Google API key",
  "Stripe key",
  "JSON web token",
]);
const ENV_FILE = /(^|\/)\.env(\.(?!example|sample|template|dist)[\w.-]+)?$/;

export function secrets(ctx: Context): CheckOutcome {
  const env = ctx.files.filter((file) => ENV_FILE.test(file));
  const hits = ctx.files.filter((file) =>
    findSecrets(read(ctx.dir, file) ?? "").some((kind) =>
      SECRET_KINDS.has(kind),
    ),
  );
  const isTest = (file: string) =>
    /(^|\/)(tests?|__tests__|fixtures|evals|examples)\/|\.(test|spec)\./.test(
      file,
    );
  const real = [...new Set([...env, ...hits.filter((file) => !isTest(file))])];
  if (real.length)
    return missing(
      `Claves o archivos de entorno en git: ${real.slice(0, 5).join(", ")}`,
      "Revoca la clave, sácala del código y del historial y léela del entorno.",
      real,
    );
  return hits.length
    ? manual(
        `Hay cadenas con forma de clave en tests (${hits.slice(0, 4).join(", ")}): confirma que son falsas.`,
        hits,
      )
    : done("Sin claves con formato conocido ni .env en git");
}

export function secretsHistory(ctx: Context): CheckOutcome {
  if (!ctx.git) return manual("No es un repositorio de git.");
  const log = ctx.exec(
    "git",
    ["log", "--all", "--diff-filter=A", "--name-only", "--pretty=format:"],
    ctx.dir,
  );
  if (!log.ok) return manual("No he podido leer el historial.");
  const env = [
    ...new Set(log.stdout.split("\n").filter((file) => ENV_FILE.test(file))),
  ];
  return env.length
    ? missing(
        `Hubo archivos de entorno en el historial: ${env.slice(0, 5).join(", ")}`,
        "Rota todas las claves que tenían; borrar el archivo no basta.",
      )
    : manual(
        "Ningún .env en el historial. Para claves dentro del código pasa `gitleaks detect` y apunta el resultado.",
      );
}

const PLATFORM_ENV =
  /^(NODE_ENV|CI|HOME|PATH|PWD|USER|SHELL|TERM|TMPDIR|TEMP|TMP|LANG|APPDATA|LOCALAPPDATA|USERPROFILE|PROGRAMFILES|COMSPEC|PATHEXT|NO_COLOR|FORCE_COLOR|DEBUG|PORT|MODE|DEV|PROD|SSR|BASE_URL|VERCEL\w*|GITHUB_\w+|NEXT_RUNTIME|LC_\w+|TERM_PROGRAM|WT_SESSION|NODE_OPTIONS|NPM_CONFIG_\w+)$/;

export function envExample(ctx: Context): CheckOutcome {
  const used = new Set<string>();
  for (const file of ctx.files) {
    if (!/\.([cm]?[jt]sx?|py|vue|svelte|astro)$/.test(file)) continue;
    if (/(^|\/)(tests?|__tests__|fixtures|e2e)\/|\.(test|spec)\./.test(file))
      continue;
    for (const match of (read(ctx.dir, file) ?? "").matchAll(
      /(?:process\.env\.|process\.env\[["']|import\.meta\.env\.|os\.environ(?:\.get)?[[(]["']|os\.getenv\(["'])([A-Z][A-Z0-9_]+)/g,
    ))
      if (!PLATFORM_ENV.test(match[1]!)) used.add(match[1]!);
  }
  if (!used.size) return na("El código no lee variables de entorno");
  const examples = ctx.files.filter((file) =>
    /(^|\/)\.env\.(example|sample|template)$/.test(file),
  );
  const listed = examples.map((file) => text(ctx, file)).join("\n");
  const absent = [...used]
    .filter(
      (name) =>
        !new RegExp(`^\\s*#?\\s*(export\\s+)?${name}\\s*=`, "m").test(listed),
    )
    .sort();
  return absent.length
    ? missing(
        `${absent.length} variables sin documentar: ${absent.slice(0, 8).join(", ")}${absent.length > 8 ? "…" : ""}`,
        "Añádelas a .env.example, sin valores reales.",
        examples,
      )
    : done(
        `Las ${used.size} variables están en ${examples.join(", ")}`,
        examples,
      );
}

export function pushed(ctx: Context): CheckOutcome {
  if (!ctx.git) return manual("No es un repositorio de git.");
  const status = ctx.exec("git", ["status", "--porcelain"], ctx.dir);
  if (!status.ok) return manual("No he podido leer el estado de git.");
  const dirty = status.stdout
    .split("\n")
    .filter((line) => line.trim() && !/\.helen\//.test(line));
  if (dirty.length)
    return missing(
      `${dirty.length} cambios sin commit`,
      "Haz commit y súbelo.",
    );
  const ahead = ctx.exec("git", ["rev-list", "--count", "@{u}..HEAD"], ctx.dir);
  if (!ahead.ok) {
    const branch = ctx.exec("git", ["branch", "--show-current"], ctx.dir);
    const tracked = ctx.exec(
      "git",
      ["config", "--get", `branch.${branch.stdout.trim()}.merge`],
      ctx.dir,
    ).ok;
    return tracked
      ? manual("No tengo copia local de la rama remota: `git fetch` y repite.")
      : missing("La rama no tiene remota", "`git push -u origin <rama>`.");
  }
  return ahead.stdout.trim() === "0"
    ? done("Sin cambios ni commits pendientes (según la última sincronización)")
    : missing(`${ahead.stdout.trim()} commits sin subir`, "`git push`.");
}

export function packageReady(ctx: Context): CheckOutcome {
  const pkg = packageJson(ctx);
  if (!pkg) {
    const file = first(ctx, ["pyproject.toml", "Cargo.toml"]);
    if (!file) return manual("No hay manifiesto de paquete.");
    const absent = ["name", "version", "description"].filter(
      (key) => !new RegExp(`^${key}\\s*=`, "m").test(text(ctx, file)),
    );
    return absent.length
      ? missing(`${file} sin ${absent.join(", ")}`, "Complétalo.", [file])
      : done(`${file} tiene nombre, versión y descripción`, [file]);
  }
  const absent = [
    "name",
    "version",
    "description",
    "license",
    "repository",
  ].filter((key) => !pkg[key]);
  if (!pkg.files && !ctx.files.includes(".npmignore")) absent.push("files");
  if (!pkg.bin && !pkg.exports && !pkg.main) absent.push("bin o exports");
  return absent.length
    ? missing(
        `package.json sin ${absent.join(", ")}`,
        "Complétalo y revisa `npm pack --dry-run`.",
        ["package.json"],
      )
    : done("package.json completo para publicar", ["package.json"]);
}

export function changelog(ctx: Context): CheckOutcome {
  const file = first(ctx, ["CHANGELOG.md"]);
  if (!file)
    return missing(
      "No hay CHANGELOG.md",
      "Crea el apartado «Sin publicar» con los cambios.",
    );
  const version = packageJson(ctx)?.version;
  const body = text(ctx, file);
  return /unreleased|sin publicar/i.test(body) ||
    (version && body.includes(version))
    ? done(`${file} recoge los cambios`, [file])
    : missing(
        `${file} no menciona la versión ${version ?? "actual"}`,
        "Anota qué cambia.",
        [file],
      );
}

export function aiContext(ctx: Context): CheckOutcome {
  const file = first(ctx, ["AGENTS.md", "CLAUDE.md"]);
  if (!file)
    return missing(
      "No hay AGENTS.md ni CLAUDE.md",
      "`helen setup` y añade cómo arrancar, probar y qué no tocar.",
    );
  return /\b(npm|pnpm|yarn|bun|make|cargo|pytest|python|flutter|go|latexmk|helen) \S+/.test(
    text(ctx, file),
  )
    ? done(`${file} da órdenes del proyecto`, [file])
    : missing(
        `${file} no nombra ninguna orden`,
        "Escribe cómo se arranca y se prueba.",
        [file],
      );
}
