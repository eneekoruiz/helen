import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findSecrets } from "../core/secrets.js";
import type { AssistantConfig } from "./home.js";
import { fold, tokens } from "./text.js";

/** Finding a file by what the owner calls it, and getting it to him: his own Telegram or the shared folder. */

export const sharedFolder = (): string =>
  path.join(os.homedir(), "Helen", "Compartido");

/** Desktop, Documents and Downloads, also where OneDrive moves them, plus his projects. */
export function searchRoots(
  projects: string[],
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): string[] {
  const names = [
    "Desktop",
    "Documents",
    "Downloads",
    "Escritorio",
    "Documentos",
    "Descargas",
  ];
  const bases = [home, env.OneDrive].filter((dir): dir is string => !!dir);
  return [
    ...new Set([
      ...bases.flatMap((base) => names.map((name) => path.join(base, name))),
      ...projects,
    ]),
  ].filter((dir) => fs.existsSync(dir));
}

const SKIP_DIR = /^(?:[.$~]|node_modules$|appdata$|venv$|__pycache__$)/i;
/** Never offered, whatever he asks: keys, passwords and environment files. */
const SECRET =
  /^[.~$]|\.env(?:\.|$)|\.(?:pem|key|pfx|p12|ppk|kdbx?|ovpn|asc|gpg|jks|keystore)$|id_(?:rsa|ed25519|ecdsa)|credential|secret|token|passw|contrase|claves?\b|recovery|recuperaci|seed/i;

export const isSecretFile = (name: string): boolean => SECRET.test(fold(name));

/** A second look before a readable file leaves the computer. */
function holdsSecret(file: string, size: number): boolean {
  if (
    size > 1024 * 1024 ||
    !/\.(?:txt|md|json|yaml|yml|csv|ini|cfg|conf|toml|xml|log|ps1|sh|bat|py|js|ts)$/i.test(
      file,
    )
  )
    return false;
  try {
    return findSecrets(fs.readFileSync(file, "utf8")).length > 0;
  } catch {
    return true;
  }
}

const FILLER = new Set(
  tokens("el la los las un una de del mi mis archivo fichero documento file"),
);

export interface FoundFile {
  file: string;
  size: number;
  updated: number;
}

/** Best matches first: most of his words in the name, then in its folders, then the newest. */
export function findFiles(
  roots: string[],
  query: string,
  limit = 4,
): FoundFile[] {
  const split = (text: string): string[] =>
    fold(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const wanted = split(query).filter((word) => !FILLER.has(word));
  if (!wanted.length) return [];
  const found: Array<FoundFile & { score: number }> = [];
  const queue = roots.map((dir) => ({ dir, root: dir, depth: 0 }));
  let seen = 0;
  const deadline = Date.now() + 20_000;
  while (queue.length && seen < 60_000 && Date.now() < deadline) {
    const { dir, root, depth } = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      seen += 1;
      const file = path.join(dir, entry.name);
      // A link is neither: nothing outside these folders is reached.
      if (entry.isDirectory()) {
        if (depth < 6 && !SKIP_DIR.test(entry.name))
          queue.push({ dir: file, root, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile() || isSecretFile(entry.name)) continue;
      const name = split(entry.name);
      const folders = split(path.relative(path.dirname(root), dir));
      const has = (list: string[], word: string): boolean =>
        list.some(
          (part) => part === word || (word.length > 2 && part.startsWith(word)),
        );
      let inName = 0;
      let inPath = 0;
      for (const word of wanted)
        if (has(name, word)) inName += 1;
        else if (has(folders, word)) inPath += 1;
      if (!inName || (inName + inPath) / wanted.length < 0.6) continue;
      try {
        const stat = fs.statSync(file);
        found.push({
          file,
          size: stat.size,
          updated: stat.mtimeMs,
          score: (inName * 2 + inPath) / wanted.length,
        });
      } catch {
        // Gone while we looked.
      }
    }
  }
  return found
    .sort((a, b) => b.score - a.score || b.updated - a.updated)
    .filter((item) => !holdsSecret(item.file, item.size))
    .slice(0, limit)
    .map(({ score: _score, ...item }) => item);
}

const TELEGRAM_LIMIT = 49 * 1024 * 1024;

/** To the owner's own chat with his bot, and nowhere else. Returns what went wrong. */
export async function sendToTelegram(
  config: AssistantConfig,
  file: string,
  caption: string,
  options: { env?: NodeJS.ProcessEnv; fetcher?: typeof fetch } = {},
): Promise<string | undefined> {
  const telegram = config.channels.telegram;
  const token = telegram && (options.env ?? process.env)[telegram.tokenEnv];
  // A private chat has a positive id; a group is never used.
  const chat = telegram?.allowedChats.find((id) => id > 0);
  if (!token || !chat) return "En este PC no está configurado tu Telegram.";
  if (fs.statSync(file).size > TELEGRAM_LIMIT)
    return "Pesa más de 50 MB y Telegram no lo admite; pídemelo en la carpeta compartida.";
  const form = new FormData();
  form.set("chat_id", String(chat));
  form.set("caption", caption.slice(0, 900));
  form.set(
    "document",
    new Blob([new Uint8Array(fs.readFileSync(file))]),
    path.basename(file),
  );
  try {
    const response = await (options.fetcher ?? fetch)(
      `https://api.telegram.org/bot${token}/sendDocument`,
      { method: "POST", body: form, signal: AbortSignal.timeout(120_000) },
    );
    return response.ok ? undefined : "Telegram no ha aceptado el archivo.";
  } catch {
    // The error would carry the address, and with it the bot token.
    return "No he llegado a Telegram.";
  }
}

/** Never overwrites what is already there. */
export function copyToShared(
  file: string,
  folder: string = sharedFolder(),
): string {
  fs.mkdirSync(folder, { recursive: true });
  const { name, ext } = path.parse(file);
  for (let n = 1; n < 100; n += 1) {
    const target = path.join(folder, `${name}${n > 1 ? ` (${n})` : ""}${ext}`);
    try {
      fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error("Demasiadas copias de ese archivo.");
}
