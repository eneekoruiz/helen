import fs from "node:fs";
import path from "node:path";
import {
  done,
  manual,
  missing,
  read,
  type CheckOutcome,
  type Context,
  type LivePage,
} from "./checklistContext.js";
import { imageSize } from "./checklistImage.js";
import { checkDesign } from "./designCheck.js";

const NOT_SHIPPED =
  /(^|\/)(tests?|__tests__|docs|examples|templates|fixtures|e2e|scripts|skills)\/|\.(test|spec|stories)\./;
const MARKUP = /\.(html|tsx|jsx|astro|vue|svelte)$/;
const HEAD_FILE =
  /(^|\/)(index\.html|(layout|page)\.(tsx|jsx|ts|js)|_(app|document)\.(tsx|jsx)|.*\.astro|.*Layout\.(vue|svelte)|app\.html|.*(SEO|Head)\.(tsx|jsx|vue|svelte))$/i;

interface Source {
  file: string;
  text: string;
}

const cache = new WeakMap<Context, Source[]>();

/** The files a visitor ends up seeing. */
function markup(ctx: Context): Source[] {
  let sources = cache.get(ctx);
  if (!sources) {
    sources = ctx.files
      .filter(
        (file) =>
          (MARKUP.test(file) || /(^|\/)(layout|page)\.(ts|js)$/.test(file)) &&
          !NOT_SHIPPED.test(file),
      )
      .map((file) => ({ file, text: read(ctx.dir, file) ?? "" }));
    cache.set(ctx, sources);
  }
  return sources;
}

const heads = (ctx: Context): Source[] =>
  markup(ctx).filter((source) => HEAD_FILE.test(source.file));
const live = (ctx: Context): LivePage | null => ctx.live?.page ?? null;
const html = (page: LivePage): string => page.body.toString("utf8");

const find = (sources: Source[], pattern: RegExp): Source | undefined =>
  sources.find((source) => pattern.test(source.text));

/** content="..." of a meta tag, whatever the attribute order. */
export function metaContent(text: string, name: string): string | null {
  for (const tag of text.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!new RegExp(`(property|name)=["']${name}["']`, "i").test(tag)) continue;
    const content = /content=["']([^"']*)["']/i.exec(tag)?.[1];
    if (content) return content;
  }
  return null;
}

const NO_HEAD =
  "No encuentro la portada ni el layout en el código. Pasa la dirección publicada con --url.";

