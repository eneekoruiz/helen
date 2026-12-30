import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { withHomeLock, writePrivate } from "./home.js";

/**
 * This computer's own credential for Helen on the web: a session Helen issued
 * herself (pairing code or her own login), never a Recordatorios session.
 * Recordatorios stays an integration for tasks; identity is Helen's.
 * Kept in a private file, never in config (config is shown and shared).
 */
const AuthSchema = z
  .object({
    url: z.string().url(),
    token: z.string().min(1).max(16_000),
  })
  .strict();
export type CloudAuth = z.infer<typeof AuthSchema>;

const authFile = (home: string): string => path.join(home, "cloud-auth.json");

export function readCloudAuth(home: string): CloudAuth | undefined {
  try {
    return AuthSchema.parse(
      JSON.parse(fs.readFileSync(authFile(home), "utf8")),
    );
  } catch {
    return undefined;
  }
}

export function saveCloudAuth(home: string, auth: CloudAuth): void {
  const parsed = AuthSchema.parse({ ...auth, url: new URL(auth.url).origin });
  withHomeLock(home, () =>
    writePrivate(authFile(home), JSON.stringify(parsed)),
  );
}

/** The session that comes back with an answer takes the place of the one it was asked with, unless he has connected again meanwhile. */
export function renewCloudAuth(
  home: string,
  url: string,
  used: string,
  fresh: string | null,
): void {
  if (!fresh || !AuthSchema.shape.token.safeParse(fresh).success) return;
  const now = readCloudAuth(home);
  // Without one of its own it came in with Recordatorios: only Helen's is worth keeping here.
  if (now ? now.token === used : fresh.startsWith("helen-owner."))
    saveCloudAuth(home, { url, token: fresh });
}

export function clearCloudAuth(home: string): void {
  try {
    fs.unlinkSync(authFile(home));
  } catch {
    // Already gone: disconnected is disconnected.
  }
}

/** The token for Helen's web, or undefined when this computer has none of its own. */
export function cloudToken(home: string, web: string): string | undefined {
  const auth = readCloudAuth(home);
  return auth && auth.url === new URL(web).origin ? auth.token : undefined;
}