export function pageTitle(ctx: Context): CheckOutcome {
  const page = live(ctx);
  if (page) {
    const text = html(page);
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim();
    const description = metaContent(text, "description");
    return title && description
      ? done(`${page.url}: «${title}», con descripción`)
      : missing(
          `${page.url}: falta ${title ? "la meta descripción" : "el título"}`,
          "Pon un <title> y una meta description propios en la portada.",
        );
  }
  const sources = heads(ctx);
  if (!sources.length) return manual(NO_HEAD);
  const title = find(sources, /<title[\s>]|\btitle\s*:/);
  const description = find(
    sources,
    /name=["']description["']|\bdescription\s*:/,
  );
  if (title && /<title>\s*(Vite|Create Next App|React App)\b/i.test(title.text))
    return missing(
      `${title.file} conserva el título de la plantilla`,
      "Escribe el título real del proyecto.",
      [title.file],
    );
  return title && description
    ? done(`Título y descripción en ${title.file}`, [
        ...new Set([title.file, description.file]),
      ])
    : missing(
        `No hay ${title ? "meta descripción" : "título"} en ${sources.map((s) => s.file).join(", ")}`,
        "Pon <title> y meta description (en Next, `export const metadata`).",
        sources.map((s) => s.file),
      );
}

const SIZE_FIX =
  "Crea un PNG o JPG de 1200×630 con el nombre del proyecto y enlázalo en og:image (en Next, app/opengraph-image.png).";

function judgeImage(data: Buffer, label: string, files?: string[]) {
  const size = imageSize(data);
  if (!size)
    return missing(
      `${label} no es un PNG, JPG, GIF o WebP válido`,
      SIZE_FIX,
      files,
    );
  return size.width === 1200 && size.height === 630
    ? done(`${label}: 1200×630`, files)
    : missing(
        `${label} mide ${size.width}×${size.height}, no 1200×630`,
        SIZE_FIX,
        files,
      );
}

function localImage(ctx: Context, reference: string): string | null {
  const clean = reference.split(/[?#]/)[0]!;
  let pathname = clean;
  try {
    if (/^https?:/i.test(clean)) pathname = new URL(clean).pathname;
  } catch {
    return null;
  }
  const wanted = pathname.replace(/^\.?\//, "");
  if (!wanted) return null;
  return (
    ["public/", "static/", "", "src/", "app/", "src/app/"]
      .map((base) => base + wanted)
      .find((candidate) => ctx.files.includes(candidate)) ?? null
  );
}

export function socialCard(ctx: Context): CheckOutcome {
  const page = live(ctx);
  if (page) {
    const text = html(page);
    const absent = ["og:title", "og:description", "og:image"].filter(
      (name) => !metaContent(text, name),
    );
    if (absent.length)
      return missing(`${page.url} no tiene ${absent.join(", ")}`, SIZE_FIX);
    const image = ctx.live?.ogImage;
    if (!image || image.status !== 200)
      return missing(
        `La imagen de og:image no responde (${image?.status ?? "sin conexión"})`,
        SIZE_FIX,
      );
    return judgeImage(image.body, image.url);
  }
  const fileImage = ctx.files.find((file) =>
    /(^|\/)app\/opengraph-image\.(png|jpg|jpeg|gif|tsx|jsx|ts|js)$/.test(file),
  );
  const sources = heads(ctx);
  const title = find(sources, /og:title|openGraph/);
  const description = find(sources, /og:description|openGraph/);
  if (!sources.length && !fileImage) return manual(NO_HEAD);
  if (!title || !description)
    return missing(
      "No hay og:title y og:description en el código",
      SIZE_FIX,
      sources.map((s) => s.file),
    );
  if (fileImage) {
    if (/\.(png|jpg|jpeg|gif)$/.test(fileImage))
      return judgeImage(
        fs.readFileSync(path.join(ctx.dir, fileImage)),
        fileImage,
        [fileImage, title.file],
      );
    const code = read(ctx.dir, fileImage) ?? "";
    return /width\s*:\s*1200/.test(code) && /height\s*:\s*630/.test(code)
      ? done(`${fileImage} genera la imagen a 1200×630`, [fileImage])
      : manual(
          `${fileImage} genera la imagen al vuelo y no declara 1200×630. Compruébala con --url.`,
          [fileImage],
        );
  }
  let reference: string | null = null;
  let source: Source | undefined;
  for (const candidate of sources) {
    reference =
      metaContent(candidate.text, "og:image") ??
      /openGraph[\s\S]{0,600}?images\s*:[\s\S]{0,80}?["'`]([^"'`]+\.(?:png|jpg|jpeg|gif|webp|svg))["'`]/i.exec(
        candidate.text,
      )?.[1] ??
      null;
    if (reference) {
      source = candidate;
      break;
    }
  }
  if (!reference || !source)
    return missing(
      "No hay og:image en el código",
      SIZE_FIX,
      sources.map((s) => s.file),
    );
  const local = localImage(ctx, reference);
  if (!local)
    return /^https?:/i.test(reference)
      ? manual(`og:image apunta fuera (${reference}). Compruébala con --url.`, [
          source.file,
        ])
      : missing(`og:image apunta a ${reference}, que no existe`, SIZE_FIX, [
          source.file,
        ]);
  return judgeImage(fs.readFileSync(path.join(ctx.dir, local)), local, [
    local,
    source.file,
  ]);
}

export function favicon(ctx: Context): CheckOutcome {
  const file = ctx.files.find(
    (candidate) =>
      /(^|\/)(favicon\.(ico|png|svg)|app\/icon\.(ico|png|svg|jpg|jpeg|tsx)|apple-touch-icon\.png)$/.test(
        candidate,
      ) && !NOT_SHIPPED.test(candidate),
  );
  if (file) return done(`Icono en ${file}`, [file]);
  const linked = find(heads(ctx), /rel=["'](shortcut )?icon["']|\bicons\s*:/);
  if (linked) return done(`Icono enlazado en ${linked.file}`, [linked.file]);
  const page = live(ctx);
  if (page && /rel=["'](shortcut )?icon["']/i.test(html(page)))
    return done(`${page.url} enlaza un icono`);
  return missing(
    "No hay favicon",
    "Añade public/favicon.ico (en Next, app/icon.png).",
  );
}

export function indexable(ctx: Context): CheckOutcome {
  const fix =
    "Quita noindex y el «Disallow: /» antes de publicar, salvo que la web deba estar oculta.";
  const page = live(ctx);
  if (page) {
    const robots = ctx.live?.robots;
    const blocked =
      /noindex/i.test(metaContent(html(page), "robots") ?? "") ||
      /noindex/i.test(page.headers["x-robots-tag"] ?? "") ||
      (robots?.status === 200 && blocksAll(html(robots)));
    return blocked
      ? missing(`${page.url} pide no ser indexada`, fix)
      : done(`${page.url} se puede indexar`);
  }
  const sources = heads(ctx);
  if (!sources.length) return manual(NO_HEAD);
  const noindex =
    sources.find((s) => /noindex/i.test(metaContent(s.text, "robots") ?? "")) ??
    find(sources, /robots\s*:\s*\{[^}]*index\s*:\s*false/);
  if (noindex)
    return missing(`${noindex.file} marca noindex`, fix, [noindex.file]);
  const robots = ctx.files.find((file) => /(^|\/)robots\.txt$/.test(file));
  if (robots && blocksAll(read(ctx.dir, robots) ?? ""))
    return missing(`${robots} bloquea todo el sitio`, fix, [robots]);
  return done(
    "Ni noindex ni robots.txt que bloquee en el código",
    sources.map((s) => s.file),
  );
}

function blocksAll(robots: string): boolean {
  return /user-agent:\s*\*(?:(?!user-agent:)[\s\S])*?^disallow:\s*\/\s*$/im.test(
    robots,
  );
}

export function robotsSitemap(ctx: Context): CheckOutcome {
  const has = (name: "robots" | "sitemap") =>
    ctx.live?.[name]?.status === 200 ||
    ctx.files.some(
      (file) =>
        new RegExp(`(^|/)${name}(-0)?\\.(txt|xml|ts|js)(\\.(ts|js))?$`).test(
          file,
        ) && !NOT_SHIPPED.test(file),
    );
  const absent = [
    !has("robots") && "robots.txt",
    !has("sitemap") && "sitemap",
  ].filter(Boolean);
  return absent.length
    ? missing(
        `Falta ${absent.join(" y ")}`,
        "Añade los archivos en public/ o app/robots.ts y app/sitemap.ts.",
      )
    : done("Hay robots.txt y sitemap");
}

export function canonical(ctx: Context): CheckOutcome {
  const page = live(ctx);
  if (page && /rel=["']canonical["']/i.test(html(page)))
    return done(`${page.url} declara su canonical`);
  const source = find(heads(ctx), /rel=["']canonical["']|\bcanonical\s*:/);
  return source
    ? done(`canonical en ${source.file}`, [source.file])
    : manual(
        "No veo canonical. Solo hace falta si la página se alcanza por varias direcciones.",
      );
}

export function noPlaceholders(ctx: Context): CheckOutcome {
  const sources = [
    ...markup(ctx),
    ...ctx.files
      .filter((file) => /\.tex$/.test(file))
      .map((file) => ({ file, text: read(ctx.dir, file) ?? "" })),
  ];
  if (!sources.length)
    return manual("No hay páginas ni .tex que leer en esta carpeta.");
  const pattern =
    /lorem ipsum|\b(john|jane) doe\b|[\w.+-]+@example\.(com|org)(?![^<>]*placeholder=)|href=["']#["']|\bTODO:|\[(nombre|tu nombre|your name|company)\]/i;
  const hits = sources.flatMap(({ file, text }) =>
    text
      .split("\n")
      .map((line, index) => ({ line, at: `${file}:${index + 1}` }))
      // An input's placeholder attribute is meant to hold an example.
      .filter(({ line }) =>
        pattern.test(line.replace(/placeholder=\{?["'`][^"'`]*["'`]\}?/g, "")),
      )
      .map(({ at }) => at),
  );
  return hits.length
    ? missing(
        `Texto de relleno en ${hits.slice(0, 5).join(", ")}${hits.length > 5 ? ` y ${hits.length - 5} más` : ""}`,
        "Sustitúyelo por contenido real o quita el bloque.",
        [...new Set(hits.map((hit) => hit.split(":")[0]!))],
      )
    : done(`Sin texto de relleno en ${sources.length} archivos`);
}

export function templateLook(ctx: Context): CheckOutcome {
  if (!ctx.files.some((file) => /\.(css|scss|html|tsx|jsx)$/.test(file)))
    return manual("No hay estilos que analizar en esta carpeta.");
  const findings = checkDesign(ctx.dir).findings.filter(
    (finding) =>
      finding.severity !== "info" && !NOT_SHIPPED.test(finding.file ?? ""),
  );
  return findings.length
    ? missing(
        findings
          .slice(0, 3)
          .map((f) => `${f.file ?? "proyecto"}: ${f.message}`)
          .join(" · "),
        `Corrige los ${findings.length} avisos de \`helen design check\`.`,
      )
    : done("`helen design check` no encuentra señales de plantilla");
}

export function pageBasics(ctx: Context): CheckOutcome {
  const fix = 'Pon <html lang="es"> y la meta viewport.';
  const page = live(ctx);
  if (page)
    return /<html[^>]*\blang=/i.test(html(page)) &&
      metaContent(html(page), "viewport")
      ? done(`${page.url} declara lang y viewport`)
      : missing(`${page.url} sin lang o sin viewport`, fix);
  const sources = heads(ctx);
  const root = find(sources, /<(html|Html)\b/);
  if (!root) return manual(NO_HEAD);
  if (!/<(html|Html)\b[^>]*\blang=/.test(root.text))
    return missing(`${root.file} no declara el idioma`, fix, [root.file]);
  // Next adds the viewport tag on its own.
  const next = ctx.files.some((file) => /(^|\/)next\.config\./.test(file));
  return next || find(sources, /name=["']viewport["']/)
    ? done(`lang y viewport en ${root.file}`, [root.file])
    : missing(`${root.file} no tiene viewport`, fix, [root.file]);
}

export function altText(ctx: Context): CheckOutcome {
  const sources = markup(ctx);
  if (!sources.length) return manual("No hay páginas que leer.");
  const bad = sources.flatMap(({ file, text }) =>
    [...text.matchAll(/<(?:img|Image)\b(?:=>|[^>])*>/g)]
      .filter(([tag]) => !/\balt\s*=|\{\s*\.\.\./.test(tag))
      .map(
        (match) => `${file}:${text.slice(0, match.index).split("\n").length}`,
      ),
  );
  return bad.length
    ? missing(
        `Imágenes sin alt: ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` y ${bad.length - 5} más` : ""}`,
        'Describe cada imagen en alt; alt="" si es decorativa.',
        [...new Set(bad.map((hit) => hit.split(":")[0]!))],
      )
    : done(`Todas las imágenes de ${sources.length} archivos tienen alt`);
}

export function reducedMotion(ctx: Context): CheckOutcome {
  const texts = ctx.files
    .filter(
      (file) =>
        /\.(css|scss|html|tsx|jsx|ts|js|vue|svelte|astro)$/.test(file) &&
        !NOT_SHIPPED.test(file),
    )
    .map((file) => ({ file, text: read(ctx.dir, file) ?? "" }));
  const moving = find(
    texts,
    /@keyframes|animation\s*:|<video|framer-motion|from ["'](motion|gsap|three)/,
  );
  if (!moving) return done("No veo animaciones ni vídeo");
  const respects = find(
    texts,
    /prefers-reduced-motion|useReducedMotion|motion-(safe|reduce):/,
  );
  return respects
    ? done(`Se respeta en ${respects.file}`, [respects.file])
    : missing(
        `${moving.file} anima y nada respeta prefers-reduced-motion`,
        "Añade una regla @media (prefers-reduced-motion: reduce) que pare las animaciones.",
        [moving.file],
      );
}

export function securityHeaders(ctx: Context): CheckOutcome {
  const fix =
    "Define Content-Security-Policy y X-Content-Type-Options en next.config, vercel.json o _headers.";
  const names = ["content-security-policy", "x-content-type-options"];
  const page = live(ctx);
  if (page) {
    const absent = names.filter((name) => !page.headers[name]);
    return absent.length
      ? missing(`${page.url} no envía ${absent.join(" ni ")}`, fix)
      : done(`${page.url} envía ${names.join(" y ")}`);
  }
  const configs = ctx.files.filter(
    (file) =>
      /(^|\/)(next\.config\.\w+|vercel\.json|_headers|netlify\.toml|(middleware|proxy)\.(ts|js))$/.test(
        file,
      ) && !NOT_SHIPPED.test(file),
  );
  const found = configs.find((file) =>
    /Content-Security-Policy|X-Content-Type-Options|helmet/i.test(
      read(ctx.dir, file) ?? "",
    ),
  );
  if (found) return done(`Cabeceras definidas en ${found}`, [found]);
  return configs.length
    ? missing(`Ni ${configs.join(" ni ")} definen cabeceras`, fix, configs)
    : manual("No hay configuración de cabeceras en el código. Usa --url.");
}

export function isLive(ctx: Context): CheckOutcome {
  if (!ctx.live)
    return manual("Pasa --url <dirección> para comprobar que responde.");
  const page = ctx.live.page;
  if (!page)
    return missing(
      "La dirección no responde",
      "Revisa el despliegue y el dominio.",
    );
  if (!page.url.startsWith("https:"))
    return missing(`${page.url} no usa HTTPS`, "Activa HTTPS en el hosting.");
  return page.status === 200
    ? done(`${page.url} responde 200 por HTTPS`)
    : missing(
        `${page.url} responde ${page.status}`,
        "Revisa el despliegue: la portada tiene que responder 200.",
      );
}

export function notFound(ctx: Context): CheckOutcome {
  const file = ctx.files.find(
    (candidate) =>
      /(^|\/)(app\/(.*\/)?not-found\.(tsx|jsx|js)|404\.(html|tsx|jsx|astro|vue)|\+error\.svelte)$/.test(
        candidate,
      ) && !NOT_SHIPPED.test(candidate),
  );
  if (file) return done(`Página 404 en ${file}`, [file]);
  const probe = ctx.live?.notFound;
  if (probe && probe.status !== 404)
    return missing(
      `Una dirección inventada responde ${probe.status}`,
      "Devuelve 404 con una página propia que enlace a la portada.",
    );
  return missing(
    "No hay página 404 propia",
    "Añade app/not-found.tsx o 404.html.",
  );
}

export function imageWeight(ctx: Context): CheckOutcome {
  const heavy = ctx.files
    .filter((file) =>
      /(^|\/)(public|static|src|app|assets)\/.*\.(png|jpg|jpeg|gif|webp|avif)$/i.test(
        file,
      ),
    )
    .map((file) => ({
      file,
      size: fs.statSync(path.join(ctx.dir, file)).size,
    }))
    .filter((image) => image.size > 500 * 1024);
  return heavy.length
    ? missing(
        heavy
          .slice(0, 5)
          .map((i) => `${i.file} (${Math.round(i.size / 1024)} kB)`)
          .join(", "),
        "Redimensiona y pasa a WebP o AVIF; ninguna por encima de 500 kB.",
        heavy.map((i) => i.file),
      )
    : done("Ninguna imagen servida pasa de 500 kB");
}
